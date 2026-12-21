import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowRight,
  BookOpen,
  Building2,
  Clock,
  FileMinus2,
  FileText,
  Globe,
  Landmark,
  Moon,
  Palette,
  Plus,
  Receipt,
  Scale,
  ScrollText,
  Search,
  Sun,
  Users,
  Wallet,
} from 'lucide-react';
import type { PlatformState } from '../../domain/entities.ts';
import { formatZar, getOrgAccounts } from '../../accounting/index.ts';
import { type AppRoute, type QuickCreateAction } from '../../types/navigation.ts';
import type { ThemeMode } from '../../types/theme.ts';
import { useFocusTrap } from '../../lib/a11y.ts';

interface CommandItem {
  id: string;
  group: string;
  label: string;
  sublabel?: string;
  icon: typeof FileText;
  onSelect: () => void;
}

interface CommandPaletteProps {
  open: boolean;
  theme: ThemeMode;
  state: PlatformState;
  organisationId: string;
  recentJournalIds: readonly string[];
  onClose: () => void;
  onToggleTheme: () => void;
  onNavigate: (route: AppRoute) => void;
  onQuickCreate: (action: QuickCreateAction) => void;
  onSelectJournal: (journalId: string) => void;
  onDrillAccount: (accountCode: string) => void;
}

