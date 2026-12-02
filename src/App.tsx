import React, { useEffect, useState } from 'react';
import {
  LayoutDashboard,
  ScanLine,
  FileSpreadsheet,
  ShieldCheck,
  Landmark,
  BellRing,
  Bot,
  Plug,
  LogOut,
  Menu,
  X,
} from 'lucide-react';
import { api } from './lib/api';
import { AuthView } from './components/AuthView';
import { DashboardView } from './components/DashboardView';
import { BillScannerView } from './components/BillScannerView';
import { VouchersView } from './components/VouchersView';
import { GstComplianceView } from './components/GstComplianceView';
import { BankReconciliationView } from './components/BankReconciliationView';
import { RemindersView } from './components/RemindersView';
import { AssistantView } from './components/AssistantView';
import { ConnectorCompaniesView } from './components/ConnectorCompaniesView';
import type { Company, DashboardSummary, Ledger, StockItem, User } from './types';

type NavTab =
  | 'dashboard'
  | 'scanner'
  | 'vouchers'
  | 'gst'
  | 'bank'
  | 'reminders'
  | 'assistant'
  | 'connector';

const NAV_ITEMS: Array<{ id: NavTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'scanner', label: 'AI Bill Scanner', icon: ScanLine },
  { id: 'vouchers', label: 'Tally Vouchers', icon: FileSpreadsheet },
  { id: 'gst', label: 'GST & ITC', icon: ShieldCheck },
  { id: 'bank', label: 'Bank Recon', icon: Landmark },
  { id: 'reminders', label: 'Reminders', icon: BellRing },
  { id: 'assistant', label: 'AI Assistant', icon: Bot },
  { id: 'connector', label: 'Tally Connector', icon: Plug },
];

