import React, { useEffect, useState } from 'react';
import { ShieldCheck, AlertTriangle, Download, Search } from 'lucide-react';
import { api, formatINR, triggerTextDownload } from '../lib/api';
import type { Company, VoucherRecord } from '../types';

interface GstSummaryResponse {
  gstr1: { taxable: number; cgst: number; sgst: number; igst: number; total: number };
  gstr2b: { taxable: number; cgst: number; sgst: number; igst: number; total: number };
  salesVouchers: VoucherRecord[];
  purchaseVouchers: VoucherRecord[];
  hsnSummary: Array<{
    hsnCode: string;
    description: string;
    taxable: number;
    cgst: number;
    sgst: number;
    igst: number;
    qty: number;
  }>;
  itcAlerts: Array<{
    voucherNumber: string;
    party: string;
    issue: string;
    amount: number;
  }>;
}

export function GstComplianceView({ company }: { company: Company }) {
  const [data, setData] = useState<GstSummaryResponse | null>(null);
  const [gstinInput, setGstinInput] = useState(company.gstin || '');
  const [gstinResult, setGstinResult] = useState<{
    valid: boolean;
    stateCode: string | null;
    stateName: string | null;
    error?: string;
  } | null>(null);

  useEffect(() => {
    api
      .request<GstSummaryResponse>(`/api/companies/${company.id}/gst/summary`)
      .then(setData)
      .catch(console.error);
  }, [company.id]);

  async function handleValidateGstin(e: React.FormEvent) {
    e.preventDefault();
    const res = await api.request<{
      valid: boolean;
      stateCode: string | null;
      stateName: string | null;
      error?: string;
    }>('/api/gst/validate-gstin', {
      method: 'POST',
      body: JSON.stringify({ gstin: gstinInput }),
    });
    setGstinResult(res);
  }

  function exportGstCsv() {
    if (!data) return;
    const rows = [
      ['Return', 'Voucher #', 'Date', 'Party', 'GSTIN', 'Taxable', 'CGST', 'SGST', 'IGST', 'Total'],
      ...data.salesVouchers.map((v) => [
        'GSTR-1 (Sales)',
        v.voucherNumber,
        v.voucherDate,
        v.partyLedgerName,
        v.partyGstin,
        v.taxableAmount,
        v.cgstAmount,
        v.sgstAmount,
        v.igstAmount,
        v.totalAmount,
      ]),
      ...data.purchaseVouchers.map((v) => [
        'GSTR-2B (Purchase)',
        v.voucherNumber,
        v.voucherDate,
        v.partyLedgerName,
        v.partyGstin,
        v.taxableAmount,
        v.cgstAmount,
        v.sgstAmount,
        v.igstAmount,
        v.totalAmount,
      ]),
    ];
    const csv = rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
    triggerTextDownload(`gst-summary-${company.id}.csv`, csv, 'text/csv;charset=utf-8');
  }

  const outTax = data ? data.gstr1.cgst + data.gstr1.sgst + data.gstr1.igst : 0;
  const inTax = data ? data.gstr2b.cgst + data.gstr2b.sgst + data.gstr2b.igst : 0;
  const netTax = outTax - inTax;

  return (
    <div className="space-y-6">
      {/* Header + GSTIN Validator */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-base font-semibold text-slate-900">
            GST Reconciliation & ITC Compliance
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Output GST (GSTR-1) vs Input Tax Credit (Purchases), HSN summary, and GSTIN verification
          </p>
        </div>

        <form onSubmit={handleValidateGstin} className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              value={gstinInput}
              onChange={(e) => setGstinInput(e.target.value.toUpperCase())}
              placeholder="Verify 15-digit GSTIN"
              className="pl-8 pr-3 py-1.5 text-xs font-mono border border-slate-200 rounded-lg w-52"
            />
          </div>
          <button
            type="submit"
            className="px-3.5 py-1.5 text-xs font-medium bg-[#0B1F3A] text-white rounded-lg whitespace-nowrap"
          >
            Validate GSTIN
          </button>
          <button
            type="button"
            onClick={exportGstCsv}
            className="px-3.5 py-1.5 text-xs font-medium border border-slate-200 text-slate-700 rounded-lg inline-flex items-center gap-1.5 hover:bg-slate-50 whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export GST CSV</span>
          </button>
        </form>
      </div>

      {gstinResult && (
        <div
          className={`p-3.5 rounded-xl border text-xs flex items-center gap-2 ${
            gstinResult.valid
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-red-50 border-red-200 text-red-700'
          }`}
        >
          {gstinResult.valid ? (
            <>
              <ShieldCheck className="w-4 h-4 shrink-0" />
              <span>
                Valid GSTIN · State Code <strong className="font-mono">{gstinResult.stateCode}</strong>{' '}
                ({gstinResult.stateName})
              </span>
            </>
          ) : (
            <>
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{gstinResult.error}</span>
            </>
          )}
        </div>
      )}

      {/* Tax Summary Strip */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500">Output GST Liability (GSTR-1 Sales)</div>
          <div className="mt-2 text-2xl font-semibold font-mono tabular-nums text-slate-900">
            {formatINR(outTax)}
          </div>
          <div className="mt-2 text-xs text-slate-500 font-mono tabular-nums">
            CGST {formatINR(data?.gstr1.cgst)} · SGST {formatINR(data?.gstr1.sgst)} · IGST{' '}
            {formatINR(data?.gstr1.igst)}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500">Eligible Input ITC (Purchases)</div>
          <div className="mt-2 text-2xl font-semibold font-mono tabular-nums text-slate-900">
            {formatINR(inTax)}
          </div>
          <div className="mt-2 text-xs text-slate-500 font-mono tabular-nums">
            CGST {formatINR(data?.gstr2b.cgst)} · SGST {formatINR(data?.gstr2b.sgst)} · IGST{' '}
            {formatINR(data?.gstr2b.igst)}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500">Net GST Payable / Credit</div>
          <div
            className={`mt-2 text-2xl font-semibold font-mono tabular-nums ${
              netTax > 0 ? 'text-[#0B1F3A]' : 'text-emerald-700'
            }`}
          >
            {formatINR(Math.abs(netTax))}
          </div>
          <div className="mt-2 text-xs text-slate-500">
            {netTax > 0 ? 'Net cash outflow after ITC set-off' : 'Net carried-forward ITC balance'}
          </div>
        </div>
      </div>

      {/* ITC Risk Alerts */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-100">
          <h3 className="font-display text-sm font-semibold text-slate-900">
            ITC Error & Mismatch Alerts ({data?.itcAlerts.length ?? 0})
          </h3>
        </div>
        {!data || data.itcAlerts.length === 0 ? (
          <div className="p-6 text-xs text-emerald-700 flex items-center gap-2">
            <ShieldCheck className="w-4 h-4" />
            <span>No GSTIN or intra/inter-state ITC mismatches found across purchase vouchers.</span>
          </div>
        ) : (
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 font-medium">
                <th className="py-2.5 px-4">Voucher #</th>
                <th className="py-2.5 px-4">Supplier</th>
                <th className="py-2.5 px-4">Compliance Issue</th>
                <th className="py-2.5 px-4 text-right">ITC at Risk</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.itcAlerts.map((a, idx) => (
                <tr key={idx}>
                  <td className="py-3 px-4 font-mono font-medium">{a.voucherNumber}</td>
                  <td className="py-3 px-4">{a.party}</td>
                  <td className="py-3 px-4 text-red-700">{a.issue}</td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold">
                    {formatINR(a.amount)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* HSN Summary */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-100">
          <h3 className="font-display text-sm font-semibold text-slate-900">
            HSN / SAC Wise Summary (GSTR-1 Table 12)
          </h3>
        </div>
        {!data || data.hsnSummary.length === 0 ? (
          <div className="p-6 text-xs text-slate-500">
            Scan bills with line-item HSN codes to populate the HSN summary table.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 font-medium">
                  <th className="py-2.5 px-4">HSN / SAC</th>
                  <th className="py-2.5 px-4">Sample Description</th>
                  <th className="py-2.5 px-4 text-right">Qty</th>
                  <th className="py-2.5 px-4 text-right">Taxable Value</th>
                  <th className="py-2.5 px-4 text-right">CGST</th>
                  <th className="py-2.5 px-4 text-right">SGST</th>
                  <th className="py-2.5 px-4 text-right">IGST</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.hsnSummary.map((h) => (
                  <tr key={h.hsnCode}>
                    <td className="py-3 px-4 font-mono font-semibold text-slate-900">{h.hsnCode}</td>
                    <td className="py-3 px-4 text-slate-700">{h.description}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">{h.qty}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">{formatINR(h.taxable)}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">{formatINR(h.cgst)}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">{formatINR(h.sgst)}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">{formatINR(h.igst)}</td>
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
