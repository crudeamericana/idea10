import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCheck,
  Columns3,
  EyeOff,
  Search,
  Sparkles,
  Zap,
} from 'lucide-react';
import type { ParsedSheet, QuestionRow, QuestionnaireProject } from '../lib/types';

export type RowFilter =
  | 'all'
  | 'needs_review'
  | 'draft'
  | 'approved'
  | 'unanswered'
  | 'bank';

interface QuestionnaireGridViewProps {
  project: QuestionnaireProject;
  activeSheetName: string;
  onSelectSheet: (name: string) => void;
  onToggleSheetIncluded: (sheetName: string) => void;
  selectedRowId: string | null;
  onSelectRow: (rowId: string) => void;
  onOpenMapping: () => void;
  onApproveHighConfidence: () => void;
  onRunFiltered: (rowIds: string[], bankOnly: boolean) => void;
  isBusy: boolean;
}

function reviewBadge(row: QuestionRow) {
  switch (row.reviewStatus) {
    case 'approved':
      return <span className="badge badge-ok">Approved</span>;
    case 'draft':
      return <span className="badge badge-warn">Draft</span>;
    case 'needs_review':
      return (
        <span className="badge badge-err">
          <AlertTriangle size={10} /> Review
        </span>
      );
    case 'error':
      return <span className="badge badge-err">Error</span>;
    default:
      return <span className="badge badge-muted">Open</span>;
  }
}

function confidenceLabel(conf: QuestionRow['confidence']) {
  if (conf === 'high') return <span style={{ color: 'var(--status-ok)' }}>High</span>;
  if (conf === 'medium') return <span style={{ color: 'var(--status-warn)' }}>Med</span>;
  if (conf === 'low') return <span style={{ color: 'var(--status-err)' }}>Low</span>;
  return <span style={{ color: 'var(--ink-muted)' }}>—</span>;
}

