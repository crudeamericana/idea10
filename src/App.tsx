import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FileSpreadsheet, Settings, Sparkles, Upload } from 'lucide-react';
import type {
  AnswerBankEntry,
  BatchProgress,
  ColumnMapping,
  CompanyProfile,
  EvidenceIndex,
  EvidenceItem,
  ExportOptions,
  PriorQaPair,
  QuestionRow,
  QuestionnaireProject,
  SystemProfile,
  ThemePreference,
  VaultConfig,
} from './lib/types';
import { APP_BRAND } from './lib/brand';
import { LocalAiClient } from './lib/ai/client';
import { upsertBankEntry } from './lib/bank/matcher';
import { generateRowAnswer, type GeneratedRowPatch } from './lib/engine/generator';
import { runBatchQueue } from './lib/engine/runner';
import {
  exportAuditReportHtml,
  exportAuditReportMarkdown,
  exportFilledCsv,
  exportFilledXlsx,
} from './lib/questionnaire/exporter';
import { reparseSheetWithMapping } from './lib/questionnaire/parser';
import { openPrintableHtml, saveExportBytes } from './lib/saveFile';
import { applyThemePreference } from './lib/theme';
import {
  defaultConfig,
  defaultCompanyProfile,
  emptyEvidenceIndex,
  VaultManager,
} from './lib/vault/manager';
import { AnswerBankView } from './components/AnswerBankView';
import { ColumnMappingDialog } from './components/ColumnMappingDialog';
import { CompanyProfileView } from './components/CompanyProfileView';
import { EvidenceVaultView } from './components/EvidenceVaultView';
import { ExportDialog } from './components/ExportDialog';
import { QuestionnaireGridView } from './components/QuestionnaireGridView';
import { RowInspector } from './components/RowInspector';
import { SettingsDialog } from './components/SettingsDialog';
import { TopBar } from './components/TopBar';
import { VaultDialog } from './components/VaultDialog';
import { WorkspaceRail, type ActiveTab } from './components/WorkspaceRail';

const IDLE_BATCH: BatchProgress = {
  status: 'idle',
  mode: 'ai',
  total: 0,
  completed: 0,
  succeeded: 0,
  bankReused: 0,
  flagged: 0,
  failed: 0,
  currentRowId: null,
  currentLabel: '',
  startedAt: null,
};

interface Toast {
  id: number;
  kind: 'info' | 'ok' | 'err';
  text: string;
}

