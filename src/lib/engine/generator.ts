import type {
  AnswerBankEntry,
  CompanyProfile,
  EvidenceChunk,
  QuestionRow,
  ResponseStyle,
  RowCitation,
} from '../types';
import { matchAnswerBank } from '../bank/matcher';
import { rankChunksBm25, rankChunksHybrid } from '../rag/bm25';
import { verifyAndGroundCitations } from '../rag/citations';
import { buildProfileCitation, buildRowPrompt } from './prompt';
import { parseAiRowResponse } from './responseParser';
import { normalizeStatusValue } from './statusNormalizer';

export interface RowGenerationContext {
  profile: CompanyProfile;
  bank: AnswerBankEntry[];
  chunks: EvidenceChunk[];
  responseStyle: ResponseStyle;
  queryEmbedding?: number[] | null;
  forceLlm?: boolean;
  bankOnly?: boolean;
  smeHint?: string;
}

export interface ChatCaller {
  chat(
    messages: ReturnType<typeof buildRowPrompt>,
    options?: { jsonMode?: boolean; timeoutMs?: number }
  ): Promise<string>;
}

export interface GeneratedRowPatch {
  statusValue: string | null;
  answerValue: string;
  evidenceRefValue: string;
  confidence: QuestionRow['confidence'];
  reviewStatus: QuestionRow['reviewStatus'];
  matchType: QuestionRow['matchType'];
  reviewReason?: string;
  gaps: string[];
  citations: RowCitation[];
  bankReused?: boolean;
}

function buildEvidenceRefString(citations: RowCitation[]): string {
  const seen = new Set<string>();
  const labels: string[] = [];
  for (const c of citations) {
    const label = c.locator ? `${c.sourceName} (${c.locator})` : c.sourceName;
    if (!seen.has(label)) {
      seen.add(label);
      labels.push(label);
    }
  }
  return labels.slice(0, 3).join('; ');
}

/**
 * Generates a single questionnaire row answer using the 3-tier anti-hallucination pipeline:
 *  Tier 1: Exact non-expired Answer Bank match (>= 0.85) -> 0-token instant reuse
 *  Tier 2: Zero-evidence short-circuit -> refuses to guess when vault has no relevant facts
 *  Tier 3: Grounded LLM generation -> JSON repair + dropdown enforcement + citation verification
 */
