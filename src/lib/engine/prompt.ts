import type {
  AiMessage,
  CompanyProfile,
  QuestionRow,
  ResponseStyle,
  RowCitation,
} from '../types';
import { tokenizeSecurityText } from '../rag/bm25';

export function buildProfileCitation(
  question: string,
  profile: CompanyProfile
): RowCitation | null {
  const fields: Array<{ label: string; value: string }> = [
    { label: 'Company', value: profile.companyName },
    { label: 'Product', value: profile.productName },
    { label: 'Hosting', value: profile.hostingProvider },
    { label: 'Data Regions', value: profile.dataRegions },
    { label: 'Certifications', value: profile.certifications.join(', ') },
    { label: 'Encryption at Rest', value: profile.encryptionAtRest },
    { label: 'Encryption in Transit', value: profile.encryptionInTransit },
    { label: 'Auth & SSO', value: profile.authControls },
    { label: 'Backups / RPO / RTO', value: profile.backupRpoRto },
    { label: 'Penetration Testing', value: [profile.penTestCadence, profile.lastPenTestDate ? `Last: ${profile.lastPenTestDate}` : ''].filter(Boolean).join(' · ') },
    { label: 'Incident Response SLA', value: profile.incidentResponseSla },
    { label: 'Data Retention', value: profile.dataRetentionPolicy },
    { label: 'AI Data Policy', value: profile.aiDataPolicy },
    { label: 'Subprocessors', value: profile.subprocessors },
    { label: 'Security Contact', value: profile.securityContactEmail },
    { label: 'Additional Notes', value: profile.customNotes },
  ].filter((f) => f.value.trim().length > 0);

  if (fields.length === 0) return null;

  const qTokens = new Set(tokenizeSecurityText(question));
  const scoredFields = fields.map((f) => {
    const fTokens = tokenizeSecurityText(`${f.label} ${f.value}`);
    let hits = 0;
    for (const t of fTokens) if (qTokens.has(t)) hits++;
    return { ...f, hits };
  });

  const relevant = scoredFields.filter((f) => f.hits > 0);
  if (relevant.length === 0) return null;

  const excerpt = relevant.map((f) => `${f.label}: ${f.value}`).join(' | ');
  const topScore = relevant.reduce((sum, f) => sum + f.hits, 0);

  return {
    id: 'P1',
    sourceType: 'profile',
    sourceName: `${profile.companyName || 'Company'} Security Profile`,
    locator: relevant.map((f) => f.label).slice(0, 3).join(', '),
    excerpt,
    score: Number((topScore * 1.4).toFixed(2)),
  };
}

function styleInstruction(style: ResponseStyle): string {
  if (style === 'concise') {
    return 'Write 1–2 crisp sentences suitable for a tight spreadsheet cell.';
  }
  if (style === 'audit') {
    return 'Write a formal, audit-ready paragraph citing exact controls, standards, cadence, and scope mentioned in the evidence.';
  }
  return 'Write 2–3 clear, direct sentences suitable for an enterprise vendor security review.';
}

export function buildRowPrompt(
  row: QuestionRow,
  citations: RowCitation[],
  style: ResponseStyle,
  smeHint?: string
): AiMessage[] {
  const allowedLine =
    row.allowedStatuses.length > 0
      ? `Allowed "status" values (pick EXACTLY one, or null if evidence is insufficient): ${JSON.stringify(row.allowedStatuses)}`
      : 'Set "status" to a concise value such as "Yes", "No", "Partial", or "N/A" (or null if evidence is insufficient).';

  const contextBlocks = citations.map(
    (c) => `[${c.id}] (${c.sourceType.toUpperCase()} — ${c.sourceName} · ${c.locator})\n${c.excerpt}`
  );

  const system = [
    'You are a senior security compliance architect completing an enterprise vendor security questionnaire.',
    'STRICT ANTI-HALLUCINATION RULES:',
    '1. Answer ONLY using facts explicitly present in the provided sources below (Profile [P1], Verified Answer Bank [B*], Evidence Vault [*], or SME Hint).',
    '2. NEVER invent certifications (e.g., ISO 27001, FedRAMP, HIPAA, PCI-DSS), dates, encryption specs, SLAs, or policies that are not stated in the sources.',
    '3. If the sources do not directly confirm a claim, state what is missing, add it to "gaps", set "confidence": "low", and "needs_review": true.',
    '4. Inline-cite the supporting source IDs in brackets like [1] or [B1] or [P1] and include them in "cited_ids".',
    `5. ${styleInstruction(style)}`,
    `6. ${allowedLine}`,
    '',
    'Return ONLY a single JSON object matching this exact schema:',
    '{"status": "Yes"|"No"|"Partial"|"N/A"|null, "answer": "...", "confidence": "high"|"medium"|"low", "cited_ids": ["1"], "gaps": [], "needs_review": false, "review_reason": ""}',
  ].join('\n');

  const userParts = [
    `Control ID: ${row.rowKey}`,
    row.section ? `Section: ${row.section}` : '',
    `Question: ${row.question}`,
    row.guidance ? `Buyer Guidance: ${row.guidance}` : '',
    smeHint?.trim() ? `SME Hint (trusted operator override): ${smeHint.trim()}` : '',
    '',
    'Provided Sources:',
    contextBlocks.length > 0 ? contextBlocks.join('\n\n') : '(No matching sources found.)',
  ].filter(Boolean);

  return [
    { role: 'system', content: system },
    { role: 'user', content: userParts.join('\n') },
  ];
}
