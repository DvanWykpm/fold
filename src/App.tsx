/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { MotionConfig } from 'motion/react';
import { Toaster, toast } from 'sonner';
import type { PlatformState } from './domain/entities.ts';
import {
  computeDashboardMetrics,
  computeTrialBalance,
  formatZar,
  getTodayIsoDate,
} from './accounting/index.ts';
import { loadPlatformState, resetPlatformState, savePlatformState } from './lib/storage.ts';
import { switchActiveOrganisation } from './infrastructure/index.ts';
import type { AppRoute, QuickCreateAction } from './types/navigation.ts';
import {
  type ThemeMode,
  applyThemeMode,
  loadThemeMode,
  saveThemeMode,
} from './types/theme.ts';
import { ApplicationSidebar } from './components/layout/ApplicationSidebar.tsx';
import { Topbar, type NotificationItem } from './components/layout/Topbar.tsx';
import { CommandPalette } from './components/layout/CommandPalette.tsx';
import { DashboardView } from './components/DashboardView.tsx';
import { InvoicesBillsView } from './components/InvoicesBillsView.tsx';
import { ContactsView } from './components/ContactsView.tsx';
import { ExpensesView } from './components/ExpensesView.tsx';
import { BankRecView } from './components/BankRecView.tsx';
import { ReportsView, type ReportTab } from './components/ReportsView.tsx';
import { SettingsView } from './components/SettingsView.tsx';
import {
  AuditLogView,
  BankingOverviewView,
  ChartOfAccountsView,
  FinancialPeriodsView,
  GeneralLedgerView,
  JournalEntriesView,
} from './components/AccountingViews.tsx';
import { JournalDrawer, ManualJournalModal } from './components/JournalDrawer.tsx';
import { ConfirmDialog } from './components/ui/ConfirmDialog.tsx';
import { BrandKitView } from './components/brand/BrandKitView.tsx';
import { MarketingView } from './components/MarketingView.tsx';

function routeToReportTab(route: AppRoute): ReportTab {
  switch (route) {
    case 'report-pnl':
      return 'pnl';
    case 'report-balance-sheet':
      return 'balance-sheet';
    case 'report-cash-flow':
      return 'cash-flow';
    case 'report-tax':
      return 'tax-summary';
    default:
      return 'trial-balance';
  }
}

function reportTabToRoute(tab: ReportTab): AppRoute {
  switch (tab) {
    case 'pnl':
      return 'report-pnl';
    case 'balance-sheet':
      return 'report-balance-sheet';
    case 'cash-flow':
      return 'report-cash-flow';
    case 'tax-summary':
      return 'report-tax';
    default:
      return 'report-trial-balance';
  }
}