export default function App() {
  const [booting, setBooting] = useState(true);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [companies, setCompanies] = useState<Company[]>([]);
  const [activeCompanyId, setActiveCompanyId] = useState<number | null>(null);
  const [activeTab, setActiveTab] = useState<NavTab>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [ledgers, setLedgers] = useState<Ledger[]>([]);
  const [stockItems, setStockItems] = useState<StockItem[]>([]);
  const [loadingDashboard, setLoadingDashboard] = useState(false);
  const [avatarFailed, setAvatarFailed] = useState(false);

  useEffect(() => {
    api
      .request<{ needsSetup: boolean; authenticated: boolean }>('/api/auth/status')
      .then((res) => {
        setNeedsSetup(res.needsSetup);
      })
      .catch(console.error)
      .finally(() => setBooting(false));
  }, []);

  const activeCompany = companies.find((c) => c.id === activeCompanyId) || companies[0] || null;

  async function refreshWorkspaceData(companyId?: number) {
    const cid = companyId ?? activeCompany?.id;
    if (!cid) return;
    setLoadingDashboard(true);
    try {
      const [compRes, dashRes, masterRes] = await Promise.all([
        api.request<{ companies: Company[] }>('/api/companies'),
        api.request<DashboardSummary>(`/api/companies/${cid}/dashboard`),
        api.request<{ ledgers: Ledger[]; stockItems: StockItem[] }>(
          `/api/companies/${cid}/masters`
        ),
      ]);
      setCompanies(compRes.companies);
      setSummary(dashRes);
      setLedgers(masterRes.ledgers);
      setStockItems(masterRes.stockItems);
    } catch (err) {
      console.error(err);
    } finally {
      setLoadingDashboard(false);
    }
  }

  useEffect(() => {
    if (user && activeCompany?.id) {
      refreshWorkspaceData(activeCompany.id);
    }
  }, [user?.id, activeCompany?.id]);

  function handleAuthenticated(payload: { token: string; user: User; companies: Company[] }) {
    api.setToken(payload.token);
    setUser(payload.user);
    setCompanies(payload.companies);
    setActiveCompanyId(payload.companies[0]?.id ?? null);
    setNeedsSetup(false);
  }

  async function handleLogout() {
    try {
      await api.request('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    api.setToken(null);
    setUser(null);
    setCompanies([]);
    setActiveCompanyId(null);
    setSummary(null);
  }

  if (booting) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center text-sm text-slate-600">
        Loading TallyMate AI...
      </div>
    );
  }

  if (!user || !activeCompany) {
    return <AuthView needsSetup={needsSetup} onAuthenticated={handleAuthenticated} />;
  }

  const activeTitle = NAV_ITEMS.find((n) => n.id === activeTab)?.label || 'Dashboard';

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 bg-[#0B1F3A] text-white">
        <div className="h-16 px-5 flex items-center gap-3 border-b border-white/10">
          <div className="w-8 h-8 rounded-lg bg-[#1D4ED8] flex items-center justify-center font-display font-bold text-base shrink-0">
            T
          </div>
          <span className="font-display text-base font-semibold tracking-tight whitespace-nowrap">
            TallyMate AI
          </span>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-[#163663] text-white'
                    : 'text-slate-300 hover:text-white hover:bg-white/5'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-white/10 space-y-3">
          <div className="flex items-center gap-3">
            {!avatarFailed ? (
              <img
                src="/src/assets/images/ca_profile_avatar_1796218600594.jpg"
                alt={user.fullName}
                referrerPolicy="no-referrer"
                onError={() => setAvatarFailed(true)}
                className="w-9 h-9 rounded-full object-cover border border-white/20 shrink-0"
              />
            ) : (
              <div className="w-9 h-9 rounded-full bg-[#163663] flex items-center justify-center text-xs font-semibold shrink-0">
                {user.fullName.slice(0, 2).toUpperCase()}
              </div>
            )}
            <div className="min-w-0 flex-1">
              <div className="text-xs font-semibold text-white truncate">{user.fullName}</div>
              <div className="text-[11px] text-slate-300 truncate">{user.email}</div>
            </div>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="w-full py-2 px-3 rounded-lg bg-white/5 hover:bg-white/10 text-xs text-slate-200 flex items-center justify-center gap-2 transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign Out</span>
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/50"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative w-64 max-w-[80%] bg-[#0B1F3A] text-white flex flex-col h-full">
            <div className="h-16 px-5 flex items-center justify-between border-b border-white/10">
              <span className="font-display text-base font-semibold">TallyMate AI</span>
              <button type="button" onClick={() => setMobileMenuOpen(false)}>
                <X className="w-5 h-5 text-slate-300" />
              </button>
            </div>
            <nav className="flex-1 p-3 space-y-1">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-xs font-medium ${
                      activeTab === item.id ? 'bg-[#163663] text-white' : 'text-slate-300'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
            <div className="p-4 border-t border-white/10">
              <button
                type="button"
                onClick={handleLogout}
                className="w-full py-2 px-3 rounded-lg bg-white/5 text-xs text-slate-200 flex items-center justify-center gap-2"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Sign Out</span>
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        <header className="h-16 bg-white border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-4 sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 rounded-lg text-slate-600 hover:bg-slate-100"
              aria-label="Open navigation"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <div className="text-sm font-display font-semibold text-slate-900 truncate">
                {activeTitle}
              </div>
              <div className="text-[11px] text-slate-500 hidden sm:block truncate">
                {activeCompany.name} · GSTIN {activeCompany.gstin || 'Unregistered'}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <select
              value={activeCompany.id}
              onChange={(e) => setActiveCompanyId(Number(e.target.value))}
              aria-label="Select Tally Company"
              className="hidden sm:block px-3 py-1.5 text-xs font-medium border border-slate-200 rounded-lg bg-slate-50 text-slate-800 max-w-[200px] truncate"
            >
              {companies.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => setActiveTab('scanner')}
              className="px-3.5 py-2 text-xs font-medium bg-[#0B1F3A] hover:bg-[#13325C] text-white rounded-lg whitespace-nowrap shrink-0"
            >
              Scan New Bill
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 max-w-[1440px] w-full mx-auto">
          {activeTab === 'dashboard' && (
            <DashboardView
              company={activeCompany}
              summary={summary}
              loading={loadingDashboard}
              onNavigate={(tab) => setActiveTab(tab as NavTab)}
            />
          )}
          {activeTab === 'scanner' && (
            <BillScannerView
              company={activeCompany}
              ledgers={ledgers}
              stockItems={stockItems}
              onDataChanged={() => refreshWorkspaceData(activeCompany.id)}
            />
          )}
          {activeTab === 'vouchers' && (
            <VouchersView
              company={activeCompany}
              ledgers={ledgers}
              onDataChanged={() => refreshWorkspaceData(activeCompany.id)}
            />
          )}
          {activeTab === 'gst' && <GstComplianceView company={activeCompany} />}
          {activeTab === 'bank' && (
            <BankReconciliationView
              company={activeCompany}
              ledgers={ledgers}
              onDataChanged={() => refreshWorkspaceData(activeCompany.id)}
            />
          )}
          {activeTab === 'reminders' && (
            <RemindersView
              company={activeCompany}
              onDataChanged={() => refreshWorkspaceData(activeCompany.id)}
            />
          )}
          {activeTab === 'assistant' && <AssistantView company={activeCompany} />}
          {activeTab === 'connector' && (
            <ConnectorCompaniesView
              company={activeCompany}
              companies={companies}
              ledgers={ledgers}
              stockItems={stockItems}
              onSelectCompany={(id) => setActiveCompanyId(id)}
              onRefreshAll={() => refreshWorkspaceData(activeCompany.id)}
            />
          )}
        </main>
      </div>
    </div>
  );
}
