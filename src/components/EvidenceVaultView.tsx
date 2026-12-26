import { useRef, useState } from 'react';
import {
  AlertTriangle,
  ClipboardPaste,
  FileSpreadsheet,
  FileText,
  RefreshCw,
  Trash2,
  Upload,
} from 'lucide-react';
import type { EvidenceItem, PriorQaPair } from '../lib/types';
import { ModalDialog } from './ModalDialog';

interface EvidenceVaultViewProps {
  items: EvidenceItem[];
  totalChunks: number;
  onUploadFiles: (files: FileList | File[]) => Promise<PriorQaPair[] | void>;
  onAddPastedEvidence: (title: string, content: string) => Promise<void>;
  onDeleteItem: (item: EvidenceItem) => Promise<void>;
  onReindexAll: () => Promise<void>;
  onImportPairsToBank: (pairs: PriorQaPair[], sourceName: string) => Promise<void>;
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function EvidenceVaultView({
  items,
  totalChunks,
  onUploadFiles,
  onAddPastedEvidence,
  onDeleteItem,
  onReindexAll,
  onImportPairsToBank,
}: EvidenceVaultViewProps) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteTitle, setPasteTitle] = useState('');
  const [pasteText, setPasteText] = useState('');
  const [pendingPairs, setPendingPairs] = useState<{ source: string; pairs: PriorQaPair[] } | null>(
    null
  );

  const handleFiles = async (files: FileList | File[] | null) => {
    if (!files || files.length === 0) return;
    setBusy(true);
    try {
      const pairs = await onUploadFiles(files);
      if (pairs && pairs.length > 0) {
        const first = Array.from(files)[0];
        setPendingPairs({ source: first?.name ?? 'Prior Questionnaire', pairs });
      }
    } finally {
      setBusy(false);
    }
  };

  const handleSavePaste = async () => {
    if (!pasteText.trim()) return;
    setBusy(true);
    try {
      const title = pasteTitle.trim() || `Policy-Note-${new Date().toISOString().slice(0, 10)}.md`;
      await onAddPastedEvidence(title.endsWith('.md') || title.endsWith('.txt') ? title : `${title}.md`, pasteText);
      setPasteTitle('');
      setPasteText('');
      setPasteOpen(false);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-auto p-5">
      <div className="mx-auto w-full max-w-[980px] space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="m-0 text-[18px] font-semibold tracking-tight">Evidence Vault</h2>
            <p className="m-0 mt-0.5 text-[12.5px]" style={{ color: 'var(--ink-muted)' }}>
              SOC 2 summaries, policies, PDFs, DOCX, Markdown, or past completed Excel questionnaires. Stored locally inside <code className="font-mono-meta">evidence/</code>.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button type="button" className="btn btn-sm" onClick={() => setPasteOpen(true)}>
              <ClipboardPaste size={13} />
              Paste Policy Text
            </button>
            <button
              type="button"
              className="btn btn-sm"
              disabled={busy || items.length === 0}
              onClick={async () => {
                setBusy(true);
                try {
                  await onReindexAll();
                } finally {
                  setBusy(false);
                }
              }}
            >
              <RefreshCw size={13} />
              Re-index
            </button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={busy}
              onClick={() => fileRef.current?.click()}
            >
              <Upload size={13} />
              Upload Evidence
            </button>
            <input
              ref={fileRef}
              type="file"
              multiple
              accept=".pdf,.docx,.md,.markdown,.txt,.json,.csv,.tsv,.xlsx"
              className="hidden"
              onChange={(e) => {
                void handleFiles(e.target.files);
                e.target.value = '';
              }}
            />
          </div>
        </div>

        {/* Prior questionnaire bank-import banner */}
        {pendingPairs && (
          <div
            className="flex flex-wrap items-center justify-between gap-3 rounded-md border p-3 text-[12.5px]"
            style={{
              borderColor: 'var(--accent-primary)',
              background: 'var(--accent-primary-soft)',
            }}
          >
            <div className="flex items-center gap-2">
              <FileSpreadsheet size={16} style={{ color: 'var(--accent-primary)' }} />
              <span>
                Detected <strong>{pendingPairs.pairs.length} answered Q&amp;A pairs</strong> in{' '}
                <code className="font-mono-meta">{pendingPairs.source}</code>. Import them directly into your Verified Answer Bank?
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => setPendingPairs(null)}
              >
                Dismiss
              </button>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={async () => {
                  await onImportPairsToBank(pendingPairs.pairs, pendingPairs.source);
                  setPendingPairs(null);
                }}
              >
                Import to Answer Bank
              </button>
            </div>
          </div>
        )}

        {/* Dropzone */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            void handleFiles(e.dataTransfer.files);
          }}
          className="rounded-md border border-dashed p-6 text-center transition-colors"
          style={{
            borderColor: dragging ? 'var(--accent-primary)' : 'var(--border-strong)',
            background: dragging ? 'var(--accent-primary-soft)' : 'var(--bg-surface)',
          }}
        >
          <p className="m-0 text-[13px] font-medium">
            {busy ? 'Extracting & indexing locally…' : 'Drop PDF, DOCX, Markdown, TXT, JSON, CSV, or past XLSX files here'}
          </p>
          <p className="m-0 mt-1 text-[11.5px]" style={{ color: 'var(--ink-muted)' }}>
            {items.length} documents · <span className="font-mono-meta">{totalChunks}</span> searchable citation chunks · Zero files leave this device.
          </p>
        </div>

        {/* File list */}
        <div
          className="overflow-hidden rounded-md border"
          style={{ borderColor: 'var(--border-hairline)', background: 'var(--bg-elevated)' }}
        >
          {items.length === 0 ? (
            <div className="p-8 text-center text-[12.5px]" style={{ color: 'var(--ink-muted)' }}>
              Your Evidence Vault is empty. Upload a SOC 2 summary, Information Security Policy, or a previously completed Excel questionnaire.
            </div>
          ) : (
            <table className="w-full border-collapse text-left text-[12.5px]">
              <thead>
                <tr
                  style={{
                    background: 'var(--bg-subtle)',
                    borderBottom: '1px solid var(--border-hairline)',
                  }}
                >
                  <th className="px-3.5 py-2 text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--ink-muted)' }}>
                    Document
                  </th>
                  <th className="px-3 py-2 text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--ink-muted)' }}>
                    Format
                  </th>
                  <th className="px-3 py-2 text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--ink-muted)' }}>
                    Chunks
                  </th>
                  <th className="px-3 py-2 text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--ink-muted)' }}>
                    Size
                  </th>
                  <th className="w-[52px] px-3 py-2" />
                </tr>
              </thead>
              <tbody>
                {items.map((item) => (
                  <tr
                    key={item.id}
                    className="border-t"
                    style={{ borderColor: 'var(--border-hairline)' }}
                  >
                    <td className="px-3.5 py-2.5">
                      <div className="flex items-center gap-2 font-medium">
                        {item.format === 'xlsx' || item.format === 'csv' ? (
                          <FileSpreadsheet size={14} style={{ color: 'var(--accent-primary)' }} />
                        ) : (
                          <FileText size={14} style={{ color: 'var(--ink-muted)' }} />
                        )}
                        <span>{item.filename}</span>
                      </div>
                      {item.warning && (
                        <div className="mt-1 flex items-center gap-1 text-[11px]" style={{ color: 'var(--status-warn)' }}>
                          <AlertTriangle size={11} />
                          <span>{item.warning}</span>
                        </div>
                      )}
                      {!item.warning && item.summary && (
                        <div className="mt-0.5 line-clamp-1 text-[11.5px]" style={{ color: 'var(--ink-muted)' }}>
                          {item.summary}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-2.5">
                      <span className="badge badge-muted font-mono-meta">{item.format.toUpperCase()}</span>
                    </td>
                    <td className="font-mono-meta px-3 py-2.5">{item.chunkCount}</td>
                    <td className="font-mono-meta px-3 py-2.5" style={{ color: 'var(--ink-muted)' }}>
                      {formatSize(item.sizeBytes)}
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm !p-1"
                        onClick={() => void onDeleteItem(item)}
                        aria-label={`Delete ${item.filename}`}
                        title="Delete evidence file"
                      >
                        <Trash2 size={13} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>

      <ModalDialog
        open={pasteOpen}
        onClose={() => setPasteOpen(false)}
        title="Paste Policy or Security Note"
        subtitle="Creates a searchable Markdown file inside evidence/."
        footer={
          <>
            <button type="button" className="btn" onClick={() => setPasteOpen(false)}>
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={!pasteText.trim() || busy}
              onClick={handleSavePaste}
            >
              Save &amp; Index
            </button>
          </>
        }
      >
        <div className="space-y-3">
          <div>
            <label htmlFor="paste-title" className="mb-1 block text-[11px] font-semibold uppercase" style={{ color: 'var(--ink-muted)' }}>
              Filename
            </label>
            <input
              id="paste-title"
              type="text"
              className="input-field"
              placeholder="e.g. Encryption-FAQ.md"
              value={pasteTitle}
              onChange={(e) => setPasteTitle(e.target.value)}
            />
          </div>
          <div>
            <label htmlFor="paste-content" className="mb-1 block text-[11px] font-semibold uppercase" style={{ color: 'var(--ink-muted)' }}>
              Content (Markdown or plain text)
            </label>
            <textarea
              id="paste-content"
              className="textarea-field !min-h-[220px] font-mono-meta !text-[12px]"
              placeholder="# Section&#10;Paste Trust Center FAQs, Slack security answers, or policy excerpts…"
              value={pasteText}
              onChange={(e) => setPasteText(e.target.value)}
            />
          </div>
        </div>
      </ModalDialog>
    </div>
  );
}
