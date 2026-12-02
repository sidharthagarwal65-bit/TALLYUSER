import React, { useEffect, useState } from 'react';
import { CheckCircle2, Clock, AlertTriangle, Download, Code2, Plus } from 'lucide-react';
import { api, formatINR, triggerTextDownload } from '../lib/api';
import type { Company, Ledger, VoucherRecord, VoucherType } from '../types';

interface VouchersViewProps {
  company: Company;
  ledgers: Ledger[];
  onDataChanged: () => void;
}

const VOUCHER_TYPES: VoucherType[] = [
  'Purchase',
  'Sales',
  'Receipt',
  'Payment',
  'Journal',
  'Debit Note',
  'Credit Note',
];

export function VouchersView({ company, ledgers, onDataChanged }: VouchersViewProps) {
  const [vouchers, setVouchers] = useState<VoucherRecord[]>([]);
  const [filterType, setFilterType] = useState<string>('ALL');
  const [xmlVoucher, setXmlVoucher] = useState<VoucherRecord | null>(null);
  const [confirmVoucher, setConfirmVoucher] = useState<VoucherRecord | null>(null);
  const [manualNumber, setManualNumber] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState({
    voucherType: 'Purchase' as VoucherType,
    voucherNumber: '',
    voucherDate: new Date().toISOString().slice(0, 10),
    partyLedgerName: '',
    partyGstin: '',
    narration: '',
    taxableAmount: 0,
    cgstAmount: 0,
    sgstAmount: 0,
    igstAmount: 0,
  });
  const [error, setError] = useState<string | null>(null);

  async function loadVouchers() {
    try {
      const res = await api.request<{ vouchers: VoucherRecord[] }>(
        `/api/companies/${company.id}/vouchers`
      );
      setVouchers(res.vouchers);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  useEffect(() => {
    loadVouchers();
  }, [company.id]);

  async function handleCreateVoucher(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await api.request(`/api/companies/${company.id}/vouchers`, {
        method: 'POST',
        body: JSON.stringify(form),
      });
      setCreateOpen(false);
      setForm({
        voucherType: 'Purchase',
        voucherNumber: '',
        voucherDate: new Date().toISOString().slice(0, 10),
        partyLedgerName: '',
        partyGstin: '',
        narration: '',
        taxableAmount: 0,
        cgstAmount: 0,
        sgstAmount: 0,
        igstAmount: 0,
      });
      await loadVouchers();
      onDataChanged();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function handleTogglePaymentStatus(v: VoucherRecord) {
    const next = v.paymentStatus === 'paid' ? 'unpaid' : 'paid';
    await api.request(`/api/companies/${company.id}/vouchers/${v.id}/payment-status`, {
      method: 'PATCH',
      body: JSON.stringify({ paymentStatus: next }),
    });
    await loadVouchers();
    onDataChanged();
  }

  async function handleConfirmManual(e: React.FormEvent) {
    e.preventDefault();
    if (!confirmVoucher) return;
    await api.request(
      `/api/companies/${company.id}/vouchers/${confirmVoucher.id}/confirm-manual`,
      {
        method: 'POST',
        body: JSON.stringify({ tallyVoucherNumber: manualNumber }),
      }
    );
    setConfirmVoucher(null);
    await loadVouchers();
    onDataChanged();
  }

  const filtered =
    filterType === 'ALL' ? vouchers : vouchers.filter((v) => v.voucherType === filterType);

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
          <button
            type="button"
            onClick={() => setFilterType('ALL')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              filterType === 'ALL' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
            }`}
          >
            All ({vouchers.length})
          </button>
          {VOUCHER_TYPES.map((vt) => (
            <button
              key={vt}
              type="button"
              onClick={() => setFilterType(vt)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                filterType === vt ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
              }`}
            >
              {vt}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() => setCreateOpen(true)}
          className="px-3.5 py-2 text-xs font-medium bg-[#0B1F3A] hover:bg-[#13325C] text-white rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>New Manual Voucher</span>
        </button>
      </div>

      {error && (
        <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
          {error}
        </div>
      )}

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-500">
                <th className="py-2.5 px-4">Date</th>
                <th className="py-2.5 px-4">Voucher #</th>
                <th className="py-2.5 px-4">Type</th>
                <th className="py-2.5 px-4">Party Ledger</th>
                <th className="py-2.5 px-4 text-right">Taxable</th>
                <th className="py-2.5 px-4 text-right">GST</th>
                <th className="py-2.5 px-4 text-right">Total</th>
                <th className="py-2.5 px-4">Settlement</th>
                <th className="py-2.5 px-4">TallyPrime</th>
                <th className="py-2.5 px-4 text-right">XML / Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={10} className="py-10 text-center text-slate-500">
                    No vouchers match this filter.
                  </td>
                </tr>
              ) : (
                filtered.map((v) => (
                  <tr key={v.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                      {v.voucherDate}
                    </td>
                    <td className="py-3 px-4 font-mono font-medium text-slate-900 whitespace-nowrap">
                      {v.voucherNumber}
                    </td>
                    <td className="py-3 px-4 text-slate-700 whitespace-nowrap">{v.voucherType}</td>
                    <td className="py-3 px-4 text-slate-900 max-w-[200px] truncate">
                      {v.partyLedgerName}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                      {formatINR(v.taxableAmount)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-600 whitespace-nowrap">
                      {formatINR(v.cgstAmount + v.sgstAmount + v.igstAmount)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                      {formatINR(v.totalAmount)}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => handleTogglePaymentStatus(v)}
                        className={`text-xs font-medium underline ${
                          v.paymentStatus === 'paid' ? 'text-emerald-700' : 'text-amber-700'
                        }`}
                      >
                        {v.paymentStatus === 'paid' ? 'Paid' : 'Pending'}
                      </button>
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      {v.tallyConfirmed ? (
                        <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Confirmed</span>
                        </span>
                      ) : v.tallyStatus === 'failed' ? (
                        <span className="inline-flex items-center gap-1 text-red-600 font-medium">
                          <AlertTriangle className="w-3.5 h-3.5" />
                          <span>Failed</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-amber-700 font-medium">
                          <Clock className="w-3.5 h-3.5" />
                          <span>Queued</span>
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap space-x-2">
                      {v.tallyXml && (
                        <button
                          type="button"
                          onClick={() => setXmlVoucher(v)}
                          className="text-[#1D4ED8] hover:underline font-medium inline-flex items-center gap-1"
                        >
                          <Code2 className="w-3.5 h-3.5" />
                          <span>XML</span>
                        </button>
                      )}
                      {!v.tallyConfirmed && (
                        <button
                          type="button"
                          onClick={() => {
                            setConfirmVoucher(v);
                            setManualNumber(v.voucherNumber);
                          }}
                          className="text-slate-700 hover:underline font-medium"
                        >
                          Confirm
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Create Manual Voucher Modal */}
      {createOpen && (
        <div className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateVoucher}
            className="bg-white rounded-xl border border-slate-200 max-w-lg w-full p-6 space-y-4"
          >
            <h3 className="font-display text-base font-semibold text-slate-900">
              Create TallyPrime Voucher
            </h3>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block font-medium text-slate-600 mb-1">Voucher Type</label>
                <select
                  value={form.voucherType}
                  onChange={(e) =>
                    setForm({ ...form, voucherType: e.target.value as VoucherType })
                  }
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white"
                >
                  {VOUCHER_TYPES.map((vt) => (
                    <option key={vt} value={vt}>
                      {vt}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-medium text-slate-600 mb-1">Voucher Number</label>
                <input
                  type="text"
                  required
                  value={form.voucherNumber}
                  onChange={(e) => setForm({ ...form, voucherNumber: e.target.value })}
                  placeholder="VCH-2026-001"
                  className="w-full px-3 py-2 font-mono border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-600 mb-1">Voucher Date</label>
                <input
                  type="date"
                  required
                  value={form.voucherDate}
                  onChange={(e) => setForm({ ...form, voucherDate: e.target.value })}
                  className="w-full px-3 py-2 font-mono border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-600 mb-1">Party Ledger</label>
                <input
                  type="text"
                  list="tally-ledger-options"
                  required
                  value={form.partyLedgerName}
                  onChange={(e) => setForm({ ...form, partyLedgerName: e.target.value })}
                  placeholder="Select or type ledger"
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                />
                <datalist id="tally-ledger-options">
                  {ledgers.map((l) => (
                    <option key={l.id} value={l.name} />
                  ))}
                </datalist>
              </div>
              <div>
                <label className="block font-medium text-slate-600 mb-1">Taxable Amount</label>
                <input
                  type="number"
                  step="0.01"
                  required
                  value={form.taxableAmount}
                  onChange={(e) => setForm({ ...form, taxableAmount: Number(e.target.value) })}
                  className="w-full px-3 py-2 font-mono tabular-nums border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-600 mb-1">CGST</label>
                <input
                  type="number"
                  step="0.01"
                  value={form.cgstAmount}
                  onChange={(e) => setForm({ ...form, cgstAmount: Number(e.target.value) })}
                  className="w-full px-3 py-2 font-mono tabular-nums border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-600 mb-1">SGST</label>
                <input
                  type="number"
                  step="0.01"
                  value={form.sgstAmount}
                  onChange={(e) => setForm({ ...form, sgstAmount: Number(e.target.value) })}
                  className="w-full px-3 py-2 font-mono tabular-nums border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-600 mb-1">IGST</label>
                <input
                  type="number"
                  step="0.01"
                  value={form.igstAmount}
                  onChange={(e) => setForm({ ...form, igstAmount: Number(e.target.value) })}
                  className="w-full px-3 py-2 font-mono tabular-nums border border-slate-200 rounded-lg"
                />
              </div>
              <div className="col-span-2">
                <label className="block font-medium text-slate-600 mb-1">Narration</label>
                <input
                  type="text"
                  value={form.narration}
                  onChange={(e) => setForm({ ...form, narration: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="px-3.5 py-2 text-xs font-medium border border-slate-200 rounded-lg text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-medium bg-[#0B1F3A] text-white rounded-lg"
              >
                Generate XML & Queue for Tally
              </button>
            </div>
          </form>
        </div>
      )}

      {/* XML Modal */}
      {xmlVoucher && (
        <div className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 max-w-3xl w-full p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="font-display text-sm font-semibold text-slate-900">
                TallyPrime XML — {xmlVoucher.voucherType} #{xmlVoucher.voucherNumber}
              </h3>
              <button
                type="button"
                onClick={() => setXmlVoucher(null)}
                className="text-xs text-slate-500 hover:text-slate-900"
              >
                Close
              </button>
            </div>
            <pre className="bg-slate-900 text-slate-100 p-4 rounded-lg text-[11px] font-mono overflow-auto max-h-96">
              {xmlVoucher.tallyXml}
            </pre>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() =>
                  triggerTextDownload(
                    `tally-${xmlVoucher.voucherNumber}.xml`,
                    xmlVoucher.tallyXml,
                    'application/xml'
                  )
                }
                className="px-3.5 py-2 text-xs font-medium bg-[#0B1F3A] text-white rounded-lg inline-flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download XML</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirm Manual Import Modal */}
      {confirmVoucher && (
        <div className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4">
          <form
            onSubmit={handleConfirmManual}
            className="bg-white rounded-xl border border-slate-200 max-w-md w-full p-5 space-y-4"
          >
            <h3 className="font-display text-sm font-semibold text-slate-900">
              Confirm TallyPrime Voucher Number
            </h3>
            <p className="text-xs text-slate-600">
              Enter the voucher number assigned by TallyPrime after importing the XML.
            </p>
            <input
              type="text"
              required
              value={manualNumber}
              onChange={(e) => setManualNumber(e.target.value)}
              className="w-full px-3 py-2 font-mono text-sm border border-slate-200 rounded-lg"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmVoucher(null)}
                className="px-3.5 py-2 text-xs border border-slate-200 rounded-lg"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-3.5 py-2 text-xs bg-[#0B1F3A] text-white rounded-lg font-medium"
              >
                Confirm in TallyMate
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
