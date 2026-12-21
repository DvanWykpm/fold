import { useCallback, useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  Activity,
  BarChart3,
  BookOpen,
  Building2,
  CalendarClock,
  Check,
  ChevronDown,
  FileCheck2,
  FileMinus2,
  FileText,
  Globe,
  Landmark,
  LayoutDashboard,
  ListChecks,
  Palette,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Receipt,
  Scale,
  ScrollText,
  Settings,
  ShieldCheck,
  TrendingUp,
  Users,
  Wallet,
  X,
  type LucideIcon,
} from 'lucide-react';
import type { Organisation } from '../../domain/entities.ts';
import type { AppRoute, QuickCreateAction } from '../../types/navigation.ts';
import { useDismissableLayer } from '../../lib/a11y.ts';
import { FoldMark, FoldWordmark } from '../brand/FoldLogo.tsx';

interface NavGroupDef {
  heading: string;
  items: {
    id: AppRoute;
    label: string;
    icon: LucideIcon;
    badgeKey?: 'bank' | 'invoices' | 'bills';
  }[];
}

const NAV_GROUPS: readonly NavGroupDef[] = [
  {
    heading: 'Overview',
    items: [
      { id: 'overview', label: 'Dashboard', icon: LayoutDashboard },
      { id: 'activity', label: 'Activity', icon: Activity },
    ],
  },
  {
    heading: 'Sales',
    items: [
      { id: 'invoices', label: 'Invoices', icon: FileText, badgeKey: 'invoices' },
      { id: 'customers', label: 'Customers', icon: Users },
      { id: 'credit-notes', label: 'Credit Notes', icon: FileMinus2 },
    ],
  },
  {
    heading: 'Purchases',
    items: [
      { id: 'bills', label: 'Bills', icon: Receipt, badgeKey: 'bills' },
      { id: 'suppliers', label: 'Suppliers', icon: Building2 },
      { id: 'expenses', label: 'Expenses', icon: Wallet },
    ],
  },
  {
    heading: 'Banking',
    items: [
      { id: 'banking', label: 'Bank Accounts', icon: Landmark },
      { id: 'bank-rec', label: 'Reconciliation', icon: ListChecks, badgeKey: 'bank' },
    ],
  },
  {
    heading: 'Accounting',
    items: [
      { id: 'chart-of-accounts', label: 'Chart of Accounts', icon: BookOpen },
      { id: 'journals', label: 'Journal Entries', icon: ScrollText },
      { id: 'general-ledger', label: 'General Ledger', icon: FileCheck2 },
      { id: 'financial-periods', label: 'Financial Periods', icon: CalendarClock },
    ],
  },
  {
    heading: 'Reports',
    items: [
      { id: 'report-trial-balance', label: 'Trial Balance', icon: Scale },
      { id: 'report-pnl', label: 'Profit & Loss', icon: TrendingUp },
      { id: 'report-balance-sheet', label: 'Balance Sheet', icon: BarChart3 },
      { id: 'report-cash-flow', label: 'Cash Flow', icon: Wallet },
      { id: 'report-tax', label: 'VAT / Tax Summary', icon: Receipt },
    ],
  },
  {
    heading: 'System',
    items: [
      { id: 'settings', label: 'Settings', icon: Settings },
      { id: 'audit-log', label: 'Audit Log', icon: ShieldCheck },
      { id: 'brand-lab', label: 'Brand Kit', icon: Palette },
      { id: 'marketing', label: 'Product Site', icon: Globe },
    ],
  },
];

interface ApplicationSidebarProps {
  activeRoute: AppRoute;
  collapsed: boolean;
  mobileOpen: boolean;
  organisations: readonly Organisation[];
  activeOrg: Organisation;
  counts: { bank: number; invoices: number; bills: number };
  onNavigate: (route: AppRoute) => void;
  onQuickCreate: (action: QuickCreateAction) => void;
  onToggleCollapse: () => void;
  onCloseMobile: () => void;
  onSwitchOrg: (orgId: string) => void;
}

