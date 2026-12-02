import React, { useEffect, useState } from 'react';
import { MessageSquare, Send, Copy, CheckCircle2, Sparkles } from 'lucide-react';
import { api, formatINR } from '../lib/api';
import type { Company, PaymentReminder, VoucherRecord } from '../types';

interface RemindersViewProps {
  company: Company;
  onDataChanged: () => void;
}

export function RemindersView({ company, onDataChanged }: RemindersViewProps) {
  const [overdue, setOverdue] = useState<Array<{ voucher: VoucherRecord; daysOverdue: number }>>([]);
  const [reminders, setReminders] = useState<PaymentReminder[]>([]);
  const [generatingId, setGeneratingId] = useState<number | null>(null);
  const [activeDraft, setActiveDraft] = useState<PaymentReminder | null>(null);
  const [editedMsg, setEditedMsg] = useState('');
  const [phoneInput, setPhoneInput] = useState('');
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function loadReminders() {
    try {
      const res = await api.request<{
        overdueInvoices: Array<{ voucher: VoucherRecord; daysOverdue: number }>;
        reminders: PaymentReminder[];
      }>(`/api/companies/${company.id}/reminders`);
      setOverdue(res.overdueInvoices);
      setReminders(res.reminders);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  useEffect(() => {
    setActiveDraft(null);
    loadReminders();
  }, [company.id]);

  async function handleGenerate(voucherId: number, channel: 'whatsapp' | 'email') {
    setError(null);
    setGeneratingId(voucherId);
    try {
      const res = await api.request<{ reminder: PaymentReminder }>(
        `/api/companies/${company.id}/reminders/generate`,
        {
          method: 'POST',
          body: JSON.stringify({ voucherId, channel, contactInfo: phoneInput }),
        }
      );
      setActiveDraft(res.reminder);
      setEditedMsg(res.reminder.messageText);
      await loadReminders();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setGeneratingId(null);
    }
  }

  async function handleMarkSent(reminderId: number) {
    await api.request(`/api/companies/${company.id}/reminders/${reminderId}/mark-sent`, {
      method: 'POST',
    });
    if (activeDraft?.id === reminderId) {
      setActiveDraft({ ...activeDraft, status: 'sent' });
    }
    await loadReminders();
  }

  async function handleMarkPaid(voucherId: number) {
    await api.request(`/api/companies/${company.id}/vouchers/${voucherId}/payment-status`, {
      method: 'PATCH',
      body: JSON.stringify({ paymentStatus: 'paid' }),
    });
    await loadReminders();
    onDataChanged();
  }

  function handleCopy() {
    navigator.clipboard.writeText(editedMsg);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  const whatsappHref = activeDraft
    ? `https://wa.me/${phoneInput.replace(/[^0-9]/g, '')}?text=${encodeURIComponent(editedMsg)}`
    : '#';

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-base font-semibold text-slate-900">
            Payment Reminder Automation
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Identify overdue customer receivables, generate tailored WhatsApp/Email reminders, and
            track collections.
          </p>
        </div>
        <div className="text-xs font-mono tabular-nums text-slate-700">
          {overdue.length} pending receivable{overdue.length === 1 ? '' : 's'}
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Overdue Receivables Table */}
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-100">
            <h3 className="font-display text-sm font-semibold text-slate-900">
              Pending & Overdue Customer Invoices
            </h3>
          </div>
          {overdue.length === 0 ? (
            <div className="p-8 text-center text-xs text-emerald-700">
              All sales invoices are marked paid. No pending receivables.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {overdue.map(({ voucher, daysOverdue }) => (
                <div key={voucher.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <div className="text-sm font-semibold text-slate-900">
                      {voucher.partyLedgerName}
                    </div>
                    <div className="mt-1 text-xs text-slate-500 flex flex-wrap items-center gap-1.5">
                      <span className="font-mono">{voucher.voucherNumber}</span>
                      <span aria-hidden="true">·</span>
                      <span>Due {voucher.dueDate || voucher.voucherDate}</span>
                      <span aria-hidden="true">·</span>
                      <span className={daysOverdue > 0 ? 'text-red-600 font-medium' : 'text-amber-700'}>
                        {daysOverdue > 0 ? `${daysOverdue} days overdue` : 'Due soon'}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <span className="font-mono tabular-nums text-sm font-semibold text-slate-900 mr-2">
                      {formatINR(voucher.totalAmount)}
                    </span>
                    <button
                      type="button"
                      disabled={generatingId === voucher.id}
                      onClick={() => handleGenerate(voucher.id, 'whatsapp')}
                      className="px-3 py-1.5 text-xs font-medium bg-[#0B1F3A] text-white rounded-lg hover:bg-[#13325C] inline-flex items-center gap-1.5 whitespace-nowrap"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>{generatingId === voucher.id ? 'Drafting...' : 'WhatsApp Draft'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleMarkPaid(voucher.id)}
                      className="px-2.5 py-1.5 text-xs font-medium border border-slate-200 text-slate-700 rounded-lg hover:bg-slate-50 whitespace-nowrap"
                    >
                      Mark Paid
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Reminder Composer */}
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
            <MessageSquare className="w-4 h-4 text-[#1D4ED8]" />
            <h3 className="font-display text-sm font-semibold text-slate-900">
              WhatsApp & Email Reminder Composer
            </h3>
          </div>

          {activeDraft ? (
            <div className="space-y-3">
              <div className="text-xs text-slate-600">
                To <strong className="text-slate-900">{activeDraft.partyName}</strong> ·{' '}
                <span className="font-mono">{formatINR(activeDraft.amountDue)}</span>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Customer WhatsApp Number (with country code, e.g. 919820012345)
                </label>
                <input
                  type="text"
                  value={phoneInput}
                  onChange={(e) => setPhoneInput(e.target.value)}
                  placeholder="9198XXXXXXXX"
                  className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-lg"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Reminder Message
                </label>
                <textarea
                  rows={6}
                  value={editedMsg}
                  onChange={(e) => setEditedMsg(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg leading-relaxed"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <a
                  href={whatsappHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => handleMarkSent(activeDraft.id)}
                  className="px-3.5 py-2 text-xs font-medium bg-emerald-700 hover:bg-emerald-800 text-white rounded-lg inline-flex items-center gap-1.5"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>Open in WhatsApp</span>
                </a>
                <button
                  type="button"
                  onClick={handleCopy}
                  className="px-3 py-2 text-xs font-medium border border-slate-200 rounded-lg text-slate-700 inline-flex items-center gap-1.5 hover:bg-slate-50"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>{copied ? 'Copied' : 'Copy Text'}</span>
                </button>
                {activeDraft.status !== 'sent' && (
                  <button
                    type="button"
                    onClick={() => handleMarkSent(activeDraft.id)}
                    className="px-3 py-2 text-xs font-medium border border-slate-200 rounded-lg text-slate-700 hover:bg-slate-50"
                  >
                    Mark Sent
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="py-10 text-center text-xs text-slate-500">
              Select &ldquo;WhatsApp Draft&rdquo; on any pending customer invoice to generate a
              ready-to-send payment reminder.
            </div>
          )}

          {reminders.length > 0 && (
            <div className="pt-4 border-t border-slate-100">
              <div className="text-xs font-semibold text-slate-800 mb-2">
                Recent Reminder History
              </div>
              <div className="space-y-2 max-h-44 overflow-y-auto">
                {reminders.slice(0, 6).map((r) => (
                  <div
                    key={r.id}
                    onClick={() => {
                      setActiveDraft(r);
                      setEditedMsg(r.messageText);
                    }}
                    className="p-2.5 border border-slate-100 rounded-lg text-xs cursor-pointer hover:bg-slate-50 flex items-center justify-between"
                  >
                    <span className="truncate font-medium text-slate-800">{r.partyName}</span>
                    <span className="inline-flex items-center gap-1 text-[11px] text-slate-500 shrink-0">
                      {r.status === 'sent' && <CheckCircle2 className="w-3 h-3 text-emerald-600" />}
                      <span className="capitalize">{r.status}</span>
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
