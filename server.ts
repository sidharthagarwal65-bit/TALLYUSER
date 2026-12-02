import 'dotenv/config';
import express from 'express';
import multer from 'multer';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import ExcelJS from 'exceljs';
import { createServer as createViteServer } from 'vite';
import { db, UPLOADS_PATH, logAudit, createCompanyWithStarterData } from './server/db.ts';
import {
  hashPassword,
  verifyPassword,
  createSession,
  requireAuth,
  requireCompanyAccess,
  type AuthedRequest,
} from './server/auth.ts';
import {
  extractBillWithGemini,
  extractBankStatementWithGemini,
  askAccountingAssistant,
  generateReminderMessageWithGemini,
} from './server/gemini.ts';
import {
  INDIAN_STATE_CODES,
  validateGstin,
  matchLedgerAndItems,
  validateBillData,
} from './server/validation.ts';
import {
  generateTallyVoucherXml,
  parseTallyResponseXml,
  buildLocalConnectorScript,
} from './server/tally.ts';
import type { BillLineItem, BillRecord, Company, VoucherRecord, VoucherType } from './src/types.ts';

const PORT = 3000;
const app = express();
app.set('trust proxy', true);
app.use(express.json({ limit: '15mb' }));

const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, UPLOADS_PATH),
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname || '').replace(/[^a-zA-Z0-9.]/g, '');
      cb(null, `${Date.now()}-${crypto.randomBytes(6).toString('hex')}${ext}`);
    },
  }),
  limits: { fileSize: 15 * 1024 * 1024 },
});

function formatCompanyRow(row: Record<string, unknown>): Company {
  const lastSynced = row.last_synced_at ? String(row.last_synced_at) : null;
  // Mark connected only if synced within the last 45 seconds
  const isFresh =
    lastSynced && Date.now() - new Date(lastSynced + (lastSynced.endsWith('Z') ? '' : 'Z')).getTime() < 45000;
  return {
    id: Number(row.id),
    name: String(row.name),
    gstin: String(row.gstin || ''),
    state: String(row.state || 'Maharashtra'),
    stateCode: String(row.state_code || '27'),
    financialYearStart: String(row.financial_year_start || '2026-04-01'),
    tallyCompanyName: String(row.tally_company_name || row.name),
    tallyPort: Number(row.tally_port || 9000),
    connectorToken: String(row.connector_token),
    connectorStatus: row.connector_status === 'connected' && isFresh ? 'connected' : 'disconnected',
    connectorHost: row.connector_host ? String(row.connector_host) : null,
    lastSyncedAt: lastSynced,
    createdAt: String(row.created_at),
  };
}

