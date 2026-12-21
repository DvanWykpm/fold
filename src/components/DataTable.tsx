import { useCallback, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  Columns3,
  Download,
  Search,
} from 'lucide-react';
import { escapeCsvCell } from '../accounting/index.ts';
import { downloadTextFile } from '../lib/storage.ts';
import { useDismissableLayer } from '../lib/a11y.ts';

export interface DataTableColumn<T> {
  id: string;
  header: string;
  align?: 'left' | 'right';
  className?: string;
  headerClassName?: string;
  defaultVisible?: boolean;
  sortable?: boolean;
  sortValue?: (row: T) => string | number;
  searchValue?: (row: T) => string;
  exportValue?: (row: T) => string | number;
  render: (row: T) => React.ReactNode;
}

export interface BulkAction<T> {
  label: string;
  onAction: (selectedRows: T[], clearSelection: () => void) => void;
}

interface DataTableProps<T extends { id: string }> {
  rows: readonly T[];
  columns: readonly DataTableColumn<T>[];
  searchPlaceholder?: string;
  emptyText?: string;
  errorText?: string | null;
  pageSize?: number;
  selectable?: boolean;
  bulkActions?: readonly BulkAction<T>[];
  exportFilename?: string;
  onRowClick?: (row: T) => void;
  getRowLabel?: (row: T) => string;
  toolbarExtra?: React.ReactNode;
}

