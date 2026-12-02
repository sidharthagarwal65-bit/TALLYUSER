import { db } from './db.ts';
import type { BillLineItem, ValidationIssue } from '../src/types.ts';

export const INDIAN_STATE_CODES: Record<string, string> = {
  '01': 'Jammu & Kashmir',
  '02': 'Himachal Pradesh',
  '03': 'Punjab',
  '04': 'Chandigarh',
  '05': 'Uttarakhand',
  '06': 'Haryana',
  '07': 'Delhi',
  '08': 'Rajasthan',
  '09': 'Uttar Pradesh',
  '10': 'Bihar',
  '11': 'Sikkim',
  '12': 'Arunachal Pradesh',
  '13': 'Nagaland',
  '14': 'Manipur',
  '15': 'Mizoram',
  '16': 'Tripura',
  '17': 'Meghalaya',
  '18': 'Assam',
  '19': 'West Bengal',
  '20': 'Jharkhand',
  '21': 'Odisha',
  '22': 'Chhattisgarh',
  '23': 'Madhya Pradesh',
  '24': 'Gujarat',
  '26': 'Dadra & Nagar Haveli and Daman & Diu',
  '27': 'Maharashtra',
  '29': 'Karnataka',
  '30': 'Goa',
  '31': 'Lakshadweep',
  '32': 'Kerala',
  '33': 'Tamil Nadu',
  '34': 'Puducherry',
  '35': 'Andaman & Nicobar Islands',
  '36': 'Telangana',
  '37': 'Andhra Pradesh',
  '38': 'Ladakh',
};

const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;

export function validateGstin(gstin: string): {
  valid: boolean;
  stateCode: string | null;
  stateName: string | null;
  error?: string;
} {
  const clean = (gstin || '').trim().toUpperCase();
  if (!clean) {
    return { valid: false, stateCode: null, stateName: null, error: 'GSTIN is missing' };
  }
  if (!GSTIN_REGEX.test(clean)) {
    return {
      valid: false,
      stateCode: clean.slice(0, 2),
      stateName: null,
      error: 'Invalid 15-character GSTIN format (expected e.g. 27AABCU9603R1ZM)',
    };
  }
  const code = clean.slice(0, 2);
  const stateName = INDIAN_STATE_CODES[code] ?? null;
  if (!stateName) {
    return {
      valid: false,
      stateCode: code,
      stateName: null,
      error: `Unrecognized GST state code "${code}"`,
    };
  }
  return { valid: true, stateCode: code, stateName };
}

function normalizeName(s: string): string {
  return (s || '')
    .toLowerCase()
    .replace(/\b(m\/s|ms|pvt|ltd|private|limited|llp|co|company|inc|traders|enterprises)\b/g, '')
    .replace(/[^a-z0-9]/g, '')
    .trim();
}

export function matchLedgerAndItems(params: {
  companyId: number;
  docType: string;
  partyName: string;
  partyGstin: string;
  lineItems: Array<Omit<BillLineItem, 'matchedStockItemId'> & { matchedStockItemId?: number | null }>;
}) {
  const ledgers = db
    .prepare(`SELECT id, name, parent_group, gstin FROM ledgers WHERE company_id = ?`)
    .all(params.companyId) as Array<{
    id: number;
    name: string;
    parent_group: string;
    gstin: string;
  }>;

  const targetGroup =
    params.docType === 'sales' || params.docType === 'credit_note'
      ? 'Sundry Debtors'
      : 'Sundry Creditors';

  let matchedLedger: { id: number; name: string } | null = null;
  const cleanGstin = (params.partyGstin || '').trim().toUpperCase();

  if (cleanGstin) {
    const byGstin = ledgers.find((l) => l.gstin && l.gstin.toUpperCase() === cleanGstin);
    if (byGstin) matchedLedger = { id: byGstin.id, name: byGstin.name };
  }

  if (!matchedLedger && params.partyName) {
    const normParty = normalizeName(params.partyName);
    const byExact = ledgers.find(
      (l) => l.name.toLowerCase() === params.partyName.trim().toLowerCase()
    );
    if (byExact) {
      matchedLedger = { id: byExact.id, name: byExact.name };
    } else if (normParty.length >= 3) {
      const byFuzzy = ledgers.find((l) => {
        const n = normalizeName(l.name);
        return n === normParty || n.includes(normParty) || normParty.includes(n);
      });
      if (byFuzzy) matchedLedger = { id: byFuzzy.id, name: byFuzzy.name };
    }
  }

  const stockItems = db
    .prepare(`SELECT id, name, hsn_code FROM stock_items WHERE company_id = ?`)
    .all(params.companyId) as Array<{ id: number; name: string; hsn_code: string }>;

  const enrichedItems: BillLineItem[] = params.lineItems.map((item) => {
    const normItem = normalizeName(item.itemName);
    const matched = stockItems.find((s) => {
      const sn = normalizeName(s.name);
      return (
        s.name.toLowerCase() === item.itemName.toLowerCase() ||
        (normItem.length >= 3 && (sn.includes(normItem) || normItem.includes(sn)))
      );
    });
    return {
      ...item,
      matchedStockItemId: matched ? matched.id : null,
    };
  });

  const suggestedLedgerName = matchedLedger
    ? matchedLedger.name
    : `${params.partyName || 'Unknown Party'} (${targetGroup})`;

  return {
    matchedLedgerId: matchedLedger ? matchedLedger.id : null,
    suggestedLedgerName,
    targetGroup,
    enrichedItems,
  };
}