function formatBillRow(row: Record<string, unknown>): BillRecord {
  return {
    id: Number(row.id),
    companyId: Number(row.company_id),
    fileName: String(row.file_name),
    fileMime: String(row.file_mime),
    fileUrl: `/api/companies/${row.company_id}/bills/${row.id}/file`,
    status: row.status as BillRecord['status'],
    docType: row.doc_type as BillRecord['docType'],
    partyName: String(row.party_name || ''),
    partyGstin: String(row.party_gstin || ''),
    matchedLedgerId: row.matched_ledger_id ? Number(row.matched_ledger_id) : null,
    suggestedLedgerName: String(row.suggested_ledger_name || ''),
    invoiceNumber: String(row.invoice_number || ''),
    invoiceDate: String(row.invoice_date || ''),
    dueDate: String(row.due_date || ''),
    placeOfSupply: String(row.place_of_supply || ''),
    subtotal: Number(row.subtotal || 0),
    discountTotal: Number(row.discount_total || 0),
    cgstTotal: Number(row.cgst_total || 0),
    sgstTotal: Number(row.sgst_total || 0),
    igstTotal: Number(row.igst_total || 0),
    roundOff: Number(row.round_off || 0),
    grandTotal: Number(row.grand_total || 0),
    lineItems: JSON.parse(String(row.line_items_json || '[]')),
    validationIssues: JSON.parse(String(row.validation_issues_json || '[]')),
    unclearFields: JSON.parse(String(row.unclear_fields_json || '[]')),
    aiNotes: String(row.ai_notes || ''),
    isDuplicate: Boolean(row.is_duplicate),
    duplicateOfBillId: row.duplicate_of_bill_id ? Number(row.duplicate_of_bill_id) : null,
    tallyVoucherNumber: row.tally_voucher_number ? String(row.tally_voucher_number) : null,
    tallyVoucherGuid: row.tally_voucher_guid ? String(row.tally_voucher_guid) : null,
    tallyError: row.tally_error ? String(row.tally_error) : null,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

function formatVoucherRow(row: Record<string, unknown>): VoucherRecord {
  return {
    id: Number(row.id),
    companyId: Number(row.company_id),
    billId: row.bill_id ? Number(row.bill_id) : null,
    voucherType: row.voucher_type as VoucherType,
    voucherNumber: String(row.voucher_number),
    voucherDate: String(row.voucher_date),
    partyLedgerName: String(row.party_ledger_name),
    partyGstin: String(row.party_gstin || ''),
    narration: String(row.narration || ''),
    taxableAmount: Number(row.taxable_amount || 0),
    cgstAmount: Number(row.cgst_amount || 0),
    sgstAmount: Number(row.sgst_amount || 0),
    igstAmount: Number(row.igst_amount || 0),
    totalAmount: Number(row.total_amount || 0),
    paymentStatus: (row.payment_status as VoucherRecord['paymentStatus']) || 'unpaid',
    dueDate: row.due_date ? String(row.due_date) : null,
    lineItems: JSON.parse(String(row.line_items_json || '[]')),
    tallyXml: String(row.tally_xml || ''),
    tallyConfirmed: Boolean(row.tally_confirmed),
    tallyGuid: row.tally_guid ? String(row.tally_guid) : null,
    tallyStatus: (row.tally_status as VoucherRecord['tallyStatus']) || 'queued_for_connector',
    tallyResponseMessage: row.tally_response_message ? String(row.tally_response_message) : null,
    createdAt: String(row.created_at),
  };
}

// ---------------- AUTH ROUTES ----------------

app.get('/api/auth/status', (req, res) => {
  const countRow = db.prepare(`SELECT COUNT(*) as cnt FROM users`).get() as { cnt: number };
  const needsSetup = countRow.cnt === 0;
  const header = req.headers.authorization;
  if (header && header.startsWith('Bearer ')) {
    const token = header.slice('Bearer '.length).trim();
    const row = db
      .prepare(
        `SELECT u.id, u.email, u.full_name, u.role, u.created_at, s.expires_at
         FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ?`
      )
      .get(token) as
      | {
          id: number;
          email: string;
          full_name: string;
          role: 'admin' | 'accountant';
          created_at: string;
          expires_at: string;
        }
      | undefined;
    if (row && new Date(row.expires_at).getTime() >= Date.now()) {
      const companies = db
        .prepare(`SELECT * FROM companies WHERE user_id = ? ORDER BY id ASC`)
        .all(row.id) as Array<Record<string, unknown>>;
      res.json({
        needsSetup,
        authenticated: true,
        user: {
          id: row.id,
          email: row.email,
          fullName: row.full_name,
          role: row.role,
          createdAt: row.created_at,
        },
        companies: companies.map(formatCompanyRow),
      });
      return;
    }
  }
  res.json({ needsSetup, authenticated: false });
});

app.post('/api/auth/register', (req, res) => {
  try {
    const {
      email,
      fullName,
      password,
      companyName = 'M/S. Apex Enterprises',
      companyGstin = '27AABCV8811K1ZN',
      companyState = 'Maharashtra',
      seedSampleData = true,
    } = req.body || {};

    if (!email || typeof email !== 'string' || !email.includes('@')) {
      res.status(400).json({ error: 'Valid email address is required.' });
      return;
    }
    if (!fullName || typeof fullName !== 'string' || fullName.trim().length < 2) {
      res.status(400).json({ error: 'Full name is required.' });
      return;
    }
    if (!password || typeof password !== 'string' || password.length < 6) {
      res.status(400).json({ error: 'Password must be at least 6 characters.' });
      return;
    }

    const cleanEmail = email.trim().toLowerCase();
    const existing = db.prepare(`SELECT id FROM users WHERE email = ?`).get(cleanEmail);
    if (existing) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }

    const totalUsers = (db.prepare(`SELECT COUNT(*) as cnt FROM users`).get() as { cnt: number }).cnt;
    const role = totalUsers === 0 ? 'admin' : 'accountant';
    const passwordHash = hashPassword(password);

    const insertUser = db.prepare(
      `INSERT INTO users (email, full_name, role, password_hash) VALUES (?, ?, ?, ?)`
    );
    const result = insertUser.run(cleanEmail, fullName.trim(), role, passwordHash);
    const userId = Number(result.lastInsertRowid);

    const stateCodeEntry = Object.entries(INDIAN_STATE_CODES).find(
      ([, name]) => name.toLowerCase() === String(companyState).toLowerCase()
    );
    const stateCode =
      companyGstin && /^\d{2}/.test(companyGstin)
        ? companyGstin.slice(0, 2)
        : stateCodeEntry?.[0] || '27';

    const companyId = createCompanyWithStarterData({
      userId,
      name: String(companyName).trim() || 'M/S. Apex Enterprises',
      gstin: String(companyGstin || '').trim(),
      state: String(companyState || 'Maharashtra'),
      stateCode,
      tallyCompanyName: String(companyName).trim() || 'M/S. Apex Enterprises',
      seedSampleData: Boolean(seedSampleData),
    });

    const token = createSession(userId);
    const user = db
      .prepare(`SELECT id, email, full_name, role, created_at FROM users WHERE id = ?`)
      .get(userId) as { id: number; email: string; full_name: string; role: 'admin' | 'accountant'; created_at: string };
    const companies = db
      .prepare(`SELECT * FROM companies WHERE user_id = ? ORDER BY id ASC`)
      .all(userId) as Array<Record<string, unknown>>;

    logAudit({
      companyId,
      userId,
      userEmail: cleanEmail,
      action: 'USER_REGISTERED',
      entityType: 'user',
      entityId: userId,
      details: { role, seededSampleData: Boolean(seedSampleData) },
    });

    res.status(201).json({
      token,
      user: {
        id: user.id,
        email: user.email,
        fullName: user.full_name,
        role: user.role,
        createdAt: user.created_at,
      },
      companies: companies.map(formatCompanyRow),
    });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

app.post('/api/auth/login', (req, res) => {
  try {
    const { email, password } = req.body || {};
    if (!email || !password) {
      res.status(400).json({ error: 'Email and password are required.' });
      return;
    }
    const cleanEmail = String(email).trim().toLowerCase();
    const userRow = db
      .prepare(`SELECT * FROM users WHERE email = ?`)
      .get(cleanEmail) as
      | {
          id: number;
          email: string;
          full_name: string;
          role: 'admin' | 'accountant';
          password_hash: string;
          created_at: string;
        }
      | undefined;

    if (!userRow || !verifyPassword(String(password), userRow.password_hash)) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    const token = createSession(userRow.id);
    const companies = db
      .prepare(`SELECT * FROM companies WHERE user_id = ? ORDER BY id ASC`)
      .all(userRow.id) as Array<Record<string, unknown>>;

    logAudit({
      userId: userRow.id,
      userEmail: userRow.email,
      action: 'USER_LOGIN',
      entityType: 'session',
      entityId: userRow.id,
    });

    res.json({
      token,
      user: {
        id: userRow.id,
        email: userRow.email,
        fullName: userRow.full_name,
        role: userRow.role,
        createdAt: userRow.created_at,
      },
      companies: companies.map(formatCompanyRow),
    });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

app.post('/api/auth/logout', requireAuth, (req: AuthedRequest, res) => {
  if (req.authToken) {
    db.prepare(`DELETE FROM sessions WHERE token = ?`).run(req.authToken);
  }
  res.json({ ok: true });
});

// ---------------- COMPANIES & MASTERS ----------------

app.get('/api/companies', requireAuth, (req: AuthedRequest, res) => {
  const rows = db
    .prepare(`SELECT * FROM companies WHERE user_id = ? ORDER BY id ASC`)
    .all(req.user!.id) as Array<Record<string, unknown>>;
  res.json({ companies: rows.map(formatCompanyRow) });
});

app.post('/api/companies', requireAuth, (req: AuthedRequest, res) => {
  try {
    const { name, gstin = '', state = 'Maharashtra', tallyCompanyName, seedSampleData = false } =
      req.body || {};
    if (!name || typeof name !== 'string' || name.trim().length < 2) {
      res.status(400).json({ error: 'Company name is required.' });
      return;
    }
    const cleanGstin = String(gstin).trim().toUpperCase();
    if (cleanGstin) {
      const check = validateGstin(cleanGstin);
      if (!check.valid) {
        res.status(400).json({ error: check.error });
        return;
      }
    }
    const stateCodeEntry = Object.entries(INDIAN_STATE_CODES).find(
      ([, s]) => s.toLowerCase() === String(state).toLowerCase()
    );
    const stateCode = cleanGstin ? cleanGstin.slice(0, 2) : stateCodeEntry?.[0] || '27';
    const companyId = createCompanyWithStarterData({
      userId: req.user!.id,
      name: name.trim(),
      gstin: cleanGstin,
      state: String(state),
      stateCode,
      tallyCompanyName: String(tallyCompanyName || name).trim(),
      seedSampleData: Boolean(seedSampleData),
    });
    const row = db.prepare(`SELECT * FROM companies WHERE id = ?`).get(companyId) as Record<
      string,
      unknown
    >;
    logAudit({
      companyId,
      userId: req.user!.id,
      userEmail: req.user!.email,
      action: 'COMPANY_CREATED',
      entityType: 'company',
      entityId: companyId,
      details: { name: name.trim(), gstin: cleanGstin },
    });
    res.status(201).json({ company: formatCompanyRow(row) });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

app.patch('/api/companies/:companyId', requireAuth, (req: AuthedRequest, res) => {
  const company = requireCompanyAccess(req.params.companyId, req.user!.id);
  if (!company) {
    res.status(404).json({ error: 'Company not found' });
    return;
  }
  const { name, gstin, state, tallyCompanyName, tallyPort } = req.body || {};
  const nextGstin = gstin !== undefined ? String(gstin).trim().toUpperCase() : String(company.gstin);
  if (nextGstin) {
    const check = validateGstin(nextGstin);
    if (!check.valid) {
      res.status(400).json({ error: check.error });
      return;
    }
  }
  const nextState = state !== undefined ? String(state) : String(company.state);
  const stateCodeEntry = Object.entries(INDIAN_STATE_CODES).find(
    ([, s]) => s.toLowerCase() === nextState.toLowerCase()
  );
  const nextStateCode = nextGstin ? nextGstin.slice(0, 2) : stateCodeEntry?.[0] || String(company.state_code);
  db.prepare(
    `UPDATE companies SET name = ?, gstin = ?, state = ?, state_code = ?, tally_company_name = ?, tally_port = ?
     WHERE id = ?`
  ).run(
    name !== undefined ? String(name).trim() : String(company.name),
    nextGstin,
    nextState,
    nextStateCode,
    tallyCompanyName !== undefined ? String(tallyCompanyName).trim() : String(company.tally_company_name),
    tallyPort !== undefined ? Number(tallyPort) || 9000 : Number(company.tally_port),
    company.id
  );
  const updated = db.prepare(`SELECT * FROM companies WHERE id = ?`).get(company.id) as Record<
    string,
    unknown
  >;
  logAudit({
    companyId: Number(company.id),
    userId: req.user!.id,
    userEmail: req.user!.email,
    action: 'COMPANY_UPDATED',
    entityType: 'company',
    entityId: Number(company.id),
  });
  res.json({ company: formatCompanyRow(updated) });
});

app.get('/api/companies/:companyId/masters', requireAuth, (req: AuthedRequest, res) => {
  const company = requireCompanyAccess(req.params.companyId, req.user!.id);
  if (!company) {
    res.status(404).json({ error: 'Company not found' });
    return;
  }
  const ledgers = db
    .prepare(`SELECT * FROM ledgers WHERE company_id = ? ORDER BY parent_group, name`)
    .all(company.id) as Array<Record<string, unknown>>;
  const stockItems = db
    .prepare(`SELECT * FROM stock_items WHERE company_id = ? ORDER BY name`)
    .all(company.id) as Array<Record<string, unknown>>;

  res.json({
    ledgers: ledgers.map((l) => ({
      id: Number(l.id),
      companyId: Number(l.company_id),
      name: String(l.name),
      parentGroup: String(l.parent_group),
      gstin: String(l.gstin || ''),
      state: String(l.state || ''),
      openingBalance: Number(l.opening_balance || 0),
      tallyGuid: l.tally_guid ? String(l.tally_guid) : null,
    })),
    stockItems: stockItems.map((s) => ({
      id: Number(s.id),
      companyId: Number(s.company_id),
      name: String(s.name),
      hsnCode: String(s.hsn_code || ''),
      unit: String(s.unit || 'Nos'),
      gstRate: Number(s.gst_rate || 18),
      defaultRate: Number(s.default_rate || 0),
      tallyGuid: s.tally_guid ? String(s.tally_guid) : null,
    })),
  });
});

app.post('/api/companies/:companyId/ledgers', requireAuth, (req: AuthedRequest, res) => {
  const company = requireCompanyAccess(req.params.companyId, req.user!.id);
  if (!company) {
    res.status(404).json({ error: 'Company not found' });
    return;
  }
  const { name, parentGroup = 'Sundry Creditors', gstin = '', state = '' } = req.body || {};
  if (!name || typeof name !== 'string' || !name.trim()) {
    res.status(400).json({ error: 'Ledger name is required.' });
    return;
  }
  const cleanGstin = String(gstin).trim().toUpperCase();
  db.prepare(
    `INSERT OR IGNORE INTO ledgers (company_id, name, parent_group, gstin, state) VALUES (?, ?, ?, ?, ?)`
  ).run(company.id, name.trim(), String(parentGroup), cleanGstin, String(state));

  const ledger = db
    .prepare(`SELECT * FROM ledgers WHERE company_id = ? AND name = ?`)
    .get(company.id, name.trim()) as Record<string, unknown>;

  logAudit({
    companyId: Number(company.id),
    userId: req.user!.id,
    userEmail: req.user!.email,
    action: 'LEDGER_CREATED',
    entityType: 'ledger',
    entityId: Number(ledger.id),
    details: { name: ledger.name, parentGroup },
  });

  res.status(201).json({
    ledger: {
      id: Number(ledger.id),
      companyId: Number(ledger.company_id),
      name: String(ledger.name),
      parentGroup: String(ledger.parent_group),
      gstin: String(ledger.gstin || ''),
      state: String(ledger.state || ''),
      openingBalance: Number(ledger.opening_balance || 0),
      tallyGuid: null,
    },
  });
});

app.post('/api/companies/:companyId/stock-items', requireAuth, (req: AuthedRequest, res) => {
  const company = requireCompanyAccess(req.params.companyId, req.user!.id);
  if (!company) {
    res.status(404).json({ error: 'Company not found' });
    return;
  }
  const { name, hsnCode = '', unit = 'Nos', gstRate = 18, defaultRate = 0 } = req.body || {};
  if (!name || typeof name !== 'string' || !name.trim()) {
    res.status(400).json({ error: 'Stock item name is required.' });
    return;
  }
  db.prepare(
    `INSERT OR IGNORE INTO stock_items (company_id, name, hsn_code, unit, gst_rate, default_rate) VALUES (?, ?, ?, ?, ?, ?)`
  ).run(company.id, name.trim(), String(hsnCode), String(unit), Number(gstRate), Number(defaultRate));
  const item = db
    .prepare(`SELECT * FROM stock_items WHERE company_id = ? AND name = ?`)
    .get(company.id, name.trim()) as Record<string, unknown>;
  res.status(201).json({
    stockItem: {
      id: Number(item.id),
      companyId: Number(item.company_id),
      name: String(item.name),
      hsnCode: String(item.hsn_code || ''),
      unit: String(item.unit || 'Nos'),
      gstRate: Number(item.gst_rate || 18),
      defaultRate: Number(item.default_rate || 0),
      tallyGuid: null,
    },
  });
});

// ---------------- DASHBOARD & AUDIT ----------------

app.get('/api/companies/:companyId/dashboard', requireAuth, (req: AuthedRequest, res) => {
  const company = requireCompanyAccess(req.params.companyId, req.user!.id);
  if (!company) {
    res.status(404).json({ error: 'Company not found' });
    return;
  }

  const vouchers = db
    .prepare(`SELECT * FROM vouchers WHERE company_id = ? ORDER BY voucher_date DESC, id DESC`)
    .all(company.id) as Array<Record<string, unknown>>;

  const bills = db
    .prepare(`SELECT * FROM bills WHERE company_id = ?`)
    .all(company.id) as Array<Record<string, unknown>>;

  let totalSales = 0;
  let totalPurchases = 0;
  let receivables = 0;
  let payables = 0;
  let outputGst = 0;
  let inputGst = 0;
  let confirmedVouchers = 0;
  let queuedVouchers = 0;

  const monthMap = new Map<string, { month: string; sales: number; purchases: number; gst: number }>();

  for (const v of vouchers) {
    const type = String(v.voucher_type);
    const total = Number(v.total_amount || 0);
    const gst = Number(v.cgst_amount || 0) + Number(v.sgst_amount || 0) + Number(v.igst_amount || 0);
    const ym = String(v.voucher_date || '').slice(0, 7) || '2026-12';
    const entry = monthMap.get(ym) ?? { month: ym, sales: 0, purchases: 0, gst: 0 };

    if (type === 'Sales') {
      totalSales += total;
      outputGst += gst;
      entry.sales += total;
      entry.gst += gst;
      if (v.payment_status !== 'paid') receivables += total;
    } else if (type === 'Purchase') {
      totalPurchases += total;
      inputGst += gst;
      entry.purchases += total;
      entry.gst += gst;
      if (v.payment_status !== 'paid') payables += total;
    } else if (type === 'Credit Note') {
      totalSales -= total;
      outputGst -= gst;
    } else if (type === 'Debit Note') {
      totalPurchases -= total;
      inputGst -= gst;
    }
    monthMap.set(ym, entry);

    if (v.tally_confirmed) confirmedVouchers += 1;
    else queuedVouchers += 1;
  }

  let errorsDetected = 0;
  for (const b of bills) {
    const issues = JSON.parse(String(b.validation_issues_json || '[]')) as Array<{ severity: string }>;
    if (b.is_duplicate || issues.some((i) => i.severity === 'error')) {
      errorsDetected += 1;
    }
  }

  const bankDiscrepancies = (
    db
      .prepare(
        `SELECT COUNT(*) as cnt FROM bank_transactions WHERE company_id = ? AND match_status != 'matched'`
      )
      .get(company.id) as { cnt: number }
  ).cnt;

  const monthlySeries = Array.from(monthMap.values()).sort((a, b) => a.month.localeCompare(b.month));

  res.json({
    totalSales,
    totalPurchases,
    receivables,
    payables,
    outputGst,
    inputGst,
    netGst: outputGst - inputGst,
    billsProcessed: bills.length,
    confirmedVouchers,
    queuedVouchers,
    errorsDetected: errorsDetected + bankDiscrepancies,
    timeSavedMinutes: bills.length * 8 + vouchers.length * 4,
    monthlySeries,
    recentVouchers: vouchers.slice(0, 8).map(formatVoucherRow),
  });
});

app.get('/api/companies/:companyId/audit-logs', requireAuth, (req: AuthedRequest, res) => {
  const company = requireCompanyAccess(req.params.companyId, req.user!.id);
  if (!company) {
    res.status(404).json({ error: 'Company not found' });
    return;
  }
  const rows = db
    .prepare(`SELECT * FROM audit_logs WHERE company_id = ? ORDER BY id DESC LIMIT 100`)
    .all(company.id) as Array<Record<string, unknown>>;
  res.json({
    logs: rows.map((r) => ({
      id: Number(r.id),
      companyId: r.company_id ? Number(r.company_id) : null,
      userEmail: String(r.user_email),
      action: String(r.action),
      entityType: String(r.entity_type),
      entityId: String(r.entity_id),
      details: String(r.details_json),
      createdAt: String(r.created_at),
    })),
  });
});

// ---------------- AI BILL SCANNER & APPROVAL ----------------

app.get('/api/companies/:companyId/bills', requireAuth, (req: AuthedRequest, res) => {
  const company = requireCompanyAccess(req.params.companyId, req.user!.id);
  if (!company) {
    res.status(404).json({ error: 'Company not found' });
    return;
  }
  const rows = db
    .prepare(`SELECT * FROM bills WHERE company_id = ? ORDER BY id DESC`)
    .all(company.id) as Array<Record<string, unknown>>;
  res.json({ bills: rows.map(formatBillRow) });
});

app.get('/api/companies/:companyId/bills/:billId/file', requireAuth, (req: AuthedRequest, res) => {
  const company = requireCompanyAccess(req.params.companyId, req.user!.id);
  if (!company) {
    res.status(404).json({ error: 'Company not found' });
    return;
  }
  const bill = db
    .prepare(`SELECT file_path, file_mime, file_name FROM bills WHERE id = ? AND company_id = ?`)
    .get(Number(req.params.billId), company.id) as
    | { file_path: string; file_mime: string; file_name: string }
    | undefined;
  if (!bill) {
    res.status(404).json({ error: 'Bill not found' });
    return;
  }
  const resolved = path.resolve(bill.file_path);
  const assetsDir = path.resolve(process.cwd(), 'src', 'assets', 'images');
  if (!resolved.startsWith(UPLOADS_PATH + path.sep) && !resolved.startsWith(assetsDir + path.sep)) {
    res.status(403).json({ error: 'Access denied' });
    return;
  }
  if (!fs.existsSync(resolved)) {
    res.status(404).json({ error: 'Stored bill file missing' });
    return;
  }
  res.contentType(bill.file_mime || 'application/octet-stream');
  res.sendFile(resolved);
});

app.post(
  '/api/companies/:companyId/bills/scan',
  requireAuth,
  upload.single('file'),
  async (req: AuthedRequest, res) => {
    const company = requireCompanyAccess(req.params.companyId, req.user!.id);
    if (!company) {
      res.status(404).json({ error: 'Company not found' });
      return;
    }

    try {
      const useSampleBill = req.body?.useSampleBill === 'true' || req.body?.useSampleBill === true;
      let filePath = '';
      let fileName = '';
      let fileMime = '';

      if (useSampleBill) {
        const samplePath = path.resolve(
          process.cwd(),
          'src',
          'assets',
          'images',
          'sample_gst_bill_1796218600778.jpg'
        );
        if (!fs.existsSync(samplePath)) {
          res.status(404).json({ error: 'Sample bill asset not found on server.' });
          return;
        }
        const destName = `sample-${Date.now()}.jpg`;
        const destPath = path.join(UPLOADS_PATH, destName);
        fs.copyFileSync(samplePath, destPath);
        filePath = destPath;
        fileName = 'sample_gst_tax_invoice.jpg';
        fileMime = 'image/jpeg';
      } else if (req.file) {
        filePath = req.file.path;
        fileName = req.file.originalname;
        fileMime = req.file.mimetype || 'image/jpeg';
      } else {
        res.status(400).json({ error: 'Please upload a bill image or PDF.' });
        return;
      }

      const supportedMimes = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'application/pdf'];
      if (!supportedMimes.includes(fileMime)) {
        res.status(400).json({
          error: `Unsupported file format "${fileMime}". Upload JPG, PNG, WEBP, or PDF.`,
        });
        return;
      }

      const base64Data = fs.readFileSync(filePath).toString('base64');

      // Persist raw upload immediately so connection/AI failures never lose the uploaded bill
      const initInsert = db.prepare(
        `INSERT INTO bills (company_id, file_name, file_mime, file_path, status, created_by)
         VALUES (?, ?, ?, ?, 'pending_review', ?)`
      );
      const initRes = initInsert.run(company.id, fileName, fileMime, filePath, req.user!.id);
      const billId = Number(initRes.lastInsertRowid);

      const extracted = await extractBillWithGemini({
        base64Data,
        mimeType: fileMime,
        companyName: String(company.name),
        companyGstin: String(company.gstin || ''),
      });

      const match = matchLedgerAndItems({
        companyId: Number(company.id),
        docType: extracted.docType,
        partyName: extracted.partyName,
        partyGstin: extracted.partyGstin,
        lineItems: extracted.lineItems,
      });

      const validation = validateBillData({
        companyId: Number(company.id),
        companyStateCode: String(company.state_code || '27'),
        excludeBillId: billId,
        docType: extracted.docType,
        partyName: extracted.partyName,
        partyGstin: extracted.partyGstin,
        invoiceNumber: extracted.invoiceNumber,
        invoiceDate: extracted.invoiceDate,
        subtotal: extracted.subtotal,
        discountTotal: extracted.discountTotal,
        cgstTotal: extracted.cgstTotal,
        sgstTotal: extracted.sgstTotal,
        igstTotal: extracted.igstTotal,
        roundOff: extracted.roundOff,
        grandTotal: extracted.grandTotal,
        lineItems: match.enrichedItems,
        unclearFields: extracted.unclearFields,
      });

      const nextStatus = validation.isDuplicate ? 'duplicate_flagged' : 'pending_review';

      db.prepare(
        `UPDATE bills SET
          status = ?, doc_type = ?, party_name = ?, party_gstin = ?,
          matched_ledger_id = ?, suggested_ledger_name = ?,
          invoice_number = ?, invoice_date = ?, due_date = ?, place_of_supply = ?,
          subtotal = ?, discount_total = ?, cgst_total = ?, sgst_total = ?, igst_total = ?,
          round_off = ?, grand_total = ?, line_items_json = ?, validation_issues_json = ?,
          unclear_fields_json = ?, ai_notes = ?, is_duplicate = ?, duplicate_of_bill_id = ?,
          updated_at = datetime('now')
         WHERE id = ?`
      ).run(
        nextStatus,
        extracted.docType,
        extracted.partyName,
        extracted.partyGstin,
        match.matchedLedgerId,
        match.suggestedLedgerName,
        extracted.invoiceNumber,
        extracted.invoiceDate,
        extracted.dueDate,
        extracted.placeOfSupply,
        extracted.subtotal,
        extracted.discountTotal,
        extracted.cgstTotal,
        extracted.sgstTotal,
        extracted.igstTotal,
        extracted.roundOff,
        extracted.grandTotal,
        JSON.stringify(match.enrichedItems),
        JSON.stringify(validation.issues),
        JSON.stringify(extracted.unclearFields),
        extracted.aiNotes,
        validation.isDuplicate ? 1 : 0,
        validation.duplicateOfBillId,
        billId
      );

      const saved = db.prepare(`SELECT * FROM bills WHERE id = ?`).get(billId) as Record<
        string,
        unknown
      >;

      logAudit({
        companyId: Number(company.id),
        userId: req.user!.id,
        userEmail: req.user!.email,
        action: 'BILL_SCANNED',
        entityType: 'bill',
        entityId: billId,
        details: {
          fileName,
          invoiceNumber: extracted.invoiceNumber,
          grandTotal: extracted.grandTotal,
          issuesCount: validation.issues.length,
        },
      });

      res.status(201).json({ bill: formatBillRow(saved) });
    } catch (err) {
      const msg = (err as Error).message || 'Bill extraction failed';
      res.status(502).json({ error: msg });
    }
  }
);

app.put('/api/companies/:companyId/bills/:billId', requireAuth, (req: AuthedRequest, res) => {
  const company = requireCompanyAccess(req.params.companyId, req.user!.id);
  if (!company) {
    res.status(404).json({ error: 'Company not found' });
    return;
  }
  const billId = Number(req.params.billId);
  const existing = db
    .prepare(`SELECT * FROM bills WHERE id = ? AND company_id = ?`)
    .get(billId, company.id) as Record<string, unknown> | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Bill not found' });
    return;
  }

  const b = req.body || {};
  const docType = b.docType || existing.doc_type;
  const partyName = String(b.partyName ?? existing.party_name);
  const partyGstin = String(b.partyGstin ?? existing.party_gstin).toUpperCase();
  const invoiceNumber = String(b.invoiceNumber ?? existing.invoice_number);
  const invoiceDate = String(b.invoiceDate ?? existing.invoice_date);
  const dueDate = String(b.dueDate ?? existing.due_date);
  const placeOfSupply = String(b.placeOfSupply ?? existing.place_of_supply);
  const subtotal = Number(b.subtotal ?? existing.subtotal);
  const discountTotal = Number(b.discountTotal ?? existing.discount_total);
  const cgstTotal = Number(b.cgstTotal ?? existing.cgst_total);
  const sgstTotal = Number(b.sgstTotal ?? existing.sgst_total);
  const igstTotal = Number(b.igstTotal ?? existing.igst_total);
  const roundOff = Number(b.roundOff ?? existing.round_off);
  const grandTotal = Number(b.grandTotal ?? existing.grand_total);
  const lineItems: BillLineItem[] = Array.isArray(b.lineItems)
    ? b.lineItems
    : JSON.parse(String(existing.line_items_json || '[]'));

  const match = matchLedgerAndItems({
    companyId: Number(company.id),
    docType,
    partyName,
    partyGstin,
    lineItems,
  });

  const matchedLedgerId =
    b.matchedLedgerId !== undefined ? (b.matchedLedgerId ? Number(b.matchedLedgerId) : null) : match.matchedLedgerId;

  const unclearFields: string[] = JSON.parse(String(existing.unclear_fields_json || '[]'));
  const validation = validateBillData({
    companyId: Number(company.id),
    companyStateCode: String(company.state_code || '27'),
    excludeBillId: billId,
    docType,
    partyName,
    partyGstin,
    invoiceNumber,
    invoiceDate,
    subtotal,
    discountTotal,
    cgstTotal,
    sgstTotal,
    igstTotal,
    roundOff,
    grandTotal,
    lineItems: match.enrichedItems,
    unclearFields: b.clearUnclearFlags ? [] : unclearFields,
  });

  const status =
    existing.status === 'posted_to_tally'
      ? 'posted_to_tally'
      : validation.isDuplicate
        ? 'duplicate_flagged'
        : 'pending_review';

  db.prepare(
    `UPDATE bills SET
      status = ?, doc_type = ?, party_name = ?, party_gstin = ?,
      matched_ledger_id = ?, suggested_ledger_name = ?,
      invoice_number = ?, invoice_date = ?, due_date = ?, place_of_supply = ?,
      subtotal = ?, discount_total = ?, cgst_total = ?, sgst_total = ?, igst_total = ?,
      round_off = ?, grand_total = ?, line_items_json = ?, validation_issues_json = ?,
      unclear_fields_json = ?, is_duplicate = ?, duplicate_of_bill_id = ?,
      updated_at = datetime('now')
     WHERE id = ?`
  ).run(
    status,
    docType,
    partyName,
    partyGstin,
    matchedLedgerId,
    match.suggestedLedgerName,
    invoiceNumber,
    invoiceDate,
    dueDate,
    placeOfSupply,
    subtotal,
    discountTotal,
    cgstTotal,
    sgstTotal,
    igstTotal,
    roundOff,
    grandTotal,
    JSON.stringify(match.enrichedItems),
    JSON.stringify(validation.issues),
    JSON.stringify(b.clearUnclearFlags ? [] : unclearFields),
    validation.isDuplicate ? 1 : 0,
    validation.duplicateOfBillId,
    billId
  );

  const updated = db.prepare(`SELECT * FROM bills WHERE id = ?`).get(billId) as Record<
    string,
    unknown
  >;
  logAudit({
    companyId: Number(company.id),
    userId: req.user!.id,
    userEmail: req.user!.email,
    action: 'BILL_EDITED',
    entityType: 'bill',
    entityId: billId,
  });

  res.json({ bill: formatBillRow(updated) });
});

app.post('/api/companies/:companyId/bills/:billId/approve', requireAuth, (req: AuthedRequest, res) => {
  const company = requireCompanyAccess(req.params.companyId, req.user!.id);
  if (!company) {
    res.status(404).json({ error: 'Company not found' });
    return;
  }
  const billId = Number(req.params.billId);
  const billRow = db
    .prepare(`SELECT * FROM bills WHERE id = ? AND company_id = ?`)
    .get(billId, company.id) as Record<string, unknown> | undefined;
  if (!billRow) {
    res.status(404).json({ error: 'Bill not found' });
    return;
  }
  if (billRow.status === 'posted_to_tally') {
    res.status(409).json({ error: 'This bill has already been posted and confirmed in TallyPrime.' });
    return;
  }

  const { overrideDuplicates = false, createLedgerIfMissing = true } = req.body || {};
  if (billRow.is_duplicate && !overrideDuplicates) {
    res.status(409).json({
      error: 'Duplicate invoice detected. Review or confirm duplicate override before posting.',
    });
    return;
  }

  const docType = String(billRow.doc_type);
  const voucherType: VoucherType =
    docType === 'sales'
      ? 'Sales'
      : docType === 'debit_note'
        ? 'Debit Note'
        : docType === 'credit_note'
          ? 'Credit Note'
          : 'Purchase';

  let partyLedgerName = String(billRow.party_name || '').trim();
  if (!partyLedgerName) {
    res.status(400).json({ error: 'Party / Ledger name is required before approval.' });
    return;
  }

  // Use matched ledger name if linked
  if (billRow.matched_ledger_id) {
    const matched = db
      .prepare(`SELECT name FROM ledgers WHERE id = ? AND company_id = ?`)
      .get(Number(billRow.matched_ledger_id), company.id) as { name: string } | undefined;
    if (matched) partyLedgerName = matched.name;
  } else if (createLedgerIfMissing) {
    const parentGroup =
      voucherType === 'Sales' || voucherType === 'Credit Note'
        ? 'Sundry Debtors'
        : 'Sundry Creditors';
    db.prepare(
      `INSERT OR IGNORE INTO ledgers (company_id, name, parent_group, gstin, state) VALUES (?, ?, ?, ?, ?)`
    ).run(
      company.id,
      partyLedgerName,
      parentGroup,
      String(billRow.party_gstin || ''),
      String(billRow.place_of_supply || '')
    );
  }

  const lineItems: BillLineItem[] = JSON.parse(String(billRow.line_items_json || '[]'));
  const voucherNumber = String(billRow.invoice_number || `TM-${Date.now()}`);
  const voucherDate = String(billRow.invoice_date || new Date().toISOString().slice(0, 10));

  const tallyXml = generateTallyVoucherXml({
    tallyCompanyName: String(company.tally_company_name || company.name),
    voucherType,
    voucherNumber,
    voucherDate,
    partyLedgerName,
    narration: `${voucherType} voucher against Invoice #${voucherNumber} (${partyLedgerName})`,
    taxableAmount: Number(billRow.subtotal || 0),
    cgstAmount: Number(billRow.cgst_total || 0),
    sgstAmount: Number(billRow.sgst_total || 0),
    igstAmount: Number(billRow.igst_total || 0),
    totalAmount: Number(billRow.grand_total || 0),
    roundOff: Number(billRow.round_off || 0),
    lineItems,
  });

  // Always check if an existing voucher for this bill exists
  const existingVoucher = db
    .prepare(`SELECT id FROM vouchers WHERE bill_id = ? AND company_id = ?`)
    .get(billId, company.id) as { id: number } | undefined;

  let voucherId: number;
  if (existingVoucher) {
    voucherId = existingVoucher.id;
    db.prepare(
      `UPDATE vouchers SET
        voucher_type = ?, voucher_number = ?, voucher_date = ?, party_ledger_name = ?,
        party_gstin = ?, taxable_amount = ?, cgst_amount = ?, sgst_amount = ?, igst_amount = ?,
        total_amount = ?, due_date = ?, line_items_json = ?, tally_xml = ?,
        tally_confirmed = 0, tally_status = 'queued_for_connector',
        tally_response_message = 'Queued for TallyPrime Desktop Connector verification'
       WHERE id = ?`
    ).run(
      voucherType,
      voucherNumber,
      voucherDate,
      partyLedgerName,
      String(billRow.party_gstin || ''),
      Number(billRow.subtotal || 0),
      Number(billRow.cgst_total || 0),
      Number(billRow.sgst_total || 0),
      Number(billRow.igst_total || 0),
      Number(billRow.grand_total || 0),
      billRow.due_date ? String(billRow.due_date) : null,
      JSON.stringify(lineItems),
      tallyXml,
      voucherId
    );
  } else {
    const vRes = db
      .prepare(
        `INSERT INTO vouchers (
          company_id, bill_id, voucher_type, voucher_number, voucher_date, party_ledger_name,
          party_gstin, narration, taxable_amount, cgst_amount, sgst_amount, igst_amount,
          total_amount, payment_status, due_date, line_items_json, tally_xml,
          tally_confirmed, tally_status, tally_response_message
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'unpaid', ?, ?, ?, 0, 'queued_for_connector', ?)`
      )
      .run(
        company.id,
        billId,
        voucherType,
        voucherNumber,
        voucherDate,
        partyLedgerName,
        String(billRow.party_gstin || ''),
        `${voucherType} voucher against Invoice #${voucherNumber}`,
        Number(billRow.subtotal || 0),
        Number(billRow.cgst_total || 0),
        Number(billRow.sgst_total || 0),
        Number(billRow.igst_total || 0),
        Number(billRow.grand_total || 0),
        billRow.due_date ? String(billRow.due_date) : null,
        JSON.stringify(lineItems),
        tallyXml,
        'Queued for TallyPrime Desktop Connector confirmation'
      );
    voucherId = Number(vRes.lastInsertRowid);
  }

  // Enqueue job for the local desktop connector
  db.prepare(
    `INSERT INTO connector_jobs (company_id, voucher_id, job_type, payload_json, status)
     VALUES (?, ?, 'POST_VOUCHER', ?, 'pending')`
  ).run(company.id, voucherId, JSON.stringify({ voucherId, billId, tallyXml }));

  db.prepare(`UPDATE bills SET status = 'approved', updated_at = datetime('now') WHERE id = ?`).run(
    billId
  );

  const updatedBill = db.prepare(`SELECT * FROM bills WHERE id = ?`).get(billId) as Record<
    string,
    unknown
  >;
  const savedVoucher = db.prepare(`SELECT * FROM vouchers WHERE id = ?`).get(voucherId) as Record<
    string,
    unknown
  >;

  logAudit({
    companyId: Number(company.id),
    userId: req.user!.id,
    userEmail: req.user!.email,
    action: 'BILL_APPROVED_QUEUED',
    entityType: 'voucher',
    entityId: voucherId,
    details: { billId, voucherType, voucherNumber },
  });

  res.json({
    bill: formatBillRow(updatedBill),
    voucher: formatVoucherRow(savedVoucher),
    message:
      'Voucher approved and queued for TallyPrime. Run the Local Desktop Connector to post and confirm in TallyPrime, or download the Tally XML.',
  });
});

// ---------------- VOUCHERS ----------------

app.get('/api/companies/:companyId/vouchers', requireAuth, (req: AuthedRequest, res) => {
  const company = requireCompanyAccess(req.params.companyId, req.user!.id);
  if (!company) {
    res.status(404).json({ error: 'Company not found' });
    return;
  }
  const rows = db
    .prepare(`SELECT * FROM vouchers WHERE company_id = ? ORDER BY voucher_date DESC, id DESC`)
    .all(company.id) as Array<Record<string, unknown>>;
  res.json({ vouchers: rows.map(formatVoucherRow) });
});

app.post('/api/companies/:companyId/vouchers', requireAuth, (req: AuthedRequest, res) => {
  const company = requireCompanyAccess(req.params.companyId, req.user!.id);
  if (!company) {
    res.status(404).json({ error: 'Company not found' });
    return;
  }
  const {
    voucherType = 'Purchase',
    voucherNumber,
    voucherDate,
    partyLedgerName,
    partyGstin = '',
    narration = '',
    taxableAmount = 0,
    cgstAmount = 0,
    sgstAmount = 0,
    igstAmount = 0,
    dueDate = null,
  } = req.body || {};

  if (!voucherNumber || !voucherDate || !partyLedgerName) {
    res.status(400).json({ error: 'Voucher number, date, and party ledger are required.' });
    return;
  }

  const duplicate = db
    .prepare(
      `SELECT id FROM vouchers WHERE company_id = ? AND LOWER(TRIM(voucher_number)) = LOWER(TRIM(?))`
    )
    .get(company.id, String(voucherNumber));
  if (duplicate) {
    res.status(409).json({ error: `Duplicate voucher number "${voucherNumber}" already exists.` });
    return;
  }

  const totalAmount = Number(
    (Number(taxableAmount) + Number(cgstAmount) + Number(sgstAmount) + Number(igstAmount)).toFixed(2)
  );
  const tallyXml = generateTallyVoucherXml({
    tallyCompanyName: String(company.tally_company_name || company.name),
    voucherType,
    voucherNumber: String(voucherNumber),
    voucherDate: String(voucherDate),
    partyLedgerName: String(partyLedgerName),
    narration: String(narration),
    taxableAmount: Number(taxableAmount),
    cgstAmount: Number(cgstAmount),
    sgstAmount: Number(sgstAmount),
    igstAmount: Number(igstAmount),
    totalAmount,
  });

  const vRes = db
    .prepare(
      `INSERT INTO vouchers (
        company_id, voucher_type, voucher_number, voucher_date, party_ledger_name,
        party_gstin, narration, taxable_amount, cgst_amount, sgst_amount, igst_amount,
        total_amount, payment_status, due_date, tally_xml, tally_confirmed, tally_status,
        tally_response_message
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 'queued_for_connector', ?)`
    )
    .run(
      company.id,
      voucherType,
      String(voucherNumber),
      String(voucherDate),
      String(partyLedgerName),
      String(partyGstin).toUpperCase(),
      String(narration),
      Number(taxableAmount),
      Number(cgstAmount),
      Number(sgstAmount),
      Number(igstAmount),
      totalAmount,
      voucherType === 'Receipt' || voucherType === 'Payment' ? 'paid' : 'unpaid',
      dueDate ? String(dueDate) : null,
      tallyXml,
      'Queued for TallyPrime Desktop Connector confirmation'
    );
  const voucherId = Number(vRes.lastInsertRowid);

  db.prepare(
    `INSERT INTO connector_jobs (company_id, voucher_id, job_type, payload_json, status)
     VALUES (?, ?, 'POST_VOUCHER', ?, 'pending')`
  ).run(company.id, voucherId, JSON.stringify({ voucherId, tallyXml }));

  const saved = db.prepare(`SELECT * FROM vouchers WHERE id = ?`).get(voucherId) as Record<
    string,
    unknown
  >;
  logAudit({
    companyId: Number(company.id),
    userId: req.user!.id,
    userEmail: req.user!.email,
    action: 'MANUAL_VOUCHER_CREATED',
    entityType: 'voucher',
    entityId: voucherId,
    details: { voucherType, voucherNumber, totalAmount },
  });

  res.status(201).json({ voucher: formatVoucherRow(saved) });
});

app.post(
  '/api/companies/:companyId/vouchers/:voucherId/confirm-manual',
  requireAuth,
  (req: AuthedRequest, res) => {
    const company = requireCompanyAccess(req.params.companyId, req.user!.id);
    if (!company) {
      res.status(404).json({ error: 'Company not found' });
      return;
    }
    const voucherId = Number(req.params.voucherId);
    const { tallyVoucherNumber, tallyGuid = '' } = req.body || {};
    if (!tallyVoucherNumber || !String(tallyVoucherNumber).trim()) {
      res.status(400).json({ error: 'Enter the TallyPrime Voucher Number to confirm.' });
      return;
    }

    const vRow = db
      .prepare(`SELECT * FROM vouchers WHERE id = ? AND company_id = ?`)
      .get(voucherId, company.id) as Record<string, unknown> | undefined;
    if (!vRow) {
      res.status(404).json({ error: 'Voucher not found' });
      return;
    }

    db.prepare(
      `UPDATE vouchers SET
        voucher_number = ?, tally_confirmed = 1, tally_guid = ?, tally_status = 'confirmed',
        tally_response_message = ?
       WHERE id = ?`
    ).run(
      String(tallyVoucherNumber).trim(),
      String(tallyGuid || 'manual-import').trim(),
      `Manually verified after XML import by ${req.user!.email}`,
      voucherId
    );

    if (vRow.bill_id) {
      db.prepare(
        `UPDATE bills SET status = 'posted_to_tally', tally_voucher_number = ?, tally_voucher_guid = ?, updated_at = datetime('now')
         WHERE id = ?`
      ).run(
        String(tallyVoucherNumber).trim(),
        String(tallyGuid || 'manual-import').trim(),
        Number(vRow.bill_id)
      );
    }

    const updated = db.prepare(`SELECT * FROM vouchers WHERE id = ?`).get(voucherId) as Record<
      string,
      unknown
    >;
    logAudit({
      companyId: Number(company.id),
      userId: req.user!.id,
      userEmail: req.user!.email,
      action: 'VOUCHER_MANUALLY_CONFIRMED',
      entityType: 'voucher',
      entityId: voucherId,
      details: { tallyVoucherNumber },
    });

    res.json({ voucher: formatVoucherRow(updated) });
  }
);

app.patch(
  '/api/companies/:companyId/vouchers/:voucherId/payment-status',
  requireAuth,
  (req: AuthedRequest, res) => {
    const company = requireCompanyAccess(req.params.companyId, req.user!.id);
    if (!company) {
      res.status(404).json({ error: 'Company not found' });
      return;
    }
    const voucherId = Number(req.params.voucherId);
    const { paymentStatus } = req.body || {};
    if (!['unpaid', 'partial', 'paid'].includes(paymentStatus)) {
      res.status(400).json({ error: 'Invalid payment status' });
      return;
    }
    db.prepare(`UPDATE vouchers SET payment_status = ? WHERE id = ? AND company_id = ?`).run(
      paymentStatus,
      voucherId,
      company.id
    );
    if (paymentStatus === 'paid') {
      db.prepare(`UPDATE payment_reminders SET status = 'paid' WHERE voucher_id = ? AND company_id = ?`).run(
        voucherId,
        company.id
      );
    }
    const updated = db.prepare(`SELECT * FROM vouchers WHERE id = ?`).get(voucherId) as Record<
      string,
      unknown
    >;
    res.json({ voucher: formatVoucherRow(updated) });
  }
);

// ---------------- GST COMPLIANCE & ITC ----------------

app.post('/api/gst/validate-gstin', requireAuth, (req, res) => {
  const { gstin } = req.body || {};
  res.json(validateGstin(String(gstin || '')));
});

app.get('/api/companies/:companyId/gst/summary', requireAuth, (req: AuthedRequest, res) => {
  const company = requireCompanyAccess(req.params.companyId, req.user!.id);
  if (!company) {
    res.status(404).json({ error: 'Company not found' });
    return;
  }

  const vouchers = db
    .prepare(`SELECT * FROM vouchers WHERE company_id = ? ORDER BY voucher_date DESC`)
    .all(company.id) as Array<Record<string, unknown>>;

  const salesRows = vouchers.filter((v) => v.voucher_type === 'Sales');
  const purchaseRows = vouchers.filter((v) => v.voucher_type === 'Purchase');

  const hsnMap = new Map<
    string,
    { hsnCode: string; description: string; taxable: number; cgst: number; sgst: number; igst: number; qty: number }
  >();
  const itcAlerts: Array<{ voucherNumber: string; party: string; issue: string; amount: number }> = [];

  for (const p of purchaseRows) {
    const gstin = String(p.party_gstin || '');
    const gCheck = validateGstin(gstin);
    const taxTotal = Number(p.cgst_amount || 0) + Number(p.sgst_amount || 0) + Number(p.igst_amount || 0);
    if (!gCheck.valid && taxTotal > 0) {
      itcAlerts.push({
        voucherNumber: String(p.voucher_number),
        party: String(p.party_ledger_name),
        issue: gCheck.error || 'Missing supplier GSTIN — ITC claim at risk under Section 16(2)',
        amount: taxTotal,
      });
    }
    if (gCheck.valid && gCheck.stateCode === company.state_code && Number(p.igst_amount || 0) > 0) {
      itcAlerts.push({
        voucherNumber: String(p.voucher_number),
        party: String(p.party_ledger_name),
        issue: 'Intra-state purchase booked with IGST instead of CGST + SGST',
        amount: Number(p.igst_amount || 0),
      });
    }
  }

  for (const v of vouchers) {
    const items = JSON.parse(String(v.line_items_json || '[]')) as BillLineItem[];
    for (const item of items) {
      const key = item.hsnCode || 'UNCLASSIFIED';
      const prev = hsnMap.get(key) ?? {
        hsnCode: key,
        description: item.itemName,
        taxable: 0,
        cgst: 0,
        sgst: 0,
        igst: 0,
        qty: 0,
      };
      prev.taxable += Number(item.taxableAmount || 0);
      prev.cgst += Number(item.cgstAmount || 0);
      prev.sgst += Number(item.sgstAmount || 0);
      prev.igst += Number(item.igstAmount || 0);
      prev.qty += Number(item.quantity || 0);
      hsnMap.set(key, prev);
    }
  }

  type TaxSummary = { taxable: number; cgst: number; sgst: number; igst: number; total: number };
  const sumTax = (rows: Array<Record<string, unknown>>): TaxSummary =>
    rows.reduce<TaxSummary>(
      (acc, r) => ({
        taxable: acc.taxable + Number(r.taxable_amount || 0),
        cgst: acc.cgst + Number(r.cgst_amount || 0),
        sgst: acc.sgst + Number(r.sgst_amount || 0),
        igst: acc.igst + Number(r.igst_amount || 0),
        total: acc.total + Number(r.total_amount || 0),
      }),
      { taxable: 0, cgst: 0, sgst: 0, igst: 0, total: 0 }
    );

  res.json({
    gstr1: sumTax(salesRows),
    gstr2b: sumTax(purchaseRows),
    salesVouchers: salesRows.map(formatVoucherRow),
    purchaseVouchers: purchaseRows.map(formatVoucherRow),
    hsnSummary: Array.from(hsnMap.values()),
    itcAlerts,
  });
});

// ---------------- BANK RECONCILIATION ----------------

app.get('/api/companies/:companyId/bank/statements', requireAuth, (req: AuthedRequest, res) => {
  const company = requireCompanyAccess(req.params.companyId, req.user!.id);
  if (!company) {
    res.status(404).json({ error: 'Company not found' });
    return;
  }
  const statements = db
    .prepare(`SELECT * FROM bank_statements WHERE company_id = ? ORDER BY id DESC`)
    .all(company.id) as Array<Record<string, unknown>>;

  const transactions = db
    .prepare(`SELECT * FROM bank_transactions WHERE company_id = ? ORDER BY tx_date DESC, id DESC`)
    .all(company.id) as Array<Record<string, unknown>>;

  res.json({
    statements: statements.map((s) => ({
      id: Number(s.id),
      companyId: Number(s.company_id),
      bankLedgerName: String(s.bank_ledger_name),
      fileName: String(s.file_name),
      fileFormat: String(s.file_format),
      uploadedAt: String(s.uploaded_at),
      totalRows: Number(s.total_rows),
      matchedCount: Number(s.matched_count),
      unmatchedCount: Number(s.unmatched_count),
    })),
    transactions: transactions.map((t) => ({
      id: Number(t.id),
      statementId: Number(t.statement_id),
      companyId: Number(t.company_id),
      txDate: String(t.tx_date),
      description: String(t.description),
      referenceNo: String(t.reference_no || ''),
      debit: Number(t.debit || 0),
      credit: Number(t.credit || 0),
      balance: Number(t.balance || 0),
      matchStatus: t.match_status,
      matchedVoucherId: t.matched_voucher_id ? Number(t.matched_voucher_id) : null,
      aiSuggestedLedger: t.ai_suggested_ledger ? String(t.ai_suggested_ledger) : null,
      notes: t.notes ? String(t.notes) : null,
    })),
  });
});

app.post(
  '/api/companies/:companyId/bank/upload',
  requireAuth,
  upload.single('file'),
  async (req: AuthedRequest, res) => {
    const company = requireCompanyAccess(req.params.companyId, req.user!.id);
    if (!company) {
      res.status(404).json({ error: 'Company not found' });
      return;
    }

    try {
      const bankLedgerName = String(req.body?.bankLedgerName || 'HDFC Bank Current A/c');
      const useSampleCsv = req.body?.useSampleCsv === 'true' || req.body?.useSampleCsv === true;

      let rows: Array<{
        txDate: string;
        description: string;
        referenceNo: string;
        debit: number;
        credit: number;
        balance: number;
        suggestedLedger: string;
      }> = [];
      let fileName = '';
      let fileFormat = 'CSV';

      if (useSampleCsv) {
        fileName = 'hdfc_nov_2026_statement.csv';
        fileFormat = 'CSV';
        rows = [
          {
            txDate: '2026-11-28',
            description: 'NEFT CR-MEHTA HARDWARE MART-NEFT882190',
            referenceNo: 'NEFT882190',
            debit: 0,
            credit: 108560,
            balance: 593560,
            suggestedLedger: 'Mehta Hardware Mart',
          },
          {
            txDate: '2026-11-20',
            description: 'RTGS DR-BHARAT INDUSTRIAL COMPONENTS-RTGS441209',
            referenceNo: 'RTGS441209',
            debit: 132160,
            credit: 0,
            balance: 485000,
            suggestedLedger: 'Bharat Industrial Components Pvt Ltd',
          },
          {
            txDate: '2026-11-29',
            description: 'MAHA DISCOM ELECTRICITY BILL AUTOPAY',
            referenceNo: 'ECS904412',
            debit: 14850,
            credit: 0,
            balance: 578710,
            suggestedLedger: 'Electricity & Power Expenses',
          },
          {
            txDate: '2026-11-30',
            description: 'SMS ALERT & BANK ACCOUNT MAINTENANCE CHARGES',
            referenceNo: 'CHG202611',
            debit: 590,
            credit: 0,
            balance: 578120,
            suggestedLedger: 'Bank Charges',
          },
        ];
      } else if (req.file) {
        fileName = req.file.originalname;
        const ext = path.extname(fileName).toLowerCase();
        if (ext === '.csv' || ext === '.xlsx') {
          fileFormat = ext.replace('.', '').toUpperCase();
          const workbook = new ExcelJS.Workbook();
          if (ext === '.csv') {
            await workbook.csv.readFile(req.file.path);
          } else {
            await workbook.xlsx.readFile(req.file.path);
          }
          const sheet = workbook.worksheets[0];
          const rawRows: Array<Record<string, unknown>> = [];
          if (sheet) {
            const headers: string[] = [];
            sheet.eachRow((row, rowNumber) => {
              if (rowNumber === 1) {
                row.eachCell((cell, colNumber) => {
                  headers[colNumber] = String(cell.value ?? `col_${colNumber}`).trim();
                });
              } else {
                const obj: Record<string, unknown> = {};
                row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
                  const key = headers[colNumber];
                  if (key) obj[key] = cell.value ?? '';
                });
                if (Object.values(obj).some((v) => String(v).trim() !== '')) {
                  rawRows.push(obj);
                }
              }
            });
          }
          rows = rawRows.map((r) => {
            const keys = Object.keys(r);
            const findVal = (patterns: string[]) => {
              const k = keys.find((key) =>
                patterns.some((p) => key.toLowerCase().includes(p))
              );
              return k ? r[k] : '';
            };
            const debit = Number(String(findVal(['debit', 'withdrawal', 'dr'])).replace(/[^0-9.-]/g, '')) || 0;
            const credit = Number(String(findVal(['credit', 'deposit', 'cr'])).replace(/[^0-9.-]/g, '')) || 0;
            const balance = Number(String(findVal(['balance', 'bal'])).replace(/[^0-9.-]/g, '')) || 0;
            return {
              txDate: String(findVal(['date', 'txn']) || '').slice(0, 10),
              description: String(findVal(['desc', 'narration', 'particular', 'remark']) || 'Bank Entry'),
              referenceNo: String(findVal(['ref', 'chq', 'utr']) || ''),
              debit,
              credit,
              balance,
              suggestedLedger: debit > 0 ? 'Indirect Expenses' : 'Sundry Debtors',
            };
          });
        } else if (req.file.mimetype === 'application/pdf' || req.file.mimetype.startsWith('image/')) {
          fileFormat = req.file.mimetype === 'application/pdf' ? 'PDF' : 'IMAGE';
          const base64Data = fs.readFileSync(req.file.path).toString('base64');
          rows = await extractBankStatementWithGemini({
            base64Data,
            mimeType: req.file.mimetype,
          });
        } else {
          res.status(400).json({ error: 'Unsupported bank statement format. Upload PDF, CSV, or Excel (.xlsx).' });
          return;
        }
      } else {
        res.status(400).json({ error: 'Please upload a bank statement file.' });
        return;
      }

      const vouchers = db
        .prepare(`SELECT id, voucher_number, voucher_date, party_ledger_name, total_amount, narration FROM vouchers WHERE company_id = ?`)
        .all(company.id) as Array<{
        id: number;
        voucher_number: string;
        voucher_date: string;
        party_ledger_name: string;
        total_amount: number;
        narration: string;
      }>;

      const stmtRes = db
        .prepare(
          `INSERT INTO bank_statements (company_id, bank_ledger_name, file_name, file_format, total_rows)
           VALUES (?, ?, ?, ?, ?)`
        )
        .run(company.id, bankLedgerName, fileName, fileFormat, rows.length);
      const statementId = Number(stmtRes.lastInsertRowid);

      let matchedCount = 0;
      let unmatchedCount = 0;

      const insertTx = db.prepare(
        `INSERT INTO bank_transactions (
          statement_id, company_id, tx_date, description, reference_no, debit, credit, balance,
          match_status, matched_voucher_id, ai_suggested_ledger
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );

      for (const row of rows) {
        const amt = row.debit > 0 ? row.debit : row.credit;
        const matchedV = vouchers.find((v) => {
          const amtDiff = Math.abs(v.total_amount - amt);
          const refHit =
            row.referenceNo &&
            (v.narration.toLowerCase().includes(row.referenceNo.toLowerCase()) ||
              v.voucher_number.toLowerCase().includes(row.referenceNo.toLowerCase()));
          const partyHit =
            v.party_ledger_name &&
            row.description.toLowerCase().includes(v.party_ledger_name.split(' ')[0].toLowerCase());
          return amtDiff <= 1 && (refHit || partyHit || amt > 0);
        });

        const status = matchedV ? 'matched' : 'missing_in_tally';
        if (matchedV) matchedCount += 1;
        else unmatchedCount += 1;

        insertTx.run(
          statementId,
          company.id,
          row.txDate,
          row.description,
          row.referenceNo,
          row.debit,
          row.credit,
          row.balance,
          status,
          matchedV ? matchedV.id : null,
          row.suggestedLedger
        );
      }

      db.prepare(`UPDATE bank_statements SET matched_count = ?, unmatched_count = ? WHERE id = ?`).run(
        matchedCount,
        unmatchedCount,
        statementId
      );

      logAudit({
        companyId: Number(company.id),
        userId: req.user!.id,
        userEmail: req.user!.email,
        action: 'BANK_STATEMENT_UPLOADED',
        entityType: 'bank_statement',
        entityId: statementId,
        details: { fileName, totalRows: rows.length, matchedCount, unmatchedCount },
      });

      res.status(201).json({ statementId, totalRows: rows.length, matchedCount, unmatchedCount });
    } catch (err) {
      res.status(502).json({ error: (err as Error).message });
    }
  }
);

app.post(
  '/api/companies/:companyId/bank/transactions/:txId/reconcile',
  requireAuth,
  (req: AuthedRequest, res) => {
    const company = requireCompanyAccess(req.params.companyId, req.user!.id);
    if (!company) {
      res.status(404).json({ error: 'Company not found' });
      return;
    }
    const txId = Number(req.params.txId);
    const tx = db
      .prepare(`SELECT * FROM bank_transactions WHERE id = ? AND company_id = ?`)
      .get(txId, company.id) as Record<string, unknown> | undefined;
    if (!tx) {
      res.status(404).json({ error: 'Transaction not found' });
      return;
    }

    const { ledgerName } = req.body || {};
    const partyLedger = String(ledgerName || tx.ai_suggested_ledger || 'Indirect Expenses');
    const isDebit = Number(tx.debit || 0) > 0;
    const amount = isDebit ? Number(tx.debit) : Number(tx.credit);
    const voucherType: VoucherType = isDebit ? 'Payment' : 'Receipt';
    const voucherNumber = `BNK-${txId}`;
    const voucherDate = String(tx.tx_date || new Date().toISOString().slice(0, 10));

    // Ensure ledger exists
    db.prepare(
      `INSERT OR IGNORE INTO ledgers (company_id, name, parent_group) VALUES (?, ?, ?)`
    ).run(company.id, partyLedger, isDebit ? 'Indirect Expenses' : 'Sundry Debtors');

    const tallyXml = generateTallyVoucherXml({
      tallyCompanyName: String(company.tally_company_name || company.name),
      voucherType,
      voucherNumber,
      voucherDate,
      partyLedgerName: partyLedger,
      narration: String(tx.description),
      taxableAmount: amount,
      cgstAmount: 0,
      sgstAmount: 0,
      igstAmount: 0,
      totalAmount: amount,
    });

    const vRes = db
      .prepare(
        `INSERT INTO vouchers (
          company_id, voucher_type, voucher_number, voucher_date, party_ledger_name,
          narration, taxable_amount, total_amount, payment_status, tally_xml, tally_confirmed,
          tally_status, tally_response_message
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'paid', ?, 0, 'queued_for_connector', ?)`
      )
      .run(
        company.id,
        voucherType,
        voucherNumber,
        voucherDate,
        partyLedger,
        String(tx.description),
        amount,
        amount,
        tallyXml,
        'Created from Bank Reconciliation — queued for TallyPrime'
      );
    const voucherId = Number(vRes.lastInsertRowid);

    db.prepare(
      `INSERT INTO connector_jobs (company_id, voucher_id, job_type, payload_json, status)
       VALUES (?, ?, 'POST_VOUCHER', ?, 'pending')`
    ).run(company.id, voucherId, JSON.stringify({ voucherId, tallyXml }));

    db.prepare(
      `UPDATE bank_transactions SET match_status = 'matched', matched_voucher_id = ?, ai_suggested_ledger = ? WHERE id = ?`
    ).run(voucherId, partyLedger, txId);

    // Update statement counters
    const counts = db
      .prepare(
        `SELECT
          SUM(CASE WHEN match_status = 'matched' THEN 1 ELSE 0 END) as m,
          SUM(CASE WHEN match_status != 'matched' THEN 1 ELSE 0 END) as u
         FROM bank_transactions WHERE statement_id = ?`
      )
      .get(tx.statement_id) as { m: number; u: number };
    db.prepare(`UPDATE bank_statements SET matched_count = ?, unmatched_count = ? WHERE id = ?`).run(
      counts.m || 0,
      counts.u || 0,
      tx.statement_id
    );

    logAudit({
      companyId: Number(company.id),
      userId: req.user!.id,
      userEmail: req.user!.email,
      action: 'BANK_TX_RECONCILED',
      entityType: 'bank_transaction',
      entityId: txId,
      details: { voucherId, voucherNumber, partyLedger },
    });

    res.json({ ok: true, voucherId });
  }
);

// ---------------- PAYMENT REMINDERS ----------------

app.get('/api/companies/:companyId/reminders', requireAuth, (req: AuthedRequest, res) => {
  const company = requireCompanyAccess(req.params.companyId, req.user!.id);
  if (!company) {
    res.status(404).json({ error: 'Company not found' });
    return;
  }

  const unpaidSales = db
    .prepare(
      `SELECT * FROM vouchers
       WHERE company_id = ? AND voucher_type = 'Sales' AND payment_status != 'paid'
       ORDER BY due_date ASC, voucher_date ASC`
    )
    .all(company.id) as Array<Record<string, unknown>>;

  const savedReminders = db
    .prepare(`SELECT * FROM payment_reminders WHERE company_id = ? ORDER BY id DESC`)
    .all(company.id) as Array<Record<string, unknown>>;

  const today = new Date();
  const overdueInvoices = unpaidSales.map((v) => {
    const dueStr = String(v.due_date || v.voucher_date);
    const dueMs = new Date(dueStr).getTime();
    const daysOverdue = Math.max(0, Math.floor((today.getTime() - dueMs) / (1000 * 60 * 60 * 24)));
    return {
      voucher: formatVoucherRow(v),
      daysOverdue,
    };
  });

  res.json({
    overdueInvoices,
    reminders: savedReminders.map((r) => ({
      id: Number(r.id),
      companyId: Number(r.company_id),
      voucherId: Number(r.voucher_id),
      partyName: String(r.party_name),
      contactInfo: String(r.contact_info || ''),
      amountDue: Number(r.amount_due),
      dueDate: String(r.due_date),
      daysOverdue: Number(r.days_overdue),
      messageText: String(r.message_text),
      channel: r.channel,
      status: r.status,
      sentAt: r.sent_at ? String(r.sent_at) : null,
      createdAt: String(r.created_at),
    })),
  });
});

app.post('/api/companies/:companyId/reminders/generate', requireAuth, async (req: AuthedRequest, res) => {
  const company = requireCompanyAccess(req.params.companyId, req.user!.id);
  if (!company) {
    res.status(404).json({ error: 'Company not found' });
    return;
  }
  const { voucherId, channel = 'whatsapp', contactInfo = '' } = req.body || {};
  const vRow = db
    .prepare(`SELECT * FROM vouchers WHERE id = ? AND company_id = ?`)
    .get(Number(voucherId), company.id) as Record<string, unknown> | undefined;
  if (!vRow) {
    res.status(404).json({ error: 'Voucher not found' });
    return;
  }

  try {
    const dueStr = String(vRow.due_date || vRow.voucher_date);
    const daysOverdue = Math.max(
      0,
      Math.floor((Date.now() - new Date(dueStr).getTime()) / (1000 * 60 * 60 * 24))
    );

    const messageText = await generateReminderMessageWithGemini({
      companyName: String(company.name),
      partyName: String(vRow.party_ledger_name),
      voucherNumber: String(vRow.voucher_number),
      amountDue: Number(vRow.total_amount),
      dueDate: dueStr,
      daysOverdue,
      channel: channel === 'email' ? 'email' : 'whatsapp',
    });

    const ins = db
      .prepare(
        `INSERT INTO payment_reminders (
          company_id, voucher_id, party_name, contact_info, amount_due, due_date, days_overdue, message_text, channel, status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft')`
      )
      .run(
        company.id,
        Number(vRow.id),
        String(vRow.party_ledger_name),
        String(contactInfo),
        Number(vRow.total_amount),
        dueStr,
        daysOverdue,
        messageText,
        channel === 'email' ? 'email' : 'whatsapp'
      );

    const reminder = db
      .prepare(`SELECT * FROM payment_reminders WHERE id = ?`)
      .get(Number(ins.lastInsertRowid)) as Record<string, unknown>;

    res.status(201).json({
      reminder: {
        id: Number(reminder.id),
        companyId: Number(reminder.company_id),
        voucherId: Number(reminder.voucher_id),
        partyName: String(reminder.party_name),
        contactInfo: String(reminder.contact_info || ''),
        amountDue: Number(reminder.amount_due),
        dueDate: String(reminder.due_date),
        daysOverdue: Number(reminder.days_overdue),
        messageText: String(reminder.message_text),
        channel: reminder.channel,
        status: reminder.status,
        sentAt: null,
        createdAt: String(reminder.created_at),
      },
    });
  } catch (err) {
    res.status(502).json({ error: (err as Error).message });
  }
});

app.post(
  '/api/companies/:companyId/reminders/:reminderId/mark-sent',
  requireAuth,
  (req: AuthedRequest, res) => {
    const company = requireCompanyAccess(req.params.companyId, req.user!.id);
    if (!company) {
      res.status(404).json({ error: 'Company not found' });
      return;
    }
    const reminderId = Number(req.params.reminderId);
    db.prepare(
      `UPDATE payment_reminders SET status = 'sent', sent_at = datetime('now') WHERE id = ? AND company_id = ?`
    ).run(reminderId, company.id);
    logAudit({
      companyId: Number(company.id),
      userId: req.user!.id,
      userEmail: req.user!.email,
      action: 'REMINDER_MARKED_SENT',
      entityType: 'payment_reminder',
      entityId: reminderId,
    });
    res.json({ ok: true });
  }
);

// ---------------- AI ACCOUNTING ASSISTANT ----------------

app.post('/api/companies/:companyId/assistant/chat', requireAuth, async (req: AuthedRequest, res) => {
  const company = requireCompanyAccess(req.params.companyId, req.user!.id);
  if (!company) {
    res.status(404).json({ error: 'Company not found' });
    return;
  }
  const { question, history = [] } = req.body || {};
  if (!question || typeof question !== 'string') {
    res.status(400).json({ error: 'Question is required' });
    return;
  }

  try {
    const vouchers = db
      .prepare(`SELECT voucher_type, voucher_number, voucher_date, party_ledger_name, party_gstin, taxable_amount, cgst_amount, sgst_amount, igst_amount, total_amount, payment_status, due_date, tally_confirmed, tally_status FROM vouchers WHERE company_id = ? ORDER BY voucher_date DESC`)
      .all(company.id);

    const billsWithIssues = db
      .prepare(`SELECT id, file_name, party_name, invoice_number, grand_total, is_duplicate, validation_issues_json FROM bills WHERE company_id = ?`)
      .all(company.id)
      .map((b: unknown) => {
        const row = b as Record<string, unknown>;
        return {
          id: row.id,
          invoiceNumber: row.invoice_number,
          partyName: row.party_name,
          grandTotal: row.grand_total,
          isDuplicate: Boolean(row.is_duplicate),
          issues: JSON.parse(String(row.validation_issues_json || '[]')),
        };
      });

    const unmatchedBankTx = db
      .prepare(`SELECT tx_date, description, debit, credit, match_status FROM bank_transactions WHERE company_id = ? AND match_status != 'matched'`)
      .all(company.id);

    const answer = await askAccountingAssistant({
      question,
      companyName: String(company.name),
      history: Array.isArray(history) ? history : [],
      financialContext: {
        todayDate: new Date().toISOString().slice(0, 10),
        companyGstin: company.gstin,
        companyState: company.state,
        vouchers,
        billsWithIssues,
        unmatchedBankTransactions: unmatchedBankTx,
      },
    });

    res.json({ answer });
  } catch (err) {
    res.status(502).json({ error: (err as Error).message });
  }
});

// ---------------- LOCAL DESKTOP CONNECTOR ----------------

app.get('/api/companies/:companyId/connector/download', requireAuth, (req: AuthedRequest, res) => {
  const company = requireCompanyAccess(req.params.companyId, req.user!.id);
  if (!company) {
    res.status(404).json({ error: 'Company not found' });
    return;
  }
  const origin =
    process.env.APP_URL || `${req.protocol}://${req.get('host')}`;
  const script = buildLocalConnectorScript({
    serverUrl: origin.replace(/\/$/, ''),
    companyId: Number(company.id),
    companyName: String(company.name),
    tallyCompanyName: String(company.tally_company_name || company.name),
    tallyPort: Number(company.tally_port || 9000),
    connectorToken: String(company.connector_token),
  });
  res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="tallymate-connector-${company.id}.mjs"`
  );
  res.send(script);
});

app.get('/api/companies/:companyId/connector/jobs', requireAuth, (req: AuthedRequest, res) => {
  const company = requireCompanyAccess(req.params.companyId, req.user!.id);
  if (!company) {
    res.status(404).json({ error: 'Company not found' });
    return;
  }
  const jobs = db
    .prepare(
      `SELECT id, company_id, voucher_id, job_type, status, error_message, created_at, updated_at
       FROM connector_jobs WHERE company_id = ? ORDER BY id DESC LIMIT 30`
    )
    .all(company.id) as Array<Record<string, unknown>>;
  res.json({
    jobs: jobs.map((j) => ({
      id: Number(j.id),
      companyId: Number(j.company_id),
      voucherId: j.voucher_id ? Number(j.voucher_id) : null,
      jobType: String(j.job_type),
      status: String(j.status),
      errorMessage: j.error_message ? String(j.error_message) : null,
      createdAt: String(j.created_at),
      updatedAt: String(j.updated_at),
    })),
  });
});

app.post('/api/connector/sync', (req, res) => {
  const token = req.headers['x-connector-token'];
  if (!token || typeof token !== 'string') {
    res.status(401).json({ error: 'Missing X-Connector-Token' });
    return;
  }
  const company = db
    .prepare(`SELECT * FROM companies WHERE connector_token = ?`)
    .get(token) as Record<string, unknown> | undefined;
  if (!company) {
    res.status(401).json({ error: 'Invalid connector token' });
    return;
  }

  const { tallyReachable, hostname, ledgers = [] } = req.body || {};
  db.prepare(
    `UPDATE companies SET connector_status = ?, connector_host = ?, last_synced_at = datetime('now') WHERE id = ?`
  ).run(tallyReachable ? 'connected' : 'disconnected', String(hostname || 'Local PC'), company.id);

  if (Array.isArray(ledgers) && ledgers.length > 0) {
    const ins = db.prepare(
      `INSERT OR IGNORE INTO ledgers (company_id, name, parent_group) VALUES (?, ?, ?)`
    );
    for (const l of ledgers.slice(0, 300)) {
      if (l?.name) ins.run(company.id, String(l.name), String(l.parentGroup || 'Imported from Tally'));
    }
  }

  const pendingJobs = db
    .prepare(
      `SELECT id, voucher_id, job_type, payload_json FROM connector_jobs
       WHERE company_id = ? AND status = 'pending' ORDER BY id ASC LIMIT 10`
    )
    .all(company.id) as Array<{ id: number; voucher_id: number | null; job_type: string; payload_json: string }>;

  res.json({
    ok: true,
    pendingJobs: pendingJobs.map((j) => ({
      id: j.id,
      voucherId: j.voucher_id,
      jobType: j.job_type,
      payloadJson: j.payload_json,
    })),
  });
});

app.post('/api/connector/job-result', (req, res) => {
  const token = req.headers['x-connector-token'];
  if (!token || typeof token !== 'string') {
    res.status(401).json({ error: 'Missing X-Connector-Token' });
    return;
  }
  const company = db
    .prepare(`SELECT * FROM companies WHERE connector_token = ?`)
    .get(token) as Record<string, unknown> | undefined;
  if (!company) {
    res.status(401).json({ error: 'Invalid connector token' });
    return;
  }

  const { jobId, voucherId, tallyResponseXml, errorMessage } = req.body || {};
  if (!jobId) {
    res.status(400).json({ error: 'jobId required' });
    return;
  }

  if (errorMessage) {
    db.prepare(
      `UPDATE connector_jobs SET status = 'failed', error_message = ?, updated_at = datetime('now')
       WHERE id = ? AND company_id = ?`
    ).run(String(errorMessage), Number(jobId), company.id);

    if (voucherId) {
      db.prepare(
        `UPDATE vouchers SET tally_confirmed = 0, tally_status = 'failed', tally_response_message = ?
         WHERE id = ? AND company_id = ?`
      ).run(String(errorMessage), Number(voucherId), company.id);
    }
    res.json({ ok: true, confirmed: false });
    return;
  }

  const parsed = parseTallyResponseXml(String(tallyResponseXml || ''));
  if (parsed.confirmed) {
    db.prepare(
      `UPDATE connector_jobs SET status = 'completed', result_json = ?, updated_at = datetime('now')
       WHERE id = ? AND company_id = ?`
    ).run(JSON.stringify(parsed), Number(jobId), company.id);

    if (voucherId) {
      const vRow = db
        .prepare(`SELECT bill_id, voucher_number FROM vouchers WHERE id = ? AND company_id = ?`)
        .get(Number(voucherId), company.id) as
        | { bill_id: number | null; voucher_number: string }
        | undefined;

      db.prepare(
        `UPDATE vouchers SET
          tally_confirmed = 1, tally_guid = ?, tally_status = 'confirmed',
          tally_response_message = ?
         WHERE id = ? AND company_id = ?`
      ).run(
        parsed.lastVchId || 'tally-confirmed',
        `Confirmed by TallyPrime (Created: ${parsed.created}, ID: ${parsed.lastVchId || 'N/A'})`,
        Number(voucherId),
        company.id
      );

      if (vRow?.bill_id) {
        db.prepare(
          `UPDATE bills SET status = 'posted_to_tally', tally_voucher_number = ?, tally_voucher_guid = ?, updated_at = datetime('now')
           WHERE id = ?`
        ).run(vRow.voucher_number, parsed.lastVchId || 'tally-confirmed', vRow.bill_id);
      }
    }

    logAudit({
      companyId: Number(company.id),
      userEmail: 'desktop-connector',
      action: 'TALLY_VOUCHER_CONFIRMED',
      entityType: 'voucher',
      entityId: String(voucherId || jobId),
      details: parsed,
    });
    res.json({ ok: true, confirmed: true, parsed });
  } else {
    const errText = parsed.error || 'TallyPrime did not confirm voucher creation.';
    db.prepare(
      `UPDATE connector_jobs SET status = 'failed', error_message = ?, result_json = ?, updated_at = datetime('now')
       WHERE id = ? AND company_id = ?`
    ).run(errText, JSON.stringify(parsed), Number(jobId), company.id);

    if (voucherId) {
      const vRow = db
        .prepare(`SELECT bill_id FROM vouchers WHERE id = ? AND company_id = ?`)
        .get(Number(voucherId), company.id) as { bill_id: number | null } | undefined;
      db.prepare(
        `UPDATE vouchers SET tally_confirmed = 0, tally_status = 'failed', tally_response_message = ?
         WHERE id = ? AND company_id = ?`
      ).run(errText, Number(voucherId), company.id);
      if (vRow?.bill_id) {
        db.prepare(
          `UPDATE bills SET status = 'tally_failed', tally_error = ?, updated_at = datetime('now') WHERE id = ?`
        ).run(errText, vRow.bill_id);
      }
    }
    res.json({ ok: true, confirmed: false, error: errText });
  }
});

// ---------------- START SERVER WITH VITE ----------------

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`TallyMate AI server listening on http://localhost:${PORT}`);
  });
}

startServer();
