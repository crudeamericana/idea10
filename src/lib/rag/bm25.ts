import type { EvidenceChunk } from '../types';

const STOP_WORDS = new Set([
  'a', 'an', 'the', 'and', 'or', 'but', 'if', 'then', 'else', 'when', 'at', 'by', 'for', 'with',
  'about', 'against', 'between', 'into', 'through', 'during', 'before', 'after', 'above', 'below',
  'to', 'from', 'up', 'down', 'in', 'out', 'on', 'off', 'over', 'under', 'is', 'are', 'was', 'were',
  'be', 'been', 'being', 'have', 'has', 'had', 'do', 'does', 'did', 'will', 'would', 'should',
  'could', 'may', 'might', 'can', 'this', 'that', 'these', 'those', 'your', 'our', 'their', 'you',
  'we', 'they', 'it', 'its', 'of', 'as', 'any', 'all', 'such', 'there', 'how', 'what', 'which',
  'who', 'whom', 'please', 'describe', 'explain', 'provide', 'specify', 'indicate', 'organization',
  'company', 'vendor', 'system', 'systems', 'environment',
]);

// Security acronyms/standards that must stay intact during tokenization.
const SECURITY_ALIAS_MAP: Record<string, string[]> = {
  soc2: ['soc2', 'soc'],
  iso27001: ['iso27001', 'iso'],
  aes256: ['aes256', 'aes'],
  tls13: ['tls13', 'tls'],
  tls12: ['tls12', 'tls'],
  mfa: ['mfa', '2fa', 'multifactor'],
  '2fa': ['2fa', 'mfa'],
  sso: ['sso', 'saml', 'oidc'],
  saml: ['saml', 'sso'],
  rbac: ['rbac', 'access'],
  gdpr: ['gdpr', 'privacy'],
  hipaa: ['hipaa', 'phi'],
  pci: ['pci', 'pcidss'],
  pcidss: ['pcidss', 'pci'],
  rpo: ['rpo', 'backup', 'recovery'],
  rto: ['rto', 'backup', 'recovery'],
  pentest: ['pentest', 'penetration'],
};

/**
 * Security-domain tokenizer preserving acronyms & standards (SOC 2 -> soc2, AES-256 -> aes256,
 * TLS 1.3 -> tls13, ISO 27001 -> iso27001, MFA, SSO, RBAC, GDPR, HIPAA, RPO, RTO).
 */
export function tokenizeSecurityText(raw: string): string[] {
  let s = raw.toLowerCase();
  // Normalize compound security identifiers before splitting.
  s = s
    .replace(/\bsoc\s*2\b/g, 'soc2')
    .replace(/\bsoc\s*1\b/g, 'soc1')
    .replace(/\biso\s*\/?\s*iec\s*27001\b|\biso\s*27001\b/g, 'iso27001')
    .replace(/\biso\s*27017\b/g, 'iso27017')
    .replace(/\baes[-\s]*256\b/g, 'aes256')
    .replace(/\baes[-\s]*128\b/g, 'aes128')
    .replace(/\btls\s*1\.3\b/g, 'tls13')
    .replace(/\btls\s*1\.2\b/g, 'tls12')
    .replace(/\bpci[-\s]*dss\b/g, 'pcidss')
    .replace(/\bpen(?:etration)?[-\s]*test(?:ing|s)?\b/g, 'pentest')
    .replace(/\bmulti[-\s]*factor\b/g, 'mfa')
    .replace(/\bsingle\s*sign[-\s]*on\b/g, 'sso')
    .replace(/\brole[-\s]*based\b/g, 'rbac')
    .replace(/\bfed\s*ramp\b/g, 'fedramp')
    .replace(/\bsub[-\s]*processor(?:s)?\b/g, 'subprocessor')
    .replace(/\bzero[-\s]*trust\b/g, 'zerotrust')
    .replace(/\bsaml\s*2\.0\b/g, 'saml');

  const rawWords = s.split(/[^a-z0-9]+/).filter(Boolean);
  const out: string[] = [];

  for (const w of rawWords) {
    if (w.length < 2 && w !== '2') continue;
    if (STOP_WORDS.has(w)) continue;
    // Light stemming for matching plurals/gerunds without losing acronyms.
    let stemmed = w;
    if (w.length > 5 && w.endsWith('ing')) stemmed = w.slice(0, -3);
    else if (w.length > 4 && w.endsWith('ed')) stemmed = w.slice(0, -2);
    else if (w.length > 4 && w.endsWith('ies')) stemmed = `${w.slice(0, -3)}y`;
    else if (w.length > 4 && w.endsWith('s') && !w.endsWith('ss') && !w.endsWith('dss')) {
      stemmed = w.slice(0, -1);
    }

    out.push(stemmed);
    const aliases = SECURITY_ALIAS_MAP[w] ?? SECURITY_ALIAS_MAP[stemmed];
    if (aliases) {
      for (const a of aliases) {
        if (a !== stemmed) out.push(a);
      }
    }
  }
  return out;
}

