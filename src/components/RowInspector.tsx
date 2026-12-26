import { useState } from 'react';
import {
  AlertTriangle,
  BookmarkPlus,
  Check,
  ChevronDown,
  ChevronUp,
  Flag,
  Sparkles,
  Zap,
} from 'lucide-react';
import type { ParsedSheet, QuestionRow } from '../lib/types';
import { colIndexToLetter } from '../lib/questionnaire/exceljsCompat';

interface RowInspectorProps {
  sheet: ParsedSheet | undefined;
  row: QuestionRow | null;
  onUpdateRow: (patch: Partial<QuestionRow>) => void;
  onApprove: (saveToBank: boolean) => void;
  onFlagReview: () => void;
  onRerunRow: (smeHint: string, bankOnly: boolean) => void;
  isBusy: boolean;
}

export function RowInspector({
  sheet,
  row,
  onUpdateRow,
  onApprove,
  onFlagReview,
  onRerunRow,
  isBusy,
}: RowInspectorProps) {
  const [hintOpen, setHintOpen] = useState(false);

  if (!row || !sheet) {
    return (
      <aside
        className="flex w-[360px] shrink-0 flex-col items-center justify-center border-l p-6 text-center"
        style={{
          borderColor: 'var(--border-hairline)',
          background: 'var(--bg-surface)',
          color: 'var(--ink-muted)',
        }}
      >
        <p className="m-0 text-[12.5px]">Select any question row to inspect, edit, cite, or approve.</p>
      </aside>
    );
  }

  const answerCoord = sheet.mapping.answerCol
    ? `${sheet.name}!${colIndexToLetter(sheet.mapping.answerCol)}${row.excelRow}`
    : `${sheet.name} Row ${row.excelRow}`;

  return (
    <aside
      className="flex w-[356px] max-w-[42vw] shrink-0 flex-col border-l"
      style={{
        borderColor: 'var(--border-hairline)',
        background: 'var(--bg-surface)',
      }}
    >
      {/* Header */}
      <div
        className="flex items-start justify-between gap-2 border-b px-4 py-3"
        style={{
          borderColor: 'var(--border-hairline)',
          background: 'var(--bg-elevated)',
        }}
      >
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="font-mono-meta text-[12px] font-semibold">{row.rowKey}</span>
            <span
              className="font-mono-meta truncate text-[10.5px]"
              style={{ color: 'var(--ink-muted)' }}
              title={answerCoord}
            >
              {answerCoord}
            </span>
          </div>
          {row.section && (
            <div className="mt-0.5 truncate text-[11px]" style={{ color: 'var(--ink-muted)' }}>
              {row.section}
            </div>
          )}
        </div>
        <span
          className={`badge ${
            row.reviewStatus === 'approved'
              ? 'badge-ok'
              : row.reviewStatus === 'draft'
                ? 'badge-warn'
                : row.reviewStatus === 'needs_review' || row.reviewStatus === 'error'
                  ? 'badge-err'
                  : 'badge-muted'
          }`}
        >
          {row.reviewStatus.replace('_', ' ')}
        </span>
      </div>

      {/* Scrollable body */}
      <div className="min-h-0 flex-1 space-y-4 overflow-auto p-4">
        {/* Question */}
        <div>
          <div
            className="mb-1 text-[10.5px] font-semibold uppercase tracking-wider"
            style={{ color: 'var(--ink-muted)' }}
          >
            Question
          </div>
          <p className="m-0 text-[13px] font-medium leading-snug">{row.question}</p>
          {row.guidance && (
            <p className="m-0 mt-1.5 text-[11.5px]" style={{ color: 'var(--ink-secondary)' }}>
              <strong>Guidance:</strong> {row.guidance}
            </p>
          )}
        </div>

        {/* Gaps / Errors / Warnings */}
        {(row.gaps.length > 0 || row.lastError || row.reviewReason) && (
          <div
            className="rounded-md border p-2.5 text-[11.5px]"
            style={{
              borderColor:
                row.reviewStatus === 'needs_review' || row.reviewStatus === 'error' || row.lastError
                  ? 'color-mix(in srgb, var(--status-err) 35%, transparent)'
                  : 'var(--border-hairline)',
              background:
                row.reviewStatus === 'needs_review' || row.reviewStatus === 'error' || row.lastError
                  ? 'var(--status-err-soft)'
                  : 'var(--bg-subtle)',
              color:
                row.reviewStatus === 'needs_review' || row.reviewStatus === 'error' || row.lastError
                  ? 'var(--status-err)'
                  : 'var(--ink-secondary)',
            }}
          >
            <div className="flex items-start gap-1.5">
              <AlertTriangle size={13} className="mt-0.5 shrink-0" />
              <div className="space-y-1">
                {row.lastError && <div className="font-medium">Error: {row.lastError}</div>}
                {row.reviewReason && <div>{row.reviewReason}</div>}
                {row.gaps.length > 0 && (
                  <ul className="m-0 list-disc pl-4">
                    {row.gaps.map((g, i) => (
                      <li key={i}>{g}</li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Editable fields */}
        <div className="space-y-3">
          <div>
            <label
              htmlFor="inspector-status"
              className="mb-1 block text-[11px] font-semibold uppercase tracking-wider"
              style={{ color: 'var(--ink-muted)' }}
            >
              Status {row.allowedStatuses.length > 0 && '(Excel Dropdown)'}
            </label>
            {row.allowedStatuses.length > 0 ? (
              <select
                id="inspector-status"
                className="select-field"
                value={row.statusValue ?? ''}
                onChange={(e) =>
                  onUpdateRow({
                    statusValue: e.target.value || null,
                    reviewStatus: row.reviewStatus === 'unanswered' ? 'draft' : row.reviewStatus,
                  })
                }
              >
                <option value="">— Unset —</option>
                {row.allowedStatuses.map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
              </select>
            ) : (
              <input
                id="inspector-status"
                type="text"
                className="input-field"
                placeholder="e.g. Yes, No, Partial, N/A"
                value={row.statusValue ?? ''}
                onChange={(e) =>
                  onUpdateRow({
                    statusValue: e.target.value || null,
                    reviewStatus: row.reviewStatus === 'unanswered' ? 'draft' : row.reviewStatus,
                  })
                }
              />
            )}
          </div>

          <div>
            <label
              htmlFor="inspector-answer"
              className="mb-1 block text-[11px] font-semibold uppercase tracking-wider"
              style={{ color: 'var(--ink-muted)' }}
            >
              Answer
            </label>
            <textarea
              id="inspector-answer"
              className="textarea-field"
              rows={5}
              placeholder="Write or auto-fill an evidence-grounded response…"
              value={row.answerValue}
              onChange={(e) =>
                onUpdateRow({
                  answerValue: e.target.value,
                  reviewStatus:
                    e.target.value.trim() && row.reviewStatus === 'unanswered'
                      ? 'draft'
                      : row.reviewStatus,
                })
              }
            />
          </div>

          <div>
            <label
              htmlFor="inspector-evidence-ref"
              className="mb-1 block text-[11px] font-semibold uppercase tracking-wider"
              style={{ color: 'var(--ink-muted)' }}
            >
              Evidence Reference Column
            </label>
            <input
              id="inspector-evidence-ref"
              type="text"
              className="input-field"
              placeholder="e.g. SOC2-Type-II-Summary.md (Access Control)"
              value={row.evidenceRefValue}
              onChange={(e) => onUpdateRow({ evidenceRefValue: e.target.value })}
            />
          </div>
        </div>

        {/* Expandable SME Hint & Re-run */}
        <div
          className="rounded-md border"
          style={{ borderColor: 'var(--border-hairline)', background: 'var(--bg-elevated)' }}
        >
          <button
            type="button"
            className="flex w-full items-center justify-between px-3 py-2 text-left text-[12px] font-medium"
            onClick={() => setHintOpen((o) => !o)}
          >
            <span>Add SME Hint &amp; Re-run Row</span>
            {hintOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
          </button>
          {hintOpen && (
            <div className="space-y-2 border-t px-3 pb-3 pt-2.5" style={{ borderColor: 'var(--border-hairline)' }}>
              <textarea
                className="textarea-field !min-h-[60px] !text-[12px]"
                placeholder="Optional trusted context (e.g. 'We carry $15M cyber insurance via Chubb, policy renewed Nov 2026')."
                value={row.smeHint ?? ''}
                onChange={(e) => onUpdateRow({ smeHint: e.target.value })}
              />
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  className="btn btn-primary btn-sm flex-1"
                  disabled={isBusy}
                  onClick={() => onRerunRow(row.smeHint ?? '', false)}
                >
                  <Sparkles size={12} />
                  Re-run with AI
                </button>
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={isBusy}
                  onClick={() => onRerunRow(row.smeHint ?? '', true)}
                >
                  <Zap size={12} />
                  Bank Lookup
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Verbatim Citations */}
        <div>
          <div
            className="mb-1.5 flex items-center justify-between text-[10.5px] font-semibold uppercase tracking-wider"
            style={{ color: 'var(--ink-muted)' }}
          >
            <span>Citations &amp; Provenance</span>
            <span className="font-mono-meta">{row.citations.length}</span>
          </div>
          {row.citations.length === 0 ? (
            <div
              className="rounded-md border border-dashed p-3 text-[11.5px]"
              style={{ borderColor: 'var(--border-strong)', color: 'var(--ink-muted)' }}
            >
              No evidence citations attached yet. Run Instant Bank Fill or AI Auto-Fill to ground this row.
            </div>
          ) : (
            <div className="space-y-2">
              {row.citations.map((c) => (
                <div
                  key={`${c.id}-${c.sourceName}`}
                  className="rounded-md border p-2.5 text-[11.5px]"
                  style={{
                    borderColor: 'var(--border-hairline)',
                    background: 'var(--bg-elevated)',
                  }}
                >
                  <div className="mb-1 flex items-center justify-between gap-2">
                    <span className="flex min-w-0 items-center gap-1.5 font-semibold">
                      <span
                        className={`badge font-mono-meta ${
                          c.sourceType === 'bank'
                            ? 'badge-accent'
                            : c.sourceType === 'profile'
                              ? 'badge-ok'
                              : 'badge-muted'
                        }`}
                      >
                        [{c.id}]
                      </span>
                      <span className="truncate">{c.sourceName}</span>
                    </span>
                    <span className="font-mono-meta shrink-0 text-[10.5px]" style={{ color: 'var(--ink-muted)' }}>
                      {c.score}
                    </span>
                  </div>
                  <div className="mb-1 text-[10.5px]" style={{ color: 'var(--ink-muted)' }}>
                    {c.locator}
                  </div>
                  <p
                    className="m-0 whitespace-pre-wrap leading-relaxed"
                    style={{ color: 'var(--ink-secondary)' }}
                  >
                    {c.excerpt}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Action Footer */}
      <div
        className="flex flex-wrap items-center gap-1.5 border-t px-4 py-2.5"
        style={{
          borderColor: 'var(--border-hairline)',
          background: 'var(--bg-elevated)',
        }}
      >
        <button
          type="button"
          className="btn btn-ok btn-sm flex-1"
          onClick={() => onApprove(true)}
          disabled={!row.answerValue.trim() && !row.statusValue}
          title="Approve this answer and save it to your Verified Answer Bank"
        >
          <BookmarkPlus size={13} />
          Approve &amp; Bank
        </button>
        <button
          type="button"
          className="btn btn-sm"
          onClick={() => onApprove(false)}
          disabled={!row.answerValue.trim() && !row.statusValue}
          title="Approve this answer (A)"
        >
          <Check size={13} />
          Approve
        </button>
        <button
          type="button"
          className="btn btn-err btn-sm"
          onClick={onFlagReview}
          title="Flag for manual SME review (F)"
        >
          <Flag size={12} />
          Flag
        </button>
      </div>
    </aside>
  );
}