export function QuestionnaireGridView({
  project,
  activeSheetName,
  onSelectSheet,
  onToggleSheetIncluded,
  selectedRowId,
  onSelectRow,
  onOpenMapping,
  onApproveHighConfidence,
  onRunFiltered,
  isBusy,
}: QuestionnaireGridViewProps) {
  const [filter, setFilter] = useState<RowFilter>('all');
  const [query, setQuery] = useState('');

  const sheet: ParsedSheet | undefined =
    project.sheets.find((s) => s.name === activeSheetName) ??
    project.sheets.find((s) => s.included) ??
    project.sheets[0];

  const counts = useMemo(() => {
    const rows = sheet?.rows ?? [];
    return {
      all: rows.length,
      needs_review: rows.filter(
        (r) => r.reviewStatus === 'needs_review' || r.reviewStatus === 'error'
      ).length,
      draft: rows.filter((r) => r.reviewStatus === 'draft').length,
      approved: rows.filter((r) => r.reviewStatus === 'approved').length,
      unanswered: rows.filter((r) => r.reviewStatus === 'unanswered').length,
      bank: rows.filter((r) => r.matchType === 'bank').length,
      highConfDrafts: rows.filter(
        (r) => r.reviewStatus === 'draft' && r.confidence === 'high'
      ).length,
    };
  }, [sheet]);

  const filteredRows = useMemo(() => {
    const rows = sheet?.rows ?? [];
    const q = query.trim().toLowerCase();
    return rows.filter((r) => {
      if (filter === 'needs_review' && r.reviewStatus !== 'needs_review' && r.reviewStatus !== 'error')
        return false;
      if (filter === 'draft' && r.reviewStatus !== 'draft') return false;
      if (filter === 'approved' && r.reviewStatus !== 'approved') return false;
      if (filter === 'unanswered' && r.reviewStatus !== 'unanswered') return false;
      if (filter === 'bank' && r.matchType !== 'bank') return false;
      if (!q) return true;
      return (
        r.rowKey.toLowerCase().includes(q) ||
        r.question.toLowerCase().includes(q) ||
        r.answerValue.toLowerCase().includes(q) ||
        r.section.toLowerCase().includes(q) ||
        r.category.toLowerCase().includes(q)
      );
    });
  }, [sheet, filter, query]);

  if (!sheet) {
    return (
      <div className="flex flex-1 items-center justify-center p-8 text-center" style={{ color: 'var(--ink-muted)' }}>
        No sheets detected in this questionnaire.
      </div>
    );
  }

  const filterChips: Array<{ id: RowFilter; label: string; count: number }> = [
    { id: 'all', label: 'All', count: counts.all },
    { id: 'needs_review', label: 'Needs Review', count: counts.needs_review },
    { id: 'draft', label: 'Draft', count: counts.draft },
    { id: 'approved', label: 'Approved', count: counts.approved },
    { id: 'unanswered', label: 'Open', count: counts.unanswered },
    { id: 'bank', label: 'Bank Match', count: counts.bank },
  ];

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      {/* Sheet Tabs Bar */}
      <div
        className="flex items-center justify-between gap-2 border-b px-3 py-1.5"
        style={{
          borderColor: 'var(--border-hairline)',
          background: 'var(--bg-elevated)',
        }}
      >
        <div className="flex min-w-0 items-center gap-1 overflow-x-auto" role="tablist" aria-label="Workbook sheets">
          {project.sheets.map((s) => {
            const active = s.name === sheet.name;
            return (
              <button
                key={s.name}
                type="button"
                role="tab"
                title={s.name}
                aria-selected={active}
                onClick={() => onSelectSheet(s.name)}
                className="flex shrink-0 items-center gap-1.5 rounded-md border px-2.5 py-1 text-[12px] transition-colors"
                style={{
                  borderColor: active ? 'var(--accent-primary)' : 'transparent',
                  background: active ? 'var(--accent-primary-soft)' : 'transparent',
                  color: !s.included
                    ? 'var(--ink-muted)'
                    : active
                      ? 'var(--accent-primary)'
                      : 'var(--ink-secondary)',
                  fontWeight: active ? 600 : 500,
                }}
              >
                {!s.included && <EyeOff size={11} aria-label="Excluded from export" />}
                <span className="max-w-[140px] truncate">{s.name}</span>
                <span className="font-mono-meta text-[10.5px]" style={{ color: 'var(--ink-muted)' }}>
                  {s.rows.length}
                </span>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          className="btn btn-sm shrink-0"
          onClick={onOpenMapping}
        >
          <Columns3 size={13} />
          Columns &amp; Mapping
        </button>
      </div>

      {/* Excluded sheet notice */}
      {!sheet.included && (
        <div
          className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2 text-[12px]"
          style={{
            borderColor: 'var(--border-hairline)',
            background: 'var(--bg-subtle)',
            color: 'var(--ink-secondary)',
          }}
        >
          <span>
            <strong>Excluded from Auto-Fill &amp; Export:</strong>{' '}
            {sheet.classificationReason ?? 'Detected as a cover, instructions, or lookup sheet.'}
          </span>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => onToggleSheetIncluded(sheet.name)}
          >
            Include Sheet
          </button>
        </div>
      )}

      {/* Filter & Bulk Toolbar */}
      <div
        className="flex flex-wrap items-center justify-between gap-2 border-b px-3 py-2"
        style={{
          borderColor: 'var(--border-hairline)',
          background: 'var(--bg-surface)',
        }}
      >
        <div className="flex flex-wrap items-center gap-1">
          {filterChips.map((chip) => {
            const active = filter === chip.id;
            return (
              <button
                key={chip.id}
                type="button"
                onClick={() => setFilter(chip.id)}
                className="flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11.5px] transition-colors"
                style={{
                  borderColor: active ? 'var(--accent-primary)' : 'var(--border-hairline)',
                  background: active ? 'var(--accent-primary-soft)' : 'var(--bg-elevated)',
                  color: active ? 'var(--accent-primary)' : 'var(--ink-secondary)',
                  fontWeight: active ? 600 : 500,
                }}
              >
                {chip.label}
                <span className="font-mono-meta text-[10.5px]">{chip.count}</span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <div className="relative">
            <Search
              size={12}
              className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2"
              style={{ color: 'var(--ink-muted)' }}
            />
            <input
              id="grid-search"
              name="grid-search"
              type="search"
              className="input-field !py-1 !pl-7 !text-[12px] !w-[165px]"
              placeholder="Filter questions…"
              aria-label="Filter questions"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>

          {counts.highConfDrafts > 0 && (
            <button
              type="button"
              className="btn btn-ok btn-sm"
              onClick={onApproveHighConfidence}
              disabled={isBusy}
              title="Approve all high-confidence draft answers on this sheet"
            >
              <CheckCheck size={12} />
              Approve High-Conf ({counts.highConfDrafts})
            </button>
          )}

          <button
            type="button"
            className="btn btn-sm"
            disabled={isBusy || filteredRows.length === 0 || !sheet.included}
            onClick={() => onRunFiltered(filteredRows.map((r) => r.id), true)}
            title="Instant Bank Fill on currently visible rows"
          >
            <Zap size={12} />
            Bank ({filteredRows.length})
          </button>

          <button
            type="button"
            className="btn btn-sm"
            disabled={isBusy || filteredRows.length === 0 || !sheet.included}
            onClick={() => onRunFiltered(filteredRows.map((r) => r.id), false)}
            title="Run AI Auto-Fill on currently visible rows"
          >
            <Sparkles size={12} />
            Run ({filteredRows.length})
          </button>
        </div>
      </div>

      {/* Responsive Semantic Data Table */}
      <div
        tabIndex={0}
        role="region"
        aria-label={`${sheet.name} questionnaire controls`}
        className="ledger-table-wrap"
      >
        {filteredRows.length === 0 ? (
          <div className="p-10 text-center text-[12.5px]" style={{ color: 'var(--ink-muted)' }}>
            {sheet.rows.length === 0
              ? 'No question rows parsed on this sheet. Click "Columns & Mapping" to adjust header row or column selections.'
              : 'No rows match the current filter.'}
          </div>
        ) : (
          <table className="ledger-table">
            <thead>
              <tr>
                <th style={{ minWidth: '76px' }}>ID</th>
                <th style={{ minWidth: '215px', width: '35%' }}>Question &amp; Section</th>
                <th style={{ width: '78px' }}>Status</th>
                <th style={{ minWidth: '215px' }}>Draft Answer</th>
                <th style={{ width: '88px' }}>Sources</th>
                <th style={{ width: '54px' }}>Conf</th>
                <th style={{ width: '86px' }}>State</th>
              </tr>
            </thead>
            <tbody>
              {filteredRows.map((row) => {
                const selected = row.id === selectedRowId;
                return (
                  <tr
                    key={row.id}
                    className={selected ? 'is-selected' : undefined}
                    onClick={() => onSelectRow(row.id)}
                  >
                    <th scope="row" className="font-mono-meta whitespace-nowrap text-[11.5px]">
                      <div>{row.rowKey}</div>
                      <div className="text-[10px] font-normal" style={{ color: 'var(--ink-muted)' }}>
                        R{row.excelRow}
                      </div>
                    </th>
                    <td>
                      {row.section && (
                        <div
                          className="mb-0.5 text-[10.5px] font-medium uppercase tracking-wide"
                          style={{ color: 'var(--ink-muted)' }}
                        >
                          {row.section}
                        </div>
                      )}
                      <div className="text-[12.5px]" style={{ color: 'var(--ink-primary)' }}>
                        {row.question}
                      </div>
                    </td>
                    <td>
                      {row.statusValue ? (
                        <span className="badge badge-accent">{row.statusValue}</span>
                      ) : (
                        <span className="text-[11.5px]" style={{ color: 'var(--ink-muted)' }}>
                          —
                        </span>
                      )}
                    </td>
                    <td>
                      {row.answerValue ? (
                        <div
                          className="line-clamp-2 text-[12px]"
                          style={{ color: 'var(--ink-secondary)' }}
                        >
                          {row.answerValue}
                        </div>
                      ) : row.lastError ? (
                        <div className="text-[11.5px]" style={{ color: 'var(--status-err)' }}>
                          {row.lastError}
                        </div>
                      ) : (
                        <span className="text-[11.5px] italic" style={{ color: 'var(--ink-muted)' }}>
                          Unanswered
                        </span>
                      )}
                    </td>
                    <td>
                      <div className="flex flex-wrap gap-1">
                        {row.matchType === 'bank' && (
                          <span
                            className="badge badge-accent"
                            title={row.citations[0]?.sourceName || 'Verified Answer Bank'}
                          >
                            Bank
                          </span>
                        )}
                        {row.citations
                          .filter((c) => c.sourceType !== 'bank')
                          .slice(0, 2)
                          .map((c) => (
                            <span
                              key={c.id}
                              className="badge badge-muted font-mono-meta"
                              title={`${c.sourceName}${c.locator ? ` — ${c.locator}` : ''}`}
                            >
                              [{c.id}]
                            </span>
                          ))}
                        {row.citations.length === 0 && row.matchType !== 'bank' && (
                          <span className="text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                            —
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="font-mono-meta text-[11px] font-medium">
                      {confidenceLabel(row.confidence)}
                    </td>
                    <td>{reviewBadge(row)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {/* Subtle keyboard hint footer */}
      <div
        className="flex items-center justify-between border-t px-3 py-1 text-[11px]"
        style={{
          borderColor: 'var(--border-hairline)',
          background: 'var(--bg-elevated)',
          color: 'var(--ink-muted)',
        }}
      >
        <span className="font-mono-meta">
          Showing {filteredRows.length} of {sheet.rows.length} rows
          {sheet.mapping.allowedStatuses.length > 0
            ? ` · Dropdown: ${sheet.mapping.allowedStatuses.join(' / ')}`
            : ''}
        </span>
        <span className="hidden sm:inline">
          Keys: <kbd className="font-mono-meta">↑/↓</kbd> navigate ·{' '}
          <kbd className="font-mono-meta">A</kbd> approve ·{' '}
          <kbd className="font-mono-meta">F</kbd> flag review
        </span>
      </div>
    </div>
  );
}
