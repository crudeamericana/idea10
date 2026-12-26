import { describe, expect, it } from 'vitest';
import { normalizeStatusValue } from '../statusNormalizer';
import { parseAiRowResponse } from '../responseParser';
import { generateRowAnswer } from '../generator';
import { runBatchQueue } from '../runner';
import type { AnswerBankEntry, CompanyProfile, EvidenceChunk, QuestionRow } from '../../types';

const PROFILE: CompanyProfile = {
  companyName: 'Acme Corp',
  productName: 'Acme SaaS',
  website: 'https://acme.test',
  hostingProvider: 'AWS',
  dataRegions: 'US-East',
  certifications: ['SOC 2 Type II'],
  encryptionAtRest: 'AES-256 via AWS KMS',
  encryptionInTransit: 'TLS 1.3',
  authControls: 'SAML 2.0 SSO and enforced MFA',
  backupRpoRto: 'RPO 1 hour, RTO 4 hours',
  penTestCadence: 'Annual',
  lastPenTestDate: '2026-08-01',
  incidentResponseSla: '24 hours',
  dataRetentionPolicy: '30 days post-termination',
  aiDataPolicy: 'Never trains models on customer data',
  subprocessors: 'AWS',
  securityContactEmail: 'sec@acme.test',
  customNotes: '',
  updatedAt: '2026-12-25T00:00:00.000Z',
};

const BANK: AnswerBankEntry[] = [
  {
    id: 'bank_mfa',
    question: 'Do you enforce MFA for all privileged administrators?',
    canonicalStatus: 'Compliant',
    answer: 'Yes, phishing-resistant MFA is enforced for all administrators via SSO.',
    category: 'IAM',
    tags: ['mfa'],
    evidenceRefs: ['SOC2-Summary.md'],
    owner: 'Security',
    lastVerified: new Date().toISOString(),
    reviewCycleDays: 180,
  },
];

const CHUNKS: EvidenceChunk[] = [
  {
    id: 'c1',
    evidenceId: 'ev1',
    filename: 'Security-Policy.md',
    locator: 'Encryption',
    heading: 'Encryption',
    text: 'All production databases and backups are encrypted at rest with AES-256 and in transit using TLS 1.3.',
  },
];

function makeRow(idx: number, question: string, allowedStatuses = ['Yes', 'No', 'Partial', 'N/A']): QuestionRow {
  return {
    id: `r_${idx}`,
    sheetName: 'Controls',
    excelRow: idx + 1,
    rowKey: `CTL-${String(idx).padStart(3, '0')}`,
    section: 'General',
    category: 'Security',
    question,
    guidance: '',
    allowedStatuses,
    existingStatus: '',
    existingAnswer: '',
    existingEvidence: '',
    statusValue: null,
    answerValue: '',
    evidenceRefValue: '',
    confidence: 'none',
    reviewStatus: 'unanswered',
    matchType: 'none',
    gaps: [],
    citations: [],
    updatedAt: '2026-12-25T00:00:00.000Z',
  };
}

describe('statusNormalizer and resilient responseParser', () => {
  it('maps synonyms to exact dropdown options and flags unsupported values', () => {
    expect(normalizeStatusValue('Partially Compliant', ['Yes', 'No', 'Partial', 'N/A'])).toEqual({
      normalized: 'Partial',
      matchedAllowed: true,
    });
    expect(normalizeStatusValue('Not Applicable', ['Yes', 'No', 'Partial', 'N/A']).normalized).toBe('N/A');
    expect(normalizeStatusValue('Compliant', ['Yes', 'No', 'Partial', 'N/A']).normalized).toBe('Yes');
    const bad = normalizeStatusValue('Banana', ['Yes', 'No', 'Partial', 'N/A']);
    expect(bad.normalized).toBeNull();
    expect(bad.matchedAllowed).toBe(false);
    expect(bad.warning).toContain('Banana');
  });

  it('repairs markdown-fenced, trailing-comma, multiline JSON and falls back cleanly on garbage', () => {
    const fenced = 'Here you go:\n```json\n{"status": "Yes", "answer": "Line 1\nLine 2", "confidence": "high", "cited_ids": ["1"], "gaps": [], "needs_review": false,}\n```';
    const ok = parseAiRowResponse(fenced);
    expect(ok.repaired).toBe(true);
    expect(ok.parsed.status).toBe('Yes');
    expect(ok.parsed.answer).toContain('Line 1');

    const garbage = parseAiRowResponse('I think maybe yes, not sure!');
    expect(garbage.repaired).toBe(true);
    expect(garbage.parsed.confidence).toBe('low');
    expect(garbage.parsed.needs_review).toBe(true);
    expect(garbage.parsed.status).toBeNull();
  });
});

