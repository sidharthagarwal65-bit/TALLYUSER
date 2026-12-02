import React, { useState } from 'react';
import { ShieldCheck, ArrowRight, Building2, Lock, Mail, User as UserIcon } from 'lucide-react';
import { api } from '../lib/api';
import type { Company, User } from '../types';

interface AuthViewProps {
  needsSetup: boolean;
  onAuthenticated: (payload: { token: string; user: User; companies: Company[] }) => void;
}

export function AuthView({ needsSetup, onAuthenticated }: AuthViewProps) {
  const [mode, setMode] = useState<'login' | 'register'>(needsSetup ? 'register' : 'login');
  const [email, setEmail] = useState('');
  const [fullName, setFullName] = useState('');
  const [password, setPassword] = useState('');
  const [companyName, setCompanyName] = useState('M/S. Apex Enterprises');
  const [companyGstin, setCompanyGstin] = useState('27AABCV8811K1ZN');
  const [companyState, setCompanyState] = useState('Maharashtra');
  const [seedSampleData, setSeedSampleData] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      if (mode === 'register') {
        const res = await api.request<{ token: string; user: User; companies: Company[] }>(
          '/api/auth/register',
          {
            method: 'POST',
            body: JSON.stringify({
              email,
              fullName,
              password,
              companyName,
              companyGstin,
              companyState,
              seedSampleData,
            }),
          }
        );
        onAuthenticated(res);
      } else {
        const res = await api.request<{ token: string; user: User; companies: Company[] }>(
          '/api/auth/login',
          {
            method: 'POST',
            body: JSON.stringify({ email, password }),
          }
        );
        onAuthenticated(res);
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex flex-col lg:flex-row">
      {/* Left Brand Panel */}
      <div className="lg:w-[46%] bg-[#0B1F3A] text-white p-8 lg:p-14 flex flex-col justify-between">
        <div>
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-[#1D4ED8] flex items-center justify-center font-display font-bold text-lg">
              T
            </div>
            <span className="font-display text-xl font-semibold tracking-tight">TallyMate AI</span>
          </div>

          <div className="mt-14 max-w-md">
            <p className="text-xs font-medium tracking-wider text-blue-300 uppercase">
              TallyPrime Accounting Automation
            </p>
            <h1 className="mt-3 font-display text-3xl lg:text-4xl font-semibold leading-tight text-balance">
              Scan bills, validate GST, and post verified vouchers to TallyPrime.
            </h1>
            <p className="mt-4 text-sm leading-relaxed text-slate-300">
              Built for Chartered Accountants, finance controllers, and Indian businesses. Eliminate
              manual voucher entry while retaining full audit control and strict TallyPrime
              confirmation.
            </p>
          </div>
        </div>

        <div className="mt-12 pt-8 border-t border-white/10 grid grid-cols-1 sm:grid-cols-2 gap-6 text-sm">
          <div>
            <p className="font-semibold text-white">Zero-Guessing OCR</p>
            <p className="mt-1 text-slate-300 text-xs leading-relaxed">
              Extracts GSTIN, HSN codes, CGST/SGST/IGST, and flags blurry or mismatched totals before
              posting.
            </p>
          </div>
          <div>
            <p className="font-semibold text-white">Verified Tally XML Bridge</p>
            <p className="mt-1 text-slate-300 text-xs leading-relaxed">
              Connects securely via a local desktop connector to TallyPrime XML Server on port 9000.
            </p>
          </div>
        </div>
      </div>

      {/* Right Auth Form */}
      <div className="flex-1 flex items-center justify-center p-6 lg:p-14">
        <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-8">
          <div className="flex items-center justify-between border-b border-slate-100 pb-4 mb-6">
            <div>
              <h2 className="font-display text-xl font-semibold text-slate-900">
                {mode === 'register'
                  ? needsSetup
                    ? 'Initialize Admin Workspace'
                    : 'Create Accountant Account'
                  : 'Sign in to TallyMate AI'}
              </h2>
              <p className="mt-1 text-xs text-slate-500">
                {mode === 'register'
                  ? 'Set up your credentials and first TallyPrime company.'
                  : 'Access your companies, bills, and TallyPrime sync queue.'}
              </p>
            </div>
          </div>

          {!needsSetup && (
            <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-lg mb-6">
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setError(null);
                }}
                className={`py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  mode === 'login'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('register');
                  setError(null);
                }}
                className={`py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  mode === 'register'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Create Account
              </button>
            </div>
          )}

          {error && (
            <div className="mb-5 p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === 'register' && (
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">Full Name</label>
                <div className="relative">
                  <UserIcon className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="CA Rajesh Sharma"
                    className="w-full pl-9 pr-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-[#1D4ED8]"
                  />
                </div>
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">Work Email</label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="accounts@apexenterprises.in"
                  className="w-full pl-9 pr-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-[#1D4ED8]"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">Password</label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="password"
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Minimum 6 characters"
                  className="w-full pl-9 pr-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-[#1D4ED8]"
                />
              </div>
            </div>

            {mode === 'register' && (
              <div className="pt-3 border-t border-slate-100 space-y-3">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-800">
                  <Building2 className="w-4 h-4 text-[#1D4ED8]" />
                  <span>Primary TallyPrime Company</span>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Company Name (exact match in TallyPrime)
                  </label>
                  <input
                    type="text"
                    required
                    value={companyName}
                    onChange={(e) => setCompanyName(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-[#1D4ED8]"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">GSTIN</label>
                    <input
                      type="text"
                      value={companyGstin}
                      onChange={(e) => setCompanyGstin(e.target.value.toUpperCase())}
                      className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-lg focus:outline-none focus:border-[#1D4ED8]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">State</label>
                    <input
                      type="text"
                      value={companyState}
                      onChange={(e) => setCompanyState(e.target.value)}
                      className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-[#1D4ED8]"
                    />
                  </div>
                </div>
                <label className="flex items-start gap-2.5 pt-1 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={seedSampleData}
                    onChange={(e) => setSeedSampleData(e.target.checked)}
                    className="mt-0.5 rounded border-slate-300 text-[#1D4ED8] focus:ring-[#1D4ED8]"
                  />
                  <span className="text-xs text-slate-600 leading-snug">
                    Include starter Indian GST ledgers, stock items, and sample vouchers so you can
                    test OCR, GST reconciliation, and AI Assistant right away.
                  </span>
                </label>
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full mt-2 py-2.5 px-4 bg-[#0B1F3A] hover:bg-[#13325C] text-white text-sm font-medium rounded-lg transition-colors flex items-center justify-center gap-2 disabled:opacity-60"
            >
              <span>
                {loading
                  ? 'Please wait...'
                  : mode === 'register'
                    ? 'Create Workspace & Continue'
                    : 'Sign In'}
              </span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>

          <div className="mt-6 pt-4 border-t border-slate-100 flex items-center gap-2 text-xs text-slate-500">
            <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>Passwords are scrypt-hashed and protected per company workspace.</span>
          </div>
        </div>
      </div>
    </div>
  );
}