export function DataTable<T extends { id: string }>({
  rows,
  columns,
  searchPlaceholder = 'Search records…',
  emptyText = 'No records match the current filters.',
  errorText = null,
  pageSize = 10,
  selectable = false,
  bulkActions = [],
  exportFilename,
  onRowClick,
  getRowLabel,
  toolbarExtra,
}: DataTableProps<T>) {
  const [query, setQuery] = useState('');
  const [sortColId, setSortColId] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [page, setPage] = useState(1);
  const [showColumnsMenu, setShowColumnsMenu] = useState(false);
  const columnsMenuRef = useRef<HTMLDivElement>(null);
  const closeColumnsMenu = useCallback(() => setShowColumnsMenu(false), []);
  useDismissableLayer(showColumnsMenu, columnsMenuRef, closeColumnsMenu);

  const [hiddenCols, setHiddenCols] = useState<Set<string>>(
    () => new Set(columns.filter((c) => c.defaultVisible === false).map((c) => c.id)),
  );
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  const visibleColumns = useMemo(
    () => columns.filter((c) => !hiddenCols.has(c.id)),
    [columns, hiddenCols],
  );

  const filteredRows = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [...rows];
    return rows.filter((row) =>
      columns.some((col) => {
        if (!col.searchValue) return false;
        return col.searchValue(row).toLowerCase().includes(q);
      }),
    );
  }, [rows, columns, query]);

  const sortedRows = useMemo(() => {
    if (!sortColId) return filteredRows;
    const col = columns.find((c) => c.id === sortColId);
    if (!col || !col.sortValue) return filteredRows;
    const dir = sortDir === 'asc' ? 1 : -1;
    return [...filteredRows].sort((a, b) => {
      const av = col.sortValue!(a);
      const bv = col.sortValue!(b);
      if (typeof av === 'number' && typeof bv === 'number') {
        return (av - bv) * dir;
      }
      return String(av).localeCompare(String(bv)) * dir;
    });
  }, [filteredRows, columns, sortColId, sortDir]);

  const totalPages = Math.max(1, Math.ceil(sortedRows.length / pageSize));
  const currentPage = Math.min(page, totalPages);
  const pagedRows = sortedRows.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  const allPageSelected =
    pagedRows.length > 0 && pagedRows.every((r) => selectedIds.has(r.id));

  function toggleSort(col: DataTableColumn<T>) {
    if (!col.sortable || !col.sortValue) return;
    if (sortColId !== col.id) {
      setSortColId(col.id);
      setSortDir('asc');
    } else if (sortDir === 'asc') {
      setSortDir('desc');
    } else {
      setSortColId(null);
    }
    setPage(1);
  }

  function toggleColumn(colId: string) {
    setHiddenCols((prev) => {
      const next = new Set(prev);
      if (next.has(colId)) next.delete(colId);
      else if (visibleColumns.length > 1) next.add(colId);
      return next;
    });
  }

  function toggleSelectAllPage() {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allPageSelected) {
        for (const r of pagedRows) next.delete(r.id);
      } else {
        for (const r of pagedRows) next.add(r.id);
      }
      return next;
    });
  }

  function toggleSelectRow(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function handleExportCsv() {
    const exportCols = visibleColumns.filter((c) => c.exportValue);
    if (exportCols.length === 0) return;
    const header = exportCols.map((c) => escapeCsvCell(c.header)).join(',');
    const targetRows =
      selectedIds.size > 0
        ? sortedRows.filter((r) => selectedIds.has(r.id))
        : sortedRows;
    const body = targetRows.map((r) =>
      exportCols.map((c) => escapeCsvCell(c.exportValue!(r))).join(','),
    );
    downloadTextFile(exportFilename ?? 'fold-export.csv', [header, ...body].join('\n'));
  }

  const selectedRows = useMemo(
    () => rows.filter((r) => selectedIds.has(r.id)),
    [rows, selectedIds],
  );

  const hasSearchableCol = columns.some((c) => Boolean(c.searchValue));
  const hasExportableCol = Boolean(exportFilename) && columns.some((c) => Boolean(c.exportValue));

  return (
    <div className="space-y-3">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3 flex-1 min-w-[200px]">
          {hasSearchableCol && (
            <div className="relative flex-1 max-w-xs min-w-[180px]">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-k-ink-muted" />
              <input
                type="search"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setPage(1);
                }}
                placeholder={searchPlaceholder}
                aria-label={searchPlaceholder}
                className="w-full h-9 rounded-xl border border-k-border-control/70 bg-k-surface-alt pl-8 pr-3 text-xs text-k-ink placeholder:text-k-ink-muted focus:bg-k-surface transition-colors"
              />
            </div>
          )}
          {toolbarExtra}
        </div>

        <div ref={columnsMenuRef} className="flex items-center gap-2 relative">
          <button
            type="button"
            aria-expanded={showColumnsMenu}
            aria-haspopup="menu"
            onClick={() => setShowColumnsMenu((v) => !v)}
            className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-k-border-control/70 bg-k-surface px-3 text-xs font-medium text-k-ink hover:border-k-accent-text transition-colors whitespace-nowrap"
          >
            <Columns3 className="h-3.5 w-3.5" />
            Columns
          </button>
          {showColumnsMenu && (
            <div
              role="menu"
              aria-label="Toggle visible columns"
              className="k-panel-shadow absolute right-0 top-full z-20 mt-1.5 w-48 rounded-xl border border-k-border bg-k-surface p-1.5 space-y-0.5"
            >
              {columns.map((col) => {
                const checked = !hiddenCols.has(col.id);
                return (
                  <label
                    key={col.id}
                    className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs text-k-ink hover:bg-k-hover cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleColumn(col.id)}
                      className="accent-k-accent"
                    />
                    <span className="truncate">{col.header}</span>
                  </label>
                );
              })}
            </div>
          )}
          {hasExportableCol && (
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-k-border-control/70 bg-k-surface px-3 text-xs font-medium text-k-ink hover:border-k-accent-text transition-colors whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" />
              {selectedIds.size > 0 ? `Export (${selectedIds.size})` : 'Export CSV'}
            </button>
          )}
        </div>
      </div>

      {/* Contextual Bulk Action Bar */}
      {selectable && selectedRows.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-k-accent/30 bg-k-accent/10 px-4 py-2.5 text-xs">
          <div className="fig-ref font-semibold text-k-ink">
            {selectedRows.length} selected
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {bulkActions.map((act) => (
              <button
                key={act.label}
                type="button"
                onClick={() => act.onAction(selectedRows, () => setSelectedIds(new Set()))}
                className="font-semibold text-k-accent-text underline underline-offset-4 hover:opacity-75 whitespace-nowrap"
              >
                {act.label}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setSelectedIds(new Set())}
              className="text-k-ink-2 hover:text-k-ink"
            >
              Clear
            </button>
          </div>
        </div>
      )}

      {errorText && (
        <div role="alert" className="rounded-xl border border-k-neg bg-k-neg-bg px-4 py-3 text-xs text-k-neg">
          {errorText}
        </div>
      )}

      {/* Table */}
      <div className="overflow-x-auto border-t border-k-border">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-k-border fig-meta font-medium uppercase tracking-[0.06em] text-k-ink-muted">
              {selectable && (
                <th className="py-3 pr-2 w-8">
                  <input
                    type="checkbox"
                    checked={allPageSelected}
                    onChange={toggleSelectAllPage}
                    aria-label="Select all rows on page"
                    className="accent-k-accent"
                  />
                </th>
              )}
              {visibleColumns.map((col) => {
                const isSorted = sortColId === col.id;
                const ariaSort = col.sortable
                  ? isSorted
                    ? sortDir === 'asc'
                      ? 'ascending'
                      : 'descending'
                    : 'none'
                  : undefined;
                return (
                  <th
                    key={col.id}
                    aria-sort={ariaSort}
                    className={`py-3 px-2 first:pl-0 last:pr-0 whitespace-nowrap ${
                      col.align === 'right' ? 'text-right' : 'text-left'
                    } ${col.headerClassName ?? ''}`}
                  >
                    {col.sortable && col.sortValue ? (
                      <button
                        type="button"
                        onClick={() => toggleSort(col)}
                        className={`inline-flex items-center gap-1 uppercase tracking-[0.06em] hover:text-k-ink ${
                          col.align === 'right' ? 'flex-row-reverse' : ''
                        } ${isSorted ? 'text-k-ink' : ''}`}
                      >
                        <span>{col.header}</span>
                        {isSorted ? (
                          sortDir === 'asc' ? (
                            <ArrowUp className="h-3 w-3" aria-hidden="true" />
                          ) : (
                            <ArrowDown className="h-3 w-3" aria-hidden="true" />
                          )
                        ) : (
                          <ArrowUpDown className="h-3 w-3 opacity-50" aria-hidden="true" />
                        )}
                      </button>
                    ) : (
                      col.header
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {pagedRows.length === 0 ? (
              <tr>
                <td
                  colSpan={visibleColumns.length + (selectable ? 1 : 0)}
                  className="py-12 text-center text-xs text-k-ink-muted"
                >
                  {emptyText}
                </td>
              </tr>
            ) : (
              pagedRows.map((row, rowIndex) => {
                const isSelected = selectedIds.has(row.id);
                const rowLabel = getRowLabel
                  ? getRowLabel(row)
                  : columns.find((c) => c.exportValue)?.exportValue?.(row) ?? `row ${rowIndex + 1}`;
                return (
                  <tr
                    key={row.id}
                    tabIndex={onRowClick ? 0 : undefined}
                    onClick={onRowClick ? () => onRowClick(row) : undefined}
                    onKeyDown={
                      onRowClick
                        ? (e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              onRowClick(row);
                            }
                          }
                        : undefined
                    }
                    className={`border-b border-k-border-subtle transition-colors ${
                      isSelected ? 'bg-k-hover' : 'hover:bg-k-surface-alt'
                    } ${onRowClick ? 'cursor-pointer focus-visible:bg-k-surface-alt' : ''}`}
                  >
                    {selectable && (
                      <td
                        className="py-3 pr-2 w-8 align-top"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => toggleSelectRow(row.id)}
                          aria-label={`Select ${rowLabel}`}
                          className="accent-k-accent mt-0.5"
                        />
                      </td>
                    )}
                    {visibleColumns.map((col) => (
                      <td
                        key={col.id}
                        className={`py-3 px-2 first:pl-0 last:pr-0 align-top ${
                          col.align === 'right' ? 'text-right' : 'text-left'
                        } ${col.className ?? ''}`}
                      >
                        {col.render(row)}
                      </td>
                    ))}
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Pagination Footer */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-1 text-[11px] text-k-ink-muted">
        <div className="fig-meta">
          {sortedRows.length === 0
            ? '0 records'
            : `Showing ${(currentPage - 1) * pageSize + 1}–${Math.min(
                currentPage * pageSize,
                sortedRows.length,
              )} of ${sortedRows.length}`}
        </div>
        {totalPages > 1 && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={currentPage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="inline-flex items-center gap-1 rounded-lg border border-k-border bg-k-surface px-2.5 py-1 text-k-ink disabled:opacity-35 hover:border-k-accent/60 transition-colors"
            >
              <ChevronLeft className="h-3 w-3" />
              Prev
            </button>
            <span className="fig-meta px-1 text-k-ink">
              {currentPage} / {totalPages}
            </span>
            <button
              type="button"
              disabled={currentPage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="inline-flex items-center gap-1 rounded-lg border border-k-border bg-k-surface px-2.5 py-1 text-k-ink disabled:opacity-35 hover:border-k-accent/60 transition-colors"
            >
              Next
              <ChevronRight className="h-3 w-3" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
