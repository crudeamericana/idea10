import type { RowCitation } from '../types';

const CITATION_BRACKET_RE = /\[(P\d+|B\d+|\d+)\]/g;

export interface CitationVerificationResult {
  cleanedAnswer: string;
  verifiedCitations: RowCitation[];
  strippedIds: string[];
  usedFallbackGrounding: boolean;
}

/**
 * Verifies bracketed citations ([1], [B1], [P1]) inside `answerText` against the retrieved pool.
 * Strips hallucinated citation IDs that don't exist in `availableCitations`.
 * If a compact local model omitted brackets altogether, attaches the top retrieved sources
 * deterministically so audit reviewers always see exact provenance.
 */
export function verifyAndGroundCitations(
  answerText: string,
  availableCitations: RowCitation[],
  explicitCitedIds: string[] = []
): CitationVerificationResult {
  const byId = new Map(availableCitations.map((c) => [c.id.toUpperCase(), c]));
  const keptIds = new Set<string>();
  const strippedIds: string[] = [];

  const cleanedAnswer = answerText.replace(CITATION_BRACKET_RE, (_full, rawId: string) => {
    const id = rawId.toUpperCase();
    if (byId.has(id)) {
      keptIds.add(id);
      return `[${id}]`;
    }
    strippedIds.push(id);
    return '';
  }).replace(/[ \t]{2,}/g, ' ').replace(/\s+([.,;:])/g, '$1').trim();

  for (const raw of explicitCitedIds) {
    const id = raw.replace(/[[\]]/g, '').trim().toUpperCase();
    if (!id) continue;
    if (byId.has(id)) {
      keptIds.add(id);
    } else if (!strippedIds.includes(id)) {
      strippedIds.push(id);
    }
  }

  let usedFallbackGrounding = false;
  if (keptIds.size === 0 && availableCitations.length > 0 && cleanedAnswer.length > 0) {
    usedFallbackGrounding = true;
    // Deterministically cite up to the top 2 highest-scoring available sources.
    for (const c of availableCitations.slice(0, 2)) {
      keptIds.add(c.id.toUpperCase());
    }
  }

  const verifiedCitations = availableCitations.filter((c) => keptIds.has(c.id.toUpperCase()));
  return {
    cleanedAnswer,
    verifiedCitations,
    strippedIds,
    usedFallbackGrounding,
  };
}
