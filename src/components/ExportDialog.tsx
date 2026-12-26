import { useState } from 'react';
import { FileCode2, FileSpreadsheet, FileText, ShieldAlert } from 'lucide-react';
import type { ExportOptions, ExportPolicy, QuestionnaireProject } from '../lib/types';
import { ModalDialog } from './ModalDialog';

interface ExportDialogProps {
  open: boolean;
  project: QuestionnaireProject | null;
  onClose: () => void;
  onExportXlsx: (options: ExportOptions) => Promise<void>;
  onExportCsv: (options: ExportOptions) => Promise<void>;
  onExportHtml: () => Promise<void>;
  onExportMarkdown: () => Promise<void>;
}

const POLICIES: Array<{ id: ExportPolicy; title: string; desc: string }> = [
  {
    id: 'prefix_draft',
    title: 'Prefix unapproved with [DRAFT] / [NEEDS REVIEW]',
    desc: 'Safest default for team handoff: keeps all drafted text visible while clearly marking unreviewed items.',
  },
  {
    id: 'approved_only',
    title: 'Approved rows only',
    desc: 'Writes only human-approved rows into the customer file. Draft and flagged cells remain untouched.',
  },
  {
    id: 'blank_flagged',
    title: 'Leave flagged rows blank',
    desc: 'Includes Approved and Draft rows while withholding any Needs Review / error rows.',
  },
  {
    id: 'all',
    title: 'Include all filled rows cleanly',
    desc: 'Writes every drafted and approved cell verbatim with no prefixes.',
  },
];

