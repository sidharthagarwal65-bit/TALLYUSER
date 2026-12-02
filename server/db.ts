import Database from 'better-sqlite3';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const UPLOAD_DIR = path.resolve(DATA_DIR, 'uploads');
fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

export const DB_PATH = path.join(DATA_DIR, 'tallymate.db');
export const UPLOADS_PATH = UPLOAD_DIR;

export const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    email TEXT NOT NULL UNIQUE,
    full_name TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'accountant',
    password_hash TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL,
    expires_at TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS companies (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    name TEXT NOT NULL,
    gstin TEXT NOT NULL DEFAULT '',
    state TEXT NOT NULL DEFAULT 'Maharashtra',
    state_code TEXT NOT NULL DEFAULT '27',
    financial_year_start TEXT NOT NULL DEFAULT '2026-04-01',
    tally_company_name TEXT NOT NULL,
    tally_port INTEGER NOT NULL DEFAULT 9000,
    connector_token TEXT NOT NULL UNIQUE,
    connector_status TEXT NOT NULL DEFAULT 'disconnected',
    connector_host TEXT,
    last_synced_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS ledgers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    company_id INTEGER NOT NULL,
    name TEXT NOT NULL,
    parent_group TEXT NOT NULL,
    gstin TEXT NOT NULL DEFAULT '',
    state TEXT NOT NULL DEFAULT '',
    opening_balance REAL NOT NULL DEFAULT 0,
    tally_guid TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(company_id, name),
    FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS stock_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    company_id INTEGER NOT NULL,
    name TEXT NOT NULL,
    hsn_code TEXT NOT NULL DEFAULT '',
    unit TEXT NOT NULL DEFAULT 'Nos',
    gst_rate REAL NOT NULL DEFAULT 18,
    default_rate REAL NOT NULL DEFAULT 0,
    tally_guid TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(company_id, name),
    FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS bills (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    company_id INTEGER NOT NULL,
    file_name TEXT NOT NULL,
    file_mime TEXT NOT NULL,
    file_path TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending_review',
    doc_type TEXT NOT NULL DEFAULT 'purchase',
    party_name TEXT NOT NULL DEFAULT '',
    party_gstin TEXT NOT NULL DEFAULT '',
    matched_ledger_id INTEGER,
    suggested_ledger_name TEXT NOT NULL DEFAULT '',
    invoice_number TEXT NOT NULL DEFAULT '',
    invoice_date TEXT NOT NULL DEFAULT '',
    due_date TEXT NOT NULL DEFAULT '',
    place_of_supply TEXT NOT NULL DEFAULT '',
    subtotal REAL NOT NULL DEFAULT 0,
    discount_total REAL NOT NULL DEFAULT 0,
    cgst_total REAL NOT NULL DEFAULT 0,
    sgst_total REAL NOT NULL DEFAULT 0,
    igst_total REAL NOT NULL DEFAULT 0,
    round_off REAL NOT NULL DEFAULT 0,
    grand_total REAL NOT NULL DEFAULT 0,
    line_items_json TEXT NOT NULL DEFAULT '[]',
    validation_issues_json TEXT NOT NULL DEFAULT '[]',
    unclear_fields_json TEXT NOT NULL DEFAULT '[]',
    ai_notes TEXT NOT NULL DEFAULT '',
    is_duplicate INTEGER NOT NULL DEFAULT 0,
    duplicate_of_bill_id INTEGER,
    tally_voucher_number TEXT,
    tally_voucher_guid TEXT,
    tally_error TEXT,
    created_by INTEGER NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS vouchers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    company_id INTEGER NOT NULL,
    bill_id INTEGER,
    voucher_type TEXT NOT NULL,
    voucher_number TEXT NOT NULL,
    voucher_date TEXT NOT NULL,
    party_ledger_name TEXT NOT NULL,
    party_gstin TEXT NOT NULL DEFAULT '',
    narration TEXT NOT NULL DEFAULT '',
    taxable_amount REAL NOT NULL DEFAULT 0,
    cgst_amount REAL NOT NULL DEFAULT 0,
    sgst_amount REAL NOT NULL DEFAULT 0,
    igst_amount REAL NOT NULL DEFAULT 0,
    total_amount REAL NOT NULL DEFAULT 0,
    payment_status TEXT NOT NULL DEFAULT 'unpaid',
    due_date TEXT,
    line_items_json TEXT NOT NULL DEFAULT '[]',
    tally_xml TEXT NOT NULL DEFAULT '',
    tally_confirmed INTEGER NOT NULL DEFAULT 0,
    tally_guid TEXT,
    tally_status TEXT NOT NULL DEFAULT 'queued_for_connector',
    tally_response_message TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS bank_statements (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    company_id INTEGER NOT NULL,
    bank_ledger_name TEXT NOT NULL,
    file_name TEXT NOT NULL,
    file_format TEXT NOT NULL,
    uploaded_at TEXT NOT NULL DEFAULT (datetime('now')),
    total_rows INTEGER NOT NULL DEFAULT 0,
    matched_count INTEGER NOT NULL DEFAULT 0,
    unmatched_count INTEGER NOT NULL DEFAULT 0,
    FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS bank_transactions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    statement_id INTEGER NOT NULL,
    company_id INTEGER NOT NULL,
    tx_date TEXT NOT NULL,
    description TEXT NOT NULL,
    reference_no TEXT NOT NULL DEFAULT '',
    debit REAL NOT NULL DEFAULT 0,
    credit REAL NOT NULL DEFAULT 0,
    balance REAL NOT NULL DEFAULT 0,
    match_status TEXT NOT NULL DEFAULT 'unmatched',
    matched_voucher_id INTEGER,
    ai_suggested_ledger TEXT,
    notes TEXT,
    FOREIGN KEY (statement_id) REFERENCES bank_statements(id) ON DELETE CASCADE,
    FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS payment_reminders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    company_id INTEGER NOT NULL,
    voucher_id INTEGER NOT NULL,
    party_name TEXT NOT NULL,
    contact_info TEXT NOT NULL DEFAULT '',
    amount_due REAL NOT NULL DEFAULT 0,
    due_date TEXT NOT NULL,
    days_overdue INTEGER NOT NULL DEFAULT 0,
    message_text TEXT NOT NULL,
    channel TEXT NOT NULL DEFAULT 'whatsapp',
    status TEXT NOT NULL DEFAULT 'draft',
    sent_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS connector_jobs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    company_id INTEGER NOT NULL,
    voucher_id INTEGER,
    job_type TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    result_json TEXT,
    error_message TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS audit_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    company_id INTEGER,
    user_id INTEGER,
    user_email TEXT NOT NULL,
    action TEXT NOT NULL,
    entity_type TEXT NOT NULL,
    entity_id TEXT NOT NULL,
    details_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
`);

export function logAudit(params: {
  companyId?: number | null;
  userId?: number | null;
  userEmail: string;
  action: string;
  entityType: string;
  entityId: string | number;
  details?: Record<string, unknown>;
}) {
  db.prepare(
    `INSERT INTO audit_logs (company_id, user_id, user_email, action, entity_type, entity_id, details_json)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(
    params.companyId ?? null,
    params.userId ?? null,
    params.userEmail,
    params.action,
    params.entityType,
    String(params.entityId),
    JSON.stringify(params.details ?? {})
  );
}

export function createCompanyWithStarterData(params: {
  userId: number;
  name: string;
  gstin: string;
  state: string;
  stateCode: string;
  tallyCompanyName: string;
  seedSampleData: boolean;
}) {
  const connectorToken = 'tmc_' + crypto.randomBytes(20).toString('hex');
  const insertCompany = db.prepare(
    `INSERT INTO companies (user_id, name, gstin, state, state_code, tally_company_name, connector_token)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  );
  const res = insertCompany.run(
    params.userId,
    params.name,
    params.gstin.toUpperCase(),
    params.state,
    params.stateCode,
    params.tallyCompanyName || params.name,
    connectorToken
  );
  const companyId = Number(res.lastInsertRowid);

  // Core Indian GST accounting ledgers always required for TallyPrime
  const baseLedgers: Array<[string, string, string, string, number]> = [
    ['Purchase Accounts (GST)', 'Purchase Accounts', '', params.state, 0],
    ['Sales Accounts (GST)', 'Sales Accounts', '', params.state, 0],
    ['Input CGST', 'Duties & Taxes', '', params.state, 0],
    ['Input SGST', 'Duties & Taxes', '', params.state, 0],
    ['Input IGST', 'Duties & Taxes', '', params.state, 0],
    ['Output CGST', 'Duties & Taxes', '', params.state, 0],
    ['Output SGST', 'Duties & Taxes', '', params.state, 0],
    ['Output IGST', 'Duties & Taxes', '', params.state, 0],
    ['HDFC Bank Current A/c', 'Bank Accounts', '', params.state, 485000],
    ['ICICI Bank Current A/c', 'Bank Accounts', '', params.state, 210000],
    ['Round Off', 'Indirect Expenses', '', params.state, 0],
  ];

  const sampleParties: Array<[string, string, string, string, number]> = params.seedSampleData
    ? [
        ['Sri Vinayaka Traders', 'Sundry Creditors', '27AABCU9603R1ZM', 'Maharashtra', 0],
        ['Bharat Industrial Components Pvt Ltd', 'Sundry Creditors', '27AAACB4129F1Z4', 'Maharashtra', 0],
        ['Kaveri Precision Tools LLP', 'Sundry Creditors', '29AABCK7741D1Z8', 'Karnataka', 0],
        ['Horizon Retail Solutions', 'Sundry Debtors', '27AAACH9921M1Z2', 'Maharashtra', 0],
        ['Deccan Logistics & Supply Co', 'Sundry Debtors', '36AAACD5512P1Z9', 'Telangana', 0],
        ['Mehta Hardware Mart', 'Sundry Debtors', '27AABFM3310K1Z1', 'Maharashtra', 0],
      ]
    : [];

  const insertLedger = db.prepare(
    `INSERT OR IGNORE INTO ledgers (company_id, name, parent_group, gstin, state, opening_balance)
     VALUES (?, ?, ?, ?, ?, ?)`
  );
  for (const row of [...baseLedgers, ...sampleParties]) {
    insertLedger.run(companyId, row[0], row[1], row[2], row[3], row[4]);
  }

  if (params.seedSampleData) {
    const sampleItems: Array<[string, string, string, number, number]> = [
      ['Laptop Dell XPS 15', '8471', 'Nos', 18, 85000],
      ['USB-C Docking Station', '8473', 'Nos', 18, 4500],
      ['Wireless Mouse & KB Combo', '8471', 'Nos', 18, 2800],
      ['Industrial Bearing SKF-6205', '8482', 'Pcs', 18, 1250],
      ['Hydraulic Control Valve', '8481', 'Nos', 18, 14500],
      ['Annual IT AMC Services', '9983', 'Nos', 18, 45000],
    ];
    const insertItem = db.prepare(
      `INSERT OR IGNORE INTO stock_items (company_id, name, hsn_code, unit, gst_rate, default_rate)
       VALUES (?, ?, ?, ?, ?, ?)`
    );
    for (const item of sampleItems) {
      insertItem.run(companyId, item[0], item[1], item[2], item[3], item[4]);
    }

    const sampleVouchers: Array<{
      type: string;
      num: string;
      date: string;
      party: string;
      gstin: string;
      narration: string;
      taxable: number;
      cgst: number;
      sgst: number;
      igst: number;
      total: number;
      payStatus: string;
      dueDate: string | null;
      confirmed: number;
      tallyStatus: string;
    }> = [
      {
        type: 'Sales',
        num: 'SL-2026-0118',
        date: '2026-10-18',
        party: 'Horizon Retail Solutions',
        gstin: '27AAACH9921M1Z2',
        narration: 'IT Hardware & Workstation Supply',
        taxable: 185000,
        cgst: 16650,
        sgst: 16650,
        igst: 0,
        total: 218300,
        payStatus: 'unpaid',
        dueDate: '2026-11-02',
        confirmed: 1,
        tallyStatus: 'confirmed',
      },
      {
        type: 'Sales',
        num: 'SL-2026-0124',
        date: '2026-11-04',
        party: 'Deccan Logistics & Supply Co',
        gstin: '36AAACD5512P1Z9',
        narration: 'Interstate Enterprise Hardware Dispatch',
        taxable: 140000,
        cgst: 0,
        sgst: 0,
        igst: 25200,
        total: 165200,
        payStatus: 'unpaid',
        dueDate: '2026-11-19',
        confirmed: 1,
        tallyStatus: 'confirmed',
      },
      {
        type: 'Sales',
        num: 'SL-2026-0131',
        date: '2026-11-26',
        party: 'Mehta Hardware Mart',
        gstin: '27AABFM3310K1Z1',
        narration: 'POS Peripherals & Accessories',
        taxable: 92000,
        cgst: 8280,
        sgst: 8280,
        igst: 0,
        total: 108560,
        payStatus: 'paid',
        dueDate: '2026-12-10',
        confirmed: 1,
        tallyStatus: 'confirmed',
      },
      {
        type: 'Purchase',
        num: 'PUR-2026-0091',
        date: '2026-10-22',
        party: 'Bharat Industrial Components Pvt Ltd',
        gstin: '27AAACB4129F1Z4',
        narration: 'Industrial Bearings & Valves Stock Replenishment',
        taxable: 112000,
        cgst: 10080,
        sgst: 10080,
        igst: 0,
        total: 132160,
        payStatus: 'paid',
        dueDate: '2026-11-21',
        confirmed: 1,
        tallyStatus: 'confirmed',
      },
      {
        type: 'Purchase',
        num: 'PUR-2026-0098',
        date: '2026-11-15',
        party: 'Kaveri Precision Tools LLP',
        gstin: '29AABCK7741D1Z8',
        narration: 'Interstate Precision Tooling Purchase',
        taxable: 78500,
        cgst: 0,
        sgst: 0,
        igst: 14130,
        total: 92630,
        payStatus: 'unpaid',
        dueDate: '2026-12-15',
        confirmed: 1,
        tallyStatus: 'confirmed',
      },
      {
        type: 'Receipt',
        num: 'RCT-2026-0044',
        date: '2026-11-28',
        party: 'Mehta Hardware Mart',
        gstin: '27AABFM3310K1Z1',
        narration: 'NEFT receipt against SL-2026-0131 Ref NEFT882190',
        taxable: 108560,
        cgst: 0,
        sgst: 0,
        igst: 0,
        total: 108560,
        payStatus: 'paid',
        dueDate: null,
        confirmed: 1,
        tallyStatus: 'confirmed',
      },
      {
        type: 'Payment',
        num: 'PMT-2026-0039',
        date: '2026-11-20',
        party: 'Bharat Industrial Components Pvt Ltd',
        gstin: '27AAACB4129F1Z4',
        narration: 'RTGS settlement for PUR-2026-0091 Ref RTGS441209',
        taxable: 132160,
        cgst: 0,
        sgst: 0,
        igst: 0,
        total: 132160,
        payStatus: 'paid',
        dueDate: null,
        confirmed: 1,
        tallyStatus: 'confirmed',
      },
    ];

    const insertVoucher = db.prepare(
      `INSERT INTO vouchers (
        company_id, voucher_type, voucher_number, voucher_date, party_ledger_name,
        party_gstin, narration, taxable_amount, cgst_amount, sgst_amount, igst_amount,
        total_amount, payment_status, due_date, tally_confirmed, tally_guid, tally_status, tally_response_message
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );

    for (const v of sampleVouchers) {
      insertVoucher.run(
        companyId,
        v.type,
        v.num,
        v.date,
        v.party,
        v.gstin,
        v.narration,
        v.taxable,
        v.cgst,
        v.sgst,
        v.igst,
        v.total,
        v.payStatus,
        v.dueDate,
        v.confirmed,
        'seed-' + crypto.randomUUID().slice(0, 8),
        v.tallyStatus,
        'Imported baseline voucher from company masters'
      );
    }
  }

  return companyId;
}

export function ensureDefaultWorkspace() {
  let user = db
    .prepare(`SELECT id, email, full_name, role, created_at FROM users ORDER BY id ASC LIMIT 1`)
    .get() as
    | { id: number; email: string; full_name: string; role: 'admin' | 'accountant'; created_at: string }
    | undefined;

  if (!user) {
    const res = db
      .prepare(`INSERT INTO users (email, full_name, role, password_hash) VALUES (?, ?, 'admin', '')`)
      .run('accounts@apexenterprises.in', 'CA Rajesh Sharma');
    const userId = Number(res.lastInsertRowid);
    user = db
      .prepare(`SELECT id, email, full_name, role, created_at FROM users WHERE id = ?`)
      .get(userId) as {
      id: number;
      email: string;
      full_name: string;
      role: 'admin' | 'accountant';
      created_at: string;
    };
  }

  const existingCompany = db
    .prepare(`SELECT id FROM companies WHERE user_id = ? LIMIT 1`)
    .get(user.id) as { id: number } | undefined;

  if (!existingCompany) {
    createCompanyWithStarterData({
      userId: user.id,
      name: 'M/S. Apex Enterprises',
      gstin: '27AABCV8811K1ZN',
      state: 'Maharashtra',
      stateCode: '27',
      tallyCompanyName: 'M/S. Apex Enterprises',
      seedSampleData: true,
    });
  }

  return {
    id: user.id,
    email: user.email,
    fullName: user.full_name,
    role: user.role,
    createdAt: user.created_at,
  };
}

