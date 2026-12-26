import { describe, expect, it } from 'vitest';
import { chunkEvidenceSections } from '../chunker';
import { rankChunksBm25, rankChunksHybrid, tokenizeSecurityText } from '../bm25';
import { verifyAndGroundCitations } from '../citations';
import { matchAnswerBank, upsertBankEntry } from '../../bank/matcher';
import { extractMarkdownOrTextEvidence, extractJsonEvidence } from '../../extract/text';
import { extractPdfEvidence } from '../../extract/pdf';
import type { AnswerBankEntry, RowCitation } from '../../types';

describe('evidence extractors', () => {
  it('extracts heading-scoped sections from Markdown and JSON', () => {
    const md = '# Encryption\nAll data is encrypted with AES-256 at rest.\n## Network\nTLS 1.3 enforced.';
    const res = extractMarkdownOrTextEvidence('policy.md', md);
    expect(res.sections).toHaveLength(2);
    expect(res.sections[0].heading).toBe('Encryption');
    expect(res.sections[1].text).toContain('TLS 1.3');

    const jsonRes = extractJsonEvidence('controls.json', '{"auth":"SSO via SAML 2.0"}');
    expect(jsonRes.sections[0].locator).toBe('auth');
  });

  it('warns cleanly on scanned/image-only PDFs', async () => {
    const res = await extractPdfEvidence('scan.pdf', new Uint8Array([1, 2, 3]), async () => ({
      numPages: 2,
      getPage: async () => ({ getTextContent: async () => ({ items: [] }) }),
      destroy: async () => {},
    }));
    expect(res.sections).toHaveLength(0);
    expect(res.warning).toContain('scanned or image-only');
  });
});

describe('RAG chunker, security BM25, hybrid RRF, and citation verifier', () => {
  it('preserves security acronyms and chunks giant unspaced strings safely', () => {
    const tokens = tokenizeSecurityText('Do you maintain SOC 2 Type II, ISO 27001, AES-256, and TLS 1.3 with MFA?');
    expect(tokens).toContain('soc2');
    expect(tokens).toContain('iso27001');
    expect(tokens).toContain('aes256');
    expect(tokens).toContain('tls13');
    expect(tokens).toContain('mfa');

    const chunks = chunkEvidenceSections('ev1', 'blob.txt', [
      { locator: 'p. 1', text: 'A'.repeat(1200) },
    ], 100, 10);
    expect(chunks.length).toBeGreaterThanOrEqual(1);
    expect(chunks[0].text.length).toBeLessThan(2500);
  });

  it('ranks relevant security chunks above noise and supports hybrid RRF', () => {
    const chunks = chunkEvidenceSections('ev1', 'policy.md', [
      { locator: 'Encryption', heading: 'Encryption', text: 'Customer data at rest uses AES-256 via AWS KMS. Data in transit uses TLS 1.3.' },
      { locator: 'Cafeteria', heading: 'Office Perks', text: 'Employees receive lunch vouchers and commuter transit passes every month.' },
      { locator: 'DR', heading: 'Disaster Recovery', text: 'Automated daily backups maintain RPO of 1 hour and RTO of 4 hours.' },
    ]);
    const bm25 = rankChunksBm25('Is data encrypted with AES-256 at rest?', chunks, 2);
    expect(bm25[0].chunk.locator).toBe('Encryption');

    const withVec = chunks.map((c) => ({
      ...c,
      embedding: c.locator === 'Encryption' ? [1, 0] : [0, 1],
    }));
    const hybrid = rankChunksHybrid('data protection', withVec, [0.95, 0.05], 2);
    expect(hybrid[0].chunk.locator).toBe('Encryption');
  });

  it('strips hallucinated citations and falls back to grounding when compact model omits brackets', () => {
    const pool: RowCitation[] = [
      { id: '1', sourceType: 'evidence', sourceName: 'SOC2.md', locator: 'p. 2', excerpt: 'AES-256.', score: 5 },
      { id: 'P1', sourceType: 'profile', sourceName: 'Company Profile', locator: 'Encryption', excerpt: 'AES-256.', score: 4 },
    ];
    const stripped = verifyAndGroundCitations('We use AES-256 [1] and magic [99].', pool);
    expect(stripped.cleanedAnswer).toBe('We use AES-256 [1] and magic.');
    expect(stripped.strippedIds).toEqual(['99']);
    expect(stripped.verifiedCitations).toHaveLength(1);

    const grounded = verifyAndGroundCitations('We encrypt everything with AES-256.', pool);
    expect(grounded.usedFallbackGrounding).toBe(true);
    expect(grounded.verifiedCitations).toHaveLength(2);
  });
});

describe('Verified Answer Bank matcher', () => {
  const fresh: AnswerBankEntry = {
    id: 'b1',
    question: 'Do you enforce multi-factor authentication (MFA) for all employee accounts?',
    canonicalStatus: 'Yes',
    answer: 'Yes, MFA is enforced via Okta for all corporate SSO accounts.',
    category: 'Access Control',
    tags: ['mfa', 'sso'],
    evidenceRefs: ['SOC2.md'],
    owner: 'Security Lead',
    lastVerified: new Date().toISOString(),
    reviewCycleDays: 180,
  };
  const expired: AnswerBankEntry = {
    ...fresh,
    id: 'b2',
    question: 'Do you hold a valid ISO 27001 certification?',
    lastVerified: '2024-01-01T00:00:00.000Z',
    reviewCycleDays: 180,
  };

  it('reuses exact non-expired bank matches and flags expired matches', () => {
    const hit = matchAnswerBank('Do you enforce MFA for all employee accounts?', [fresh, expired], 'Access');
    expect(hit[0].entry.id).toBe('b1');
    expect(hit[0].isExactReuse).toBe(true);

    const staleHit = matchAnswerBank('Do you hold a valid ISO 27001 certification?', [fresh, expired]);
    expect(staleHit[0].entry.id).toBe('b2');
    expect(staleHit[0].isExpired).toBe(true);
    expect(staleHit[0].isExactReuse).toBe(false);
  });

  it('deduplicates on upsert by normalized question', () => {
    const next = upsertBankEntry([fresh], {
      question: 'do you enforce multi factor authentication mfa for all employee accounts',
      canonicalStatus: 'Yes',
      answer: 'Updated answer',
      category: 'Access Control',
      tags: ['mfa'],
      evidenceRefs: [],
      owner: 'Security',
      reviewCycleDays: 180,
    });
    expect(next).toHaveLength(1);
    expect(next[0].answer).toBe('Updated answer');
  });
});
