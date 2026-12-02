import React, { useState } from 'react';
import { Send, Bot, User as UserIcon } from 'lucide-react';
import { api } from '../lib/api';
import type { Company } from '../types';

interface Message {
  role: 'user' | 'assistant';
  text: string;
}

const SUGGESTED_PROMPTS = [
  "What were today's total sales?",
  'Which customers have pending payments?',
  "What are this month's purchases?",
  'Which invoices contain errors or duplicates?',
  'Show outstanding receivables and payables balances',
  'Find unusual or unreconciled bank transactions',
];

export function AssistantView({ company }: { company: Company }) {
  const [messages, setMessages] = useState<Message[]>([
    {
      role: 'assistant',
      text: `Hello! I am the TallyMate AI Accounting Assistant for ${company.name}. Ask me anything about your sales, purchases, pending customer receivables, GST liabilities, flagged bills, or bank reconciliation status.`,
    },
  ]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);

  async function sendQuestion(q: string) {
    const clean = q.trim();
    if (!clean || loading) return;
    const nextMessages: Message[] = [...messages, { role: 'user', text: clean }];
    setMessages(nextMessages);
    setInput('');
    setLoading(true);
    try {
      const res = await api.request<{ answer: string }>(
        `/api/companies/${company.id}/assistant/chat`,
        {
          method: 'POST',
          body: JSON.stringify({
            question: clean,
            history: nextMessages.slice(-8),
          }),
        }
      );
      setMessages([...nextMessages, { role: 'assistant', text: res.answer }]);
    } catch (err) {
      setMessages([
        ...nextMessages,
        { role: 'assistant', text: `Error: ${(err as Error).message}` },
      ]);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col h-[calc(100vh-11rem)] min-h-[540px]">
      <div className="px-5 py-4 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h2 className="font-display text-base font-semibold text-slate-900">
            AI Accounting Assistant
          </h2>
          <p className="text-xs text-slate-500">
            Answers grounded live in {company.name}&rsquo;s vouchers, GST registers, and bank feed
          </p>
        </div>
      </div>

      {/* Quick Prompts */}
      <div className="px-5 py-3 bg-slate-50/70 border-b border-slate-100 flex flex-wrap gap-2">
        {SUGGESTED_PROMPTS.map((p) => (
          <button
            key={p}
            type="button"
            disabled={loading}
            onClick={() => sendQuestion(p)}
            className="px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-700 hover:border-[#1D4ED8] hover:text-[#1D4ED8] transition-colors whitespace-nowrap"
          >
            {p}
          </button>
        ))}
      </div>

      {/* Conversation History */}
      <div className="flex-1 overflow-y-auto p-5 space-y-4">
        {messages.map((m, idx) => (
          <div
            key={idx}
            className={`flex items-start gap-3 ${m.role === 'user' ? 'justify-end' : ''}`}
          >
            {m.role === 'assistant' && (
              <div className="w-8 h-8 rounded-lg bg-[#0B1F3A] text-white flex items-center justify-center shrink-0">
                <Bot className="w-4 h-4" />
              </div>
            )}
            <div
              className={`max-w-2xl rounded-xl px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap ${
                m.role === 'user'
                  ? 'bg-[#0B1F3A] text-white'
                  : 'bg-slate-50 border border-slate-200 text-slate-800'
              }`}
            >
              {m.text}
            </div>
            {m.role === 'user' && (
              <div className="w-8 h-8 rounded-lg bg-slate-200 text-slate-700 flex items-center justify-center shrink-0">
                <UserIcon className="w-4 h-4" />
              </div>
            )}
          </div>
        ))}
        {loading && (
          <div className="flex items-start gap-3">
            <div className="w-8 h-8 rounded-lg bg-[#0B1F3A] text-white flex items-center justify-center shrink-0">
              <Bot className="w-4 h-4" />
            </div>
            <div className="bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-xs text-slate-500">
              Querying live company ledger and analyzing figures...
            </div>
          </div>
        )}
      </div>

      {/* Input Bar */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          sendQuestion(input);
        }}
        className="p-4 border-t border-slate-200 bg-white flex items-center gap-2.5"
      >
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Ask about sales, pending invoices, GST errors, or bank mismatches..."
          className="flex-1 px-3.5 py-2.5 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-[#1D4ED8]"
        />
        <button
          type="submit"
          disabled={loading || !input.trim()}
          className="px-4 py-2.5 text-xs font-medium bg-[#0B1F3A] hover:bg-[#13325C] text-white rounded-lg inline-flex items-center gap-1.5 disabled:opacity-50 whitespace-nowrap"
        >
          <span>Ask</span>
          <Send className="w-3.5 h-3.5" />
        </button>
      </form>
    </div>
  );
}
