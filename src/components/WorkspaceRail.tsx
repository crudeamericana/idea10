import {
  Building2,
  Database,
  FileSpreadsheet,
  FolderLock,
  LibraryBig,
  Plus,
  Trash2,
} from 'lucide-react';
import type { QuestionnaireProject } from '../lib/types';

export type ActiveTab = 'grid' | 'evidence' | 'bank' | 'profile';

interface WorkspaceRailProps {
  activeTab: ActiveTab;
  onSelectTab: (tab: ActiveTab) => void;
  questionnaires: QuestionnaireProject[];
  activeProjectId: string | null;
  onSelectProject: (id: string) => void;
  onDeleteProject: (id: string) => void;
  onImportQuestionnaire: () => void;
  evidenceCount: number;
  bankCount: number;
  isDesktop: boolean;
}

function projectCompletion(p: QuestionnaireProject): { done: number; total: number } {
  const rows = p.sheets.filter((s) => s.included).flatMap((s) => s.rows);
  const done = rows.filter(
    (r) => r.reviewStatus === 'approved' || r.reviewStatus === 'draft'
  ).length;
  return { done, total: rows.length };
}

export function WorkspaceRail({
  activeTab,
  onSelectTab,
  questionnaires,
  activeProjectId,
  onSelectProject,
  onDeleteProject,
  onImportQuestionnaire,
  evidenceCount,
  bankCount,
  isDesktop,
}: WorkspaceRailProps) {
  const navItems: Array<{
    id: ActiveTab;
    label: string;
    icon: typeof FileSpreadsheet;
    count?: number;
  }> = [
    { id: 'grid', label: 'Questionnaire Grid', icon: FileSpreadsheet, count: questionnaires.length },
    { id: 'evidence', label: 'Evidence Vault', icon: FolderLock, count: evidenceCount },
    { id: 'bank', label: 'Answer Bank', icon: LibraryBig, count: bankCount },
    { id: 'profile', label: 'Company Profile', icon: Building2 },
  ];

  return (
    <aside
      className="flex w-[212px] shrink-0 flex-col border-r"
      style={{
        borderColor: 'var(--border-hairline)',
        background: 'var(--bg-surface)',
      }}
    >
      <nav className="flex flex-col gap-0.5 p-2.5" aria-label="Workspace sections">
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectTab(item.id)}
              className="flex w-full items-center justify-between rounded-md px-2.5 py-2 text-left text-[12.5px] transition-colors"
              style={{
                background: active ? 'var(--accent-primary-soft)' : 'transparent',
                color: active ? 'var(--accent-primary)' : 'var(--ink-secondary)',
                fontWeight: active ? 600 : 500,
              }}
            >
              <span className="flex items-center gap-2 truncate">
                <Icon size={14} />
                <span className="truncate">{item.label}</span>
              </span>
              {typeof item.count === 'number' && (
                <span
                  className="font-mono-meta rounded px-1.5 py-0.5 text-[10.5px]"
                  style={{
                    background: active ? 'rgba(255,255,255,0.22)' : 'var(--bg-subtle)',
                    color: active ? 'var(--accent-primary)' : 'var(--ink-muted)',
                  }}
                >
                  {item.count}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      <div
        className="mx-2.5 border-t"
        style={{ borderColor: 'var(--border-hairline)' }}
      />

      <div className="flex items-center justify-between px-3 pt-3 pb-1.5">
        <span
          className="text-[10.5px] font-semibold uppercase tracking-wider"
          style={{ color: 'var(--ink-muted)' }}
        >
          Questionnaires
        </span>
        <button
          type="button"
          className="btn btn-ghost btn-sm !p-1"
          onClick={onImportQuestionnaire}
          title="Add questionnaire"
          aria-label="Add questionnaire"
        >
          <Plus size={13} />
        </button>
      </div>

      <div className="flex-1 space-y-1 overflow-auto px-2 pb-3">
        {questionnaires.length === 0 ? (
          <p className="px-2 py-3 text-[11.5px]" style={{ color: 'var(--ink-muted)' }}>
            Drop an Excel (.xlsx) or CSV security questionnaire to begin.
          </p>
        ) : (
          questionnaires.map((q) => {
            const active = q.id === activeProjectId && activeTab === 'grid';
            const { done, total } = projectCompletion(q);
            const pct = total > 0 ? Math.round((done / total) * 100) : 0;
            return (
              <div
                key={q.id}
                className="group flex flex-col gap-1.5 rounded-md border p-2 transition-colors"
                style={{
                  borderColor: active ? 'var(--accent-primary)' : 'transparent',
                  background: active ? 'var(--bg-elevated)' : 'transparent',
                }}
              >
                <div className="flex items-start justify-between gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      onSelectProject(q.id);
                      onSelectTab('grid');
                    }}
                    className="min-w-0 flex-1 text-left"
                  >
                    <div
                      className="truncate text-[12px] font-medium"
                      style={{ color: 'var(--ink-primary)' }}
                      title={q.originalFilename}
                    >
                      {q.title}
                    </div>
                    <div className="font-mono-meta text-[10.5px]" style={{ color: 'var(--ink-muted)' }}>
                      {q.format.toUpperCase()} · {done}/{total} ({pct}%)
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteProject(q.id)}
                    className="btn btn-ghost btn-sm !p-1 opacity-0 transition-opacity group-hover:opacity-100 focus:opacity-100"
                    title={`Remove ${q.title}`}
                    aria-label={`Remove ${q.title}`}
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
                <div
                  className="h-1 w-full overflow-hidden rounded-full"
                  style={{ background: 'var(--bg-subtle)' }}
                >
                  <div
                    className="h-full"
                    style={{
                      width: `${pct}%`,
                      background: pct === 100 ? 'var(--status-ok)' : 'var(--accent-primary-solid)',
                    }}
                  />
                </div>
              </div>
            );
          })
        )}
      </div>

      <div
        className="flex items-center gap-2 border-t px-3 py-2 text-[11px]"
        style={{
          borderColor: 'var(--border-hairline)',
          color: 'var(--ink-muted)',
        }}
      >
        <Database size={12} />
        <span className="truncate">
          {isDesktop ? 'Local plain-file vault' : 'Browser local preview vault'}
        </span>
      </div>
    </aside>
  );
}
