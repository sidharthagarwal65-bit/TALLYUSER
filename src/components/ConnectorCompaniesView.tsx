import React, { useEffect, useState } from 'react';
import { Download, Link2, Link2Off, Plus, RefreshCw, Copy, Shield } from 'lucide-react';
import { api, triggerTextDownload } from '../lib/api';
import type { AuditLog, Company, ConnectorJob, Ledger, StockItem } from '../types';

interface ConnectorCompaniesViewProps {
  company: Company;
  companies: Company[];
  ledgers: Ledger[];
  stockItems: StockItem[];
  onSelectCompany: (id: number) => void;
  onRefreshAll: () => Promise<void>;
}

export function ConnectorCompaniesView({
  company,
  companies,
  ledgers,
  stockItems,
  onSelectCompany,
  onRefreshAll,
}: ConnectorCompaniesViewProps) {
  const [jobs, setJobs] = useState<ConnectorJob[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [subTab, setSubTab] = useState<'connector' | 'masters' | 'companies' | 'audit'>('connector');
  const [newComp, setNewComp] = useState({
    name: '',
    gstin: '',
    state: 'Maharashtra',
    tallyCompanyName: '',
    seedSampleData: false,
  });
  const [newLedger, setNewLedger] = useState({
    name: '',
    parentGroup: 'Sundry Creditors',
    gstin: '',
    state: company.state,
  });
  const [settingsForm, setSettingsForm] = useState({
    name: company.name,
    gstin: company.gstin,
    state: company.state,
    tallyCompanyName: company.tallyCompanyName,
    tallyPort: company.tallyPort,
  });
  const [copiedToken, setCopiedToken] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setSettingsForm({
      name: company.name,
      gstin: company.gstin,
      state: company.state,
      tallyCompanyName: company.tallyCompanyName,
      tallyPort: company.tallyPort,
    });
    loadConnectorAndAudit();
  }, [company.id]);

  async function loadConnectorAndAudit() {
    try {
      const [jobsRes, logsRes] = await Promise.all([
        api.request<{ jobs: ConnectorJob[] }>(`/api/companies/${company.id}/connector/jobs`),
        api.request<{ logs: AuditLog[] }>(`/api/companies/${company.id}/audit-logs`),
      ]);
      setJobs(jobsRes.jobs);
      setAuditLogs(logsRes.logs);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function handleDownloadConnector() {
    setError(null);
    try {
      const blob = await api.fetchBlob(`/api/companies/${company.id}/connector/download`);
      const text = await blob.text();
      triggerTextDownload(
        `tallymate-connector-${company.id}.mjs`,
        text,
        'application/javascript;charset=utf-8'
      );
      setMessage(
        `Downloaded tallymate-connector-${company.id}.mjs. Run "node tallymate-connector-${company.id}.mjs" on the computer running TallyPrime.`
      );
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function handleSaveCompanySettings(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setMessage(null);
    try {
      await api.request(`/api/companies/${company.id}`, {
        method: 'PATCH',
        body: JSON.stringify(settingsForm),
      });
      await onRefreshAll();
      setMessage('Company and TallyPrime configuration updated.');
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function handleCreateCompany(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      const res = await api.request<{ company: Company }>('/api/companies', {
        method: 'POST',
        body: JSON.stringify(newComp),
      });
      setNewComp({
        name: '',
        gstin: '',
        state: 'Maharashtra',
        tallyCompanyName: '',
        seedSampleData: false,
      });
      await onRefreshAll();
      onSelectCompany(res.company.id);
      setMessage(`Created company "${res.company.name}".`);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function handleAddLedger(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await api.request(`/api/companies/${company.id}/ledgers`, {
        method: 'POST',
        body: JSON.stringify(newLedger),
      });
      setNewLedger({ name: '', parentGroup: 'Sundry Creditors', gstin: '', state: company.state });
      await onRefreshAll();
      setMessage('Ledger added to company masters.');
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <div className="space-y-6">
      {/* Sub-navigation */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
          {[
            { id: 'connector', label: 'TallyPrime Connector' },
            { id: 'masters', label: `Ledgers & Stock (${ledgers.length + stockItems.length})` },
            { id: 'companies', label: `Companies (${companies.length})` },
            { id: 'audit', label: 'Audit Trail' },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id as typeof subTab)}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                subTab === t.id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() => {
            loadConnectorAndAudit();
            onRefreshAll();
          }}
          className="px-3 py-1.5 text-xs font-medium border border-slate-200 bg-white rounded-lg text-slate-700 inline-flex items-center gap-1.5 hover:bg-slate-50"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>Refresh Status</span>
        </button>
      </div>

      {error && (
        <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
          {error}
        </div>
      )}
      {message && (
        <div className="p-3 rounded-lg bg-blue-50 border border-blue-200 text-xs text-[#0B1F3A]">
          {message}
        </div>
      )}

      {subTab === 'connector' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Connector Agent Setup */}
          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
            <div className="flex items-start justify-between gap-4 border-b border-slate-100 pb-4">
              <div className="flex items-start gap-3">
                {company.connectorStatus === 'connected' ? (
                  <Link2 className="w-5 h-5 text-emerald-600 mt-0.5" />
                ) : (
                  <Link2Off className="w-5 h-5 text-amber-600 mt-0.5" />
                )}
                <div>
                  <h2 className="font-display text-base font-semibold text-slate-900">
                    Local TallyPrime Desktop Connector
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Status:{' '}
                    <strong
                      className={
                        company.connectorStatus === 'connected'
                          ? 'text-emerald-700'
                          : 'text-amber-700'
                      }
                    >
                      {company.connectorStatus === 'connected'
                        ? `Connected (${company.connectorHost})`
                        : 'Disconnected — Configuration Required'}
                    </strong>
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleDownloadConnector}
                className="px-4 py-2 text-xs font-medium bg-[#0B1F3A] hover:bg-[#13325C] text-white rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download Connector Script</span>
              </button>
            </div>

            <div className="space-y-3 text-xs text-slate-700 leading-relaxed">
              <p className="font-semibold text-slate-900">
                How to connect TallyPrime on your Windows/Desktop computer:
              </p>
              <ol className="list-decimal pl-5 space-y-2">
                <li>
                  Open <strong>TallyPrime</strong>, press <strong>F1 (Help)</strong> &rarr;{' '}
                  <strong>Settings</strong> &rarr; <strong>Connectivity</strong> &rarr;{' '}
                  <strong>Client/Server Configuration</strong>.
                </li>
                <li>
                  Set <strong>TallyPrime acts as</strong> to <strong>Both</strong> or{' '}
                  <strong>Server</strong>, and set Port to{' '}
                  <span className="font-mono font-semibold">{company.tallyPort}</span>. Open your
                  company{' '}
                  <span className="font-mono font-semibold">{company.tallyCompanyName}</span>.
                </li>
                <li>
                  Click <strong>Download Connector Script</strong> above to save{' '}
                  <code className="font-mono bg-slate-100 px-1.5 py-0.5 rounded">
                    tallymate-connector-{company.id}.mjs
                  </code>{' '}
                  (pre-configured with your company token).
                </li>
                <li>
                  Run it in Terminal / PowerShell on that machine (Node.js 18+):
                  <pre className="mt-1.5 bg-slate-900 text-slate-100 p-3 rounded-lg font-mono text-[11px] overflow-x-auto">
                    node tallymate-connector-{company.id}.mjs
                  </pre>
                </li>
              </ol>
            </div>

            <div className="pt-3 border-t border-slate-100">
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Connector Authentication Token
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  readOnly
                  value={company.connectorToken}
                  className="flex-1 px-3 py-2 text-xs font-mono bg-slate-50 border border-slate-200 rounded-lg text-slate-700"
                />
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(company.connectorToken);
                    setCopiedToken(true);
                    setTimeout(() => setCopiedToken(false), 1800);
                  }}
                  className="px-3 py-2 text-xs font-medium border border-slate-200 rounded-lg text-slate-700 inline-flex items-center gap-1 hover:bg-slate-50"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>{copiedToken ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
            </div>
          </div>

          {/* TallyPrime Company Config + Job Queue */}
          <div className="lg:col-span-5 space-y-6">
            <form
              onSubmit={handleSaveCompanySettings}
              className="bg-white border border-slate-200 rounded-xl p-5 space-y-3"
            >
              <h3 className="font-display text-sm font-semibold text-slate-900">
                Active Company Tally Settings
              </h3>
              <div className="text-xs space-y-3">
                <div>
                  <label className="block text-slate-600 mb-1">TallyPrime Company Name</label>
                  <input
                    type="text"
                    required
                    value={settingsForm.tallyCompanyName}
                    onChange={(e) =>
                      setSettingsForm({ ...settingsForm, tallyCompanyName: e.target.value })
                    }
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-slate-600 mb-1">GSTIN</label>
                    <input
                      type="text"
                      value={settingsForm.gstin}
                      onChange={(e) =>
                        setSettingsForm({
                          ...settingsForm,
                          gstin: e.target.value.toUpperCase(),
                        })
                      }
                      className="w-full px-3 py-2 font-mono border border-slate-200 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-600 mb-1">Tally XML Port</label>
                    <input
                      type="number"
                      value={settingsForm.tallyPort}
                      onChange={(e) =>
                        setSettingsForm({
                          ...settingsForm,
                          tallyPort: Number(e.target.value) || 9000,
                        })
                      }
                      className="w-full px-3 py-2 font-mono border border-slate-200 rounded-lg"
                    />
                  </div>
                </div>
              </div>
              <button
                type="submit"
                className="w-full py-2 text-xs font-medium bg-[#0B1F3A] text-white rounded-lg"
              >
                Save Tally Settings
              </button>
            </form>

            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-100">
                <h3 className="font-display text-sm font-semibold text-slate-900">
                  Connector Job Queue ({jobs.length})
                </h3>
              </div>
              {jobs.length === 0 ? (
                <div className="p-6 text-xs text-slate-500 text-center">
                  No connector jobs queued yet.
                </div>
              ) : (
                <div className="divide-y divide-slate-100 max-h-60 overflow-y-auto text-xs">
                  {jobs.map((j) => (
                    <div key={j.id} className="p-3 flex items-center justify-between gap-2">
                      <div>
                        <span className="font-mono font-medium text-slate-900">#{j.id}</span> ·{' '}
                        <span>{j.jobType}</span>
                        {j.errorMessage && (
                          <div className="text-[11px] text-red-600 mt-0.5">{j.errorMessage}</div>
                        )}
                      </div>
                      <span
                        className={`font-medium capitalize ${
                          j.status === 'completed'
                            ? 'text-emerald-700'
                            : j.status === 'failed'
                              ? 'text-red-600'
                              : 'text-amber-700'
                        }`}
                      >
                        {j.status}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {subTab === 'masters' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
              <h3 className="font-display text-sm font-semibold text-slate-900">
                Tally Ledgers ({ledgers.length})
              </h3>
            </div>
            <div className="overflow-x-auto max-h-[460px]">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 font-medium">
                    <th className="py-2.5 px-4">Ledger Name</th>
                    <th className="py-2.5 px-4">Parent Group</th>
                    <th className="py-2.5 px-4">GSTIN</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {ledgers.map((l) => (
                    <tr key={l.id}>
                      <td className="py-2.5 px-4 font-medium text-slate-900">{l.name}</td>
                      <td className="py-2.5 px-4 text-slate-600">{l.parentGroup}</td>
                      <td className="py-2.5 px-4 font-mono text-slate-500">{l.gstin || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="lg:col-span-5 space-y-5">
            <form
              onSubmit={handleAddLedger}
              className="bg-white border border-slate-200 rounded-xl p-5 space-y-3"
            >
              <h3 className="font-display text-sm font-semibold text-slate-900">Add Tally Ledger</h3>
              <div className="text-xs space-y-3">
                <div>
                  <label className="block text-slate-600 mb-1">Ledger Name</label>
                  <input
                    type="text"
                    required
                    value={newLedger.name}
                    onChange={(e) => setNewLedger({ ...newLedger, name: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-slate-600 mb-1">Under Group</label>
                  <select
                    value={newLedger.parentGroup}
                    onChange={(e) => setNewLedger({ ...newLedger, parentGroup: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white"
                  >
                    <option>Sundry Creditors</option>
                    <option>Sundry Debtors</option>
                    <option>Purchase Accounts</option>
                    <option>Sales Accounts</option>
                    <option>Indirect Expenses</option>
                    <option>Bank Accounts</option>
                    <option>Duties & Taxes</option>
                  </select>
                </div>
                <div>
                  <label className="block text-slate-600 mb-1">GSTIN (Optional)</label>
                  <input
                    type="text"
                    value={newLedger.gstin}
                    onChange={(e) =>
                      setNewLedger({ ...newLedger, gstin: e.target.value.toUpperCase() })
                    }
                    className="w-full px-3 py-2 font-mono border border-slate-200 rounded-lg"
                  />
                </div>
              </div>
              <button
                type="submit"
                className="w-full py-2 text-xs font-medium bg-[#0B1F3A] text-white rounded-lg"
              >
                Create Ledger
              </button>
            </form>

            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-100">
                <h3 className="font-display text-sm font-semibold text-slate-900">
                  Stock Items ({stockItems.length})
                </h3>
              </div>
              <div className="divide-y divide-slate-100 max-h-56 overflow-y-auto text-xs">
                {stockItems.map((s) => (
                  <div key={s.id} className="p-3 flex items-center justify-between">
                    <span className="font-medium text-slate-800">{s.name}</span>
                    <span className="font-mono text-slate-500">
                      HSN {s.hsnCode} · {s.gstRate}%
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {subTab === 'companies' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl divide-y divide-slate-100">
            {companies.map((c) => (
              <div key={c.id} className="p-4 flex items-center justify-between gap-4">
                <div>
                  <div className="text-sm font-semibold text-slate-900">{c.name}</div>
                  <div className="text-xs text-slate-500 mt-0.5 font-mono">
                    {c.gstin || 'No GSTIN'} · {c.state} · Port {c.tallyPort}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onSelectCompany(c.id)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-lg ${
                    c.id === company.id
                      ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                      : 'border border-slate-200 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {c.id === company.id ? 'Active Company' : 'Switch To'}
                </button>
              </div>
            ))}
          </div>

          <form
            onSubmit={handleCreateCompany}
            className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-3"
          >
            <div className="flex items-center gap-2">
              <Plus className="w-4 h-4 text-[#1D4ED8]" />
              <h3 className="font-display text-sm font-semibold text-slate-900">
                Add Another Company
              </h3>
            </div>
            <div className="text-xs space-y-3">
              <div>
                <label className="block text-slate-600 mb-1">Company Name</label>
                <input
                  type="text"
                  required
                  value={newComp.name}
                  onChange={(e) => setNewComp({ ...newComp, name: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-slate-600 mb-1">GSTIN</label>
                <input
                  type="text"
                  value={newComp.gstin}
                  onChange={(e) =>
                    setNewComp({ ...newComp, gstin: e.target.value.toUpperCase() })
                  }
                  className="w-full px-3 py-2 font-mono border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-slate-600 mb-1">State</label>
                <input
                  type="text"
                  value={newComp.state}
                  onChange={(e) => setNewComp({ ...newComp, state: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                />
              </div>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={newComp.seedSampleData}
                  onChange={(e) => setNewComp({ ...newComp, seedSampleData: e.target.checked })}
                />
                <span className="text-slate-600">Pre-populate sample GST vouchers</span>
              </label>
            </div>
            <button
              type="submit"
              className="w-full py-2 text-xs font-medium bg-[#0B1F3A] text-white rounded-lg"
            >
              Create Company
            </button>
          </form>
        </div>
      )}

      {subTab === 'audit' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-100 flex items-center gap-2">
            <Shield className="w-4 h-4 text-[#1D4ED8]" />
            <h3 className="font-display text-sm font-semibold text-slate-900">
              Immutable Accounting Audit Trail
            </h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 font-medium">
                  <th className="py-2.5 px-4">Timestamp</th>
                  <th className="py-2.5 px-4">Actor</th>
                  <th className="py-2.5 px-4">Action</th>
                  <th className="py-2.5 px-4">Entity</th>
                  <th className="py-2.5 px-4">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {auditLogs.map((l) => (
                  <tr key={l.id}>
                    <td className="py-2.5 px-4 font-mono text-slate-500 whitespace-nowrap">
                      {l.createdAt}
                    </td>
                    <td className="py-2.5 px-4 text-slate-700">{l.userEmail}</td>
                    <td className="py-2.5 px-4 font-mono font-medium text-slate-900">{l.action}</td>
                    <td className="py-2.5 px-4 text-slate-600">
                      {l.entityType} #{l.entityId}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-[11px] text-slate-500 max-w-md truncate">
                      {l.details}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