export async function generateRowAnswer(
  row: QuestionRow,
  ctx: RowGenerationContext,
  aiClient: ChatCaller | null
): Promise<GeneratedRowPatch> {
  const hint = (ctx.smeHint ?? row.smeHint ?? '').trim();

  // Retrieve Bank precedents
  const bankHits = matchAnswerBank(row.question, ctx.bank, row.category || row.section, 3);

  // Tier 1: Exact Answer Bank Reuse (skip if user forced LLM regeneration or gave a new SME hint)
  if (!ctx.forceLlm && !hint && bankHits.length > 0 && bankHits[0].isExactReuse) {
    const hit = bankHits[0];
    const norm = normalizeStatusValue(hit.entry.canonicalStatus, row.allowedStatuses);
    const cite: RowCitation = {
      id: 'B1',
      sourceType: 'bank',
      sourceName: 'Verified Answer Bank',
      locator: hit.entry.category || `Verified ${hit.entry.lastVerified.slice(0, 10)}`,
      excerpt: hit.entry.answer,
      score: hit.score,
    };
    const extraRefs = hit.entry.evidenceRefs.filter(Boolean).join('; ');
    return {
      statusValue: norm.normalized,
      answerValue: hit.entry.answer,
      evidenceRefValue: extraRefs || buildEvidenceRefString([cite]),
      confidence: norm.matchedAllowed ? 'high' : 'medium',
      reviewStatus: norm.matchedAllowed ? 'draft' : 'needs_review',
      matchType: 'bank',
      reviewReason: norm.matchedAllowed
        ? `Reused verified Answer Bank entry (${Math.round(hit.score * 100)}% match).`
        : norm.warning,
      gaps: norm.matchedAllowed ? [] : [norm.warning ?? 'Status needs mapping to dropdown.'],
      citations: [cite],
      bankReused: true,
    };
  }

  // Retrieve Evidence Vault chunks + Profile fact
  const evidenceHits = ctx.queryEmbedding
    ? rankChunksHybrid(row.question, ctx.chunks, ctx.queryEmbedding, 5)
    : rankChunksBm25(row.question, ctx.chunks, 5);
  const profileCite = buildProfileCitation(row.question, ctx.profile);

  const availableCitations: RowCitation[] = [];
  if (profileCite) availableCitations.push(profileCite);
  bankHits.slice(0, 2).forEach((b, idx) => {
    availableCitations.push({
      id: `B${idx + 1}`,
      sourceType: 'bank',
      sourceName: b.isExpired ? 'Answer Bank (Expired)' : 'Verified Answer Bank',
      locator: `${Math.round(b.score * 100)}% similar${b.isExpired ? ' · stale' : ''}`,
      excerpt: `Q: ${b.entry.question}\nA: ${b.entry.answer}`,
      score: b.score,
    });
  });
  evidenceHits.forEach((h, idx) => {
    availableCitations.push({
      id: String(idx + 1),
      sourceType: 'evidence',
      sourceName: h.chunk.filename,
      locator: h.chunk.locator,
      excerpt: h.chunk.text.slice(0, 650),
      score: h.score,
    });
  });

  // Check if vault actually has meaningful evidence for this question.
  const bestEvidenceScore = evidenceHits[0]?.score ?? 0;
  const bestBankScore = bankHits[0]?.score ?? 0;
  const hasRelevantSource =
    bestEvidenceScore >= 0.9 ||
    bestBankScore >= 0.45 ||
    (profileCite !== null && profileCite.score >= 1.4) ||
    hint.length > 0;

  // Offline Bank-Only Mode: fill precedents & attach top evidence references without calling an LLM.
  if (ctx.bankOnly || aiClient === null) {
    if (!hasRelevantSource) {
      return {
        statusValue: null,
        answerValue: '',
        evidenceRefValue: '',
        confidence: 'low',
        reviewStatus: 'needs_review',
        matchType: 'none',
        reviewReason: 'Insufficient evidence in Vault to answer reliably.',
        gaps: ['No matching Answer Bank entry, profile fact, or policy excerpt found.'],
        citations: [],
      };
    }

    const bestBank = bankHits[0];
    if (bestBank && bestBank.score >= 0.55) {
      const norm = normalizeStatusValue(bestBank.entry.canonicalStatus, row.allowedStatuses);
      return {
        statusValue: norm.normalized,
        answerValue: bestBank.entry.answer,
        evidenceRefValue: buildEvidenceRefString(availableCitations.slice(0, 2)),
        confidence: bestBank.isExpired ? 'low' : 'medium',
        reviewStatus: 'needs_review',
        matchType: 'bank',
        reviewReason: bestBank.isExpired
          ? `Matched an expired Answer Bank entry (${Math.round(bestBank.score * 100)}%). Verify before approving.`
          : `Close Answer Bank precedent (${Math.round(bestBank.score * 100)}% match). Review phrasing.`,
        gaps: bestBank.isExpired
          ? ['Answer Bank entry is past its review cycle; confirm facts are still current.']
          : norm.warning
            ? [norm.warning]
            : [],
        citations: availableCitations.slice(0, 3),
        bankReused: true,
      };
    }

    // Attach top evidence references even without an LLM so analysts can draft instantly.
    const topCite = availableCitations[0];
    const snippet = topCite
      ? topCite.excerpt.length > 280
        ? `${topCite.excerpt.slice(0, 280).replace(/\s+\S*$/, '').trim()}…`
        : topCite.excerpt.trim()
      : '';
    return {
      statusValue: null,
      answerValue: topCite
        ? `Draft reference from ${topCite.sourceName} (${topCite.locator}): ${snippet}`
        : '',
      evidenceRefValue: buildEvidenceRefString(availableCitations.slice(0, 2)),
      confidence: 'low',
      reviewStatus: 'needs_review',
      matchType: topCite?.sourceType === 'profile' ? 'profile' : 'evidence',
      reviewReason: 'Offline Bank-Only mode attached nearest vault evidence; run AI Auto-Fill or edit to finalize.',
      gaps: ['Drafted from raw evidence excerpt without LLM synthesis.'],
      citations: availableCitations.slice(0, 3),
    };
  }

  // Tier 2: Anti-hallucination short-circuit when Vault has zero relevant evidence.
  if (!hasRelevantSource) {
    return {
      statusValue: null,
      answerValue: '',
      evidenceRefValue: '',
      confidence: 'low',
      reviewStatus: 'needs_review',
      matchType: 'none',
      reviewReason: 'Insufficient evidence in Vault to answer reliably.',
      gaps: [
        'No relevant document chunk, Company Profile field, or Answer Bank entry met the grounding threshold. Upload supporting policy evidence or add an SME hint.',
      ],
      citations: [],
    };
  }

  // Tier 3: Grounded LLM generation
  const messages = buildRowPrompt(row, availableCitations, ctx.responseStyle, hint);
  const rawOutput = await aiClient.chat(messages, { jsonMode: true, timeoutMs: 90_000 });
  const { parsed, parseWarning } = parseAiRowResponse(rawOutput);

  const norm = normalizeStatusValue(parsed.status, row.allowedStatuses);
  const citeCheck = verifyAndGroundCitations(
    parsed.answer,
    availableCitations,
    parsed.cited_ids
  );

  const gaps = [...parsed.gaps];
  if (norm.warning) gaps.push(norm.warning);
  if (citeCheck.strippedIds.length > 0) {
    gaps.push(`Stripped unrecognized citation ID(s): ${citeCheck.strippedIds.join(', ')}.`);
  }
  if (parseWarning) gaps.push(parseWarning);

  const hasExpiredBankOnly =
    citeCheck.verifiedCitations.length > 0 &&
    citeCheck.verifiedCitations.every((c) => c.sourceName.includes('Expired'));

  let confidence = parsed.confidence;
  if (!norm.matchedAllowed || parseWarning || hasExpiredBankOnly) {
    confidence = 'low';
  } else if (citeCheck.usedFallbackGrounding && confidence === 'high') {
    confidence = 'medium';
  }

  const needsReview =
    parsed.needs_review ||
    confidence === 'low' ||
    !norm.matchedAllowed ||
    gaps.length > 0 ||
    citeCheck.verifiedCitations.length === 0;

  const sourceTypes = new Set(citeCheck.verifiedCitations.map((c) => c.sourceType));
  const matchType: QuestionRow['matchType'] =
    sourceTypes.size > 1
      ? 'hybrid'
      : sourceTypes.has('bank')
        ? 'bank'
        : sourceTypes.has('profile')
          ? 'profile'
          : sourceTypes.has('evidence')
            ? 'evidence'
            : 'none';

  return {
    statusValue: norm.normalized,
    answerValue: citeCheck.cleanedAnswer,
    evidenceRefValue: buildEvidenceRefString(citeCheck.verifiedCitations),
    confidence,
    reviewStatus: needsReview ? 'needs_review' : 'draft',
    matchType,
    reviewReason:
      parsed.review_reason ||
      norm.warning ||
      (citeCheck.usedFallbackGrounding
        ? 'Model omitted inline brackets; attached top supporting vault citations automatically.'
        : needsReview
          ? 'Flagged for human verification before export.'
          : undefined),
    gaps,
    citations: citeCheck.verifiedCitations,
  };
}
