import {
  Download,
  FolderOpen,
  Pause,
  Play,
  Settings,
  ShieldCheck,
  Sparkles,
  Square,
  Upload,
  Zap,
} from 'lucide-react';
import type { BatchProgress, QuestionnaireProject } from '../lib/types';
import { APP_BRAND } from '../lib/brand';

export interface TopBarMetrics {
  total: number;
  approved: number;
  draft: number;
  flagged: number;
  unanswered: number;
}

interface TopBarProps {
  activeProject: QuestionnaireProject | null;
  metrics: TopBarMetrics;
  aiStatus: 'connected' | 'offline' | 'checking';
  aiLabel: string;
  batch: BatchProgress;
  onImportQuestionnaire: () => void;
  onRunAutoFill: () => void;
  onRunBankInstantFill: () => void;
  onTogglePauseBatch: () => void;
  onCancelBatch: () => void;
  onOpenExport: () => void;
  onOpenVault: () => void;
  onOpenSettings: () => void;
}

export function TopBar({
  activeProject,
  metrics,
  aiStatus,
  aiLabel,
  batch,
  onImportQuestionnaire,
  onRunAutoFill,
  onRunBankInstantFill,
  onTogglePauseBatch,
  onCancelBatch,
  onOpenExport,
  onOpenVault,
  onOpenSettings,
}: TopBarProps) {
  const isBusy = batch.status === 'running' || batch.status === 'paused';
  const pct =
    batch.total > 0 ? Math.min(100, Math.round((batch.completed / batch.total) * 100)) : 0;

  return (
    <header
      className="flex flex-col border-b"
      style={{
        borderColor: 'var(--border-hairline)',
        background: 'var(--bg-elevated)',
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
        {/* Brand + Active File */}
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex items-center gap-2">
            <div
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md"
              style={{ background: 'var(--accent-primary-solid)', color: '#fff' }}
            >
              <ShieldCheck size={15} strokeWidth={2.2} />
            </div>
            <div className="leading-none">
              <div className="text-[13.5px] font-semibold tracking-tight">{APP_BRAND.name}</div>
              <div className="text-[10.5px]" style={{ color: 'var(--ink-muted)' }}>
                Local Compliance Studio
              </div>
            </div>
          </div>

          <span
            aria-hidden="true"
            className="hidden h-5 w-px sm:inline-block"
            style={{ background: 'var(--border-hairline)' }}
          />

          {activeProject ? (
            <div className="hidden min-w-0 flex-col md:flex">
              <span className="truncate text-[12.5px] font-medium" title={activeProject.title}>
                {activeProject.title}
              </span>
              <span className="font-mono-meta text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                {metrics.approved}/{metrics.total} approved · {metrics.draft} draft ·{' '}
                <span style={{ color: metrics.flagged > 0 ? 'var(--status-err)' : 'inherit' }}>
                  {metrics.flagged} flagged
                </span>{' '}
                · {metrics.unanswered} open
              </span>
            </div>
          ) : (
            <span className="text-[12px]" style={{ color: 'var(--ink-muted)' }}>
              No questionnaire loaded
            </span>
          )}
        </div>

        {/* Actions */}
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            className="btn btn-sm"
            onClick={onImportQuestionnaire}
            title="Import .xlsx, .csv, or .tsv questionnaire"
          >
            <Upload size={13} />
            Import
          </button>

          {activeProject && !isBusy && (
            <>
              <button
                type="button"
                className="btn btn-sm"
                onClick={onRunBankInstantFill}
                disabled={metrics.total === 0}
                title="Fill matches from Answer Bank & attach top vault citations (0 LLM calls, works offline)"
              >
                <Zap size={13} />
                Instant Bank Fill
              </button>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={onRunAutoFill}
                disabled={metrics.total === 0}
                title="Run grounded AI auto-fill across unanswered/flagged rows"
              >
                <Sparkles size={13} />
                Auto-Fill
              </button>
            </>
          )}

          {isBusy && (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                className="btn btn-sm"
                onClick={onTogglePauseBatch}
              >
                {batch.status === 'paused' ? <Play size={13} /> : <Pause size={13} />}
                {batch.status === 'paused' ? 'Resume' : 'Pause'}
              </button>
              <button
                type="button"
                className="btn btn-err btn-sm"
                onClick={onCancelBatch}
              >
                <Square size={12} />
                Stop
              </button>
            </div>
          )}

          <button
            type="button"
            className="btn btn-sm"
            onClick={onOpenExport}
            disabled={!activeProject}
          >
            <Download size={13} />
            Export
          </button>

          <span
            aria-hidden="true"
            className="mx-0.5 hidden h-5 w-px lg:inline-block"
            style={{ background: 'var(--border-hairline)' }}
          />

          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={onOpenSettings}
            title="AI provider, hardware setup, and theme settings"
          >
            <span
              className="inline-block h-2 w-2 rounded-full"
              style={{
                background:
                  aiStatus === 'connected'
                    ? 'var(--status-ok)'
                    : aiStatus === 'checking'
                      ? 'var(--status-warn)'
                      : 'var(--ink-muted)',
              }}
            />
            <span className="font-mono-meta hidden max-w-[140px] truncate text-[11.5px] xl:inline">
              {aiLabel}
            </span>
            <Settings size={14} />
          </button>

          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={onOpenVault}
            title="Manage local plain-file vault"
            aria-label="Open Vault"
          >
            <FolderOpen size={14} />
          </button>
        </div>
      </div>

      {/* Live Batch Progress Bar */}
      {isBusy && (
        <div
          className="border-t px-4 py-1.5"
          style={{
            borderColor: 'var(--border-hairline)',
            background: 'var(--bg-subtle)',
          }}
        >
          <div className="mb-1 flex items-center justify-between gap-3 text-[11.5px]">
            <span className="truncate font-medium">
              {batch.mode === 'bank_only' ? 'Instant Bank & Evidence Fill' : 'Grounded AI Auto-Fill'}:{' '}
              <span className="font-mono-meta">{batch.currentLabel}</span>
            </span>
            <span className="font-mono-meta shrink-0" style={{ color: 'var(--ink-secondary)' }}>
              {batch.completed}/{batch.total} ({pct}%) · {batch.bankReused} bank · {batch.flagged} flagged
              {batch.failed > 0 ? ` · ${batch.failed} err` : ''}
            </span>
          </div>
          <div
            className="h-1.5 w-full overflow-hidden rounded-full"
            style={{ background: 'var(--border-hairline)' }}
          >
            <div
              className="h-full transition-all duration-150"
              style={{
                width: `${pct}%`,
                background:
                  batch.status === 'paused' ? 'var(--status-warn)' : 'var(--accent-primary-solid)',
              }}
            />
          </div>
        </div>
      )}
    </header>
  );
}
