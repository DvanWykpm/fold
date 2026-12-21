import { useEffect, useId, useRef, useState } from 'react';
import { X, Plus, Trash2, ArrowLeftRight } from 'lucide-react';
import { toast } from 'sonner';
import type { Journal, PlatformState } from '../domain/entities.ts';
import {
  formatZar,
  getOrgAccountByCode,
  getOrgAccounts,
  parseZarToCents,
  postJournal,
  validateJournalDraft,
} from '../accounting/index.ts';
import { appendAuditLog, getOrgAuditLogs, reverseJournalWithAudit } from '../application/index.ts';
import { useFocusTrap } from '../lib/a11y.ts';
import { SIMULATION_DATE_ISO } from '../lib/simulation.ts';
import { StatusText } from './StatusText.tsx';

interface JournalDrawerProps {
  state: PlatformState;
  organisationId: string;
  actorUserId: string;
  journalId: string;
  onClose: () => void;
  onSelectJournal: (journalId: string) => void;
  onStateChange: (nextState: PlatformState) => void;
}

export function JournalDrawer({
  state,
  organisationId,
  actorUserId,
  journalId,
  onClose,
  onSelectJournal,
  onStateChange,
}: JournalDrawerProps) {
  const journal = state.journals.find(
    (j) => j.id === journalId && j.organisationId === organisationId,
  );
  const [reverseDate, setReverseDate] = useState(journal?.date ?? '2026-03-31');
  const [reverseMemo, setReverseMemo] = useState('');
  const [showReverseForm, setShowReverseForm] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const drawerRef = useRef<HTMLDivElement>(null);
  const titleId = useId();

  useFocusTrap(Boolean(journal), drawerRef);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  if (!journal) return null;

  const balanced = journal.totalDebitCents === journal.totalCreditCents;
  const reversedBy = journal.reversedByJournalId
    ? state.journals.find((j) => j.id === journal.reversedByJournalId)
    : undefined;
  const reverses = journal.reversesJournalId
    ? state.journals.find((j) => j.id === journal.reversesJournalId)
    : undefined;
  const period = state.financialPeriods.find((p) => p.id === journal.periodId);
  const canReverse = journal.status === 'POSTED' && !journal.reversedByJournalId;
  const auditTrail = getOrgAuditLogs(state, organisationId, {
    entityType: 'JOURNAL',
    entityId: journal.id,
  });

  function handleConfirmReverse() {
    if (!journal) return;
    setError(null);
    try {
      const result = reverseJournalWithAudit(state, {
        organisationId,
        actorUserId,
        journalId: journal.id,
        date: reverseDate,
        memo: reverseMemo.trim() || undefined,
      });
      onStateChange(result.state);
      setShowReverseForm(false);
      setReverseMemo('');
      toast.success(`Posted opposing reversal journal ${result.reversal.reference}.`);
      onSelectJournal(result.reversal.id);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to reverse journal.';
      setError(msg);
      toast.error(msg);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/25"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={drawerRef}
        tabIndex={-1}
        className="animate-fold-drawer flex h-full w-full max-w-2xl flex-col bg-k-surface border-l border-k-border-strong shadow-xl"
      >
        <div className="flex items-start justify-between gap-4 border-b border-k-border px-8 py-6">
          <div>
            <div className="flex flex-wrap items-center gap-3 text-xs text-k-ink-muted">
              <span className="fig-ref text-k-ink font-medium">{journal.reference}</span>
              <span aria-hidden="true">·</span>
              <span className="fig-meta">{journal.date}</span>
              <span aria-hidden="true">·</span>
              <StatusText status={journal.status} />
            </div>
            <h2 id={titleId} className="mt-2 text-lg font-semibold tracking-tight text-k-ink">
              {journal.memo}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close journal details"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-k-ink-2 hover:text-k-ink hover:bg-k-hover transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-8 py-6 space-y-6">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-k-ink-2">
            <span>Source: {journal.sourceType.replace(/_/g, ' ')}</span>
            {period && (
              <>
                <span aria-hidden="true">·</span>
                <span>{period.name} ({period.status})</span>
              </>
            )}
            {journal.idempotencyKey && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono text-[11px] text-k-ink-muted">
                  key: {journal.idempotencyKey}
                </span>
              </>
            )}
            {reverses && (
              <>
                <span aria-hidden="true">·</span>
                <button
                  type="button"
                  onClick={() => onSelectJournal(reverses.id)}
                  className="font-mono underline underline-offset-4 hover:text-k-ink"
                >
                  Reverses {reverses.reference}
                </button>
              </>
            )}
            {reversedBy && (
              <>
                <span aria-hidden="true">·</span>
                <button
                  type="button"
                  onClick={() => onSelectJournal(reversedBy.id)}
                  className="font-mono underline underline-offset-4 hover:text-k-ink"
                >
                  Reversed by {reversedBy.reference}
                </button>
              </>
            )}
          </div>

          <div className="border-t border-k-border-strong">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-k-border text-[11px] font-medium uppercase tracking-[0.06em] text-k-ink-muted">
                  <th className="py-3 pr-3">Account</th>
                  <th className="py-3 pr-3">Line Description</th>
                  <th className="py-3 pl-3 text-right">Debit</th>
                  <th className="py-3 pl-3 text-right">Credit</th>
                </tr>
              </thead>
              <tbody>
                {journal.entries.map((entry) => {
                  const account = getOrgAccountByCode(state, organisationId, entry.accountCode);
                  return (
                    <tr key={entry.id} className="border-b border-k-border-subtle text-sm">
                      <td className="py-3 pr-3 align-top whitespace-nowrap">
                        <div className="fig-code text-k-ink">{entry.accountCode}</div>
                        <div className="text-xs text-k-ink-2">{account?.name ?? 'Unknown'}</div>
                      </td>
                      <td className="py-3 pr-3 align-top text-xs text-k-ink-2 leading-relaxed">
                        {entry.description}
                      </td>
                      <td className="py-3 pl-3 align-top text-right fig-table whitespace-nowrap text-k-ink">
                        {entry.debitCents > 0 ? formatZar(entry.debitCents) : '—'}
                      </td>
                      <td className="py-3 pl-3 align-top text-right fig-table whitespace-nowrap text-k-ink">
                        {entry.creditCents > 0 ? formatZar(entry.creditCents) : '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="double-rule-bottom border-t border-k-border-strong text-xs font-semibold">
                  <td colSpan={2} className="py-3 text-k-ink">
                    Totals · {balanced ? 'Balanced' : 'Out of Balance'}
                  </td>
                  <td className="py-3 pl-3 text-right fig-table font-semibold whitespace-nowrap">
                    {formatZar(journal.totalDebitCents)}
                  </td>
                  <td className="py-3 pl-3 text-right fig-table font-semibold whitespace-nowrap">
                    {formatZar(journal.totalCreditCents)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>

          {auditTrail.length > 0 && (
            <div className="space-y-2 border-t border-k-border pt-5">
              <div className="text-[11px] font-medium uppercase tracking-[0.06em] text-k-ink-muted">
                Audit History
              </div>
              <div className="divide-y divide-k-border-subtle">
                {auditTrail.map((log) => (
                  <div key={log.id} className="py-2 text-xs flex flex-wrap justify-between gap-2">
                    <span className="text-k-ink">{log.summary}</span>
                    <span className="font-mono text-[11px] text-k-ink-muted">
                      {log.actorName} · {log.timestamp.slice(0, 10)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {error && (
            <div role="alert" className="rounded-xl border border-k-neg bg-k-neg-bg px-4 py-3 text-xs text-k-neg">
              {error}
            </div>
          )}

          {showReverseForm && canReverse && (
            <div className="border-t border-k-border pt-6 space-y-4">
              <div className="text-sm font-semibold text-k-ink">Post opposing reversal journal</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <label className="block space-y-1.5">
                  <span className="text-xs text-k-ink-2">Reversal Date</span>
                  <input
                    type="date"
                    value={reverseDate}
                    onChange={(e) => setReverseDate(e.target.value)}
                    className="w-full h-9 rounded-xl border border-k-border-control/70 bg-k-surface px-3 text-sm font-mono text-k-ink"
                  />
                </label>
                <label className="block space-y-1.5">
                  <span className="text-xs text-k-ink-2">Reason / Memo</span>
                  <input
                    type="text"
                    value={reverseMemo}
                    onChange={(e) => setReverseMemo(e.target.value)}
                    placeholder={`Reversal of ${journal.reference}`}
                    className="w-full h-9 rounded-xl border border-k-border-control/70 bg-k-surface px-3 text-sm text-k-ink"
                  />
                </label>
              </div>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={handleConfirmReverse}
                  className="rounded-xl px-4 py-2 text-xs font-semibold bg-k-accent text-white hover:bg-k-accent-hover transition-colors whitespace-nowrap"
                >
                  Post Reversal Journal
                </button>
                <button
                  type="button"
                  onClick={() => setShowReverseForm(false)}
                  className="rounded-xl px-4 py-2 text-xs font-medium border border-k-border text-k-ink hover:border-k-border-strong transition-colors whitespace-nowrap"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>

        <div className="flex items-center justify-between gap-4 border-t border-k-border bg-k-surface-alt/60 px-8 py-4">
          <div className="text-xs text-k-ink-muted">
            Immutable posted entry · Corrections require an opposing reversal
          </div>
          {canReverse && !showReverseForm && (
            <button
              type="button"
              onClick={() => {
                setReverseDate(journal.date);
                setShowReverseForm(true);
              }}
              className="inline-flex items-center gap-2 rounded-xl border border-k-border-strong px-4 py-2 text-xs font-medium text-k-ink hover:bg-k-inverse-bg hover:text-k-inverse-ink transition-colors whitespace-nowrap"
            >
              <ArrowLeftRight className="h-3.5 w-3.5" />
              Reverse Journal
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

interface ManualJournalModalProps {
  state: PlatformState;
  organisationId: string;
  actorUserId: string;
  onClose: () => void;
  onPosted: (nextState: PlatformState, journal: Journal) => void;
}

interface DraftLineRow {
  key: string;
  accountCode: string;
  description: string;
  debitText: string;
  creditText: string;
}

export function ManualJournalModal({
  state,
  organisationId,
  actorUserId,
  onClose,
  onPosted,
}: ManualJournalModalProps) {
  const orgAccounts = getOrgAccounts(state, organisationId);
  const org = state.organisations.find((o) => o.id === organisationId);
  const [date, setDate] = useState(SIMULATION_DATE_ISO);
  const [memo, setMemo] = useState('');
  const [rows, setRows] = useState<DraftLineRow[]>([
    { key: '1', accountCode: '5200', description: '', debitText: '500.00', creditText: '' },
    { key: '2', accountCode: '2000', description: '', debitText: '', creditText: '500.00' },
  ]);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const modalRef = useRef<HTMLFormElement>(null);
  const modalTitleId = useId();

  useFocusTrap(true, modalRef);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const parsedEntries = rows.map((row) => ({
    accountCode: row.accountCode,
    description: row.description.trim() || memo.trim() || 'Manual entry',
    debitCents: row.debitText.trim() ? (parseZarToCents(row.debitText) ?? -1) : 0,
    creditCents: row.creditText.trim() ? (parseZarToCents(row.creditText) ?? -1) : 0,
  }));

  const validation = validateJournalDraft(state, organisationId, date, parsedEntries);

  function updateRow(key: string, patch: Partial<DraftLineRow>) {
    setRows((prev) => prev.map((r) => (r.key === key ? { ...r, ...patch } : r)));
    setSubmitError(null);
  }

  function addRow() {
    setRows((prev) => [
      ...prev,
      {
        key: String(Date.now() + Math.random()),
        accountCode: '5200',
        description: '',
        debitText: '',
        creditText: '',
      },
    ]);
  }

  function removeRow(key: string) {
    if (rows.length <= 2) return;
    setRows((prev) => prev.filter((r) => r.key !== key));
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitError(null);
    if (!memo.trim()) {
      setSubmitError('Enter a journal memo describing this entry.');
      return;
    }
    try {
      const res = postJournal(state, {
        organisationId,
        actorUserId,
        date,
        memo: memo.trim(),
        sourceType: 'MANUAL',
        entries: parsedEntries,
        expectedLedgerVersion: org?.ledgerVersion,
      });
      const withAudit = appendAuditLog(res.state, {
        organisationId,
        actorUserId,
        action: 'JOURNAL_POSTED',
        entityType: 'JOURNAL',
        entityId: res.journal.id,
        entityReference: res.journal.reference,
        summary: `Posted manual journal ${res.journal.reference}: ${res.journal.memo}`,
        metadata: { totalDebitCents: res.journal.totalDebitCents },
      });
      toast.success(`Posted manual journal ${res.journal.reference}.`);
      onPosted(withAudit, res.journal);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to post journal.';
      setSubmitError(msg);
      toast.error(msg);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby={modalTitleId}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <form
        ref={modalRef}
        tabIndex={-1}
        onSubmit={handleSubmit}
        className="animate-fold-fade k-panel-shadow flex max-h-[90vh] w-full max-w-3xl flex-col rounded-2xl overflow-hidden bg-k-surface border border-k-border"
      >
        <div className="flex items-center justify-between border-b border-k-border bg-k-surface-alt/60 px-8 py-5">
          <div>
            <h2 id={modalTitleId} className="text-base font-semibold text-k-ink">Post Manual Journal</h2>
            <p className="mt-0.5 text-xs text-k-ink-muted">
              Validates open financial period, integer cents, debit/credit balance, and ledger version {org?.ledgerVersion ?? 0}.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close manual journal modal"
            className="flex h-9 w-9 items-center justify-center rounded-lg text-k-ink-2 hover:bg-k-hover hover:text-k-ink"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-8 py-6 space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <label className="block space-y-1.5">
              <span className="text-xs text-k-ink-2">Posting Date</span>
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                required
                className="w-full rounded-xl border border-k-border bg-k-surface px-3 py-2 text-sm font-mono focus:border-k-accent focus:outline-none"
              />
            </label>
            <label className="block space-y-1.5 sm:col-span-2">
              <span className="text-xs text-k-ink-2">Memo</span>
              <input
                type="text"
                value={memo}
                onChange={(e) => setMemo(e.target.value)}
                placeholder="e.g. Month-end cleaning accrual"
                className="w-full rounded-xl border border-k-border bg-k-surface px-3 py-2 text-sm focus:border-k-accent focus:outline-none"
              />
            </label>
          </div>

          <div className="overflow-x-auto border-t border-k-border-strong">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-k-border text-[11px] font-medium uppercase tracking-[0.06em] text-k-ink-muted">
                  <th className="py-2.5 pr-2">Account</th>
                  <th className="py-2.5 px-2">Line Note</th>
                  <th className="py-2.5 px-2 text-right">Debit (ZAR)</th>
                  <th className="py-2.5 px-2 text-right">Credit (ZAR)</th>
                  <th className="py-2.5 pl-2 w-8"></th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.key} className="border-b border-k-border-subtle">
                    <td className="py-2 pr-2">
                      <select
                        value={row.accountCode}
                        onChange={(e) => updateRow(row.key, { accountCode: e.target.value })}
                        className="w-full min-w-[190px] rounded-lg border border-k-border bg-k-surface px-2.5 py-1.5 text-xs focus:border-k-accent focus:outline-none"
                      >
                        {orgAccounts.map((acc) => (
                          <option key={acc.code} value={acc.code}>
                            {acc.code} — {acc.name}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="py-2 px-2">
                      <input
                        type="text"
                        value={row.description}
                        onChange={(e) => updateRow(row.key, { description: e.target.value })}
                        placeholder="Optional detail"
                        className="w-full min-w-[140px] rounded-lg border border-k-border bg-k-surface px-2.5 py-1.5 text-xs focus:border-k-accent focus:outline-none"
                      />
                    </td>
                    <td className="py-2 px-2">
                      <input
                        type="text"
                        inputMode="decimal"
                        value={row.debitText}
                        onChange={(e) =>
                          updateRow(row.key, {
                            debitText: e.target.value,
                            creditText: e.target.value ? '' : row.creditText,
                          })
                        }
                        placeholder="0.00"
                        className="w-28 rounded-lg border border-k-border bg-k-surface px-2.5 py-1.5 text-right fig-table focus:border-k-accent focus:outline-none"
                      />
                    </td>
                    <td className="py-2 px-2">
                      <input
                        type="text"
                        inputMode="decimal"
                        value={row.creditText}
                        onChange={(e) =>
                          updateRow(row.key, {
                            creditText: e.target.value,
                            debitText: e.target.value ? '' : row.debitText,
                          })
                        }
                        placeholder="0.00"
                        className="w-28 rounded-lg border border-k-border bg-k-surface px-2.5 py-1.5 text-right fig-table focus:border-k-accent focus:outline-none"
                      />
                    </td>
                    <td className="py-2 pl-2 text-right">
                      <button
                        type="button"
                        onClick={() => removeRow(row.key)}
                        disabled={rows.length <= 2}
                        aria-label="Remove line"
                        className="rounded-lg p-1 text-k-ink-muted hover:text-k-ink disabled:opacity-30"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t border-k-border-strong text-xs font-semibold">
                  <td colSpan={2} className="py-3">
                    <button
                      type="button"
                      onClick={addRow}
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-k-accent-text underline underline-offset-4 hover:opacity-75"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Add line
                    </button>
                  </td>
                  <td className="py-3 px-2 text-right fig-table font-semibold whitespace-nowrap">
                    {formatZar(Math.max(0, validation.totalDebitCents))}
                  </td>
                  <td className="py-3 px-2 text-right fig-table font-semibold whitespace-nowrap">
                    {formatZar(Math.max(0, validation.totalCreditCents))}
                  </td>
                  <td />
                </tr>
              </tfoot>
            </table>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-k-border pt-4 text-xs">
            <span className={validation.valid ? 'font-semibold text-k-pos' : 'text-k-ink-2'}>
              {validation.valid ? 'Balanced · Ready to post' : `Cannot post · ${validation.errors[0]}`}
            </span>
            <span className="fig-table text-k-ink-2">
              Difference: {formatZar(validation.differenceCents)}
            </span>
          </div>

          {submitError && (
            <div role="alert" className="rounded-xl border border-k-neg bg-k-neg-bg px-4 py-3 text-xs text-k-neg">
              {submitError}
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-3 border-t border-k-border bg-k-surface-alt/60 px-8 py-4">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-k-border bg-k-surface px-4 py-2 text-xs font-medium text-k-ink hover:border-k-border-strong transition-colors"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={!validation.valid}
            className="rounded-xl bg-k-accent px-5 py-2 text-xs font-semibold text-white hover:bg-k-accent-hover disabled:opacity-40 transition-colors"
          >
            Post Journal
          </button>
        </div>
      </form>
    </div>
  );
}