export function ExportDialog({
  open,
  project,
  onClose,
  onExportXlsx,
  onExportCsv,
  onExportHtml,
  onExportMarkdown,
}: ExportDialogProps) {
  const [options, setOptions] = useState<ExportOptions>({
    policy: 'prefix_draft',
    appendCitations: true,
    csvFormulaShield: true,
    includeUnansweredGaps: true,
  });
  const [busy, setBusy] = useState<string | null>(null);

  if (!project) return null;

  const rows = project.sheets.filter((s) => s.included).flatMap((s) => s.rows);
  const approved = rows.filter((r) => r.reviewStatus === 'approved').length;
  const draft = rows.filter((r) => r.reviewStatus === 'draft').length;
  const flagged = rows.filter(
    (r) => r.reviewStatus === 'needs_review' || r.reviewStatus === 'error'
  ).length;
  const unanswered = rows.filter((r) => r.reviewStatus === 'unanswered').length;

  const run = async (key: string, fn: () => Promise<void>) => {
    setBusy(key);
    try {
      await fn();
    } finally {
      setBusy(null);
    }
  };

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      title="Export Questionnaire & Audit Pack"
      subtitle={`Source: ${project.originalFilename} — original formatting, formulas, cover sheets, and dropdowns are preserved.`}
      footer={
        <button type="button" className="btn" onClick={onClose}>
          Close
        </button>
      }
    >
      <div className="space-y-4">
        {/* Readiness KPIs */}
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {[
            { label: 'Approved', val: approved, color: 'var(--status-ok)' },
            { label: 'Draft', val: draft, color: 'var(--status-warn)' },
            { label: 'Needs Review', val: flagged, color: 'var(--status-err)' },
            { label: 'Open', val: unanswered, color: 'var(--ink-muted)' },
          ].map((k) => (
            <div
              key={k.label}
              className="rounded-md border px-3 py-2"
              style={{
                borderColor: 'var(--border-hairline)',
                background: 'var(--bg-elevated)',
              }}
            >
              <div className="text-[10.5px] uppercase tracking-wider" style={{ color: 'var(--ink-muted)' }}>
                {k.label}
              </div>
              <div className="font-mono-meta text-[20px] font-semibold" style={{ color: k.color }}>
                {k.val}
              </div>
            </div>
          ))}
        </div>

        {(flagged > 0 || draft > 0) && (
          <div
            className="flex items-start gap-2 rounded-md border p-2.5 text-[12px]"
            style={{
              borderColor: 'color-mix(in srgb, var(--status-warn) 35%, transparent)',
              background: 'var(--status-warn-soft)',
              color: 'var(--status-warn)',
            }}
          >
            <ShieldAlert size={14} className="mt-0.5 shrink-0" />
            <span>
              {flagged} flagged and {draft} unapproved draft rows remain. Choose an export safety policy below before sending externally.
            </span>
          </div>
        )}

        {/* Policy radio list */}
        <fieldset className="m-0 space-y-2 border-0 p-0">
          <legend
            className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider"
            style={{ color: 'var(--ink-muted)' }}
          >
            Unreviewed Row Safety Policy
          </legend>
          {POLICIES.map((p) => {
            const active = options.policy === p.id;
            return (
              <label
                key={p.id}
                className="flex cursor-pointer items-start gap-2.5 rounded-md border p-2.5"
                style={{
                  borderColor: active ? 'var(--accent-primary)' : 'var(--border-hairline)',
                  background: active ? 'var(--accent-primary-soft)' : 'var(--bg-elevated)',
                }}
              >
                <input
                  type="radio"
                  name="export-policy"
                  checked={active}
                  onChange={() => setOptions({ ...options, policy: p.id })}
                  className="mt-0.5"
                />
                <span>
                  <span className="block text-[12.5px] font-medium">{p.title}</span>
                  <span className="block text-[11.5px]" style={{ color: 'var(--ink-muted)' }}>
                    {p.desc}
                  </span>
                </span>
              </label>
            );
          })}
        </fieldset>

        {/* Toggles */}
        <div className="space-y-2">
          <label className="flex items-center gap-2 text-[12.5px]">
            <input
              type="checkbox"
              checked={options.appendCitations}
              onChange={(e) => setOptions({ ...options, appendCitations: e.target.checked })}
            />
            Append source document &amp; locator citations to the Evidence column
          </label>
          <label className="flex items-center gap-2 text-[12.5px]">
            <input
              type="checkbox"
              checked={options.csvFormulaShield}
              onChange={(e) => setOptions({ ...options, csvFormulaShield: e.target.checked })}
            />
            Neutralize CSV formula injection prefixes (<code className="font-mono-meta">= + - @</code>)
          </label>
        </div>

        {/* Download buttons */}
        <div className="grid gap-2 pt-1 sm:grid-cols-2">
          <button
            type="button"
            className="btn btn-primary !justify-start !py-2.5"
            disabled={busy !== null}
            onClick={() => run('xlsx', () => onExportXlsx(options))}
          >
            <FileSpreadsheet size={15} />
            <span>{busy === 'xlsx' ? 'Building .xlsx…' : 'Filled Excel (.xlsx)'}</span>
          </button>
          <button
            type="button"
            className="btn !justify-start !py-2.5"
            disabled={busy !== null}
            onClick={() => run('csv', () => onExportCsv(options))}
          >
            <FileSpreadsheet size={15} />
            <span>{busy === 'csv' ? 'Exporting .csv…' : 'Clean CSV (.csv)'}</span>
          </button>
          <button
            type="button"
            className="btn !justify-start !py-2.5"
            disabled={busy !== null}
            onClick={() => run('html', onExportHtml)}
          >
            <FileCode2 size={15} />
            <span>{busy === 'html' ? 'Generating…' : 'Audit Evidence Pack (.html / PDF)'}</span>
          </button>
          <button
            type="button"
            className="btn !justify-start !py-2.5"
            disabled={busy !== null}
            onClick={() => run('md', onExportMarkdown)}
          >
            <FileText size={15} />
            <span>{busy === 'md' ? 'Generating…' : 'Audit Summary (.md)'}</span>
          </button>
        </div>
      </div>
    </ModalDialog>
  );
}