export interface ScoredChunk {
  chunk: EvidenceChunk;
  score: number;
}

/**
 * Ranks evidence chunks using Okapi BM25 with heading boost.
 */
export function rankChunksBm25(
  query: string,
  chunks: EvidenceChunk[],
  topK = 5,
  k1 = 1.5,
  b = 0.75
): ScoredChunk[] {
  if (!query.trim() || chunks.length === 0) return [];
  const queryTokens = Array.from(new Set(tokenizeSecurityText(query)));
  if (queryTokens.length === 0) return [];

  const docs = chunks.map((chunk) => {
    const bodyTokens = tokenizeSecurityText(chunk.text);
    const headTokens = tokenizeSecurityText(`${chunk.heading ?? ''} ${chunk.filename}`);
    const freq = new Map<string, number>();
    for (const t of bodyTokens) freq.set(t, (freq.get(t) ?? 0) + 1);
    for (const t of headTokens) freq.set(t, (freq.get(t) ?? 0) + 1.5);
    return {
      chunk,
      freq,
      length: bodyTokens.length + headTokens.length,
    };
  });

  const avgDl = docs.reduce((s, d) => s + d.length, 0) / Math.max(1, docs.length);
  const N = docs.length;

  const df = new Map<string, number>();
  for (const qt of queryTokens) {
    let count = 0;
    for (const d of docs) {
      if ((d.freq.get(qt) ?? 0) > 0) count++;
    }
    df.set(qt, count);
  }

  const scored: ScoredChunk[] = [];
  for (const doc of docs) {
    let score = 0;
    let matchedTerms = 0;
    for (const qt of queryTokens) {
      const tf = doc.freq.get(qt) ?? 0;
      if (tf <= 0) continue;
      matchedTerms++;
      const nq = df.get(qt) ?? 0;
      const idf = Math.log(1 + (N - nq + 0.5) / (nq + 0.5));
      const denom = tf + k1 * (1 - b + (b * doc.length) / Math.max(1, avgDl));
      score += idf * ((tf * (k1 + 1)) / denom);
    }
    if (score > 0 && matchedTerms > 0) {
      // Slight coverage bonus so chunks matching multiple query terms win.
      const coverage = matchedTerms / queryTokens.length;
      scored.push({ chunk: doc.chunk, score: Number((score * (0.7 + 0.6 * coverage)).toFixed(4)) });
    }
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, topK);
}

export function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length === 0 || a.length !== b.length) return 0;
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  const denom = Math.sqrt(na) * Math.sqrt(nb);
  return denom > 0 ? dot / denom : 0;
}

/**
 * Reciprocal Rank Fusion combining BM25 results with optional vector embedding similarity.
 */
export function rankChunksHybrid(
  query: string,
  chunks: EvidenceChunk[],
  queryEmbedding?: number[] | null,
  topK = 5
): ScoredChunk[] {
  const bm25 = rankChunksBm25(query, chunks, Math.max(topK * 3, 12));
  if (!queryEmbedding || queryEmbedding.length === 0) {
    return bm25.slice(0, topK);
  }

  const embedded = chunks.filter(
    (c) => Array.isArray(c.embedding) && c.embedding.length === queryEmbedding.length
  );
  if (embedded.length === 0) {
    return bm25.slice(0, topK);
  }

  const dense = embedded
    .map((chunk) => ({
      chunk,
      score: cosineSimilarity(queryEmbedding, chunk.embedding!),
    }))
    .filter((x) => x.score > 0.15)
    .sort((a, b) => b.score - a.score)
    .slice(0, Math.max(topK * 3, 12));

  const k = 60;
  const rrf = new Map<string, { chunk: EvidenceChunk; score: number }>();

  bm25.forEach((item, rank) => {
    const prev = rrf.get(item.chunk.id);
    const add = 1 / (k + rank + 1);
    rrf.set(item.chunk.id, {
      chunk: item.chunk,
      score: (prev?.score ?? 0) + add,
    });
  });

  dense.forEach((item, rank) => {
    const prev = rrf.get(item.chunk.id);
    const add = 1 / (k + rank + 1);
    rrf.set(item.chunk.id, {
      chunk: item.chunk,
      score: (prev?.score ?? 0) + add,
    });
  });

  return Array.from(rrf.values())
    .sort((a, b) => b.score - a.score)
    .slice(0, topK)
    .map((x) => ({ chunk: x.chunk, score: Number((x.score * 100).toFixed(3)) }));
}
