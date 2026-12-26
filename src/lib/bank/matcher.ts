import type { AnswerBankEntry } from '../types';
import { tokenizeSecurityText } from '../rag/bm25';

export interface BankMatch {
  entry: AnswerBankEntry;
  score: number; // 0.0 to 1.0
  isExpired: boolean;
  isExactReuse: boolean;
}

export function isBankEntryExpired(entry: AnswerBankEntry, nowMs = Date.now()): boolean {
  const verifiedMs = Date.parse(entry.lastVerified);
  if (Number.isNaN(verifiedMs)) return false;
  const cycleDays = entry.reviewCycleDays > 0 ? entry.reviewCycleDays : 180;
  return nowMs - verifiedMs > cycleDays * 86_400_000;
}

function jaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let inter = 0;
  for (const t of a) if (b.has(t)) inter++;
  const union = a.size + b.size - inter;
  return union > 0 ? inter / union : 0;
}

function normalizeQuestionString(q: string): string {
  return q
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Scores an incoming questionnaire question against the Verified Answer Bank.
 * Returns ranked matches with `isExactReuse = true` only for non-expired entries >= 0.85 similarity.
 */
export function matchAnswerBank(
  question: string,
  entries: AnswerBankEntry[],
  category = '',
  topK = 3,
  exactThreshold = 0.85,
  nowMs = Date.now()
): BankMatch[] {
  if (!question.trim() || entries.length === 0) return [];

  const qNorm = normalizeQuestionString(question);
  const qTokens = new Set(tokenizeSecurityText(question));
  const catTokens = new Set(tokenizeSecurityText(category));

  const scored: BankMatch[] = [];

  for (const entry of entries) {
    const eNorm = normalizeQuestionString(entry.question);
    const expired = isBankEntryExpired(entry, nowMs);

    let score: number;
    if (qNorm && qNorm === eNorm) {
      score = 1.0;
    } else {
      const eTokens = new Set(tokenizeSecurityText(entry.question));
      const j = jaccard(qTokens, eTokens);
      // Asymmetric recall helps when the bank question is slightly shorter/canonical.
      let overlap = 0;
      for (const t of qTokens) if (eTokens.has(t)) overlap++;
      const recallQ = qTokens.size > 0 ? overlap / qTokens.size : 0;
      const recallE = eTokens.size > 0 ? overlap / eTokens.size : 0;
      const dice = (2 * overlap) / Math.max(1, qTokens.size + eTokens.size);

      score = j * 0.45 + dice * 0.35 + Math.min(recallQ, recallE) * 0.2;

      if (catTokens.size > 0 && entry.category) {
        const eCat = new Set(tokenizeSecurityText(entry.category));
        if (jaccard(catTokens, eCat) > 0.3) {
          score = Math.min(0.98, score + 0.05);
        }
      }

      // Check substring containment boost for nearly identical phrasing.
      if (qNorm.length >= 20 && eNorm.length >= 20 && (qNorm.includes(eNorm) || eNorm.includes(qNorm))) {
        score = Math.max(score, 0.88);
      }
    }

    const rounded = Number(Math.min(1, score).toFixed(3));
    if (rounded < 0.22) continue;

    scored.push({
      entry,
      score: rounded,
      isExpired: expired,
      isExactReuse: !expired && rounded >= exactThreshold,
    });
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, topK);
}

export function upsertBankEntry(
  entries: AnswerBankEntry[],
  incoming: Omit<AnswerBankEntry, 'id' | 'lastVerified'> & { id?: string; lastVerified?: string }
): AnswerBankEntry[] {
  const normIncoming = normalizeQuestionString(incoming.question);
  const nowIso = new Date().toISOString();

  const existingIdx = entries.findIndex(
    (e) =>
      (incoming.id && e.id === incoming.id) ||
      normalizeQuestionString(e.question) === normIncoming
  );

  if (existingIdx >= 0) {
    const updated = [...entries];
    updated[existingIdx] = {
      ...updated[existingIdx],
      ...incoming,
      id: updated[existingIdx].id,
      lastVerified: incoming.lastVerified ?? nowIso,
    };
    return updated;
  }

  const id =
    incoming.id ??
    `bank_${typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function' ? crypto.randomUUID().slice(0, 8) : Date.now().toString(36)}`;
  return [
    {
      ...incoming,
      id,
      lastVerified: incoming.lastVerified ?? nowIso,
    },
    ...entries,
  ];
}
