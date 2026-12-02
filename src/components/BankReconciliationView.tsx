import React, { useEffect, useRef, useState } from 'react';
import { UploadCloud, CheckCircle2, AlertTriangle, Download, Sparkles } from 'lucide-react';
import { api, formatINR, triggerTextDownload } from '../lib/api';
import type { BankStatement, BankTransaction, Company, Ledger } from '../types';

interface BankReconciliationViewProps {
  company: Company;
  ledgers: Ledger[];
  onDataChanged: () => void;
}

export function BankReconciliationView({
  company,
  ledgers,
  onDataChanged,
}: BankReconciliationViewProps) {
  const [statements, setStatements] = useState<BankStatement[]>([]);
  const [transactions, setTransactions] = useState<BankTransaction[]>([]);
  const [selectedStmtId, setSelectedStmtId] = useState<number | null>(null);
  const [bankLedger, setBankLedger] = useState('HDFC Bank Current A/c');
  const [ledgerEdits, setLedgerEdits] = useState<Record<number, string>>({});
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  async function loadData(preferStmtId?: number) {
    try {
      const res = await api.request<{
        statements: BankStatement[];
        transactions: BankTransaction[];
      }>(`/api/companies/${company.id}/bank/statements`);
      setStatements(res.statements);
      setTransactions(res.transactions);
      const targetId = preferStmtId ?? selectedStmtId ?? res.statements[0]?.id ?? null;
      setSelectedStmtId(targetId);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  useEffect(() => {
    loadData();
  }, [company.id]);

  async function handleFileUpload(file: File) {
    setError(null);
    setUploading(true);
    try {
      const formData = new FormData();
      formData.append('file', file);
      formData.append('bankLedgerName', bankLedger);
      const res = await api.request<{ statementId: number }>(
        `/api/companies/${company.id}/bank/upload`,
        { method: 'POST', body: formData }
      );
      await loadData(res.statementId);
      onDataChanged();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setUploading(false);
    }
  }

  async function handleSampleUpload() {
    setError(null);
    setUploading(true);
    try {
      const res = await api.request<{ statementId: number }>(
        `/api/companies/${company.id}/bank/upload`,
        {
          method: 'POST',
          body: JSON.stringify({ useSampleCsv: true, bankLedgerName: bankLedger }),
        }
      );
      await loadData(res.statementId);
      onDataChanged();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setUploading(false);
    }
  }

  async function handleReconcileTx(tx: BankTransaction) {
    setError(null);
    try {
      const ledgerName = ledgerEdits[tx.id] || tx.aiSuggestedLedger || 'Indirect Expenses';
      await api.request(
        `/api/companies/${company.id}/bank/transactions/${tx.id}/reconcile`,
        {
          method: 'POST',
          body: JSON.stringify({ ledgerName }),
        }
      );
      await loadData(tx.statementId);
      onDataChanged();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  function exportReconciliationCsv() {
    const visible = selectedStmtId
      ? transactions.filter((t) => t.statementId === selectedStmtId)
      : transactions;
    const rows = [
      ['Date', 'Description', 'Reference', 'Debit', 'Credit', 'Balance', 'Status', 'Matched Voucher ID', 'Ledger'],
      ...visible.map((t) => [
        t.txDate,
        t.description,
        t.referenceNo,
        t.debit,
        t.credit,
        t.balance,
        t.matchStatus,
        t.matchedVoucherId || '',
        t.aiSuggestedLedger || '',
      ]),
    ];
    const csv = rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
    triggerTextDownload(`bank-reconciliation-${company.id}.csv`, csv, 'text/csv;charset=utf-8');
  }

  const visibleTx = selectedStmtId
    ? transactions.filter((t) => t.statementId === selectedStmtId)
    : transactions;

  const bankLedgers = ledgers.filter((l) => l.parentGroup === 'Bank Accounts');

  return (
    <div className="space-y-6">
      {/* Upload Card */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <div className="w-10 h-10 rounded-lg bg-[#EFF6FF] text-[#1D4ED8] flex items-center justify-center shrink-0">
            <UploadCloud className="w-5 h-5" />
          </div>
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900">
              Bank Statement Reconciliation (PDF, CSV, Excel)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Upload bank statements to match against TallyPrime entries, detect missing vouchers,
              and post Payment/Receipt entries directly.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <select
            value={bankLedger}
            onChange={(e) => setBankLedger(e.target.value)}
            className="px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
          >
            {(bankLedgers.length > 0 ? bankLedgers : [{ id: 0, name: 'HDFC Bank Current A/c' }]).map(
              (b) => (
                <option key={b.id} value={b.name}>
                  {b.name}
                </option>
              )
            )}
          </select>

          <input
            ref={fileRef}
            type="file"
            accept=".csv,.xlsx,.xls,.pdf,image/*"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) handleFileUpload(f);
              e.target.value = '';
            }}
          />

          <button
            type="button"
            disabled={uploading}
            onClick={handleSampleUpload}
            className="px-3.5 py-2 text-xs font-medium border border-slate-200 rounded-lg text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Sparkles className="w-3.5 h-3.5 text-[#1D4ED8]" />
            <span>Load Sample Statement</span>
          </button>

          <button
            type="button"
            disabled={uploading}
            onClick={() => fileRef.current?.click()}
            className="px-4 py-2 text-xs font-medium bg-[#0B1F3A] text-white rounded-lg hover:bg-[#13325C] whitespace-nowrap"
          >
            {uploading ? 'Extracting & Matching...' : 'Upload Statement'}
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
          {error}
        </div>
      )}

      {/* Statement Tabs + Export */}
      {statements.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {statements.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setSelectedStmtId(s.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors ${
                  selectedStmtId === s.id
                    ? 'bg-[#0B1F3A] text-white border-[#0B1F3A]'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                {s.fileName} ({s.matchedCount}/{s.totalRows} matched)
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={exportReconciliationCsv}
            className="px-3 py-1.5 text-xs font-medium border border-slate-200 bg-white rounded-lg text-slate-700 inline-flex items-center gap-1.5 hover:bg-slate-50"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export Reconciliation Report</span>
          </button>
        </div>
      )}

      {/* Transactions Grid */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {visibleTx.length === 0 ? (
          <div className="p-10 text-center text-xs text-slate-500">
            No bank transactions uploaded yet. Click &ldquo;Load Sample Statement&rdquo; or upload a
            PDF/CSV/Excel bank statement.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 font-medium">
                  <th className="py-2.5 px-4">Date</th>
                  <th className="py-2.5 px-4">Bank Description</th>
                  <th className="py-2.5 px-4">Ref #</th>
                  <th className="py-2.5 px-4 text-right">Debit</th>
                  <th className="py-2.5 px-4 text-right">Credit</th>
                  <th className="py-2.5 px-4">Match Status</th>
                  <th className="py-2.5 px-4">Tally Ledger / Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {visibleTx.map((tx) => (
                  <tr key={tx.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                      {tx.txDate}
                    </td>
                    <td className="py-3 px-4 text-slate-900 max-w-[260px]">{tx.description}</td>
                    <td className="py-3 px-4 font-mono text-slate-500 whitespace-nowrap">
                      {tx.referenceNo || '—'}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-red-700 whitespace-nowrap">
                      {tx.debit > 0 ? formatINR(tx.debit) : '—'}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-emerald-700 whitespace-nowrap">
                      {tx.credit > 0 ? formatINR(tx.credit) : '—'}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      {tx.matchStatus === 'matched' ? (
                        <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Matched (Vch #{tx.matchedVoucherId})</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-amber-700 font-medium">
                          <AlertTriangle className="w-3.5 h-3.5" />
                          <span>Missing in Tally</span>
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4">
                      {tx.matchStatus === 'matched' ? (
                        <span className="text-slate-600">{tx.aiSuggestedLedger}</span>
                      ) : (
                        <div className="flex items-center gap-2">
                          <input
                            type="text"
                            value={ledgerEdits[tx.id] ?? tx.aiSuggestedLedger ?? ''}
                            onChange={(e) =>
                              setLedgerEdits({ ...ledgerEdits, [tx.id]: e.target.value })
                            }
                            className="px-2 py-1 text-xs border border-slate-200 rounded w-44"
                          />
                          <button
                            type="button"
                            onClick={() => handleReconcileTx(tx)}
                            className="px-2.5 py-1 text-xs font-medium bg-[#0B1F3A] text-white rounded hover:bg-[#13325C] whitespace-nowrap"
                          >
                            Create Voucher
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
