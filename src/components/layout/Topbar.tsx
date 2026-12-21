import { useCallback, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Bell,
  Building2,
  ChevronDown,
  FileMinus2,
  FileText,
  Globe,
  ListChecks,
  Menu,
  Moon,
  Palette,
  Plus,
  Receipt,
  RotateCcw,
  Scale,
  ScrollText,
  Search,
  Settings,
  Sun,
  Upload,
  Users,
  Wallet,
} from 'lucide-react';
import type { Organisation, User } from '../../domain/entities.ts';
import { type AppRoute, type QuickCreateAction, ROUTE_META } from '../../types/navigation.ts';
import type { ThemeMode } from '../../types/theme.ts';
import { useDismissableLayer } from '../../lib/a11y.ts';

export interface NotificationItem {
  id: string;
  title: string;
  detail: string;
  route: AppRoute;
  tone: 'warning' | 'negative' | 'neutral';
}

interface TopbarProps {
  activeRoute: AppRoute;
  activeOrg: Organisation;
  activeUser: User;
  theme: ThemeMode;
  notifications: readonly NotificationItem[];
  onOpenMobileMenu: () => void;
  onOpenCommandPalette: () => void;
  onToggleTheme: () => void;
  onQuickCreate: (action: QuickCreateAction) => void;
  onNavigate: (route: AppRoute) => void;
  onRequestResetSeed: () => void;
}

const QUICK_CREATE_ITEMS: readonly {
  id: QuickCreateAction | 'report' | 'bank-rec';
  label: string;
  icon: typeof FileText;
  hint: string;
}[] = [
  { id: 'invoice', label: 'New Invoice', icon: FileText, hint: 'Sales' },
  { id: 'bill', label: 'New Bill', icon: Receipt, hint: 'Purchases' },
  { id: 'expense', label: 'Record Expense', icon: Wallet, hint: 'Cash' },
  { id: 'bank-rec', label: 'Bank Reconciliation', icon: ListChecks, hint: 'Banking' },
  { id: 'report', label: 'Run Report', icon: Scale, hint: 'Reports' },
  { id: 'journal', label: 'Manual Journal', icon: ScrollText, hint: 'Ledger' },
  { id: 'bank-import', label: 'Import Bank CSV', icon: Upload, hint: 'Feed' },
  { id: 'credit-note', label: 'Credit Note', icon: FileMinus2, hint: 'Sales' },
  { id: 'customer', label: 'Add Customer', icon: Users, hint: 'Contact' },
  { id: 'supplier', label: 'Add Supplier', icon: Building2, hint: 'Contact' },
];

