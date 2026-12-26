import { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FileSpreadsheet,
  Pencil,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import type { AnswerBankEntry, PriorQaPair } from '../lib/types';
import { isBankEntryExpired } from '../lib/bank/matcher';
import { extractPriorQuestionnairePairs } from '../lib/extract';
import { ModalDialog } from './ModalDialog';

interface AnswerBankViewProps {
  entries: AnswerBankEntry[];
  onSaveEntry: (
    entry: Omit<AnswerBankEntry, 'id' | 'lastVerified'> & { id?: string; lastVerified?: string }
  ) => Promise<void>;
  onDeleteEntry: (id: string) => Promise<void>;
  onImportPairs: (pairs: PriorQaPair[], sourceName: string) => Promise<void>;
}

export function AnswerBankView({
  entries,
  onSaveEntry,
  onDeleteEntry,
  onImportPairs,
}: AnswerBankViewProps) {
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<AnswerBankEntry | 'new' | null>(null);
  const [qText, setQText] = useState('');
  const [statusText, setStatusText] = useState('Yes');
  const [ansText, setAnsText] = useState('');
  const [categoryText, setCategoryText] = useState('');
  const [tagsText, setTagsText] = useState('');
  const [ownerText, setOwnerText] = useState('Security Team');
  const [cycleDays, setCycleDays] = useState(180);
  const importRef = useRef<HTMLInputElement>(null);

  const openEditor = (entry: AnswerBankEntry | 'new') => {
    setEditing(entry);
    if (entry === 'new') {
      setQText('');
      setStatusText('Yes');
      setAnsText('');
      setCategoryText('');
      setTagsText('');
      setOwnerText('Security Team');
      setCycleDays(180);
    } else {
      setQText(entry.question);
      setStatusText(entry.canonicalStatus);
      setAnsText(entry.answer);
      setCategoryText(entry.category);
      setTagsText(entry.tags.join(', '));
      setOwnerText(entry.owner);
      setCycleDays(entry.reviewCycleDays || 180);
    }
  };

  const handleSave = async () => {
    if (!qText.trim() || !ansText.trim()) return;
    await onSaveEntry({
      id: editing && editing !== 'new' ? editing.id : undefined,
      question: qText.trim(),
      canonicalStatus: statusText.trim(),
      answer: ansText.trim(),
      category: categoryText.trim() || 'General',
      tags: tagsText
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean),
      evidenceRefs: editing && editing !== 'new' ? editing.evidenceRefs : [],
      owner: ownerText.trim() || 'Security Team',
      reviewCycleDays: Math.max(30, Number(cycleDays) || 180),
    });
    setEditing(null);
  };

  const handleImportPast = async (file: File | undefined) => {
    if (!file) return;
    const buf = new Uint8Array(await file.arrayBuffer());
    const pairs = await extractPriorQuestionnairePairs(file.name, buf);
    if (pairs.length > 0) {
      await onImportPairs(pairs, file.name);
    }
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return entries;
    return entries.filter(
      (e) =>
        e.question.toLowerCase().includes(q) ||
        e.answer.toLowerCase().includes(q) ||
        e.category.toLowerCase().includes(q) ||
        e.tags.some((t) => t.toLowerCase().includes(q))
    );
  }, [entries, search]);

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-auto p-5">
      <div className="mx-auto w-full max-w-[1040px] space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="m-0 text-[18px] font-semibold tracking-tight">Verified Answer Bank</h2>
            <p className="m-0 mt-0.5 text-[12.5px]" style={{ color: 'var(--ink-muted)' }}>
              Approved Q&amp;A pairs reused instantaneously at zero token cost across every future questionnaire. Stored in <code className="font-mono-meta">answers/bank.json</code>.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => importRef.current?.click()}
            >
              <FileSpreadsheet size={13} />
              Import from Past XLSX / CSV
            </button>
            <input
              ref={importRef}
              type="file"
              accept=".xlsx,.csv,.tsv"
              className="hidden"
              onChange={(e) => {
                void handleImportPast(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
            <button type="button" className="btn btn-primary btn-sm" onClick={() => openEditor('new')}>
              <Plus size={13} />
              Add Entry
            </button>
          </div>
        </div>

        <div className="relative max-w-sm">
          <Search
            size={13}
            className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2"
            style={{ color: 'var(--ink-muted)' }}
          />
          <input
            type="search"
            className="input-field !pl-8 !py-1.5"
            placeholder="Search verified questions, answers, or tags…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>

        <div
          className="overflow-hidden rounded-md border"
          style={{ borderColor: 'var(--border-hairline)', background: 'var(--bg-elevated)' }}
        >
          {filtered.length === 0 ? (
            <div className="p-8 text-center text-[12.5px]" style={{ color: 'var(--ink-muted)' }}>
              {entries.length === 0
                ? 'No Answer Bank entries yet. Approve answers in the Questionnaire Grid or import a past completed XLSX.'
                : 'No entries match your search.'}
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
                  <th className="px-3.5 py-2 text-[11px] font-semibold uppercase" style={{ color: 'var(--ink-muted)', width: '30%' }}>
                    Canonical Question
                  </th>
                  <th className="px-3 py-2 text-[11px] font-semibold uppercase" style={{ color: 'var(--ink-muted)', width: '90px' }}>
                    Status
                  </th>
                  <th className="px-3 py-2 text-[11px] font-semibold uppercase" style={{ color: 'var(--ink-muted)' }}>
                    Verified Answer
                  </th>
                  <th className="px-3 py-2 text-[11px] font-semibold uppercase" style={{ color: 'var(--ink-muted)', width: '115px' }}>
                    Freshness
                  </th>
                  <th className="w-[76px] px-3 py-2" />
                </tr>
              </thead>
              <tbody>
                {filtered.map((entry) => {
                  const expired = isBankEntryExpired(entry);
                  return (
                    <tr
                      key={entry.id}
                      className="border-t align-top"
                      style={{ borderColor: 'var(--border-hairline)' }}
                    >
                      <td className="px-3.5 py-2.5">
                        <div className="font-medium">{entry.question}</div>
                        <div className="mt-1 flex flex-wrap gap-1">
                          <span className="badge badge-muted">{entry.category}</span>
                          {entry.tags.slice(0, 3).map((t) => (
                            <span key={t} className="font-mono-meta text-[10.5px]" style={{ color: 'var(--ink-muted)' }}>
                              #{t}
                            </span>
                          ))}
                        </div>
                      </td>
                      <td className="px-3 py-2.5">
                        <span className="badge badge-accent">{entry.canonicalStatus || '—'}</span>
                      </td>
                      <td className="px-3 py-2.5" style={{ color: 'var(--ink-secondary)' }}>
                        {entry.answer}
                      </td>
                      <td className="px-3 py-2.5">
                        {expired ? (
                          <span className="badge badge-err">
                            <AlertTriangle size={10} /> Stale
                          </span>
                        ) : (
                          <span className="badge badge-ok">
                            <CheckCircle2 size={10} /> Fresh
                          </span>
                        )}
                        <div className="font-mono-meta mt-1 text-[10.5px]" style={{ color: 'var(--ink-muted)' }}>
                          {entry.lastVerified.slice(0, 10)}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-right whitespace-nowrap">
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm !p-1"
                          onClick={() => openEditor(entry)}
                          aria-label={`Edit ${entry.question}`}
                        >
                          <Pencil size={13} />
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm !p-1"
                          onClick={() => void onDeleteEntry(entry.id)}
                          aria-label={`Delete ${entry.question}`}
                        >
                          <Trash2 size={13} />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>

      <ModalDialog
        open={editing !== null}
        onClose={() => setEditing(null)}
        title={editing === 'new' ? 'Add Verified Answer' : 'Edit Verified Answer'}
        footer={
          <>
            <button type="button" className="btn" onClick={() => setEditing(null)}>
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={!qText.trim() || !ansText.trim()}
              onClick={handleSave}
            >
              Save to Bank
            </button>
          </>
        }
      >
        <div className="space-y-3">
          <div>
            <label htmlFor="bank-q" className="mb-1 block text-[11px] font-semibold uppercase" style={{ color: 'var(--ink-muted)' }}>
              Canonical Question *
            </label>
            <input
              id="bank-q"
              type="text"
              className="input-field"
              value={qText}
              onChange={(e) => setQText(e.target.value)}
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label htmlFor="bank-status" className="mb-1 block text-[11px] font-semibold uppercase" style={{ color: 'var(--ink-muted)' }}>
                Canonical Status
              </label>
              <input
                id="bank-status"
                type="text"
                className="input-field"
                value={statusText}
                onChange={(e) => setStatusText(e.target.value)}
              />
            </div>
            <div>
              <label htmlFor="bank-cat" className="mb-1 block text-[11px] font-semibold uppercase" style={{ color: 'var(--ink-muted)' }}>
                Category
              </label>
              <input
                id="bank-cat"
                type="text"
                className="input-field"
                value={categoryText}
                onChange={(e) => setCategoryText(e.target.value)}
              />
            </div>
            <div>
              <label htmlFor="bank-cycle" className="mb-1 block text-[11px] font-semibold uppercase" style={{ color: 'var(--ink-muted)' }}>
                Review Cycle (Days)
              </label>
              <input
                id="bank-cycle"
                type="number"
                min={30}
                className="input-field font-mono-meta"
                value={cycleDays}
                onChange={(e) => setCycleDays(Number(e.target.value) || 180)}
              />
            </div>
          </div>
          <div>
            <label htmlFor="bank-ans" className="mb-1 block text-[11px] font-semibold uppercase" style={{ color: 'var(--ink-muted)' }}>
              Verified Answer *
            </label>
            <textarea
              id="bank-ans"
              className="textarea-field"
              rows={4}
              value={ansText}
              onChange={(e) => setAnsText(e.target.value)}
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="bank-tags" className="mb-1 block text-[11px] font-semibold uppercase" style={{ color: 'var(--ink-muted)' }}>
                Tags (comma-separated)
              </label>
              <input
                id="bank-tags"
                type="text"
                className="input-field"
                value={tagsText}
                onChange={(e) => setTagsText(e.target.value)}
              />
            </div>
            <div>
              <label htmlFor="bank-owner" className="mb-1 block text-[11px] font-semibold uppercase" style={{ color: 'var(--ink-muted)' }}>
                Owner
              </label>
              <input
                id="bank-owner"
                type="text"
                className="input-field"
                value={ownerText}
                onChange={(e) => setOwnerText(e.target.value)}
              />
            </div>
          </div>
        </div>
      </ModalDialog>
    </div>
  );
}
