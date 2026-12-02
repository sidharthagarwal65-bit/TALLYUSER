export type DocType = 'purchase' | 'sales' | 'debit_note' | 'credit_note';

export type VoucherType =
  | 'Purchase'
  | 'Sales'
  | 'Receipt'
  | 'Payment'
  | 'Journal'
  | 'Debit Note'
  | 'Credit Note';

export interface User {
  id: number;
  email: string;
  fullName: string;
  role: 'admin' | 'accountant';
  createdAt: string;
}

export interface Company {
  id: number;
  name: string;
  gstin: string;
  state: string;
  stateCode: string;
  financialYearStart: string;
  tallyCompanyName: string;
  tallyPort: number;
  connectorToken: string;
  connectorStatus: 'disconnected' | 'connected';
  connectorHost: string | null;
  lastSyncedAt: string | null;
  createdAt: string;
}

export interface Ledger {
  id: number;
  companyId: number;
  name: string;
  parentGroup: string;
  gstin: string;
  state: string;
  openingBalance: number;
  tallyGuid: string | null;
}

export interface StockItem {
  id: number;
  companyId: number;
  name: string;
  hsnCode: string;
  unit: string;
  gstRate: number;
  defaultRate: number;
  tallyGuid: string | null;
}

export interface BillLineItem {
  itemName: string;
  matchedStockItemId: number | null;
  hsnCode: string;
  quantity: number;
  unit: string;
  rate: number;
  discount: number;
  taxableAmount: number;
  cgstRate: number;
  cgstAmount: number;
  sgstRate: number;
  sgstAmount: number;
  igstRate: number;
  igstAmount: number;
  lineTotal: number;
  confidence: 'high' | 'medium' | 'low';
}

export interface ValidationIssue {
  severity: 'error' | 'warning' | 'info';
  code: string;
  field: string;
  message: string;
}

export interface BillRecord {
  id: number;
  companyId: number;
  fileName: string;
  fileMime: string;
  fileUrl: string;
  status:
    | 'pending_review'
    | 'approved'
    | 'posted_to_tally'
    | 'tally_failed'
    | 'duplicate_flagged';
  docType: DocType;
  partyName: string;
  partyGstin: string;
  matchedLedgerId: number | null;
  suggestedLedgerName: string;
  invoiceNumber: string;
  invoiceDate: string;
  dueDate: string;
  placeOfSupply: string;
  subtotal: number;
  discountTotal: number;
  cgstTotal: number;
  sgstTotal: number;
  igstTotal: number;
  roundOff: number;
  grandTotal: number;
  lineItems: BillLineItem[];
  validationIssues: ValidationIssue[];
  unclearFields: string[];
  aiNotes: string;
  isDuplicate: boolean;
  duplicateOfBillId: number | null;
  tallyVoucherNumber: string | null;
  tallyVoucherGuid: string | null;
  tallyError: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface VoucherRecord {
  id: number;
  companyId: number;
  billId: number | null;
  voucherType: VoucherType;
  voucherNumber: string;
  voucherDate: string;
  partyLedgerName: string;
  partyGstin: string;
  narration: string;
  taxableAmount: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  totalAmount: number;
  paymentStatus: 'unpaid' | 'partial' | 'paid';
  dueDate: string | null;
  lineItems: BillLineItem[];
  tallyXml: string;
  tallyConfirmed: boolean;
  tallyGuid: string | null;
  tallyStatus: 'confirmed' | 'queued_for_connector' | 'failed';
  tallyResponseMessage: string | null;
  createdAt: string;
}

export interface BankStatement {
  id: number;
  companyId: number;
  bankLedgerName: string;
  fileName: string;
  fileFormat: string;
  uploadedAt: string;
  totalRows: number;
  matchedCount: number;
  unmatchedCount: number;
}

export interface BankTransaction {
  id: number;
  statementId: number;
  companyId: number;
  txDate: string;
  description: string;
  referenceNo: string;
  debit: number;
  credit: number;
  balance: number;
  matchStatus: 'matched' | 'unmatched' | 'missing_in_tally' | 'discrepancy';
  matchedVoucherId: number | null;
  aiSuggestedLedger: string | null;
  notes: string | null;
}

export interface PaymentReminder {
  id: number;
  companyId: number;
  voucherId: number;
  partyName: string;
  contactInfo: string;
  amountDue: number;
  dueDate: string;
  daysOverdue: number;
  messageText: string;
  channel: 'whatsapp' | 'email';
  status: 'draft' | 'sent' | 'paid';
  sentAt: string | null;
  createdAt: string;
}

export interface ConnectorJob {
  id: number;
  companyId: number;
  jobType: 'SYNC_MASTERS' | 'POST_VOUCHER' | 'VERIFY_VOUCHER';
  status: 'pending' | 'processing' | 'completed' | 'failed';
  errorMessage: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AuditLog {
  id: number;
  companyId: number | null;
  userEmail: string;
  action: string;
  entityType: string;
  entityId: string;
  details: string;
  createdAt: string;
}

export interface DashboardSummary {
  totalSales: number;
  totalPurchases: number;
  receivables: number;
  payables: number;
  outputGst: number;
  inputGst: number;
  netGst: number;
  billsProcessed: number;
  confirmedVouchers: number;
  queuedVouchers: number;
  errorsDetected: number;
  timeSavedMinutes: number;
  monthlySeries: Array<{
    month: string;
    sales: number;
    purchases: number;
    gst: number;
  }>;
  recentVouchers: VoucherRecord[];
}