export function App() {
  const managerRef = useRef<VaultManager>(new VaultManager());
  const importInputRef = useRef<HTMLInputElement>(null);
  const pausedRef = useRef(false);
  const abortRef = useRef<AbortController | null>(null);
  const latestProjectsRef = useRef<QuestionnaireProject[]>([]);

  const [ready, setReady] = useState(false);
  const [vaultRoot, setVaultRoot] = useState('');
  const [config, setConfig] = useState<VaultConfig>(() => defaultConfig(''));
  const [profile, setProfile] = useState<CompanyProfile>(() => defaultCompanyProfile());
  const [bank, setBank] = useState<AnswerBankEntry[]>([]);
  const [evidenceIndex, setEvidenceIndex] = useState<EvidenceIndex>(() => emptyEvidenceIndex());
  const [questionnaires, setQuestionnaires] = useState<QuestionnaireProject[]>([]);
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [activeSheetName, setActiveSheetName] = useState('');
  const [selectedRowId, setSelectedRowId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<ActiveTab>('grid');
  const [systemProfile, setSystemProfile] = useState<SystemProfile | null>(null);

  const [aiStatus, setAiStatus] = useState<'connected' | 'offline' | 'checking'>('checking');
  const [batch, setBatch] = useState<BatchProgress>(IDLE_BATCH);
  const [toasts, setToasts] = useState<Toast[]>([]);

  const [mappingOpen, setMappingOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [vaultOpen, setVaultOpen] = useState(false);
  const [draggingGrid, setDraggingGrid] = useState(false);

  latestProjectsRef.current = questionnaires;

  const notify = useCallback((kind: Toast['kind'], text: string) => {
    const id = Date.now() + Math.random();
    setToasts((prev) => [...prev.slice(-3), { id, kind, text }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const probeAi = useCallback(async (aiSettings: VaultConfig['ai']) => {
    setAiStatus('checking');
    try {
      const client = new LocalAiClient(aiSettings);
      const res = await client.testConnection();
      setAiStatus(res.ok ? 'connected' : 'offline');
    } catch {
      setAiStatus('offline');
    }
  }, []);

  const hydrateState = useCallback(
    async (preferredRoot?: string) => {
      const state = await managerRef.current.initialize(preferredRoot);
      setVaultRoot(state.vaultRoot);
      setConfig(state.config);
      applyThemePreference(state.config.theme);
      setProfile(state.profile);
      setBank(state.bank);
      setEvidenceIndex(state.evidenceIndex);
      setQuestionnaires(state.questionnaires);

      const initialProj =
        state.questionnaires.find((q) => q.id === state.config.lastOpenedQuestionnaireId) ??
        state.questionnaires[0] ??
        null;
      setActiveProjectId(initialProj?.id ?? null);
      const initialSheet =
        initialProj?.sheets.find((s) => s.included) ?? initialProj?.sheets[0] ?? null;
      setActiveSheetName(initialSheet?.name ?? '');
      setSelectedRowId(initialSheet?.rows[0]?.id ?? null);
      setReady(true);

      for (const w of state.warnings) notify('err', w);

      void managerRef.current.bridge
        .getSystemProfile(state.vaultRoot)
        .then(setSystemProfile)
        .catch(() => {});
      void probeAi(state.config.ai);
    },
    [notify, probeAi]
  );

  useEffect(() => {
    void hydrateState();
  }, [hydrateState]);

  const activeProject = useMemo(
    () => questionnaires.find((q) => q.id === activeProjectId) ?? null,
    [questionnaires, activeProjectId]
  );

  const activeSheet = useMemo(() => {
    if (!activeProject) return undefined;
    return (
      activeProject.sheets.find((s) => s.name === activeSheetName) ??
      activeProject.sheets.find((s) => s.included) ??
      activeProject.sheets[0]
    );
  }, [activeProject, activeSheetName]);

  const selectedRow = useMemo(() => {
    if (!activeSheet || !selectedRowId) return null;
    return activeSheet.rows.find((r) => r.id === selectedRowId) ?? null;
  }, [activeSheet, selectedRowId]);

  const metrics = useMemo(() => {
    const rows =
      activeProject?.sheets.filter((s) => s.included).flatMap((s) => s.rows) ?? [];
    return {
      total: rows.length,
      approved: rows.filter((r) => r.reviewStatus === 'approved').length,
      draft: rows.filter((r) => r.reviewStatus === 'draft').length,
      flagged: rows.filter(
        (r) => r.reviewStatus === 'needs_review' || r.reviewStatus === 'error'
      ).length,
      unanswered: rows.filter((r) => r.reviewStatus === 'unanswered').length,
    };
  }, [activeProject]);

  const persistProject = useCallback(async (proj: QuestionnaireProject) => {
    await managerRef.current.saveQuestionnaire(proj);
  }, []);

  const applyRowPatch = useCallback(
    (projectId: string, rowId: string, patch: Partial<QuestionRow>, persist = false) => {
      let nextProject: QuestionnaireProject | null = null;
      setQuestionnaires((prev) =>
        prev.map((p) => {
          if (p.id !== projectId) return p;
          const updated: QuestionnaireProject = {
            ...p,
            updatedAt: new Date().toISOString(),
            sheets: p.sheets.map((s) => ({
              ...s,
              rows: s.rows.map((r) =>
                r.id === rowId
                  ? { ...r, ...patch, updatedAt: new Date().toISOString() }
                  : r
              ),
            })),
          };
          nextProject = updated;
          return updated;
        })
      );
      if (persist && nextProject) {
        void persistProject(nextProject);
      }
    },
    [persistProject]
  );

  const handleSelectProject = (id: string) => {
    setActiveProjectId(id);
    const proj = questionnaires.find((q) => q.id === id);
    const firstSheet = proj?.sheets.find((s) => s.included) ?? proj?.sheets[0];
    setActiveSheetName(firstSheet?.name ?? '');
    setSelectedRowId(firstSheet?.rows[0]?.id ?? null);
    const nextConfig = { ...config, lastOpenedQuestionnaireId: id };
    setConfig(nextConfig);
    void managerRef.current.saveConfig(nextConfig);
  };

  const handleDeleteProject = async (id: string) => {
    await managerRef.current.deleteQuestionnaire(id);
    setQuestionnaires((prev) => {
      const remaining = prev.filter((q) => q.id !== id);
      if (activeProjectId === id) {
        const next = remaining[0] ?? null;
        setActiveProjectId(next?.id ?? null);
        const firstSheet = next?.sheets.find((s) => s.included) ?? next?.sheets[0];
        setActiveSheetName(firstSheet?.name ?? '');
        setSelectedRowId(firstSheet?.rows[0]?.id ?? null);
      }
      return remaining;
    });
    notify('info', 'Removed questionnaire from vault.');
  };

  const handleImportQuestionnaireFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const project = await managerRef.current.importQuestionnaire(file.name, bytes);
      setQuestionnaires((prev) => [project, ...prev]);
      setActiveProjectId(project.id);
      const firstSheet = project.sheets.find((s) => s.included) ?? project.sheets[0];
      setActiveSheetName(firstSheet?.name ?? '');
      setSelectedRowId(firstSheet?.rows[0]?.id ?? null);
      setActiveTab('grid');
      const totalRows = project.sheets.filter((s) => s.included).reduce((s, x) => s + x.rows.length, 0);
      notify('ok', `Imported "${project.originalFilename}" (${totalRows} controls detected).`);
    } catch (err) {
      notify('err', `Import failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleApproveRow = useCallback(
    async (row: QuestionRow, saveToBank: boolean) => {
      if (!activeProject) return;
      applyRowPatch(
        activeProject.id,
        row.id,
        {
          reviewStatus: 'approved',
          confidence: row.confidence === 'none' ? 'high' : row.confidence,
          approvedAt: new Date().toISOString(),
          gaps: [],
          lastError: undefined,
        },
        true
      );
      if (saveToBank && (row.answerValue.trim() || row.statusValue)) {
        const nextBank = upsertBankEntry(bank, {
          question: row.question,
          canonicalStatus: row.statusValue ?? '',
          answer: row.answerValue.trim() || row.statusValue || '',
          category: row.category || row.section || 'General',
          tags: [row.sheetName.toLowerCase().replace(/[^a-z0-9]+/g, '-')].filter(Boolean),
          evidenceRefs: row.citations
            .filter((c) => c.sourceType === 'evidence')
            .map((c) => c.sourceName),
          owner: profile.companyName || 'Security Team',
          reviewCycleDays: 180,
          sourceQuestionnaire: activeProject.originalFilename,
        });
        setBank(nextBank);
        await managerRef.current.saveBank(nextBank);
        notify('ok', `Approved ${row.rowKey} and saved to Verified Answer Bank.`);
      } else {
        notify('ok', `Approved ${row.rowKey}.`);
      }
    },
    [activeProject, applyRowPatch, bank, profile.companyName, notify]
  );

  const handleFlagRow = useCallback(
    (row: QuestionRow) => {
      if (!activeProject) return;
      applyRowPatch(
        activeProject.id,
        row.id,
        {
          reviewStatus: 'needs_review',
          reviewReason: row.reviewReason || 'Flagged by reviewer for follow-up.',
        },
        true
      );
      notify('info', `Flagged ${row.rowKey} for review.`);
    },
    [activeProject, applyRowPatch, notify]
  );

  const handleApproveHighConfidence = async () => {
    if (!activeProject || !activeSheet) return;
    let count = 0;
    const nowIso = new Date().toISOString();
    const updated: QuestionnaireProject = {
      ...activeProject,
      updatedAt: nowIso,
      sheets: activeProject.sheets.map((s) =>
        s.name !== activeSheet.name
          ? s
          : {
              ...s,
              rows: s.rows.map((r) => {
                if (r.reviewStatus === 'draft' && r.confidence === 'high') {
                  count++;
                  return { ...r, reviewStatus: 'approved', approvedAt: nowIso, updatedAt: nowIso };
                }
                return r;
              }),
            }
      ),
    };
    setQuestionnaires((prev) => prev.map((p) => (p.id === activeProject.id ? updated : p)));
    await persistProject(updated);
    notify('ok', `Approved ${count} high-confidence draft rows.`);
  };

  const runBatch = useCallback(
    async (targetRows: QuestionRow[], bankOnly: boolean) => {
      if (!activeProject || targetRows.length === 0) return;
      const client = bankOnly ? null : new LocalAiClient(config.ai);
      if (!bankOnly && client && aiStatus !== 'connected') {
        setAiStatus('checking');
        const probe = await client.testConnection();
        if (probe.ok) {
          setAiStatus('connected');
        } else {
          setAiStatus('offline');
          notify(
            'err',
            `AI endpoint (${config.ai.baseUrl}) is offline. Use Instant Bank Fill or configure Ollama/BYOK in Settings.`
          );
          setSettingsOpen(true);
          return;
        }
      }

      pausedRef.current = false;
      const controller = new AbortController();
      abortRef.current = controller;
      const projectId = activeProject.id;

      const summary = await runBatchQueue({
        rows: targetRows,
        profile,
        bank,
        chunks: evidenceIndex.chunks,
        responseStyle: config.ai.responseStyle,
        concurrency: bankOnly ? 2 : config.ai.concurrency,
        bankOnly,
        aiClient: client,
        isPaused: () => pausedRef.current,
        signal: controller.signal,
        onRowComplete: (rowId, patch: GeneratedRowPatch) => {
          applyRowPatch(projectId, rowId, {
            ...patch,
            lastError: undefined,
          });
        },
        onRowError: (rowId, msg) => {
          applyRowPatch(projectId, rowId, {
            reviewStatus: 'error',
            lastError: msg,
          });
        },
        onProgress: (p) => setBatch(p),
        onCheckpoint: async () => {
          const cur = latestProjectsRef.current.find((q) => q.id === projectId);
          if (cur) await persistProject(cur);
        },
      });

      abortRef.current = null;
      notify(
        summary.failed > 0 ? 'err' : 'ok',
        `${bankOnly ? 'Instant Fill' : 'Auto-Fill'} ${summary.status}: ${summary.succeeded} filled (${summary.bankReused} bank hits), ${summary.flagged} flagged${summary.failed > 0 ? `, ${summary.failed} errors` : ''}.`
      );
    },
    [activeProject, aiStatus, bank, config.ai, evidenceIndex.chunks, notify, persistProject, profile, applyRowPatch]
  );

  const handleRerunSingleRow = async (smeHint: string, bankOnly: boolean) => {
    if (!activeProject || !selectedRow) return;
    const client = bankOnly ? null : new LocalAiClient(config.ai);
    if (!bankOnly && client && aiStatus !== 'connected') {
      setAiStatus('checking');
      const probe = await client.testConnection();
      if (probe.ok) {
        setAiStatus('connected');
      } else {
        setAiStatus('offline');
        notify('err', 'AI provider is offline. Connect Ollama or a BYOK key in Settings, or click Bank Lookup.');
        setSettingsOpen(true);
        return;
      }
    }
    try {
      const patch = await generateRowAnswer(
        { ...selectedRow, smeHint },
        {
          profile,
          bank,
          chunks: evidenceIndex.chunks,
          responseStyle: config.ai.responseStyle,
          forceLlm: !bankOnly,
          bankOnly,
          smeHint,
        },
        client
      );
      applyRowPatch(
        activeProject.id,
        selectedRow.id,
        { ...patch, smeHint, lastError: undefined },
        true
      );
      notify('ok', `Updated ${selectedRow.rowKey}.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      applyRowPatch(activeProject.id, selectedRow.id, { reviewStatus: 'error', lastError: msg }, true);
      notify('err', `Row run failed: ${msg}`);
    }
  };

  // Keyboard navigation for fast SME review (↑ / ↓ / A / F)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (activeTab !== 'grid' || !activeSheet || mappingOpen || exportOpen || settingsOpen || vaultOpen)
        return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      const rows = activeSheet.rows;
      if (rows.length === 0) return;
      const curIdx = rows.findIndex((r) => r.id === selectedRowId);

      if (e.key === 'ArrowDown') {
        e.preventDefault();
        const next = rows[Math.min(rows.length - 1, curIdx + 1)];
        if (next) setSelectedRowId(next.id);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        const prev = rows[Math.max(0, curIdx - 1)];
        if (prev) setSelectedRowId(prev.id);
      } else if ((e.key === 'a' || e.key === 'A') && !e.metaKey && !e.ctrlKey && selectedRow) {
        if (selectedRow.answerValue.trim() || selectedRow.statusValue) {
          e.preventDefault();
          void handleApproveRow(selectedRow, false);
        }
      } else if ((e.key === 'f' || e.key === 'F') && !e.metaKey && !e.ctrlKey && selectedRow) {
        e.preventDefault();
        handleFlagRow(selectedRow);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeTab, activeSheet, mappingOpen, exportOpen, settingsOpen, vaultOpen, selectedRowId, selectedRow, handleApproveRow, handleFlagRow]);

  const handleApplyMapping = async (
    sheetName: string,
    included: boolean,
    mapping: ColumnMapping
  ) => {
    if (!activeProject) return;
    const rawBytes = await managerRef.current.readQuestionnaireSource(activeProject);
    if (!rawBytes) {
      notify('err', 'Original source file binary could not be found in vault.');
      return;
    }
    const prevSheet = activeProject.sheets.find((s) => s.name === sheetName);
    const reparsed = await reparseSheetWithMapping(
      rawBytes,
      activeProject.format,
      sheetName,
      mapping,
      prevSheet
    );
    reparsed.included = included;
    const updated: QuestionnaireProject = {
      ...activeProject,
      updatedAt: new Date().toISOString(),
      sheets: activeProject.sheets.map((s) => (s.name === sheetName ? reparsed : s)),
    };
    setQuestionnaires((prev) => prev.map((p) => (p.id === activeProject.id ? updated : p)));
    setSelectedRowId(reparsed.rows[0]?.id ?? null);
    await persistProject(updated);
    notify('ok', `Re-parsed "${sheetName}" (${reparsed.rows.length} rows).`);
  };

  const handleToggleSheetIncluded = async (sheetName: string) => {
    if (!activeProject) return;
    const updated: QuestionnaireProject = {
      ...activeProject,
      updatedAt: new Date().toISOString(),
      sheets: activeProject.sheets.map((s) =>
        s.name === sheetName ? { ...s, included: !s.included } : s
      ),
    };
    setQuestionnaires((prev) => prev.map((p) => (p.id === activeProject.id ? updated : p)));
    await persistProject(updated);
  };

  const handleExportXlsx = async (options: ExportOptions) => {
    if (!activeProject) return;
    const sourceBytes = await managerRef.current.readQuestionnaireSource(activeProject);
    const outBytes = await exportFilledXlsx(sourceBytes, activeProject, options);
    const base = activeProject.originalFilename.replace(/\.(xlsx|csv|tsv)$/i, '');
    const res = await saveExportBytes({
      filename: `${base}-filled.xlsx`,
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      bytes: outBytes,
      filterName: 'Excel Workbook',
      extensions: ['xlsx'],
    });
    if (res.saved) notify('ok', `Exported ${base}-filled.xlsx`);
  };

  const handleExportCsv = async (options: ExportOptions) => {
    if (!activeProject) return;
    const csv = exportFilledCsv(activeProject, options);
    const base = activeProject.originalFilename.replace(/\.(xlsx|csv|tsv)$/i, '');
    const res = await saveExportBytes({
      filename: `${base}-filled.csv`,
      mimeType: 'text/csv;charset=utf-8',
      bytes: new TextEncoder().encode(csv),
      filterName: 'CSV File',
      extensions: ['csv'],
    });
    if (res.saved) notify('ok', `Exported ${base}-filled.csv`);
  };

  const handleExportHtml = async () => {
    if (!activeProject) return;
    const html = exportAuditReportHtml(activeProject, profile, evidenceIndex);
    const base = activeProject.originalFilename.replace(/\.(xlsx|csv|tsv)$/i, '');
    await openPrintableHtml(`${base}-audit-pack.html`, html);
    notify('ok', `Generated ${base}-audit-pack.html`);
  };

  const handleExportMarkdown = async () => {
    if (!activeProject) return;
    const md = exportAuditReportMarkdown(activeProject, profile);
    const base = activeProject.originalFilename.replace(/\.(xlsx|csv|tsv)$/i, '');
    const res = await saveExportBytes({
      filename: `${base}-audit-pack.md`,
      mimeType: 'text/markdown;charset=utf-8',
      bytes: new TextEncoder().encode(md),
      filterName: 'Markdown',
      extensions: ['md'],
    });
    if (res.saved) notify('ok', `Exported ${base}-audit-pack.md`);
  };

  const handleUploadEvidence = async (files: FileList | File[]): Promise<PriorQaPair[] | undefined> => {
    let idx = evidenceIndex;
    let detectedPairs: PriorQaPair[] | undefined;
    for (const file of Array.from(files)) {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const res = await managerRef.current.addEvidenceFile(file.name, bytes, idx);
      idx = res.index;
      if (res.priorPairs && res.priorPairs.length > 0 && !detectedPairs) {
        detectedPairs = res.priorPairs;
      }
      if (res.item.warning) notify('err', res.item.warning);
      else notify('ok', `Indexed "${res.item.filename}" (${res.item.chunkCount} chunks).`);
    }
    setEvidenceIndex(idx);
    return detectedPairs;
  };

  const handleImportPairsToBank = async (pairs: PriorQaPair[], sourceName: string) => {
    const res = await managerRef.current.importPriorPairsToBank(pairs, bank, sourceName);
    setBank(res.bank);
    notify('ok', `Imported ${pairs.length} Q&A pairs (${res.addedCount} new) into Answer Bank.`);
  };

  const handleThemeChange = (pref: ThemePreference) => {
    applyThemePreference(pref);
    setConfig((prev) => ({ ...prev, theme: pref }));
  };

  if (!ready) {
    return (
      <div
        className="flex h-full items-center justify-center text-[13px]"
        style={{ background: 'var(--bg-canvas)', color: 'var(--ink-muted)' }}
      >
        Initializing local vault…
      </div>
    );
  }

  const aiLabel =
    config.ai.provider === 'ollama'
      ? `Ollama · ${config.ai.model}`
      : config.ai.provider === 'anthropic'
        ? `Anthropic · ${config.ai.model}`
        : `BYOK · ${config.ai.model}`;

  const includedRows = activeProject
    ? activeProject.sheets.filter((s) => s.included).flatMap((s) => s.rows)
    : [];
  const pendingBankRows = includedRows.filter(
    (r) => r.reviewStatus === 'unanswered' || r.reviewStatus === 'error'
  );
  const pendingAiRows = includedRows.filter(
    (r) =>
      r.reviewStatus === 'unanswered' ||
      r.reviewStatus === 'error' ||
      r.reviewStatus === 'needs_review'
  );

  return (
    <div className="flex h-full flex-col overflow-hidden" style={{ background: 'var(--bg-canvas)' }}>
      <input
        ref={importInputRef}
        type="file"
        accept=".xlsx,.csv,.tsv"
        className="hidden"
        aria-label="Upload questionnaire file"
        onChange={(e) => {
          void handleImportQuestionnaireFile(e.target.files?.[0]);
          e.target.value = '';
        }}
      />

      <TopBar
        activeProject={activeProject}
        metrics={metrics}
        aiStatus={aiStatus}
        aiLabel={aiLabel}
        batch={batch}
        onImportQuestionnaire={() => importInputRef.current?.click()}
        onRunAutoFill={() => {
          if (pendingAiRows.length === 0) {
            notify(
              'info',
              'No open rows left to fill. Use the grid "Run" button or Inspector "Re-run Row" to overwrite drafts.'
            );
            return;
          }
          void runBatch(pendingAiRows, false);
        }}
        onRunBankInstantFill={() => {
          if (pendingBankRows.length === 0) {
            notify(
              'info',
              'No open rows left to fill. Use the grid "Run" button or Inspector "Re-run Row" to overwrite drafts.'
            );
            return;
          }
          void runBatch(pendingBankRows, true);
        }}
        onTogglePauseBatch={() => {
          pausedRef.current = !pausedRef.current;
          setBatch((b) => ({ ...b, status: pausedRef.current ? 'paused' : 'running' }));
        }}
        onCancelBatch={() => abortRef.current?.abort()}
        onOpenExport={() => setExportOpen(true)}
        onOpenVault={() => setVaultOpen(true)}
        onOpenSettings={() => setSettingsOpen(true)}
      />

      <div className="flex min-h-0 flex-1 overflow-hidden">
        <WorkspaceRail
          activeTab={activeTab}
          onSelectTab={setActiveTab}
          questionnaires={questionnaires}
          activeProjectId={activeProjectId}
          onSelectProject={handleSelectProject}
          onDeleteProject={(id) => void handleDeleteProject(id)}
          onImportQuestionnaire={() => importInputRef.current?.click()}
          evidenceCount={evidenceIndex.items.length}
          bankCount={bank.length}
          isDesktop={managerRef.current.bridge.isDesktop}
        />

        <main
          className="relative flex min-h-0 min-w-0 flex-1 overflow-hidden"
          onDragOver={(e) => {
            if (activeTab !== 'grid') return;
            if (e.dataTransfer?.types.includes('Files')) {
              e.preventDefault();
              setDraggingGrid(true);
            }
          }}
          onDragLeave={(e) => {
            if (activeTab !== 'grid') return;
            if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
            setDraggingGrid(false);
          }}
          onDrop={(e) => {
            if (activeTab !== 'grid') return;
            e.preventDefault();
            setDraggingGrid(false);
            const dropped = e.dataTransfer?.files?.[0];
            if (dropped) {
              if (/\.(xlsx|csv|tsv)$/i.test(dropped.name)) {
                void handleImportQuestionnaireFile(dropped);
              } else {
                notify('err', `Unsupported questionnaire format "${dropped.name}". Drop a .xlsx, .csv, or .tsv file.`);
              }
            }
          }}
        >
          {draggingGrid && activeTab === 'grid' && (
            <div
              className="pointer-events-none absolute inset-3 z-40 flex items-center justify-center rounded-lg border-2 border-dashed"
              style={{
                borderColor: 'var(--accent-primary)',
                background: 'color-mix(in srgb, var(--bg-surface) 90%, transparent)',
                color: 'var(--accent-primary)',
              }}
            >
              <div className="flex flex-col items-center gap-1.5 text-center">
                <Upload size={28} />
                <div className="text-[14px] font-semibold">Drop questionnaire to import (.xlsx, .csv, .tsv)</div>
              </div>
            </div>
          )}
          {activeTab === 'grid' &&
            (activeProject ? (
              <>
                <QuestionnaireGridView
                  project={activeProject}
                  activeSheetName={activeSheetName}
                  onSelectSheet={(name) => {
                    setActiveSheetName(name);
                    const s = activeProject.sheets.find((x) => x.name === name);
                    setSelectedRowId(s?.rows[0]?.id ?? null);
                  }}
                  onToggleSheetIncluded={(name) => void handleToggleSheetIncluded(name)}
                  selectedRowId={selectedRowId}
                  onSelectRow={setSelectedRowId}
                  onOpenMapping={() => setMappingOpen(true)}
                  onApproveHighConfidence={() => void handleApproveHighConfidence()}
                  onRunFiltered={(rowIds, bankOnly) => {
                    const idSet = new Set(rowIds);
                    const rows = activeSheet?.rows.filter((r) => idSet.has(r.id)) ?? [];
                    void runBatch(rows, bankOnly);
                  }}
                  isBusy={batch.status === 'running' || batch.status === 'paused'}
                />
                <RowInspector
                  sheet={activeSheet}
                  row={selectedRow}
                  onUpdateRow={(patch) => {
                    if (selectedRow) applyRowPatch(activeProject.id, selectedRow.id, patch, true);
                  }}
                  onApprove={(saveToBank) => {
                    if (selectedRow) void handleApproveRow(selectedRow, saveToBank);
                  }}
                  onFlagReview={() => {
                    if (selectedRow) handleFlagRow(selectedRow);
                  }}
                  onRerunRow={(hint, bankOnly) => void handleRerunSingleRow(hint, bankOnly)}
                  isBusy={batch.status === 'running' || batch.status === 'paused'}
                />
              </>
            ) : (
              <div className="flex flex-1 flex-col items-center justify-center p-10 text-center">
                <div
                  className="max-w-lg space-y-4 rounded-lg border p-8"
                  style={{ borderColor: 'var(--border-hairline)', background: 'var(--bg-elevated)' }}
                >
                  <FileSpreadsheet size={32} className="mx-auto" style={{ color: 'var(--accent-primary)' }} />
                  <div>
                    <h1 className="m-0 text-[18px] font-semibold">{APP_BRAND.name}</h1>
                    <p className="m-0 mt-1 text-[13px]" style={{ color: 'var(--ink-secondary)' }}>
                      Drop an enterprise Excel (.xlsx) or CSV security questionnaire right here to auto-fill with verified citations—100% locally.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => importInputRef.current?.click()}
                    >
                      <Upload size={14} />
                      Import Questionnaire
                    </button>
                    <button
                      type="button"
                      className="btn"
                      onClick={async () => {
                        const demo = await managerRef.current.loadDemoWorkspace(config);
                        setProfile(demo.profile);
                        setBank(demo.bank);
                        setEvidenceIndex(demo.evidenceIndex);
                        setQuestionnaires(demo.questionnaires);
                        setActiveProjectId(demo.questionnaires[0]?.id ?? null);
                        const s = demo.questionnaires[0]?.sheets.find((x) => x.included);
                        setActiveSheetName(s?.name ?? '');
                        setSelectedRowId(s?.rows[0]?.id ?? null);
                        notify('ok', 'Loaded sample enterprise workspace.');
                      }}
                    >
                      <Sparkles size={14} />
                      Load Sample Workspace
                    </button>
                    <button
                      type="button"
                      className="btn"
                      onClick={() => setSettingsOpen(true)}
                    >
                      <Settings size={14} />
                      Setup Local AI / BYOK
                    </button>
                  </div>
                </div>
              </div>
            ))}

          {activeTab === 'evidence' && (
            <EvidenceVaultView
              items={evidenceIndex.items}
              totalChunks={evidenceIndex.chunks.length}
              onUploadFiles={handleUploadEvidence}
              onAddPastedEvidence={async (title, content) => {
                const bytes = new TextEncoder().encode(content);
                const res = await managerRef.current.addEvidenceFile(title, bytes, evidenceIndex);
                setEvidenceIndex(res.index);
                notify('ok', `Saved & indexed "${res.item.filename}" (${res.item.chunkCount} chunks).`);
              }}
              onDeleteItem={async (item: EvidenceItem) => {
                const next = await managerRef.current.deleteEvidenceFile(item, evidenceIndex);
                setEvidenceIndex(next);
                notify('info', `Removed "${item.filename}".`);
              }}
              onReindexAll={async () => {
                const next = await managerRef.current.reindexAllEvidence(evidenceIndex);
                setEvidenceIndex(next);
                notify('ok', `Re-indexed ${next.items.length} documents (${next.chunks.length} chunks).`);
              }}
              onImportPairsToBank={handleImportPairsToBank}
            />
          )}

          {activeTab === 'bank' && (
            <AnswerBankView
              entries={bank}
              onSaveEntry={async (incoming) => {
                const next = upsertBankEntry(bank, incoming);
                setBank(next);
                await managerRef.current.saveBank(next);
                notify('ok', 'Saved entry to Verified Answer Bank.');
              }}
              onDeleteEntry={async (id) => {
                const next = bank.filter((b) => b.id !== id);
                setBank(next);
                await managerRef.current.saveBank(next);
                notify('info', 'Removed entry from Answer Bank.');
              }}
              onImportPairs={handleImportPairsToBank}
            />
          )}

          {activeTab === 'profile' && (
            <CompanyProfileView
              profile={profile}
              onSaveProfile={async (next) => {
                setProfile(next);
                await managerRef.current.saveProfile(next);
                notify('ok', 'Saved Company Security Profile to profile.json.');
              }}
            />
          )}
        </main>
      </div>

      {/* Toast stack */}
      {toasts.length > 0 && (
        <div
          className="pointer-events-none fixed bottom-12 left-1/2 z-50 flex -translate-x-1/2 flex-col items-center gap-2"
          aria-live="polite"
        >
          {toasts.map((t) => (
            <div
              key={t.id}
              className="pointer-events-auto max-w-sm rounded-md border px-3.5 py-2 text-[12.5px] shadow-lg"
              style={{
                background: 'var(--bg-elevated)',
                borderColor:
                  t.kind === 'err'
                    ? 'var(--status-err)'
                    : t.kind === 'ok'
                      ? 'var(--status-ok)'
                      : 'var(--border-strong)',
                color:
                  t.kind === 'err'
                    ? 'var(--status-err)'
                    : t.kind === 'ok'
                      ? 'var(--status-ok)'
                      : 'var(--ink-primary)',
              }}
            >
              {t.text}
            </div>
          ))}
        </div>
      )}

      {/* Modals */}
      <ColumnMappingDialog
        open={mappingOpen}
        sheet={activeSheet ?? null}
        onClose={() => setMappingOpen(false)}
        onApply={handleApplyMapping}
      />
      <ExportDialog
        open={exportOpen}
        project={activeProject}
        onClose={() => setExportOpen(false)}
        onExportXlsx={handleExportXlsx}
        onExportCsv={handleExportCsv}
        onExportHtml={handleExportHtml}
        onExportMarkdown={handleExportMarkdown}
      />
      <SettingsDialog
        open={settingsOpen}
        config={config}
        systemProfile={systemProfile}
        onClose={() => setSettingsOpen(false)}
        onSaveConfig={async (next) => {
          setConfig(next);
          await managerRef.current.saveConfig(next);
          void probeAi(next.ai);
          notify('ok', 'Saved settings.');
        }}
        onThemeChange={handleThemeChange}
      />
      <VaultDialog
        open={vaultOpen}
        vaultRoot={vaultRoot}
        isDesktop={managerRef.current.bridge.isDesktop}
        onDetectCloudFolders={() => managerRef.current.bridge.detectCloudFolders()}
        onSwitchVault={async (nextPath) => {
          await hydrateState(nextPath);
          notify('ok', `Switched vault to ${nextPath}`);
        }}
        onLoadSampleWorkspace={async () => {
          const demo = await managerRef.current.loadDemoWorkspace(config);
          setProfile(demo.profile);
          setBank(demo.bank);
          setEvidenceIndex(demo.evidenceIndex);
          setQuestionnaires(demo.questionnaires);
          setActiveProjectId(demo.questionnaires[0]?.id ?? null);
          const s = demo.questionnaires[0]?.sheets.find((x) => x.included);
          setActiveSheetName(s?.name ?? '');
          setSelectedRowId(s?.rows[0]?.id ?? null);
          setActiveTab('grid');
          notify('ok', 'Sample Enterprise Workspace loaded.');
        }}
        onClose={() => setVaultOpen(false)}
      />
    </div>
  );
}
