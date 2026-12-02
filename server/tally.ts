import type { BillLineItem, VoucherType } from '../src/types.ts';

function escapeXml(str: string): string {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function toTallyDate(isoDate: string): string {
  const clean = (isoDate || '').replace(/[^0-9]/g, '');
  if (clean.length === 8) return clean;
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}${m}${d}`;
}

export function generateTallyVoucherXml(params: {
  tallyCompanyName: string;
  voucherType: VoucherType;
  voucherNumber: string;
  voucherDate: string;
  partyLedgerName: string;
  narration: string;
  taxableAmount: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  totalAmount: number;
  roundOff?: number;
  lineItems?: BillLineItem[];
}): string {
  const tDate = toTallyDate(params.voucherDate);
  const vType = escapeXml(params.voucherType);
  const company = escapeXml(params.tallyCompanyName);
  const party = escapeXml(params.partyLedgerName);
  const vNum = escapeXml(params.voucherNumber);
  const narration = escapeXml(params.narration || `Automated entry via TallyMate AI`);

  const isPurchaseSide =
    params.voucherType === 'Purchase' ||
    params.voucherType === 'Debit Note' ||
    params.voucherType === 'Payment';

  // In Tally XML: Debit amounts are negative, Credit amounts are positive.
  // Purchase: Party Credited (+total), Purchase/Input Tax Debited (-taxable / -tax)
  // Sales: Party Debited (-total), Sales/Output Tax Credited (+taxable / +tax)
  const partySign = isPurchaseSide ? 1 : -1;
  const primarySign = isPurchaseSide ? -1 : 1;

  const partyAmount = (partySign * params.totalAmount).toFixed(2);
  const taxableLedgerAmount = (primarySign * params.taxableAmount).toFixed(2);
  const primaryLedgerName =
    params.voucherType === 'Sales' || params.voucherType === 'Credit Note'
      ? 'Sales Accounts (GST)'
      : params.voucherType === 'Purchase' || params.voucherType === 'Debit Note'
        ? 'Purchase Accounts (GST)'
        : params.voucherType === 'Receipt' || params.voucherType === 'Payment'
          ? 'HDFC Bank Current A/c'
          : 'Indirect Expenses';

  const taxPrefix =
    params.voucherType === 'Sales' || params.voucherType === 'Credit Note' ? 'Output' : 'Input';

  const taxEntries: string[] = [];
  if (params.cgstAmount > 0) {
    taxEntries.push(`
          <ALLLEDGERENTRIES.LIST>
            <LEDGERNAME>${taxPrefix} CGST</LEDGERNAME>
            <ISDEEMEDPOSITIVE>${isPurchaseSide ? 'Yes' : 'No'}</ISDEEMEDPOSITIVE>
            <AMOUNT>${(primarySign * params.cgstAmount).toFixed(2)}</AMOUNT>
          </ALLLEDGERENTRIES.LIST>`);
  }
  if (params.sgstAmount > 0) {
    taxEntries.push(`
          <ALLLEDGERENTRIES.LIST>
            <LEDGERNAME>${taxPrefix} SGST</LEDGERNAME>
            <ISDEEMEDPOSITIVE>${isPurchaseSide ? 'Yes' : 'No'}</ISDEEMEDPOSITIVE>
            <AMOUNT>${(primarySign * params.sgstAmount).toFixed(2)}</AMOUNT>
          </ALLLEDGERENTRIES.LIST>`);
  }
  if (params.igstAmount > 0) {
    taxEntries.push(`
          <ALLLEDGERENTRIES.LIST>
            <LEDGERNAME>${taxPrefix} IGST</LEDGERNAME>
            <ISDEEMEDPOSITIVE>${isPurchaseSide ? 'Yes' : 'No'}</ISDEEMEDPOSITIVE>
            <AMOUNT>${(primarySign * params.igstAmount).toFixed(2)}</AMOUNT>
          </ALLLEDGERENTRIES.LIST>`);
  }
  if (params.roundOff && Math.abs(params.roundOff) > 0) {
    taxEntries.push(`
          <ALLLEDGERENTRIES.LIST>
            <LEDGERNAME>Round Off</LEDGERNAME>
            <ISDEEMEDPOSITIVE>${params.roundOff < 0 ? 'No' : 'Yes'}</ISDEEMEDPOSITIVE>
            <AMOUNT>${(primarySign * params.roundOff).toFixed(2)}</AMOUNT>
          </ALLLEDGERENTRIES.LIST>`);
  }

  const inventoryXml = (params.lineItems || [])
    .map(
      (item) => `
          <ALLINVENTORYENTRIES.LIST>
            <STOCKITEMNAME>${escapeXml(item.itemName)}</STOCKITEMNAME>
            <ISDEEMEDPOSITIVE>${isPurchaseSide ? 'Yes' : 'No'}</ISDEEMEDPOSITIVE>
            <RATE>${item.rate.toFixed(2)}/${escapeXml(item.unit || 'Nos')}</RATE>
            <AMOUNT>${(primarySign * item.taxableAmount).toFixed(2)}</AMOUNT>
            <ACTUALQTY>${item.quantity} ${escapeXml(item.unit || 'Nos')}</ACTUALQTY>
            <BILLEDQTY>${item.quantity} ${escapeXml(item.unit || 'Nos')}</BILLEDQTY>
          </ALLINVENTORYENTRIES.LIST>`
    )
    .join('');

  return `<ENVELOPE>
  <HEADER>
    <TALLYREQUEST>Import Data</TALLYREQUEST>
  </HEADER>
  <BODY>
    <IMPORTDATA>
      <REQUESTDESC>
        <REPORTNAME>Vouchers</REPORTNAME>
        <STATICVARIABLES>
          <SVCURRENTCOMPANY>${company}</SVCURRENTCOMPANY>
        </STATICVARIABLES>
      </REQUESTDESC>
      <REQUESTDATA>
        <TALLYMESSAGE xmlns:UDF="TallyUDF">
          <VOUCHER VCHTYPE="${vType}" ACTION="Create" OBJVIEW="Invoice Voucher View">
            <DATE>${tDate}</DATE>
            <VOUCHERTYPENAME>${vType}</VOUCHERTYPENAME>
            <VOUCHERNUMBER>${vNum}</VOUCHERNUMBER>
            <REFERENCE>${vNum}</REFERENCE>
            <PARTYLEDGERNAME>${party}</PARTYLEDGERNAME>
            <NARRATION>${narration}</NARRATION>
            <ISINVOICE>${params.voucherType === 'Purchase' || params.voucherType === 'Sales' ? 'Yes' : 'No'}</ISINVOICE>
            <ALLLEDGERENTRIES.LIST>
              <LEDGERNAME>${party}</LEDGERNAME>
              <ISDEEMEDPOSITIVE>${isPurchaseSide ? 'No' : 'Yes'}</ISDEEMEDPOSITIVE>
              <ISPARTYLEDGER>Yes</ISPARTYLEDGER>
              <AMOUNT>${partyAmount}</AMOUNT>
            </ALLLEDGERENTRIES.LIST>
            <ALLLEDGERENTRIES.LIST>
              <LEDGERNAME>${primaryLedgerName}</LEDGERNAME>
              <ISDEEMEDPOSITIVE>${isPurchaseSide ? 'Yes' : 'No'}</ISDEEMEDPOSITIVE>
              <AMOUNT>${taxableLedgerAmount}</AMOUNT>
            </ALLLEDGERENTRIES.LIST>${taxEntries.join('')}${inventoryXml}
          </VOUCHER>
        </TALLYMESSAGE>
      </REQUESTDATA>
    </IMPORTDATA>
  </BODY>
</ENVELOPE>`;
}

export function parseTallyResponseXml(xml: string): {
  confirmed: boolean;
  created: number;
  altered: number;
  lastVchId: string | null;
  error: string | null;
} {
  const createdMatch = xml.match(/<CREATED>(\d+)<\/CREATED>/i);
  const alteredMatch = xml.match(/<ALTERED>(\d+)<\/ALTERED>/i);
  const errorsMatch = xml.match(/<ERRORS>(\d+)<\/ERRORS>/i);
  const lastVchMatch = xml.match(/<LASTVCHID>([^<]+)<\/LASTVCHID>/i);
  const lineErrMatch = xml.match(/<LINEERROR>([^<]+)<\/LINEERROR>/i);

  const created = createdMatch ? Number(createdMatch[1]) : 0;
  const altered = alteredMatch ? Number(alteredMatch[1]) : 0;
  const errors = errorsMatch ? Number(errorsMatch[1]) : 0;
  const lastVchId = lastVchMatch ? lastVchMatch[1].trim() : null;
  const error = lineErrMatch ? lineErrMatch[1].trim() : errors > 0 ? 'TallyPrime reported import error' : null;

  return {
    confirmed: (created > 0 || altered > 0) && !error,
    created,
    altered,
    lastVchId,
    error,
  };
}

export function buildLocalConnectorScript(params: {
  serverUrl: string;
  companyId: number;
  companyName: string;
  tallyCompanyName: string;
  tallyPort: number;
  connectorToken: string;
}): string {
  return `#!/usr/bin/env node
/**
 * TallyMate AI — Local TallyPrime Desktop Connector
 * Company: ${params.companyName} (Tally Company: ${params.tallyCompanyName})
 *
 * Usage:
 *   1. Open TallyPrime on this computer and ensure Tally XML Server is enabled:
 *      F1 (Help) -> Settings -> Connectivity -> Client/Server Configuration
 *      Set "TallyPrime acts as: Both" or "Server", Port: ${params.tallyPort}
 *   2. Run with Node.js 18+:
 *      node tallymate-connector-${params.companyId}.mjs
 */

const TALLY_URL = process.env.TALLY_URL || 'http://127.0.0.1:${params.tallyPort}';
const SERVER_URL = process.env.TALLYMATE_URL || ${JSON.stringify(params.serverUrl)};
const CONNECTOR_TOKEN = process.env.TALLYMATE_TOKEN || ${JSON.stringify(params.connectorToken)};
const TALLY_COMPANY = ${JSON.stringify(params.tallyCompanyName)};

async function postTallyXml(xml) {
  const res = await fetch(TALLY_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'text/xml; charset=utf-8' },
    body: xml,
  });
  if (!res.ok) throw new Error('Tally HTTP ' + res.status);
  return await res.text();
}

