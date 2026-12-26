import type {
  AnswerBankEntry,
  BatchProgress,
  CompanyProfile,
  EvidenceChunk,
  QuestionRow,
  ResponseStyle,
} from '../types';
import { generateRowAnswer, type ChatCaller, type GeneratedRowPatch } from './generator';

export interface BatchRunnerOptions {
  rows: QuestionRow[];
  profile: CompanyProfile;
  bank: AnswerBankEntry[];
  chunks: EvidenceChunk[];
  responseStyle: ResponseStyle;
  concurrency?: number;
  bankOnly?: boolean;
  maxRetries?: number;
  baseBackoffMs?: number;
  checkpointEvery?: number;
  aiClient: ChatCaller | null;
  onRowComplete: (rowId: string, patch: GeneratedRowPatch) => void;
  onRowError: (rowId: string, errorMessage: string) => void;
  onProgress: (progress: BatchProgress) => void;
  onCheckpoint?: () => Promise<void> | void;
  isPaused?: () => boolean;
  signal?: AbortSignal;
}

function isRetryableError(err: unknown): boolean {
  const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
  return (
    msg.includes('429') ||
    msg.includes('rate limit') ||
    msg.includes('500') ||
    msg.includes('502') ||
    msg.includes('503') ||
    msg.includes('504') ||
    msg.includes('timeout') ||
    msg.includes('timed out') ||
    msg.includes('econnreset') ||
    msg.includes('networkerror') ||
    msg.includes('temporarily unavailable')
  );
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    if (signal) {
      signal.addEventListener(
        'abort',
        () => {
          clearTimeout(timer);
          resolve();
        },
        { once: true }
      );
    }
  });
}

/**
 * Resilient batch runner for enterprise questionnaires (10 to 500+ rows).
 * - Configurable concurrency (1–4)
 * - Exponential backoff retry on transient HTTP/timeout errors
 * - Per-row fault isolation (a fatal row error never crashes the batch)
 * - Cooperative Pause / Resume / Cancel
 * - Incremental checkpointing every `checkpointEvery` rows + on finish/pause
 */
export async function runBatchQueue(options: BatchRunnerOptions): Promise<BatchProgress> {
  const concurrency = Math.max(1, Math.min(4, Math.floor(options.concurrency ?? 1)));
  const maxRetries = Math.max(0, options.maxRetries ?? 2);
  const baseBackoffMs = Math.max(0, options.baseBackoffMs ?? 350);
  const checkpointEvery = Math.max(1, options.checkpointEvery ?? 3);

  const progress: BatchProgress = {
    status: 'running',
    mode: options.bankOnly ? 'bank_only' : 'ai',
    total: options.rows.length,
    completed: 0,
    succeeded: 0,
    bankReused: 0,
    flagged: 0,
    failed: 0,
    currentRowId: null,
    currentLabel: options.rows.length === 0 ? 'Nothing to process' : 'Starting…',
    startedAt: Date.now(),
  };

  options.onProgress({ ...progress });

  if (options.rows.length === 0) {
    progress.status = 'completed';
    options.onProgress({ ...progress });
    return progress;
  }

  let nextIdx = 0;
  let sinceCheckpoint = 0;
  let checkpointBusy: Promise<void> | null = null;

  const maybeCheckpoint = async (force = false) => {
    if (!options.onCheckpoint) return;
    if (!force && sinceCheckpoint < checkpointEvery) return;
    sinceCheckpoint = 0;
    if (checkpointBusy) await checkpointBusy;
    checkpointBusy = Promise.resolve(options.onCheckpoint()).finally(() => {
      checkpointBusy = null;
    });
    await checkpointBusy;
  };

  const waitWhilePaused = async () => {
    if (!options.isPaused) return;
    let notified = false;
    while (options.isPaused() && !options.signal?.aborted) {
      if (!notified) {
        notified = true;
        progress.status = 'paused';
        progress.currentLabel = 'Paused';
        options.onProgress({ ...progress });
        await maybeCheckpoint(true);
      }
      await sleep(40, options.signal);
    }
    if (notified && !options.signal?.aborted) {
      progress.status = 'running';
      options.onProgress({ ...progress });
    }
  };

  const executeRow = async (row: QuestionRow) => {
    let lastErr: unknown = null;
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      if (options.signal?.aborted) return;
      try {
        const patch = await generateRowAnswer(
          row,
          {
            profile: options.profile,
            bank: options.bank,
            chunks: options.chunks,
            responseStyle: options.responseStyle,
            bankOnly: options.bankOnly,
          },
          options.aiClient
        );
        progress.succeeded++;
        if (patch.bankReused) progress.bankReused++;
        if (patch.reviewStatus === 'needs_review') progress.flagged++;
        options.onRowComplete(row.id, patch);
        return;
      } catch (err) {
        lastErr = err;
        const canRetry = !options.bankOnly && attempt < maxRetries && isRetryableError(err);
        if (!canRetry) break;
        const delay = baseBackoffMs * 2 ** attempt;
        await sleep(delay, options.signal);
      }
    }

    if (options.signal?.aborted) return;
    progress.failed++;
    const message = lastErr instanceof Error ? lastErr.message : String(lastErr ?? 'Unknown error');
    options.onRowError(row.id, message);
  };

  const worker = async () => {
    while (!options.signal?.aborted) {
      await waitWhilePaused();
      if (options.signal?.aborted) break;
      const idx = nextIdx++;
      if (idx >= options.rows.length) break;
      const row = options.rows[idx];
      progress.currentRowId = row.id;
      progress.currentLabel = `${row.rowKey} — ${row.question.slice(0, 56)}`;
      options.onProgress({ ...progress });

      await executeRow(row);
      if (!options.signal?.aborted) {
        progress.completed++;
        sinceCheckpoint++;
        options.onProgress({ ...progress });
        await maybeCheckpoint(false);
      }
    }
  };

  await Promise.all(Array.from({ length: Math.min(concurrency, options.rows.length) }, () => worker()));
  await maybeCheckpoint(true);

  progress.currentRowId = null;
  progress.status = options.signal?.aborted ? 'cancelled' : 'completed';
  progress.currentLabel =
    progress.status === 'cancelled'
      ? `Cancelled after ${progress.completed}/${progress.total} rows`
      : `Completed ${progress.completed} rows`;
  options.onProgress({ ...progress });
  return progress;
}