export function validateBillData(params: {
  companyId: number;
  companyStateCode: string;
  excludeBillId?: number;
  docType: string;
  partyName: string;
  partyGstin: string;
  invoiceNumber: string;
  invoiceDate: string;
  subtotal: number;
  discountTotal: number;
  cgstTotal: number;
  sgstTotal: number;
  igstTotal: number;
  roundOff: number;
  grandTotal: number;
  lineItems: BillLineItem[];
  unclearFields: string[];
}) {
  const issues: ValidationIssue[] = [];

  if (!params.partyName.trim()) {
    issues.push({
      severity: 'error',
      code: 'MISSING_PARTY',
      field: 'partyName',
      message: 'Supplier or customer name could not be extracted. Please enter manually.',
    });
  }

  if (!params.invoiceNumber.trim()) {
    issues.push({
      severity: 'error',
      code: 'MISSING_INVOICE_NO',
      field: 'invoiceNumber',
      message: 'Invoice number is missing or unreadable.',
    });
  }

  if (!params.invoiceDate.trim()) {
    issues.push({
      severity: 'error',
      code: 'MISSING_DATE',
      field: 'invoiceDate',
      message: 'Invoice date is missing. Enter date in YYYY-MM-DD format.',
    });
  }

  // GSTIN & Inter/Intra-state GST validation
  let partyStateCode: string | null = null;
  if (params.partyGstin.trim()) {
    const gstCheck = validateGstin(params.partyGstin);
    if (!gstCheck.valid) {
      issues.push({
        severity: 'error',
        code: 'INVALID_GSTIN',
        field: 'partyGstin',
        message: gstCheck.error || 'Invalid GSTIN',
      });
    } else {
      partyStateCode = gstCheck.stateCode;
    }
  } else {
    issues.push({
      severity: 'warning',
      code: 'NO_GSTIN',
      field: 'partyGstin',
      message: 'Party GSTIN not found. Input Tax Credit (ITC) requires a valid supplier GSTIN.',
    });
  }

  if (partyStateCode && params.companyStateCode) {
    const isIntraState = partyStateCode === params.companyStateCode;
    if (isIntraState && params.igstTotal > 0.5) {
      issues.push({
        severity: 'error',
        code: 'GST_TYPE_MISMATCH',
        field: 'igstTotal',
        message: `Intra-state supply (both state code ${partyStateCode}) should charge CGST + SGST, not IGST.`,
      });
    }
    if (!isIntraState && (params.cgstTotal > 0.5 || params.sgstTotal > 0.5)) {
      issues.push({
        severity: 'error',
        code: 'GST_TYPE_MISMATCH',
        field: 'cgstTotal',
        message: `Inter-state supply (party state ${partyStateCode} vs company ${params.companyStateCode}) should charge IGST, not CGST/SGST.`,
      });
    }
  }

  if (Math.abs(params.cgstTotal - params.sgstTotal) > 1.0) {
    issues.push({
      severity: 'error',
      code: 'CGST_SGST_UNEQUAL',
      field: 'sgstTotal',
      message: `CGST (₹${params.cgstTotal.toFixed(2)}) and SGST (₹${params.sgstTotal.toFixed(2)}) must be equal.`,
    });
  }

  // Line items math validation
  if (params.lineItems.length > 0) {
    let itemsTaxableSum = 0;
    params.lineItems.forEach((item, idx) => {
      const expectedTaxable = Number((item.quantity * item.rate - (item.discount || 0)).toFixed(2));
      itemsTaxableSum += item.taxableAmount;
      if (Math.abs(expectedTaxable - item.taxableAmount) > 2.0 && item.quantity > 0 && item.rate > 0) {
        issues.push({
          severity: 'warning',
          code: 'LINE_MATH_MISMATCH',
          field: `lineItems[${idx}]`,
          message: `Line ${idx + 1} (${item.itemName}): Qty × Rate - Disc = ₹${expectedTaxable.toFixed(2)}, but taxable amount is ₹${item.taxableAmount.toFixed(2)}.`,
        });
      }
      if (!item.hsnCode) {
        issues.push({
          severity: 'warning',
          code: 'MISSING_HSN',
          field: `lineItems[${idx}].hsnCode`,
          message: `Line ${idx + 1} (${item.itemName}): Missing HSN/SAC code.`,
        });
      }
    });

    if (Math.abs(itemsTaxableSum - params.subtotal) > 2.0 && params.subtotal > 0) {
      issues.push({
        severity: 'error',
        code: 'SUBTOTAL_MISMATCH',
        field: 'subtotal',
        message: `Sum of line taxable amounts (₹${itemsTaxableSum.toFixed(2)}) differs from invoice subtotal (₹${params.subtotal.toFixed(2)}).`,
      });
    }
  }

  const computedTotal = Number(
    (params.subtotal + params.cgstTotal + params.sgstTotal + params.igstTotal + (params.roundOff || 0)).toFixed(2)
  );
  if (Math.abs(computedTotal - params.grandTotal) > 2.0) {
    issues.push({
      severity: 'error',
      code: 'GRAND_TOTAL_MISMATCH',
      field: 'grandTotal',
      message: `Calculated total (₹${computedTotal.toFixed(2)}) does not match extracted Grand Total (₹${params.grandTotal.toFixed(2)}).`,
    });
  }

  // Unclear OCR fields warning
  for (const field of params.unclearFields || []) {
    issues.push({
      severity: 'warning',
      code: 'UNCLEAR_OCR',
      field,
      message: `OCR flagged "${field}" as low-confidence or partially obscured. Verify before posting.`,
    });
  }

  // Duplicate invoice check
  let isDuplicate = false;
  let duplicateOfBillId: number | null = null;
  if (params.invoiceNumber.trim()) {
    const existingBill = db
      .prepare(
        `SELECT id, party_name FROM bills
         WHERE company_id = ?
           AND LOWER(TRIM(invoice_number)) = LOWER(TRIM(?))
           AND (? IS NULL OR id != ?)
         LIMIT 1`
      )
      .get(
        params.companyId,
        params.invoiceNumber,
        params.excludeBillId ?? null,
        params.excludeBillId ?? null
      ) as { id: number; party_name: string } | undefined;

    if (existingBill) {
      isDuplicate = true;
      duplicateOfBillId = existingBill.id;
      issues.push({
        severity: 'error',
        code: 'DUPLICATE_INVOICE',
        field: 'invoiceNumber',
        message: `Duplicate detected: Invoice "${params.invoiceNumber}" already exists (Bill #${existingBill.id} - ${existingBill.party_name}).`,
      });
    } else {
      const existingVoucher = db
        .prepare(
          `SELECT id, voucher_number FROM vouchers
           WHERE company_id = ? AND LOWER(TRIM(voucher_number)) = LOWER(TRIM(?))
           LIMIT 1`
        )
        .get(params.companyId, params.invoiceNumber) as
        | { id: number; voucher_number: string }
        | undefined;
      if (existingVoucher) {
        isDuplicate = true;
        issues.push({
          severity: 'error',
          code: 'DUPLICATE_VOUCHER',
          field: 'invoiceNumber',
          message: `Duplicate detected: Voucher "${existingVoucher.voucher_number}" already exists in Tally register.`,
        });
      }
    }
  }

  return { issues, isDuplicate, duplicateOfBillId };
}