function extractTagValues(xml, tag) {
  const re = new RegExp('<' + tag + '[^>]*>([^<]+)</' + tag + '>', 'gi');
  const out = [];
  let m;
  while ((m = re.exec(xml)) !== null) out.push(m[1].trim());
  return out;
}

async function fetchTallyMasters() {
  const ledgerXml = \`<ENVELOPE><HEADER><TALLYREQUEST>Export Data</TALLYREQUEST></HEADER><BODY><EXPORTDATA><REQUESTDESC><REPORTNAME>List of Accounts</REPORTNAME><STATICVARIABLES><SVEXPORTFORMAT>$$SysName:XML</SVEXPORTFORMAT><ACCOUNTTYPE>Ledgers</ACCOUNTTYPE><SVCURRENTCOMPANY>\${TALLY_COMPANY}</SVCURRENTCOMPANY></STATICVARIABLES></REQUESTDESC></EXPORTDATA></BODY></ENVELOPE>\`;
  const rawLedgers = await postTallyXml(ledgerXml);
  const ledgerNames = extractTagValues(rawLedgers, 'NAME').slice(0, 200);
  return { ledgerNames };
}

async function heartbeatAndSync() {
  let tallyReachable = false;
  let ledgerNames = [];
  try {
    const masters = await fetchTallyMasters();
    tallyReachable = true;
    ledgerNames = masters.ledgerNames;
  } catch (err) {
    console.warn('[Tally] Waiting for TallyPrime on', TALLY_URL, '-', err.message);
  }

  const syncRes = await fetch(SERVER_URL + '/api/connector/sync', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Connector-Token': CONNECTOR_TOKEN,
    },
    body: JSON.stringify({
      tallyReachable,
      tallyUrl: TALLY_URL,
      hostname: process.env.COMPUTERNAME || process.env.HOSTNAME || 'Desktop-TallyPrime',
      ledgers: ledgerNames.map((name) => ({ name, parentGroup: 'Imported from Tally' })),
    }),
  });
  if (!syncRes.ok) {
    console.error('[TallyMate] Sync failed:', syncRes.status);
    return;
  }
  const { pendingJobs = [] } = await syncRes.json();

  for (const job of pendingJobs) {
    console.log('[Job #' + job.id + '] Processing', job.jobType);
    try {
      const payload = JSON.parse(job.payloadJson);
      const tallyResponseXml = await postTallyXml(payload.tallyXml);
      await fetch(SERVER_URL + '/api/connector/job-result', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Connector-Token': CONNECTOR_TOKEN,
        },
        body: JSON.stringify({
          jobId: job.id,
          voucherId: job.voucherId,
          tallyResponseXml,
        }),
      });
      console.log('[Job #' + job.id + '] Reported TallyPrime response.');
    } catch (err) {
      await fetch(SERVER_URL + '/api/connector/job-result', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Connector-Token': CONNECTOR_TOKEN,
        },
        body: JSON.stringify({
          jobId: job.id,
          voucherId: job.voucherId,
          errorMessage: err.message,
        }),
      });
      console.error('[Job #' + job.id + '] Failed:', err.message);
    }
  }
}

console.log('TallyMate AI Local Connector started for', TALLY_COMPANY);
console.log('Bridging TallyPrime (' + TALLY_URL + ') <-> ' + SERVER_URL);
heartbeatAndSync().catch(console.error);
setInterval(() => heartbeatAndSync().catch(console.error), 10000);
`;
}
