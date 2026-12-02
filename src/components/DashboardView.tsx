import React from 'react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Legend,
} from 'recharts';
import { ArrowUpRight, CheckCircle2, Clock, AlertTriangle, Link2Off, Link2 } from 'lucide-react';
import { formatINR } from '../lib/api';
import type { Company, DashboardSummary } from '../types';

interface DashboardViewProps {
  company: Company;
  summary: DashboardSummary | null;
  loading: boolean;
  onNavigate: (tab: string) => void;
}

export function DashboardView({ company, summary, loading, onNavigate }: DashboardViewProps) {
  if (loading && !summary) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="h-24 bg-white border border-slate-200 rounded-xl animate-pulse" />
          ))}
        </div>
        <div className="h-80 bg-white border border-slate-200 rounded-xl animate-pulse" />
      </div>
    );
  }

  const data = summary || {
    totalSales: 0,
    totalPurchases: 0,
    receivables: 0,
    payables: 0,
    outputGst: 0,
    inputGst: 0,
    netGst: 0,
    billsProcessed: 0,
    confirmedVouchers: 0,
    queuedVouchers: 0,
    errorsDetected: 0,
    timeSavedMinutes: 0,
    monthlySeries: [],
    recentVouchers: [],
  };

  const kpis = [
    {
      label: 'Total Sales',
      value: formatINR(data.totalSales),
      sub: `Output GST ${formatINR(data.outputGst)}`,
    },
    {
      label: 'Total Purchases',
      value: formatINR(data.totalPurchases),
      sub: `Input ITC ${formatINR(data.inputGst)}`,
    },
    {
      label: 'Outstanding Receivables',
      value: formatINR(data.receivables),
      sub: 'Unpaid customer invoices',
      action: () => onNavigate('reminders'),
    },
    {
      label: 'Outstanding Payables',
      value: formatINR(data.payables),
      sub: 'Pending supplier dues',
    },
    {
      label: 'Net GST Liability',
      value: formatINR(data.netGst),
      sub: data.netGst >= 0 ? 'Net tax payable' : 'Excess ITC credit',
      action: () => onNavigate('gst'),
    },
    {
      label: 'Bills Processed',
      value: String(data.billsProcessed),
      sub: `${data.confirmedVouchers} confirmed · ${data.queuedVouchers} queued`,
      action: () => onNavigate('scanner'),
    },
    {
      label: 'Errors & Mismatches',
      value: String(data.errorsDetected),
      sub: data.errorsDetected > 0 ? 'Review flagged items' : 'All checks clean',
      highlight: data.errorsDetected > 0 ? 'text-red-600' : 'text-emerald-700',
    },
    {
      label: 'Time Saved via AI',
      value: `${(data.timeSavedMinutes / 60).toFixed(1)} hrs`,
      sub: `${data.timeSavedMinutes} mins automated`,
    },
  ];

  return (
    <div className="space-y-6">
      {/* Feature Connectivity & Readiness Banner */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-start sm:items-center gap-3">
          {company.connectorStatus === 'connected' ? (
            <Link2 className="w-5 h-5 text-emerald-600 shrink-0" />
          ) : (
            <Link2Off className="w-5 h-5 text-amber-600 shrink-0" />
          )}
          <div>
            <div className="text-sm font-semibold text-slate-900">
              {company.connectorStatus === 'connected'
                ? `TallyPrime Desktop Connector Online (${company.connectorHost || 'Local PC'})`
                : 'TallyPrime Desktop Connector Offline — Configuration Required for Direct Posting'}
            </div>
            <div className="text-xs text-slate-500 mt-0.5 flex flex-wrap items-center gap-x-2">
              <span>AI Bill OCR: Connected</span>
              <span aria-hidden="true">·</span>
              <span>GST & Duplicate Engine: Active</span>
              <span aria-hidden="true">·</span>
              <span>
                TallyPrime XML Bridge:{' '}
                {company.connectorStatus === 'connected'
                  ? `Synced ${company.lastSyncedAt || 'just now'}`
                  : `Download connector agent to bridge localhost:${company.tallyPort}`}
              </span>
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => onNavigate('connector')}
            className="px-3.5 py-2 text-xs font-medium border border-slate-200 rounded-lg text-slate-700 hover:bg-slate-50 whitespace-nowrap"
          >
            {company.connectorStatus === 'connected' ? 'Manage Connector' : 'Configure Tally Connector'}
          </button>
          <button
            type="button"
            onClick={() => onNavigate('scanner')}
            className="px-3.5 py-2 text-xs font-medium bg-[#0B1F3A] text-white rounded-lg hover:bg-[#13325C] whitespace-nowrap"
          >
            Scan Purchase / Sales Bill
          </button>
        </div>
      </div>

      {/* 8-Metric Financial KPI Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {kpis.map((kpi) => (
          <div
            key={kpi.label}
            onClick={kpi.action}
            className={`bg-white border border-slate-200 rounded-xl p-4 transition-colors ${
              kpi.action ? 'cursor-pointer hover:border-blue-300' : ''
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-500">{kpi.label}</span>
              {kpi.action && <ArrowUpRight className="w-3.5 h-3.5 text-slate-400" />}
            </div>
            <div
              className={`mt-2 text-xl font-semibold font-mono tabular-nums ${
                kpi.highlight || 'text-slate-900'
              }`}
            >
              {kpi.value}
            </div>
            <div className="mt-1 text-xs text-slate-500">{kpi.sub}</div>
          </div>
        ))}
      </div>

      {/* Chart + Quick Workflows */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="font-display text-base font-semibold text-slate-900">
                Monthly Sales, Purchases & GST Volume
              </h3>
              <p className="text-xs text-slate-500">
                Aggregated from approved and confirmed TallyPrime vouchers
              </p>
            </div>
          </div>
          {data.monthlySeries.length === 0 ? (
            <div className="h-64 flex flex-col items-center justify-center text-center border border-dashed border-slate-200 rounded-lg p-6">
              <p className="text-sm font-medium text-slate-700">No voucher activity recorded yet</p>
              <p className="text-xs text-slate-500 mt-1">
                Scan a bill or create a voucher to populate monthly accounting analytics.
              </p>
              <button
                type="button"
                onClick={() => onNavigate('scanner')}
                className="mt-4 px-4 py-2 text-xs font-medium bg-[#0B1F3A] text-white rounded-lg"
              >
                Scan First Bill
              </button>
            </div>
          ) : (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.monthlySeries} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                  <XAxis dataKey="month" tick={{ fontSize: 12, fill: '#64748B' }} />
                  <YAxis
                    tick={{ fontSize: 11, fill: '#64748B' }}
                    tickFormatter={(v) => `₹${Math.round(v / 1000)}k`}
                  />
                  <Tooltip
                    formatter={(val) => formatINR(Number(val ?? 0))}
                    contentStyle={{
                      borderRadius: '8px',
                      border: '1px solid #E2E8F0',
                      fontSize: '12px',
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: '12px' }} />
                  <Bar dataKey="sales" name="Sales" fill="#0B1F3A" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="purchases" name="Purchases" fill="#2563EB" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="gst" name="Total GST" fill="#94A3B8" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        {/* Automation Health Summary */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between">
          <div>
            <h3 className="font-display text-base font-semibold text-slate-900">
              Accounting Pipeline Status
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Verification checkpoints across vouchers and compliance
            </p>

            <div className="mt-5 divide-y divide-slate-100 text-sm">
              <div className="py-3 flex items-center justify-between">
                <span className="text-slate-600">Confirmed in TallyPrime</span>
                <span className="font-mono tabular-nums font-semibold text-emerald-700">
                  {data.confirmedVouchers}
                </span>
              </div>
              <div className="py-3 flex items-center justify-between">
                <span className="text-slate-600">Queued for Connector</span>
                <span className="font-mono tabular-nums font-semibold text-amber-700">
                  {data.queuedVouchers}
                </span>
              </div>
              <div className="py-3 flex items-center justify-between">
                <span className="text-slate-600">GST Output vs Input</span>
                <span className="font-mono tabular-nums font-medium text-slate-900">
                  {formatINR(data.outputGst)} / {formatINR(data.inputGst)}
                </span>
              </div>
              <div className="py-3 flex items-center justify-between">
                <span className="text-slate-600">Detected Exceptions</span>
                <span className="font-mono tabular-nums font-semibold text-slate-900">
                  {data.errorsDetected}
                </span>
              </div>
            </div>
          </div>

          <div className="mt-4 pt-4 border-t border-slate-100 grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => onNavigate('bank')}
              className="py-2 px-3 text-xs font-medium border border-slate-200 rounded-lg text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              Reconcile Bank
            </button>
            <button
              type="button"
              onClick={() => onNavigate('assistant')}
              className="py-2 px-3 text-xs font-medium bg-[#EFF6FF] text-[#1D4ED8] rounded-lg hover:bg-blue-100 whitespace-nowrap"
            >
              Ask AI Assistant
            </button>
          </div>
        </div>
      </div>

      {/* Recent Vouchers Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
          <div>
            <h3 className="font-display text-base font-semibold text-slate-900">Recent Vouchers</h3>
            <p className="text-xs text-slate-500">
              Latest entries with explicit TallyPrime confirmation state
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('vouchers')}
            className="text-xs font-medium text-[#1D4ED8] hover:underline whitespace-nowrap"
          >
            View All Vouchers
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-100 bg-slate-50/70 text-xs font-medium text-slate-500">
                <th className="py-2.5 px-4">Date</th>
                <th className="py-2.5 px-4">Voucher #</th>
                <th className="py-2.5 px-4">Type</th>
                <th className="py-2.5 px-4">Party Ledger</th>
                <th className="py-2.5 px-4 text-right">Amount</th>
                <th className="py-2.5 px-4">TallyPrime Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {data.recentVouchers.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-500">
                    No vouchers created yet.
                  </td>
                </tr>
              ) : (
                data.recentVouchers.map((v) => (
                  <tr key={v.id} className="hover:bg-slate-50/60">
                    <td className="py-3 px-4 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                      {v.voucherDate}
                    </td>
                    <td className="py-3 px-4 font-mono font-medium text-slate-900 whitespace-nowrap">
                      {v.voucherNumber}
                    </td>
                    <td className="py-3 px-4 text-slate-700 whitespace-nowrap">{v.voucherType}</td>
                    <td className="py-3 px-4 text-slate-800 max-w-[240px] truncate">
                      {v.partyLedgerName}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-medium text-slate-900 whitespace-nowrap">
                      {formatINR(v.totalAmount)}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      {v.tallyConfirmed ? (
                        <span className="inline-flex items-center gap-1.5 text-emerald-700 font-medium">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Confirmed in Tally</span>
                        </span>
                      ) : v.tallyStatus === 'failed' ? (
                        <span className="inline-flex items-center gap-1.5 text-red-600 font-medium">
                          <AlertTriangle className="w-3.5 h-3.5" />
                          <span>Tally Error</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 text-amber-700 font-medium">
                          <Clock className="w-3.5 h-3.5" />
                          <span>Queued for Connector</span>
                        </span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
