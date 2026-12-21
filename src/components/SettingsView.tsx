import { useMemo, useState } from 'react';
import { ArrowUpRight, Check, Globe, Moon, Palette, RotateCcw, Sun } from 'lucide-react';
import { toast } from 'sonner';
import {
  ROLE_PERMISSIONS,
  type Permission,
  type PlatformState,
  type Role,
  type TaxCategory,
  type TaxRegime,
  type TaxScope,
} from '../domain/entities.ts';
import { formatZaDate, getOrgTaxCodes } from '../accounting/index.ts';
import { createTaxCode, setOrganisationTaxRegime } from '../application/index.ts';
import { switchActiveOrganisation } from '../infrastructure/index.ts';
import type { ThemeMode } from '../types/theme.ts';
import { PageHeader } from './ui/PageHeader.tsx';

interface SettingsViewProps {
  state: PlatformState;
  organisationId: string;
  actorUserId: string;
  theme: ThemeMode;
  onToggleTheme: () => void;
  onNavigateBrandLab: () => void;
  onNavigateMarketing: () => void;
  onStateChange: (nextState: PlatformState) => void;
  onRequestResetSeed: () => void;
}

type SettingsTab = 'profile' | 'users' | 'tax-codes' | 'preferences';

const ALL_ROLES: readonly Role[] = ['OWNER', 'ACCOUNTANT', 'APPROVER', 'BOOKKEEPER', 'VIEWER'];
const MATRIX_PERMISSIONS: readonly { key: Permission; label: string }[] = [
  { key: 'ledger:read', label: 'View ledger & reports' },
  { key: 'document:create', label: 'Create invoices & bills' },
  { key: 'document:approve', label: 'Approve documents' },
  { key: 'document:post', label: 'Post documents to ledger' },
  { key: 'journal:post', label: 'Post manual journals' },
  { key: 'journal:reverse', label: 'Reverse posted journals' },
  { key: 'bank:reconcile', label: 'Reconcile bank feeds' },
  { key: 'period:manage', label: 'Close & lock periods' },
  { key: 'tax:manage', label: 'Configure tax codes' },
  { key: 'org:manage', label: 'Manage organisation settings' },
];