describe('anti-hallucination generator', () => {
  it('Tier 1: reuses exact Answer Bank entry with 0 LLM calls and maps synonym status to dropdown', async () => {
    let llmCalls = 0;
    const row = makeRow(1, 'Do you enforce MFA for all privileged administrators?');
    const patch = await generateRowAnswer(
      row,
      { profile: PROFILE, bank: BANK, chunks: CHUNKS, responseStyle: 'standard' },
      { chat: async () => { llmCalls++; return '{}'; } }
    );
    expect(llmCalls).toBe(0);
    expect(patch.bankReused).toBe(true);
    expect(patch.statusValue).toBe('Yes'); // mapped from "Compliant"
    expect(patch.confidence).toBe('high');
    expect(patch.citations[0].sourceType).toBe('bank');
  });

  it('Tier 2: refuses to guess and skips LLM when Vault has zero relevant evidence', async () => {
    let llmCalls = 0;
    const row = makeRow(2, 'Are you authorized under FedRAMP High IL5 and Quantum-Safe FIPS 140-4?');
    const patch = await generateRowAnswer(
      row,
      { profile: PROFILE, bank: BANK, chunks: CHUNKS, responseStyle: 'standard' },
      { chat: async () => { llmCalls++; return '{}'; } }
    );
    expect(llmCalls).toBe(0);
    expect(patch.statusValue).toBeNull();
    expect(patch.confidence).toBe('low');
    expect(patch.reviewStatus).toBe('needs_review');
    expect(patch.reviewReason).toContain('Insufficient evidence');
  });

  it('Tier 3: strips hallucinated citation IDs and enforces dropdown normalization', async () => {
    const row = makeRow(3, 'Is data encrypted at rest using AES-256?');
    const patch = await generateRowAnswer(
      row,
      { profile: PROFILE, bank: BANK, chunks: CHUNKS, responseStyle: 'standard' },
      {
        chat: async () =>
          JSON.stringify({
            status: 'Implemented',
            answer: 'Yes, AES-256 is enabled at rest [1] and verified [99].',
            confidence: 'high',
            cited_ids: ['1', '99'],
            gaps: [],
            needs_review: false,
          }),
      }
    );
    expect(patch.statusValue).toBe('Yes');
    expect(patch.answerValue).not.toContain('[99]');
    expect(patch.gaps.some((g) => g.includes('99'))).toBe(true);
    expect(patch.reviewStatus).toBe('needs_review');
  });
});