export default function App() {
  const [state, setState] = useState<PlatformState>(() => loadPlatformState());
  const [theme, setTheme] = useState<ThemeMode>(() => loadThemeMode());
  const [activeRoute, setActiveRoute] = useState<AppRoute>('overview');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);

  const [showDocComposer, setShowDocComposer] = useState(false);
  const [showCustomerDrawer, setShowCustomerDrawer] = useState(false);
  const [showSupplierDrawer, setShowSupplierDrawer] = useState(false);
  const [showExpenseDrawer, setShowExpenseDrawer] = useState(false);
  const [openBankImport, setOpenBankImport] = useState(false);

  const [drillAccountCode, setDrillAccountCode] = useState('');
  const [selectedJournalId, setSelectedJournalId] = useState<string | null>(null);
  const [recentJournalIds, setRecentJournalIds] = useState<string[]>([]);
  const [showManualJournal, setShowManualJournal] = useState(false);
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);

  useEffect(() => {
    savePlatformState(state);
  }, [state]);

  useEffect(() => {
    applyThemeMode(theme);
    saveThemeMode(theme);
  }, [theme]);

  // Global Cmd/Ctrl + K shortcut for Command Palette
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandOpen((open) => !open);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const activeOrg =
    state.organisations.find((o) => o.id === state.activeOrganisationId) ?? state.organisations[0];
  const activeOrgId = activeOrg.id;
  const activeUser =
    state.users.find((u) => u.id === state.activeUserId && u.organisationId === activeOrgId) ??
    state.users.find((u) => u.organisationId === activeOrgId)!;

  const handleSelectJournal = useCallback((journalId: string) => {
    setSelectedJournalId(journalId);
    setRecentJournalIds((prev) => [journalId, ...prev.filter((id) => id !== journalId)].slice(0, 5));
  }, []);

  const handleToggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  const handleNavigate = useCallback((route: AppRoute) => {
    setActiveRoute(route);
    setMobileNavOpen(false);
    setShowDocComposer(false);
    setOpenBankImport(false);
    if (route !== 'general-ledger') {
      setDrillAccountCode('');
    }
  }, []);

  const handleDrillAccount = useCallback((accountCode: string) => {
    setDrillAccountCode(accountCode);
    setActiveRoute('general-ledger');
    setMobileNavOpen(false);
  }, []);

  const handleSwitchOrg = useCallback(
    (orgId: string) => {
      if (orgId === activeOrgId) return;
      const next = switchActiveOrganisation(state, orgId);
      const target = next.organisations.find((o) => o.id === orgId);
      setState(next);
      setSelectedJournalId(null);
      setRecentJournalIds([]);
      setDrillAccountCode('');
      setShowDocComposer(false);
      if (target) toast.success(`Switched workspace to ${target.name}`);
    },
    [state, activeOrgId],
  );

  const handleQuickCreate = useCallback((action: QuickCreateAction) => {
    setMobileNavOpen(false);
    switch (action) {
      case 'invoice':
        setActiveRoute('invoices');
        setShowDocComposer(true);
        break;
      case 'bill':
        setActiveRoute('bills');
        setShowDocComposer(true);
        break;
      case 'expense':
        setActiveRoute('expenses');
        setShowExpenseDrawer(true);
        break;
      case 'customer':
        setActiveRoute('customers');
        setShowCustomerDrawer(true);
        break;
      case 'supplier':
        setActiveRoute('suppliers');
        setShowSupplierDrawer(true);
        break;
      case 'credit-note':
        setActiveRoute('invoices');
        setShowDocComposer(false);
        toast.info('Select any posted invoice and click Credit to issue a credit note.');
        break;
      case 'journal':
        setShowManualJournal(true);
        break;
      case 'bank-import':
        setOpenBankImport(true);
        setActiveRoute('bank-rec');
        break;
    }
  }, []);

  function handleConfirmReset() {
    const fresh = resetPlatformState();
    setState(fresh);
    setSelectedJournalId(null);
    setRecentJournalIds([]);
    setDrillAccountCode('');
    setConfirmResetOpen(false);
    setActiveRoute('overview');
    toast.success('Seed dataset restored.');
  }

  const counts = useMemo(() => {
    const bank = state.bankTransactions.filter(
      (t) => t.organisationId === activeOrgId && t.status === 'UNRECONCILED',
    ).length;
    const invoices = state.invoices.filter(
      (i) =>
        i.organisationId === activeOrgId &&
        i.kind === 'INVOICE' &&
        ['DRAFT', 'SUBMITTED', 'APPROVED'].includes(i.status),
    ).length;
    const bills = state.bills.filter(
      (b) =>
        b.organisationId === activeOrgId &&
        ['DRAFT', 'SUBMITTED', 'APPROVED'].includes(b.status),
    ).length;
    return { bank, invoices, bills };
  }, [state, activeOrgId]);

  const notifications = useMemo<NotificationItem[]>(() => {
    const items: NotificationItem[] = [];
    const todayIso = getTodayIsoDate();

    const tb = computeTrialBalance(state, activeOrgId);
    if (!tb.isBalanced) {
      items.push({
        id: 'notif-unbalanced',
        title: 'Trial Balance Out of Balance',
        detail: `Difference of ${formatZar(tb.differenceCents)} detected. Inspect journals immediately.`,
        route: 'report-trial-balance',
        tone: 'negative',
      });
    }

    const overdue = state.invoices.filter(
      (i) =>
        i.organisationId === activeOrgId &&
        i.kind === 'INVOICE' &&
        (i.status === 'POSTED' || i.status === 'PARTIALLY_PAID') &&
        i.dueDate < todayIso,
    );
    if (overdue.length > 0) {
      items.push({
        id: 'notif-overdue',
        title: `${overdue.length} Overdue Customer Invoice${overdue.length === 1 ? '' : 's'}`,
        detail: `${overdue[0].number} (${overdue[0].customerName}) due ${overdue[0].dueDate}.`,
        route: 'invoices',
        tone: 'negative',
      });
    }

    if (counts.bank > 0) {
      items.push({
        id: 'notif-bank',
        title: `${counts.bank} Unreconciled Bank Line${counts.bank === 1 ? '' : 's'}`,
        detail: 'Match open AR/AP documents or post direct cash journals.',
        route: 'bank-rec',
        tone: 'warning',
      });
    }

    const pendingTotal = counts.invoices + counts.bills;
    if (pendingTotal > 0) {
      items.push({
        id: 'notif-workflow',
        title: `${pendingTotal} Document${pendingTotal === 1 ? '' : 's'} Awaiting Posting`,
        detail: `${counts.invoices} invoice(s) and ${counts.bills} bill(s) in Draft / Review.`,
        route: counts.invoices > 0 ? 'invoices' : 'bills',
        tone: 'neutral',
      });
    }

    return items;
  }, [state, activeOrgId, counts]);

  const isReportRoute = activeRoute.startsWith('report-');
  const dashboardCashCents = useMemo(
    () => computeDashboardMetrics(state, activeOrgId).cashCents,
    [state, activeOrgId],
  );

  if (activeRoute === 'marketing') {
    return (
      <MotionConfig reducedMotion="user">
        <Toaster
          position="bottom-right"
          toastOptions={{
            style: {
              background: 'var(--k-surface)',
              border: '1px solid var(--k-border)',
              borderRadius: '12px',
              color: 'var(--k-ink)',
              fontSize: '12px',
              fontFamily: 'Instrument Sans, system-ui, sans-serif',
              boxShadow: 'var(--k-shadow-panel)',
            },
          }}
        />
        <MarketingView
          state={state}
          organisationId={activeOrgId}
          onEnterWorkspace={(target = 'overview') => handleNavigate(target)}
        />
      </MotionConfig>
    );
  }

  return (
    <MotionConfig reducedMotion="user">
      <div className="min-h-screen bg-k-canvas text-k-ink flex">
        <Toaster
          position="bottom-right"
          toastOptions={{
            style: {
              background: 'var(--k-surface)',
              border: '1px solid var(--k-border)',
              borderRadius: '12px',
              color: 'var(--k-ink)',
              fontSize: '12px',
              fontFamily: 'Instrument Sans, system-ui, sans-serif',
              boxShadow: 'var(--k-shadow-panel)',
            },
          }}
        />

        <ApplicationSidebar
          activeRoute={activeRoute}
          collapsed={sidebarCollapsed}
          mobileOpen={mobileNavOpen}
          organisations={state.organisations}
          activeOrg={activeOrg}
          counts={counts}
          onNavigate={handleNavigate}
          onQuickCreate={handleQuickCreate}
          onToggleCollapse={() => setSidebarCollapsed((c) => !c)}
          onCloseMobile={() => setMobileNavOpen(false)}
          onSwitchOrg={handleSwitchOrg}
        />

        <div className="flex-1 min-w-0 flex flex-col">
          <Topbar
            activeRoute={activeRoute}
            activeOrg={activeOrg}
            activeUser={activeUser}
            theme={theme}
            notifications={notifications}
            onOpenMobileMenu={() => setMobileNavOpen(true)}
            onOpenCommandPalette={() => setCommandOpen(true)}
            onToggleTheme={handleToggleTheme}
            onQuickCreate={handleQuickCreate}
            onNavigate={handleNavigate}
            onRequestResetSeed={() => setConfirmResetOpen(true)}
          />

          <main className="flex-1 w-full max-w-[1400px] mx-auto px-4 sm:px-6 lg:px-8 py-6 lg:py-8">
            {activeRoute === 'overview' && (
              <DashboardView
                state={state}
                organisationId={activeOrgId}
                theme={theme}
                onSelectJournal={handleSelectJournal}
                onNavigate={handleNavigate}
                onQuickCreate={handleQuickCreate}
              />
            )}

            {activeRoute === 'brand-lab' && (
              <BrandKitView
                cashCents={dashboardCashCents}
                onReturnDashboard={() => handleNavigate('overview')}
                onOpenMarketing={() => handleNavigate('marketing')}
              />
            )}

            {activeRoute === 'activity' && (
              <AuditLogView
                key={`${activeOrgId}-activity`}
                state={state}
                organisationId={activeOrgId}
                title="Activity"
              />
            )}

            {(activeRoute === 'invoices' ||
              activeRoute === 'credit-notes' ||
              activeRoute === 'bills') && (
              <InvoicesBillsView
                key={`${activeOrgId}-${activeRoute}`}
                mode={activeRoute}
                state={state}
                organisationId={activeOrgId}
                actorUserId={activeUser.id}
                showComposer={showDocComposer}
                onToggleComposer={setShowDocComposer}
                onStateChange={setState}
                onSelectJournal={handleSelectJournal}
              />
            )}

            {activeRoute === 'customers' && (
              <ContactsView
                key={`${activeOrgId}-customers`}
                mode="CUSTOMER"
                state={state}
                organisationId={activeOrgId}
                actorUserId={activeUser.id}
                openCreateDrawer={showCustomerDrawer}
                onToggleCreateDrawer={setShowCustomerDrawer}
                onStateChange={setState}
              />
            )}

            {activeRoute === 'suppliers' && (
              <ContactsView
                key={`${activeOrgId}-suppliers`}
                mode="SUPPLIER"
                state={state}
                organisationId={activeOrgId}
                actorUserId={activeUser.id}
                openCreateDrawer={showSupplierDrawer}
                onToggleCreateDrawer={setShowSupplierDrawer}
                onStateChange={setState}
              />
            )}

            {activeRoute === 'expenses' && (
              <ExpensesView
                key={`${activeOrgId}-expenses`}
                state={state}
                organisationId={activeOrgId}
                actorUserId={activeUser.id}
                openCreateDrawer={showExpenseDrawer}
                onToggleCreateDrawer={setShowExpenseDrawer}
                onStateChange={setState}
                onSelectJournal={handleSelectJournal}
              />
            )}

            {activeRoute === 'banking' && (
              <BankingOverviewView
                state={state}
                organisationId={activeOrgId}
                onOpenReconciliation={() => handleNavigate('bank-rec')}
              />
            )}

            {activeRoute === 'bank-rec' && (
              <BankRecView
                key={`${activeOrgId}-bank-rec-${openBankImport ? 'import' : 'std'}`}
                state={state}
                organisationId={activeOrgId}
                actorUserId={activeUser.id}
                defaultOpenImport={openBankImport}
                onStateChange={setState}
                onSelectJournal={handleSelectJournal}
              />
            )}

            {activeRoute === 'chart-of-accounts' && (
              <ChartOfAccountsView
                state={state}
                organisationId={activeOrgId}
                onDrillAccount={handleDrillAccount}
              />
            )}

            {activeRoute === 'journals' && (
              <JournalEntriesView
                state={state}
                organisationId={activeOrgId}
                onSelectJournal={handleSelectJournal}
                onOpenManualJournal={() => setShowManualJournal(true)}
              />
            )}

            {activeRoute === 'general-ledger' && (
              <GeneralLedgerView
                key={`${activeOrgId}-gl-${drillAccountCode}`}
                state={state}
                organisationId={activeOrgId}
                initialAccountCode={drillAccountCode}
                onSelectJournal={handleSelectJournal}
              />
            )}

            {activeRoute === 'financial-periods' && (
              <FinancialPeriodsView
                state={state}
                organisationId={activeOrgId}
                actorUserId={activeUser.id}
                onStateChange={setState}
              />
            )}

            {isReportRoute && (
              <ReportsView
                state={state}
                organisationId={activeOrgId}
                activeTab={routeToReportTab(activeRoute)}
                onChangeTab={(tab) => handleNavigate(reportTabToRoute(tab))}
                onDrillAccount={handleDrillAccount}
              />
            )}

            {activeRoute === 'settings' && (
              <SettingsView
                key={`${activeOrgId}-settings`}
                state={state}
                organisationId={activeOrgId}
                actorUserId={activeUser.id}
                theme={theme}
                onToggleTheme={handleToggleTheme}
                onNavigateBrandLab={() => handleNavigate('brand-lab')}
                onNavigateMarketing={() => handleNavigate('marketing')}
                onStateChange={setState}
                onRequestResetSeed={() => setConfirmResetOpen(true)}
              />
            )}

            {activeRoute === 'audit-log' && (
              <AuditLogView
                key={`${activeOrgId}-audit`}
                state={state}
                organisationId={activeOrgId}
                title="Audit Log"
              />
            )}
          </main>
        </div>

        <CommandPalette
          open={commandOpen}
          theme={theme}
          state={state}
          organisationId={activeOrgId}
          recentJournalIds={recentJournalIds}
          onClose={() => setCommandOpen(false)}
          onToggleTheme={handleToggleTheme}
          onNavigate={handleNavigate}
          onQuickCreate={handleQuickCreate}
          onSelectJournal={handleSelectJournal}
          onDrillAccount={handleDrillAccount}
        />

        {selectedJournalId && (
          <JournalDrawer
            state={state}
            organisationId={activeOrgId}
            actorUserId={activeUser.id}
            journalId={selectedJournalId}
            onClose={() => setSelectedJournalId(null)}
            onSelectJournal={handleSelectJournal}
            onStateChange={setState}
          />
        )}

        {showManualJournal && (
          <ManualJournalModal
            state={state}
            organisationId={activeOrgId}
            actorUserId={activeUser.id}
            onClose={() => setShowManualJournal(false)}
            onPosted={(nextState, journal) => {
              setState(nextState);
              setShowManualJournal(false);
              handleSelectJournal(journal.id);
            }}
          />
        )}

        <ConfirmDialog
          open={confirmResetOpen}
          title="Reset seed dataset?"
          description="This replaces all local changes in browser storage with the clean initial seed dataset for both South African demo organisations."
          confirmLabel="Reset Data"
          destructive
          onCancel={() => setConfirmResetOpen(false)}
          onConfirm={handleConfirmReset}
        />
      </div>
    </MotionConfig>
  );
}