export function Topbar({
  activeRoute,
  activeOrg,
  activeUser,
  theme,
  notifications,
  onOpenMobileMenu,
  onOpenCommandPalette,
  onToggleTheme,
  onQuickCreate,
  onNavigate,
  onRequestResetSeed,
}: TopbarProps) {
  const [createOpen, setCreateOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const menuContainerRef = useRef<HTMLDivElement>(null);

  const closeMenus = useCallback(() => {
    setCreateOpen(false);
    setNotifOpen(false);
    setProfileOpen(false);
  }, []);

  useDismissableLayer(createOpen || notifOpen || profileOpen, menuContainerRef, closeMenus);

  const meta = ROUTE_META[activeRoute];
  const initials = activeUser.fullName
    .split(/\s+/)
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  return (
    <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-4 border-b border-k-border bg-k-canvas/90 backdrop-blur px-4 md:px-8">
      {/* Left: Mobile trigger + Search bar pill */}
      <div className="flex items-center gap-3 min-w-0 flex-1 max-w-lg">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          aria-label="Open navigation"
          className="lg:hidden rounded-lg p-2 -ml-1.5 text-k-ink hover:bg-k-hover transition-colors shrink-0"
        >
          <Menu className="h-5 w-5" />
        </button>

        <button
          type="button"
          onClick={onOpenCommandPalette}
          className="flex items-center justify-between gap-3 w-full max-w-md rounded-xl border border-k-border bg-k-surface px-3.5 py-2 text-sm text-k-ink-muted hover:border-k-accent/50 hover:text-k-ink transition-colors k-card-shadow"
          aria-label="Search anything"
        >
          <span className="flex items-center gap-2.5 min-w-0">
            <Search className="h-4 w-4 shrink-0 text-k-ink-muted" />
            <span className="truncate text-[13px]">Search anything…</span>
          </span>
          <kbd className="hidden sm:inline-flex items-center rounded-md border border-k-border bg-k-surface-alt px-1.5 py-0.5 font-mono text-[11px] text-k-ink-2 shrink-0">
            ⌘ K
          </kbd>
        </button>

        <span className="hidden xl:inline-flex items-center gap-1.5 text-xs text-k-ink-muted whitespace-nowrap shrink-0">
          <span>{meta.group}</span>
          <span aria-hidden="true">/</span>
          <span className="font-medium text-k-ink">{meta.label}</span>
        </span>
      </div>

      {/* Right: Quick Actions + Theme Switch + Alerts + Profile */}
      <div ref={menuContainerRef} className="flex items-center gap-2 shrink-0 relative">
        {/* Quick Actions Menu */}
        <div className="relative">
          <button
            type="button"
            aria-expanded={createOpen}
            aria-haspopup="menu"
            onClick={() => {
              setCreateOpen((v) => !v);
              setNotifOpen(false);
              setProfileOpen(false);
            }}
            className="inline-flex items-center gap-1.5 rounded-xl bg-k-surface border border-k-border-control/60 px-3 py-2 text-xs font-semibold text-k-ink hover:border-k-accent-text transition-colors whitespace-nowrap k-card-shadow"
          >
            <Plus className="h-3.5 w-3.5 text-k-accent-text" />
            <span className="hidden sm:inline">Quick Actions</span>
            <ChevronDown className="h-3 w-3 text-k-ink-muted hidden sm:inline" />
          </button>
          <AnimatePresence>
            {createOpen && (
              <motion.div
                initial={{ opacity: 0, y: 4, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 3, scale: 0.98 }}
                transition={{ duration: 0.14 }}
                className="k-panel-shadow absolute right-0 top-full z-40 mt-2 w-64 rounded-2xl border border-k-border bg-k-surface p-1.5"
              >
                <div className="px-3 py-2 text-[11px] font-semibold text-k-ink-muted">
                  Quick Actions
                </div>
                <div className="space-y-0.5 max-h-80 overflow-y-auto">
                  {QUICK_CREATE_ITEMS.map((item) => {
                    const Icon = item.icon;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          setCreateOpen(false);
                          if (item.id === 'report') {
                            onNavigate('report-trial-balance');
                          } else if (item.id === 'bank-rec') {
                            onNavigate('bank-rec');
                          } else {
                            onQuickCreate(item.id);
                          }
                        }}
                        className="flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-[13px] hover:bg-k-surface-alt transition-colors"
                      >
                        <span className="flex items-center gap-2.5 text-k-ink font-medium">
                          <Icon className="h-4 w-4 text-k-ink-muted" />
                          {item.label}
                        </span>
                        <span className="text-[11px] text-k-ink-muted">{item.hint}</span>
                      </button>
                    );
                  })}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setCreateOpen(false);
                    onOpenCommandPalette();
                  }}
                  className="mt-1 flex w-full items-center justify-between rounded-lg border-t border-k-border-subtle px-3 py-2 text-[11px] text-k-ink-muted hover:text-k-ink transition-colors"
                >
                  <span>Press ⌘ K to search</span>
                  <Search className="h-3 w-3" />
                </button>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* Theme Switch */}
        <button
          type="button"
          onClick={onToggleTheme}
          title={theme === 'dark' ? 'Switch to Warm Chalk (Light)' : 'Switch to Midnight Ink (Dark)'}
          aria-label={theme === 'dark' ? 'Switch to Warm Chalk light theme' : 'Switch to Midnight Ink dark theme'}
          className="flex h-9 w-9 items-center justify-center rounded-xl border border-k-border-control/60 bg-k-surface text-k-ink-2 hover:border-k-accent-text hover:text-k-ink transition-colors k-card-shadow"
        >
          {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
        </button>

        {/* Notifications */}
        <div className="relative">
          <button
            type="button"
            aria-expanded={notifOpen}
            aria-haspopup="menu"
            onClick={() => {
              setNotifOpen((v) => !v);
              setCreateOpen(false);
              setProfileOpen(false);
            }}
            aria-label={
              notifications.length > 0
                ? `Open notifications (${notifications.length} pending)`
                : 'Open notifications'
            }
            className="relative flex h-9 w-9 items-center justify-center rounded-xl border border-k-border-control/60 bg-k-surface text-k-ink-2 hover:border-k-accent-text hover:text-k-ink transition-colors k-card-shadow"
          >
            <Bell className="h-4 w-4" />
            {notifications.length > 0 && (
              <span
                aria-hidden="true"
                className="absolute -right-1.5 -top-1.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-k-orange px-1 text-[11px] font-bold text-white tabular-nums leading-none"
              >
                {notifications.length}
              </span>
            )}
          </button>
          <AnimatePresence>
            {notifOpen && (
              <motion.div
                initial={{ opacity: 0, y: 4, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 3, scale: 0.98 }}
                transition={{ duration: 0.14 }}
                className="k-panel-shadow absolute right-0 top-full z-40 mt-2 w-80 rounded-2xl border border-k-border bg-k-surface overflow-hidden"
              >
                <div className="flex items-center justify-between border-b border-k-border-subtle px-4 py-3">
                  <span className="text-xs font-semibold text-k-ink">Ledger Alerts</span>
                  <span className="font-mono text-[11px] text-k-ink-muted tabular-nums">
                    {notifications.length}
                  </span>
                </div>
                {notifications.length === 0 ? (
                  <div className="px-4 py-7 text-center text-xs text-k-ink-muted">
                    Everything looks good. Your accounts are balanced with no pending actions.
                  </div>
                ) : (
                  <div className="divide-y divide-k-border-subtle max-h-72 overflow-y-auto">
                    {notifications.map((n) => (
                      <button
                        key={n.id}
                        type="button"
                        onClick={() => {
                          setNotifOpen(false);
                          onNavigate(n.route);
                        }}
                        className="block w-full px-4 py-3 text-left hover:bg-k-surface-alt transition-colors"
                      >
                        <div
                          className={`text-xs font-semibold ${
                            n.tone === 'negative'
                              ? 'text-k-neg'
                              : n.tone === 'warning'
                                ? 'text-k-orange-text'
                                : 'text-k-ink'
                          }`}
                        >
                          {n.title}
                        </div>
                        <div className="mt-0.5 text-[11px] text-k-ink-2">{n.detail}</div>
                      </button>
                    ))}
                  </div>
                )}
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* User Profile Menu */}
        <div className="relative">
          <button
            type="button"
            aria-expanded={profileOpen}
            aria-haspopup="menu"
            onClick={() => {
              setProfileOpen((v) => !v);
              setCreateOpen(false);
              setNotifOpen(false);
            }}
            aria-label="Open profile menu"
            className="flex h-9 w-9 items-center justify-center rounded-full bg-k-inverse-bg text-xs font-semibold text-k-inverse-ink hover:opacity-90 transition-opacity"
          >
            {initials}
          </button>
          <AnimatePresence>
            {profileOpen && (
              <motion.div
                initial={{ opacity: 0, y: 4, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 3, scale: 0.98 }}
                transition={{ duration: 0.14 }}
                className="k-panel-shadow absolute right-0 top-full z-40 mt-2 w-64 rounded-2xl border border-k-border bg-k-surface overflow-hidden"
              >
                <div className="border-b border-k-border-subtle px-4 py-3.5">
                  <div className="text-xs font-semibold text-k-ink">{activeUser.fullName}</div>
                  <div className="text-[11px] text-k-ink-muted truncate">{activeUser.email}</div>
                  <div className="mt-1 text-[11px] text-k-ink-2">
                    {activeUser.role} · {activeOrg.name}
                  </div>
                </div>
                <div className="p-1.5 space-y-0.5">
                  <button
                    type="button"
                    onClick={() => {
                      setProfileOpen(false);
                      onNavigate('marketing');
                    }}
                    className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium text-k-ink hover:bg-k-surface-alt"
                  >
                    <Globe className="h-3.5 w-3.5 text-k-accent-text" />
                    FOLD Product Site
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setProfileOpen(false);
                      onNavigate('brand-lab');
                    }}
                    className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium text-k-ink hover:bg-k-surface-alt"
                  >
                    <Palette className="h-3.5 w-3.5 text-k-accent-text" />
                    Brand Kit &amp; Logo System
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setProfileOpen(false);
                      onNavigate('settings');
                    }}
                    className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium text-k-ink hover:bg-k-surface-alt"
                  >
                    <Settings className="h-3.5 w-3.5 text-k-ink-muted" />
                    Workspace Settings
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setProfileOpen(false);
                      onRequestResetSeed();
                    }}
                    className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium text-k-neg hover:bg-k-neg-bg"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Reset Seed Dataset
                  </button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    </header>
  );
}