export function ApplicationSidebar({
  activeRoute,
  collapsed,
  mobileOpen,
  organisations,
  activeOrg,
  counts,
  onNavigate,
  onQuickCreate,
  onToggleCollapse,
  onCloseMobile,
  onSwitchOrg,
}: ApplicationSidebarProps) {
  const [orgMenuOpen, setOrgMenuOpen] = useState(false);
  const orgMenuRef = useRef<HTMLDivElement>(null);
  const closeOrgMenu = useCallback(() => setOrgMenuOpen(false), []);

  useDismissableLayer(orgMenuOpen, orgMenuRef, closeOrgMenu);

  useEffect(() => {
    if (!mobileOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseMobile();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mobileOpen, onCloseMobile]);

  const renderSidebarBody = (isMobile: boolean) => {
    const isNarrow = !isMobile && collapsed;
    return (
      <div className="flex h-full flex-col bg-k-rail text-k-rail-ink">
        {/* Brand + Collapse */}
        <div
          className={`flex h-16 shrink-0 items-center ${
            isNarrow ? 'justify-center px-2' : 'justify-between px-5'
          }`}
        >
          {isNarrow ? (
            <button
              type="button"
              onClick={() => onNavigate('overview')}
              className="flex items-center justify-center rounded-lg p-1 hover:bg-k-rail-hover transition-colors"
              aria-label="FOLD Home"
            >
              <FoldMark size={24} variant="cobalt" animated />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onNavigate('overview')}
              className="flex items-center hover:opacity-90 transition-opacity"
              aria-label="FOLD Home"
            >
              <FoldWordmark variant="cobalt" tone="light" size="md" animated />
            </button>
          )}
          {isMobile ? (
            <button
              type="button"
              onClick={onCloseMobile}
              aria-label="Close navigation"
              className="rounded-lg p-1.5 text-k-rail-muted hover:bg-k-rail-hover hover:text-k-rail-ink"
            >
              <X className="h-4 w-4" />
            </button>
          ) : (
            !isNarrow && (
              <button
                type="button"
                onClick={onToggleCollapse}
                title="Collapse sidebar"
                aria-label="Collapse sidebar"
                className="rounded-lg p-1.5 text-k-rail-muted hover:bg-k-rail-hover hover:text-k-rail-ink transition-colors"
              >
                <PanelLeftClose className="h-4 w-4" />
              </button>
            )
          )}
        </div>

        {isNarrow && !isMobile && (
          <div className="flex justify-center pb-2">
            <button
              type="button"
              onClick={onToggleCollapse}
              title="Expand sidebar"
              aria-label="Expand sidebar"
              className="rounded-lg p-1.5 text-k-rail-muted hover:bg-k-rail-hover hover:text-k-rail-ink transition-colors"
            >
              <PanelLeftOpen className="h-4 w-4" />
            </button>
          </div>
        )}

        {/* Grouped Navigation Links */}
        <nav
          className="flex-1 overflow-y-auto px-3 py-2 space-y-5"
          aria-label="Workspace navigation"
        >
          {NAV_GROUPS.map((group) => (
            <div key={group.heading} className="space-y-0.5">
              {!isNarrow && (
                <div className="px-3 pb-1.5 text-[11px] font-medium text-k-rail-muted">
                  {group.heading}
                </div>
              )}
              {group.items.map((item) => {
                const Icon = item.icon;
                const active = activeRoute === item.id;
                const badge = item.badgeKey ? counts[item.badgeKey] : 0;
                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-current={active ? 'page' : undefined}
                    onClick={() => {
                      onNavigate(item.id);
                      if (isMobile) onCloseMobile();
                    }}
                    title={isNarrow ? item.label : undefined}
                    className={`relative group flex w-full items-center rounded-lg text-[13px] transition-colors whitespace-nowrap ${
                      isNarrow ? 'justify-center px-2 py-2.5' : 'justify-between px-3 py-2'
                    } ${
                      active
                        ? 'text-white font-medium'
                        : 'text-k-rail-muted hover:bg-k-rail-hover hover:text-k-rail-ink'
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId={isMobile ? 'fold-nav-active-mobile' : 'fold-nav-active'}
                        transition={{ type: 'spring', stiffness: 460, damping: 36 }}
                        className="absolute inset-0 rounded-lg bg-k-rail-surface ring-1 ring-white/10"
                        aria-hidden="true"
                      />
                    )}
                    <span className="relative z-10 flex items-center gap-2.5 min-w-0">
                      <Icon
                        className={`h-4 w-4 shrink-0 ${
                          active
                            ? 'text-k-rail-active-icon'
                            : 'text-k-rail-muted group-hover:text-k-rail-ink'
                        }`}
                      />
                      {!isNarrow && <span className="truncate">{item.label}</span>}
                    </span>
                    {!isNarrow && badge > 0 && (
                      <span
                        className={`relative z-10 font-mono text-[11px] font-medium tabular-nums ${
                          active ? 'text-k-rail-active-icon' : 'text-k-rail-badge'
                        }`}
                      >
                        {badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          ))}
        </nav>

        {/* Bottom Workspace Switcher & Quick Create */}
        <div className="border-t border-k-rail-border p-3 space-y-2.5 shrink-0">
          <div ref={orgMenuRef} className="relative">
            <button
              type="button"
              aria-expanded={orgMenuOpen}
              aria-haspopup="menu"
              onClick={() => setOrgMenuOpen((v) => !v)}
              className={`flex w-full items-center gap-2.5 rounded-lg bg-k-rail-surface hover:bg-k-rail-hover border border-k-rail-border transition-colors ${
                isNarrow ? 'justify-center p-2' : 'justify-between px-3 py-2.5'
              }`}
              title={activeOrg.name}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-k-accent font-mono text-[11px] font-bold text-white">
                  {activeOrg.name.slice(0, 2).toUpperCase()}
                </span>
                {!isNarrow && (
                  <div className="text-left min-w-0">
                    <div className="text-xs font-medium text-k-rail-ink truncate">
                      {activeOrg.tradingName ?? activeOrg.name}
                    </div>
                    <div className="text-[11px] text-k-rail-muted truncate">
                      {activeOrg.taxRegime === 'STANDARD_VAT' ? 'Standard VAT' : 'Turnover Tax'} · ZAR
                    </div>
                  </div>
                )}
              </div>
              {!isNarrow && <ChevronDown className="h-3.5 w-3.5 shrink-0 text-k-rail-muted" />}
            </button>

            {orgMenuOpen && (
              <div
                className={`k-panel-shadow absolute bottom-full z-40 mb-2 rounded-xl border border-k-border bg-k-surface text-k-ink overflow-hidden ${
                  isNarrow ? 'left-0 w-64' : 'left-0 right-0'
                }`}
              >
                <div className="px-3.5 py-2.5 text-[11px] font-medium text-k-ink-muted border-b border-k-border-subtle">
                  Switch organisation
                </div>
                {organisations.map((org) => {
                  const selected = org.id === activeOrg.id;
                  return (
                    <button
                      key={org.id}
                      type="button"
                      onClick={() => {
                        onSwitchOrg(org.id);
                        setOrgMenuOpen(false);
                      }}
                      className="flex w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left hover:bg-k-surface-alt transition-colors"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-k-ink truncate">{org.name}</div>
                        <div className="text-[11px] text-k-ink-muted">
                          {org.taxRegime === 'STANDARD_VAT' ? 'Standard VAT' : 'Turnover Tax'}
                        </div>
                      </div>
                      {selected && <Check className="h-3.5 w-3.5 shrink-0 text-k-accent-text" />}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => onQuickCreate('invoice')}
            title={isNarrow ? 'Quick Create Invoice' : undefined}
            className={`flex w-full items-center justify-center gap-2 rounded-lg bg-k-accent text-white text-xs font-semibold hover:bg-k-accent-hover transition-colors whitespace-nowrap ${
              isNarrow ? 'p-2.5' : 'px-3 py-2.5'
            }`}
          >
            <Plus className="h-3.5 w-3.5 shrink-0" />
            {!isNarrow && <span>Quick Create</span>}
          </button>
        </div>
      </div>
    );
  };

  return (
    <>
      <aside
        className={`hidden lg:block shrink-0 sticky top-0 h-screen transition-[width] duration-200 ${
          collapsed ? 'w-[68px]' : 'w-[244px]'
        }`}
      >
        {renderSidebarBody(false)}
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden bg-black/50 backdrop-blur-[1px]">
          <aside className="w-[268px] max-w-[85vw] h-full shadow-2xl">
            {renderSidebarBody(true)}
          </aside>
          <div className="flex-1" onClick={onCloseMobile} />
        </div>
      )}
    </>
  );
}