export function SettingsView({
  state,
  organisationId,
  actorUserId,
  theme,
  onToggleTheme,
  onNavigateBrandLab,
  onNavigateMarketing,
  onStateChange,
  onRequestResetSeed,
}: SettingsViewProps) {
  const [tab, setTab] = useState<SettingsTab>('profile');
  const [taxCodeInput, setTaxCodeInput] = useState('');
  const [taxNameInput, setTaxNameInput] = useState('');
  const [taxRateInput, setTaxRateInput] = useState('15');
  const [taxScope, setTaxScope] = useState<TaxScope>('BOTH');
  const [taxCategory, setTaxCategory] = useState<TaxCategory>('STANDARD');
  const [error, setError] = useState<string | null>(null);

  const activeOrg = state.organisations.find((o) => o.id === organisationId)!;
  const orgUsers = useMemo(
    () => state.users.filter((u) => u.organisationId === organisationId),
    [state.users, organisationId],
  );
  const taxCodes = useMemo(
    () => getOrgTaxCodes(state.taxCodes, organisationId),
    [state.taxCodes, organisationId],
  );

  function handleSetRegime(regime: TaxRegime) {
    try {
      const next = setOrganisationTaxRegime(state, {
        organisationId,
        actorUserId,
        taxRegime: regime,
      });
      onStateChange(next);
      toast.success(
        `Switched tax regime to ${regime === 'STANDARD_VAT' ? 'Standard VAT (15%)' : 'Turnover Tax (0%)'}.`,
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to update tax regime.');
    }
  }

  function handleAddTaxCode(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      const res = createTaxCode(state, {
        organisationId,
        actorUserId,
        code: taxCodeInput,
        name: taxNameInput,
        ratePercent: Number(taxRateInput),
        scope: taxScope,
        category: taxCategory,
        taxControlAccountCode: '2200',
        effectiveFrom: '2026-03-01',
      });
      onStateChange(res.state);
      setTaxCodeInput('');
      setTaxNameInput('');
      toast.success(`Added tax code ${res.taxCode.code}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to create tax code.';
      setError(msg);
      toast.error(msg);
    }
  }

  return (
    <div className="animate-lz-fade space-y-6">
      <PageHeader
        title="Settings"
        description="Manage organisation tenancy, South African tax regime, configurable tax codes, role permissions, and local workspace preferences."
      />

      {/* Tabs */}
      <div className="flex flex-wrap items-center gap-6 border-b border-k-border pb-3">
        {(
          [
            ['profile', 'Organisation Profile'],
            ['users', 'Users & Permissions'],
            ['tax-codes', `Tax Codes (${taxCodes.length})`],
            ['preferences', 'Preferences'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => {
              setTab(id);
              setError(null);
            }}
            className={`pb-3 -mb-[13px] text-xs font-medium border-b-2 transition-colors whitespace-nowrap ${
              tab === id
                ? 'border-k-accent text-k-ink'
                : 'border-transparent text-k-ink-muted hover:text-k-ink'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* 1. Organisation Profile & Tax Regime */}
      {tab === 'profile' && (
        <div className="space-y-6">
          <div className="rounded-2xl border border-k-border bg-k-surface p-6 space-y-5 k-card-shadow">
            <div className="flex flex-wrap items-start justify-between gap-4 border-b border-k-border-subtle pb-4">
              <div>
                <h3 className="text-base font-semibold text-k-ink">{activeOrg.name}</h3>
                <p className="mt-0.5 text-xs text-k-ink-muted">
                  Jurisdiction {activeOrg.jurisdiction} · Base currency {activeOrg.baseCurrency} · Fiscal year starts month {activeOrg.fiscalYearStartMonth} (March)
                </p>
              </div>
              <span className="fig-code text-k-ink-2">
                Ledger v{activeOrg.ledgerVersion}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-6 text-xs">
              <div>
                <div className="text-k-ink-muted">Registration Number</div>
                <div className="mt-1 fig-ref font-medium text-k-ink">
                  {activeOrg.registrationNumber ?? '—'}
                </div>
              </div>
              <div>
                <div className="text-k-ink-muted">VAT Number</div>
                <div className="mt-1 fig-ref font-medium text-k-ink">
                  {activeOrg.vatNumber ?? 'Not VAT registered'}
                </div>
              </div>
              <div>
                <div className="text-k-ink-muted">Tax Regime</div>
                <div className="mt-1.5 inline-flex rounded-xl border border-k-border bg-k-surface-alt p-1">
                  <button
                    type="button"
                    onClick={() => handleSetRegime('STANDARD_VAT')}
                    className={`rounded-lg px-3 py-1.5 text-[11px] font-medium transition-colors whitespace-nowrap ${
                      activeOrg.taxRegime === 'STANDARD_VAT'
                        ? 'bg-k-surface text-k-ink shadow-sm'
                        : 'text-k-ink-2 hover:text-k-ink'
                    }`}
                  >
                    Standard VAT
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSetRegime('TURNOVER_TAX')}
                    className={`rounded-lg px-3 py-1.5 text-[11px] font-medium transition-colors whitespace-nowrap ${
                      activeOrg.taxRegime === 'TURNOVER_TAX'
                        ? 'bg-k-surface text-k-ink shadow-sm'
                        : 'text-k-ink-2 hover:text-k-ink'
                    }`}
                  >
                    Turnover Tax
                  </button>
                </div>
              </div>
            </div>
          </div>

          <div className="rounded-2xl border border-k-border bg-k-surface p-6 space-y-4 k-card-shadow">
            <div>
              <h3 className="text-sm font-semibold text-k-ink">Multi-Tenant Workspaces</h3>
              <p className="mt-0.5 text-xs text-k-ink-muted">
                Every account, journal, invoice, bill, tax code, financial period, and audit log is isolated by{' '}
                <span className="fig-code text-k-ink">organisationId</span>.
              </p>
            </div>
            <div className="divide-y divide-k-border-subtle border-t border-k-border-subtle">
              {state.organisations.map((o) => {
                const active = o.id === organisationId;
                const jCount = state.journals.filter((j) => j.organisationId === o.id).length;
                return (
                  <div key={o.id} className="flex flex-wrap items-center justify-between gap-4 py-4">
                    <div>
                      <div className="flex items-center gap-2.5">
                        <span className="text-sm font-semibold text-k-ink">{o.name}</span>
                        {active && (
                          <span className="text-[10px] font-semibold uppercase tracking-[0.06em] text-k-pos">
                            Active
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 fig-meta text-k-ink-muted">
                        {o.taxRegime === 'STANDARD_VAT' ? 'Standard VAT' : 'Turnover Tax'} · {jCount} journals · v{o.ledgerVersion}
                      </div>
                    </div>
                    {!active && (
                      <button
                        type="button"
                        onClick={() => {
                          onStateChange(switchActiveOrganisation(state, o.id));
                          toast.success(`Switched workspace to ${o.name}`);
                        }}
                        className="rounded-xl border border-k-border-strong bg-k-surface px-3.5 py-1.5 text-xs font-medium text-k-ink hover:bg-k-inverse-bg hover:text-k-inverse-ink transition-colors"
                      >
                        Switch Workspace
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* 2. Users & Permissions (Read-only RBAC Matrix) */}
      {tab === 'users' && (
        <div className="space-y-6">
          <div className="rounded-xl border border-k-border bg-k-surface-alt px-4 py-3 text-xs text-k-ink-2">
            Read-only RBAC capability preview. Multi-user authentication, invitations, and server-side session enforcement are deferred until the backend database phase.
          </div>

          <div className="rounded-2xl border border-k-border bg-k-surface p-6 space-y-4 k-card-shadow">
            <h3 className="text-sm font-semibold text-k-ink">
              Workspace Members ({orgUsers.length})
            </h3>
            <div className="divide-y divide-k-border-subtle border-t border-k-border-subtle">
              {orgUsers.map((u) => (
                <div key={u.id} className="flex flex-wrap items-center justify-between gap-4 py-3 text-xs">
                  <div>
                    <div className="font-semibold text-k-ink">{u.fullName}</div>
                    <div className="text-k-ink-muted">{u.email}</div>
                  </div>
                  <div className="flex items-center gap-3 fig-code">
                    <span className="text-k-ink">{u.role}</span>
                    {u.id === actorUserId && (
                      <span className="text-[10px] uppercase tracking-[0.06em] text-k-pos">
                        Current
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-2xl border border-k-border bg-k-surface p-6 overflow-x-auto k-card-shadow">
            <h3 className="text-sm font-semibold text-k-ink mb-4">Role Permission Matrix</h3>
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-k-border-strong text-[10px] font-medium uppercase tracking-[0.06em] text-k-ink-muted">
                  <th className="py-2.5 pr-4">Permission</th>
                  {ALL_ROLES.map((r) => (
                    <th key={r} className="py-2.5 px-3 text-center">
                      {r}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-k-border-subtle">
                {MATRIX_PERMISSIONS.map((perm) => (
                  <tr key={perm.key}>
                    <td className="py-2.5 pr-4 text-k-ink">{perm.label}</td>
                    {ALL_ROLES.map((role) => {
                      const allowed = ROLE_PERMISSIONS[role].includes(perm.key);
                      return (
                        <td key={role} className="py-2.5 px-3 text-center">
                          {allowed ? (
                            <Check className="h-3.5 w-3.5 text-k-pos inline-block" />
                          ) : (
                            <span className="text-k-border">—</span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 3. Tax Codes */}
      {tab === 'tax-codes' && (
        <div className="space-y-6">
          <form
            onSubmit={handleAddTaxCode}
            className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end rounded-2xl border border-k-border bg-k-surface p-5 sm:p-6 k-card-shadow"
          >
            <label className="sm:col-span-2 block space-y-1">
              <span className="text-[11px] font-medium text-k-ink-2">Code</span>
              <input
                type="text"
                required
                value={taxCodeInput}
                onChange={(e) => setTaxCodeInput(e.target.value)}
                placeholder="e.g. VAT16"
                className="w-full rounded-xl border border-k-border bg-k-surface px-3 py-2 text-xs font-mono uppercase text-k-ink focus:border-k-accent focus:outline-none"
              />
            </label>
            <label className="sm:col-span-3 block space-y-1">
              <span className="text-[11px] font-medium text-k-ink-2">Name</span>
              <input
                type="text"
                required
                value={taxNameInput}
                onChange={(e) => setTaxNameInput(e.target.value)}
                placeholder="e.g. Future Standard Rate"
                className="w-full rounded-xl border border-k-border bg-k-surface px-3 py-2 text-xs text-k-ink focus:border-k-accent focus:outline-none"
              />
            </label>
            <label className="sm:col-span-1 block space-y-1">
              <span className="text-[11px] font-medium text-k-ink-2">Rate %</span>
              <input
                type="number"
                min="0"
                max="100"
                step="0.01"
                value={taxRateInput}
                onChange={(e) => setTaxRateInput(e.target.value)}
                className="w-full rounded-xl border border-k-border bg-k-surface px-2.5 py-2 text-xs fig-table text-right text-k-ink focus:border-k-accent focus:outline-none"
              />
            </label>
            <label className="sm:col-span-2 block space-y-1">
              <span className="text-[11px] font-medium text-k-ink-2">Scope</span>
              <select
                value={taxScope}
                onChange={(e) => setTaxScope(e.target.value as TaxScope)}
                className="w-full rounded-xl border border-k-border bg-k-surface px-2.5 py-2 text-xs focus:border-k-accent focus:outline-none"
              >
                <option value="BOTH">Both</option>
                <option value="SALES">Sales</option>
                <option value="PURCHASES">Purchases</option>
              </select>
            </label>
            <label className="sm:col-span-2 block space-y-1">
              <span className="text-[11px] font-medium text-k-ink-2">Category</span>
              <select
                value={taxCategory}
                onChange={(e) => setTaxCategory(e.target.value as TaxCategory)}
                className="w-full rounded-xl border border-k-border bg-k-surface px-2.5 py-2 text-xs focus:border-k-accent focus:outline-none"
              >
                <option value="STANDARD">Standard</option>
                <option value="ZERO_RATED">Zero-Rated</option>
                <option value="EXEMPT">Exempt</option>
                <option value="OUT_OF_SCOPE">Out of Scope</option>
              </select>
            </label>
            <div className="sm:col-span-2">
              <button
                type="submit"
                className="w-full rounded-xl bg-k-accent text-white px-3 py-2 text-xs font-semibold hover:bg-k-accent-hover transition-colors"
              >
                Add Tax Code
              </button>
            </div>
            {error && (
              <div className="sm:col-span-12 rounded-xl border border-k-neg bg-k-neg-bg px-3 py-2 text-xs text-k-neg">
                {error}
              </div>
            )}
          </form>

          <div className="rounded-2xl border border-k-border bg-k-surface p-5 sm:p-6 overflow-x-auto k-card-shadow">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-k-border-strong text-[11px] font-medium uppercase tracking-[0.06em] text-k-ink-muted">
                  <th className="py-3 pr-4">Code</th>
                  <th className="py-3 pr-4">Name</th>
                  <th className="py-3 pr-4">Scope</th>
                  <th className="py-3 pr-4">Control Acc</th>
                  <th className="py-3 pr-4">Effective</th>
                  <th className="py-3 pl-4 text-right">Rate</th>
                </tr>
              </thead>
              <tbody>
                {taxCodes.map((tc) => (
                  <tr key={tc.id} className="border-b border-k-border-subtle">
                    <td className="py-3 pr-4 fig-code font-medium text-k-ink">
                      {tc.code}
                    </td>
                    <td className="py-3 pr-4 text-sm text-k-ink">{tc.name}</td>
                    <td className="py-3 pr-4 text-xs text-k-ink-2">{tc.scope}</td>
                    <td className="py-3 pr-4 fig-code text-k-ink-2">
                      {tc.taxControlAccountCode}
                    </td>
                    <td className="py-3 pr-4 fig-meta text-k-ink-muted">
                      {formatZaDate(tc.effectiveFrom)}
                    </td>
                    <td className="py-3 pl-4 text-right fig-table font-medium text-k-ink">
                      {(tc.rateBps / 100).toFixed(2)}%
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 4. Preferences */}
      {tab === 'preferences' && (
        <div className="space-y-6">
          <div className="rounded-2xl border border-k-border bg-k-surface p-6 space-y-4 k-card-shadow">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <h3 className="text-sm font-semibold text-k-ink">Appearance</h3>
                <p className="mt-0.5 text-xs text-k-ink-muted">
                  Choose between the primary Warm Chalk light canvas and Midnight Ink dark workspace. Preference persists independently in your browser.
                </p>
              </div>
              <div className="inline-flex rounded-xl border border-k-border p-1 bg-k-surface-alt" role="group" aria-label="Theme mode">
                <button
                  type="button"
                  onClick={() => {
                    if (theme !== 'light') onToggleTheme();
                  }}
                  aria-pressed={theme === 'light'}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                    theme === 'light'
                      ? 'bg-k-surface text-k-ink shadow-sm'
                      : 'text-k-ink-2 hover:text-k-ink'
                  }`}
                >
                  <Sun className="h-3.5 w-3.5" />
                  Warm Chalk
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (theme !== 'dark') onToggleTheme();
                  }}
                  aria-pressed={theme === 'dark'}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                    theme === 'dark'
                      ? 'bg-k-surface text-k-ink shadow-sm'
                      : 'text-k-ink-2 hover:text-k-ink'
                  }`}
                >
                  <Moon className="h-3.5 w-3.5" />
                  Midnight Ink
                </button>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="rounded-2xl border border-k-border bg-k-surface p-6 flex flex-col justify-between gap-4 k-card-shadow">
              <div>
                <div className="flex items-center gap-2">
                  <Palette className="h-4 w-4 text-k-accent-text" />
                  <h3 className="text-sm font-semibold text-k-ink">FOLD Brand Kit</h3>
                </div>
                <p className="mt-1 text-xs text-k-ink-muted leading-relaxed">
                  Explore the geometric folded-paper F logo, animated Fold → Focus → Move transformation, palette tokens, typography scale, and paper character poses.
                </p>
              </div>
              <button
                type="button"
                onClick={onNavigateBrandLab}
                className="self-start inline-flex items-center gap-1.5 rounded-xl bg-k-accent px-4 py-2 text-xs font-semibold text-white hover:bg-k-accent-hover transition-colors whitespace-nowrap"
              >
                Open Brand Kit
                <ArrowUpRight className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="rounded-2xl border border-k-border bg-k-surface p-6 flex flex-col justify-between gap-4 k-card-shadow">
              <div>
                <div className="flex items-center gap-2">
                  <Globe className="h-4 w-4 text-k-orange-text" />
                  <h3 className="text-sm font-semibold text-k-ink">FOLD Product Site</h3>
                </div>
                <p className="mt-1 text-xs text-k-ink-muted leading-relaxed">
                  Preview the public-facing FOLD marketing landing experience featuring editorial architecture, product showcases, and live workspace data.
                </p>
              </div>
              <button
                type="button"
                onClick={onNavigateMarketing}
                className="self-start inline-flex items-center gap-1.5 rounded-xl border border-k-border bg-k-surface-alt px-4 py-2 text-xs font-semibold text-k-ink hover:border-k-accent/60 transition-colors whitespace-nowrap"
              >
                View Product Site
                <ArrowUpRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          <div className="rounded-2xl border border-k-border bg-k-surface p-6 space-y-4 k-card-shadow">
            <h3 className="text-sm font-semibold text-k-ink">Formatting &amp; Persistence</h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-6 text-xs">
              <div>
                <div className="text-k-ink-muted">Locale &amp; Dates</div>
                <div className="mt-1 fig-meta text-k-ink">{activeOrg.locale} (DD MMM YYYY)</div>
              </div>
              <div>
                <div className="text-k-ink-muted">Currency Precision</div>
                <div className="mt-1 fig-meta text-k-ink">ZAR · Integer cents (BigInt safe)</div>
              </div>
              <div>
                <div className="text-k-ink-muted">Storage Layer</div>
                <div className="mt-1 fig-code text-k-ink break-all">
                  localStorage (ledgerza_platform_state_v2 preserved)
                </div>
              </div>
            </div>
          </div>

          <div className="rounded-2xl border border-k-border bg-k-surface p-6 flex flex-wrap items-center justify-between gap-4 k-card-shadow">
            <div>
              <h3 className="text-sm font-semibold text-k-ink">Reset Seed Dataset</h3>
              <p className="mt-0.5 text-xs text-k-ink-muted">
                Restore both South African demo organisations, journals, invoices, bills, and bank reconciliation data to their clean baseline state.
              </p>
            </div>
            <button
              type="button"
              onClick={onRequestResetSeed}
              className="inline-flex items-center gap-1.5 rounded-xl border border-k-neg px-4 py-2 text-xs font-medium text-k-neg hover:bg-k-neg-bg transition-colors whitespace-nowrap"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reset Seed Data
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