export function CommandPalette({
  open,
  theme,
  state,
  organisationId,
  recentJournalIds,
  onClose,
  onToggleTheme,
  onNavigate,
  onQuickCreate,
  onSelectJournal,
  onDrillAccount,
}: CommandPaletteProps) {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);

  useFocusTrap(open, dialogRef, { initialFocusRef: inputRef });

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIndex(0);
    }
  }, [open]);

  const allItems = useMemo<CommandItem[]>(() => {
    const items: CommandItem[] = [];

    for (const id of recentJournalIds) {
      const j = state.journals.find((x) => x.id === id && x.organisationId === organisationId);
      if (!j) continue;
      items.push({
        id: `rec-${j.id}`,
        group: 'Recent',
        label: `${j.reference} — ${j.memo}`,
        sublabel: `${j.date} · ${formatZar(j.totalDebitCents)}`,
        icon: Clock,
        onSelect: () => onSelectJournal(j.id),
      });
    }

    items.push(
      { id: 'act-inv', group: 'Quick Actions', label: 'New Invoice', sublabel: 'Sales / AR', icon: Plus, onSelect: () => onQuickCreate('invoice') },
      { id: 'act-bill', group: 'Quick Actions', label: 'New Bill', sublabel: 'Purchases / AP', icon: Plus, onSelect: () => onQuickCreate('bill') },
      { id: 'act-exp', group: 'Quick Actions', label: 'Record Expense', sublabel: 'Direct cash/card', icon: Wallet, onSelect: () => onQuickCreate('expense') },
      { id: 'act-cust', group: 'Quick Actions', label: 'Add Customer', icon: Users, onSelect: () => onQuickCreate('customer') },
      { id: 'act-sup', group: 'Quick Actions', label: 'Add Supplier', icon: Building2, onSelect: () => onQuickCreate('supplier') },
      { id: 'act-bnk', group: 'Quick Actions', label: 'Import Bank Statement', sublabel: 'CSV reconciliation', icon: Landmark, onSelect: () => onQuickCreate('bank-import') },
      { id: 'act-jnl', group: 'Quick Actions', label: 'Post Manual Journal', sublabel: 'Double-entry', icon: ScrollText, onSelect: () => onQuickCreate('journal') },
      {
        id: 'act-theme',
        group: 'Workspace',
        label: theme === 'dark' ? 'Switch to Warm Chalk (Light)' : 'Switch to Midnight Ink (Dark)',
        sublabel: 'Appearance',
        icon: theme === 'dark' ? Sun : Moon,
        onSelect: onToggleTheme,
      },
      {
        id: 'act-mkt',
        group: 'Workspace',
        label: 'Open FOLD Product Site',
        sublabel: 'Marketing page',
        icon: Globe,
        onSelect: () => onNavigate('marketing'),
      },
      {
        id: 'act-brand',
        group: 'Workspace',
        label: 'Open FOLD Brand Kit',
        sublabel: 'Logo, colours, type, mascot',
        icon: Palette,
        onSelect: () => onNavigate('brand-lab'),
      },
      { id: 'rep-tb', group: 'Reports', label: 'Trial Balance', icon: Scale, onSelect: () => onNavigate('report-trial-balance') },
      { id: 'rep-pnl', group: 'Reports', label: 'Profit & Loss', icon: Scale, onSelect: () => onNavigate('report-pnl') },
      { id: 'rep-bs', group: 'Reports', label: 'Balance Sheet', icon: Scale, onSelect: () => onNavigate('report-balance-sheet') },
      { id: 'rep-cf', group: 'Reports', label: 'Cash Flow Statement', icon: Scale, onSelect: () => onNavigate('report-cash-flow') },
      { id: 'rep-tax', group: 'Reports', label: 'VAT / Tax Summary', icon: Receipt, onSelect: () => onNavigate('report-tax') },
    );

    for (const c of state.customers.filter((x) => x.organisationId === organisationId)) {
      items.push({
        id: `cus-${c.id}`,
        group: 'Customers',
        label: c.name,
        sublabel: `${c.code}${c.vatNumber ? ` · VAT ${c.vatNumber}` : ''}`,
        icon: Users,
        onSelect: () => onNavigate('customers'),
      });
    }

    for (const s of state.suppliers.filter((x) => x.organisationId === organisationId)) {
      items.push({
        id: `sup-${s.id}`,
        group: 'Suppliers',
        label: s.name,
        sublabel: `${s.code}${s.vatNumber ? ` · VAT ${s.vatNumber}` : ''}`,
        icon: Building2,
        onSelect: () => onNavigate('suppliers'),
      });
    }

    for (const inv of state.invoices.filter((x) => x.organisationId === organisationId)) {
      items.push({
        id: `inv-${inv.id}`,
        group: inv.kind === 'CREDIT_NOTE' ? 'Credit Notes' : 'Invoices',
        label: `${inv.number} — ${inv.customerName}`,
        sublabel: `${formatZar(inv.totalCents)} · ${inv.status}`,
        icon: inv.kind === 'CREDIT_NOTE' ? FileMinus2 : FileText,
        onSelect: () => onNavigate(inv.kind === 'CREDIT_NOTE' ? 'credit-notes' : 'invoices'),
      });
    }

    for (const bill of state.bills.filter((x) => x.organisationId === organisationId)) {
      items.push({
        id: `bill-${bill.id}`,
        group: 'Bills',
        label: `${bill.number} — ${bill.supplierName}`,
        sublabel: `${formatZar(bill.totalCents)} · ${bill.status}`,
        icon: Receipt,
        onSelect: () => onNavigate('bills'),
      });
    }

    for (const exp of state.expenses.filter((x) => x.organisationId === organisationId)) {
      items.push({
        id: `exp-${exp.id}`,
        group: 'Expenses',
        label: `${exp.number} — ${exp.payeeName}`,
        sublabel: `${formatZar(exp.totalCents)} · ${exp.description}`,
        icon: Wallet,
        onSelect: () => onNavigate('expenses'),
      });
    }

    for (const j of state.journals.filter((x) => x.organisationId === organisationId)) {
      items.push({
        id: `jnl-${j.id}`,
        group: 'Journal Entries',
        label: `${j.reference} — ${j.memo}`,
        sublabel: `${j.date} · ${formatZar(j.totalDebitCents)}`,
        icon: ScrollText,
        onSelect: () => onSelectJournal(j.id),
      });
    }

    for (const acc of getOrgAccounts(state, organisationId)) {
      items.push({
        id: `acc-${acc.id}`,
        group: 'Accounts',
        label: `${acc.code} — ${acc.name}`,
        sublabel: acc.category,
        icon: BookOpen,
        onSelect: () => onDrillAccount(acc.code),
      });
    }

    return items;
  }, [
    state,
    organisationId,
    recentJournalIds,
    theme,
    onNavigate,
    onQuickCreate,
    onSelectJournal,
    onDrillAccount,
    onToggleTheme,
  ]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return allItems.slice(0, 16);
    return allItems
      .filter(
        (i) =>
          i.label.toLowerCase().includes(q) ||
          i.group.toLowerCase().includes(q) ||
          (i.sublabel?.toLowerCase().includes(q) ?? false),
      )
      .slice(0, 24);
  }, [allItems, query]);

  const grouped = useMemo(() => {
    const map = new Map<string, { item: CommandItem; flatIndex: number }[]>();
    filtered.forEach((item, flatIndex) => {
      const list = map.get(item.group) ?? [];
      list.push({ item, flatIndex });
      map.set(item.group, list);
    });
    return Array.from(map.entries());
  }, [filtered]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIndex((i) => Math.min(filtered.length - 1, i + 1));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIndex((i) => Math.max(0, i - 1));
      } else if (e.key === 'Enter' && filtered[activeIndex]) {
        e.preventDefault();
        const target = filtered[activeIndex];
        onClose();
        target.onSelect();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, filtered, activeIndex, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.14 }}
          className="fixed inset-0 z-[80] flex items-start justify-center bg-black/45 pt-[11vh] px-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-label="FOLD command palette"
          onClick={(e) => {
            if (e.target === e.currentTarget) onClose();
          }}
        >
          <motion.div
            ref={dialogRef}
            tabIndex={-1}
            initial={{ opacity: 0, scale: 0.98, y: -6 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.98, y: -4 }}
            transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
            className="k-panel-shadow w-full max-w-2xl rounded-2xl border border-k-border bg-k-surface overflow-hidden"
          >
            <div className="flex items-center gap-3 border-b border-k-border-subtle px-5 py-4 bg-k-surface">
              <Search className="h-4 w-4 text-k-accent-text shrink-0" aria-hidden="true" />
              <input
                ref={inputRef}
                type="text"
                role="combobox"
                aria-expanded="true"
                aria-autocomplete="list"
                aria-controls="command-palette-listbox"
                aria-activedescendant={
                  filtered[activeIndex] ? `cmd-opt-${filtered[activeIndex].id}` : undefined
                }
                aria-label="Search commands and records"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setActiveIndex(0);
                }}
                placeholder="Search commands, accounts, invoices, customers, or journals…"
                className="w-full bg-transparent text-sm text-k-ink placeholder:text-k-ink-muted focus:outline-none focus-visible:outline-none"
              />
              <kbd className="rounded-md border border-k-border bg-k-surface-alt px-1.5 py-0.5 font-mono text-[11px] text-k-ink-muted">
                ESC
              </kbd>
            </div>

            <div
              id="command-palette-listbox"
              role="listbox"
              aria-label="Command results"
              className="max-h-[410px] overflow-y-auto p-2"
            >
              {filtered.length === 0 ? (
                <div className="px-4 py-12 text-center text-xs text-k-ink-muted">
                  No matching records or commands for “{query}”.
                </div>
              ) : (
                grouped.map(([group, entries]) => (
                  <div key={group} role="group" aria-label={group} className="mb-2 last:mb-0">
                    <div className="px-3 py-1.5 text-[11px] font-medium text-k-ink-muted">
                      {group}
                    </div>
                    {entries.map(({ item, flatIndex }) => {
                      const Icon = item.icon;
                      const selected = flatIndex === activeIndex;
                      return (
                        <button
                          key={item.id}
                          id={`cmd-opt-${item.id}`}
                          type="button"
                          role="option"
                          aria-selected={selected}
                          onMouseEnter={() => setActiveIndex(flatIndex)}
                          onClick={() => {
                            onClose();
                            item.onSelect();
                          }}
                          className={`flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-left text-[13px] transition-colors ${
                            selected
                              ? 'bg-k-accent text-white'
                              : 'text-k-ink hover:bg-k-surface-alt'
                          }`}
                        >
                          <span className="flex items-center gap-2.5 min-w-0">
                            <Icon
                              className={`h-4 w-4 shrink-0 ${
                                selected ? 'text-white' : 'text-k-ink-muted'
                              }`}
                            />
                            <span className="truncate font-medium">{item.label}</span>
                          </span>
                          <span className="flex items-center gap-2 shrink-0">
                            {item.sublabel && (
                              <span
                                className={`font-mono text-[11px] ${
                                  selected ? 'text-white/90' : 'text-k-ink-muted'
                                }`}
                              >
                                {item.sublabel}
                              </span>
                            )}
                            <ArrowRight
                              className={`h-3.5 w-3.5 ${selected ? 'text-white opacity-100' : 'opacity-0'}`}
                            />
                          </span>
                        </button>
                      );
                    })}
                  </div>
                ))
              )}
            </div>

            <div className="flex items-center justify-between border-t border-k-border-subtle bg-k-surface-alt px-5 py-2.5 text-[11px] text-k-ink-muted">
              <span>↑↓ Navigate · Enter to run · Esc to close</span>
              <span className="font-medium text-k-ink-2">FOLD</span>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
