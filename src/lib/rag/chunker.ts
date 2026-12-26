import type { EvidenceChunk, EvidenceSection } from '../types';

/**
 * Splits extracted evidence sections into overlapping word windows (~320 words, 50 overlap).
 * Safe against degenerate giant unspaced tokens by slicing any single token > 200 chars.
 */
export function chunkEvidenceSections(
  evidenceId: string,
  filename: string,
  sections: EvidenceSection[],
  targetWords = 260,
  overlapWords = 45
): EvidenceChunk[] {
  const chunks: EvidenceChunk[] = [];
  let seq = 0;

  for (const sec of sections) {
    const normalized = sec.text
      .replace(/\s+/g, ' ')
      .trim();
    if (!normalized) continue;

    // Protect against giant unspaced tokens (e.g. minified JSON or base64 garbage).
    const rawTokens = normalized.split(' ');
    const tokens: string[] = [];
    for (const tok of rawTokens) {
      if (tok.length <= 200) {
        tokens.push(tok);
      } else {
        for (let i = 0; i < tok.length && i < 2000; i += 160) {
          tokens.push(tok.slice(i, i + 160));
        }
      }
    }

    if (tokens.length <= targetWords) {
      seq++;
      chunks.push({
        id: `${evidenceId}::c${seq}`,
        evidenceId,
        filename,
        locator: sec.locator,
        heading: sec.heading,
        text: tokens.join(' '),
      });
      continue;
    }

    const step = Math.max(1, targetWords - overlapWords);
    for (let start = 0; start < tokens.length; start += step) {
      const slice = tokens.slice(start, start + targetWords);
      if (slice.length === 0) break;
      seq++;
      const partIdx = Math.floor(start / step) + 1;
      chunks.push({
        id: `${evidenceId}::c${seq}`,
        evidenceId,
        filename,
        locator: partIdx > 1 ? `${sec.locator} (part ${partIdx})` : sec.locator,
        heading: sec.heading,
        text: slice.join(' '),
      });
      if (start + targetWords >= tokens.length) break;
    }
  }

  return chunks;
}