describe('500-row batch runner stress & fault-injection chaos tests', () => {
  it('handles 500 rows with 429 retry recovery, fatal 500 isolation, malformed JSON, and incremental checkpoints', async () => {
    const rows: QuestionRow[] = [];
    for (let i = 1; i <= 500; i++) {
      if (i % 10 === 0) {
        rows.push(makeRow(i, 'Do you enforce MFA for all privileged administrators?')); // Bank hit!
      } else if (i % 25 === 0) {
        rows.push(makeRow(i, 'Unanswerable unicorn FedRAMP IL9 quantum certification?')); // Zero-evidence skip!
      } else {
        rows.push(makeRow(i, `Does control #${i} encrypt data at rest with AES-256?`)); // LLM hit!
      }
    }

    const attemptsByRow = new Map<string, number>();
    const results = new Map<string, string>();
    const errors = new Map<string, string>();
    let checkpointCalls = 0;

    const summary = await runBatchQueue({
      rows,
      profile: PROFILE,
      bank: BANK,
      chunks: CHUNKS,
      responseStyle: 'concise',
      concurrency: 4,
      maxRetries: 2,
      baseBackoffMs: 1,
      checkpointEvery: 25,
      aiClient: {
        chat: async (messages) => {
          const idMatch = messages[1].content.match(/Control ID: (CTL-\d+)/);
          const id = idMatch ? idMatch[1] : 'unknown';
          const num = Number(id.replace('CTL-', ''));
          const attempt = (attemptsByRow.get(id) ?? 0) + 1;
          attemptsByRow.set(id, attempt);

          // Inject transient 429 on first attempt for every 17th row (must recover!)
          if (num % 17 === 0 && attempt === 1) {
            throw new Error('HTTP 429 rate limit exceeded');
          }
          // Inject fatal 400 auth/bad-request error for every 41st row (must isolate without killing batch!)
          if (num % 41 === 0) {
            throw new Error('HTTP 400 invalid model parameter');
          }
          // Inject malformed JSON for every 31st row (must recover safely!)
          if (num % 31 === 0) {
            return 'Sorry, I forgot JSON formatting! AES-256 is enabled.';
          }
          return JSON.stringify({
            status: 'Yes',
            answer: `Encrypted with AES-256 per policy [1].`,
            confidence: 'high',
            cited_ids: ['1'],
            gaps: [],
            needs_review: false,
          });
        },
      },
      onRowComplete: (rowId, patch) => {
        results.set(rowId, patch.reviewStatus);
      },
      onRowError: (rowId, msg) => {
        errors.set(rowId, msg);
      },
      onProgress: () => {},
      onCheckpoint: () => {
        checkpointCalls++;
      },
    });

    expect(summary.status).toBe('completed');
    expect(summary.completed).toBe(500);
    expect(results.size + errors.size).toBe(500);
    expect(summary.bankReused).toBe(50);
    expect(errors.size).toBeGreaterThan(0);
    expect(checkpointCalls).toBeGreaterThanOrEqual(20);
    // Verify 429 row #17 actually retried and succeeded!
    expect(results.has('r_17')).toBe(true);
    expect(errors.has('r_17')).toBe(false);
    // Verify malformed JSON row #31 was downgraded safely to needs_review instead of crashing!
    expect(results.get('r_31')).toBe('needs_review');
  });

  it('supports mid-run Pause/Resume and Abort cancellation without duplicate completion', async () => {
    const rows = Array.from({ length: 12 }, (_, i) =>
      makeRow(i + 1, `Control ${i + 1}: Is AES-256 encryption enabled at rest?`)
    );
    const doneIds: string[] = [];
    let paused = false;
    const controller = new AbortController();

    const promise = runBatchQueue({
      rows,
      profile: PROFILE,
      bank: BANK,
      chunks: CHUNKS,
      responseStyle: 'concise',
      concurrency: 1,
      baseBackoffMs: 1,
      aiClient: {
        chat: async () => {
          await new Promise((r) => setTimeout(r, 5));
          return JSON.stringify({
            status: 'Yes',
            answer: 'Yes [1].',
            confidence: 'high',
            cited_ids: ['1'],
            gaps: [],
            needs_review: false,
          });
        },
      },
      isPaused: () => paused,
      signal: controller.signal,
      onRowComplete: (id) => {
        doneIds.push(id);
        if (doneIds.length === 3) {
          paused = true;
          setTimeout(() => {
            paused = false;
          }, 80);
        }
        if (doneIds.length === 7) {
          controller.abort();
        }
      },
      onRowError: () => {},
      onProgress: () => {},
    });

    const summary = await promise;
    expect(summary.status).toBe('cancelled');
    expect(doneIds.length).toBe(7);
    expect(new Set(doneIds).size).toBe(7);
  });
});
