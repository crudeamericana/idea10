import { describe, expect, it } from 'vitest';
import {
  createWorkbook,
  extractCellText,
  loadWorkbook,
  writeWorkbookBytes,
  colIndexToLetter,
  letterToColIndex,
  parseRangeRef,
} from '../exceljsCompat';
import { neutralizeCsvFormula, parseDelimitedText, serializeCsv } from '../csv';
import { parseQuestionnaireFile, reparseSheetWithMapping } from '../parser';
import {
  exportAuditReportHtml,
  exportAuditReportMarkdown,
  exportFilledCsv,
  exportFilledXlsx,
} from '../exporter';
import type { CompanyProfile, ExportOptions } from '../../types';

const SAMPLE_PROFILE: CompanyProfile = {
  companyName: 'Acme Cloud Corp',
  productName: 'Acme Ledger',
  website: 'https://acme.example.com',
  hostingProvider: 'AWS (us-east-1)',
  dataRegions: 'US, EU',
  certifications: ['SOC 2 Type II'],
  encryptionAtRest: 'AES-256',
  encryptionInTransit: 'TLS 1.3',
  authControls: 'SAML 2.0 SSO, MFA enforced',
  backupRpoRto: 'RPO 1h / RTO 4h',
  penTestCadence: 'Annual',
  lastPenTestDate: '2026-09-12',
  incidentResponseSla: '24 hours notification',
  dataRetentionPolicy: 'Deleted within 30 days of contract termination',
  aiDataPolicy: 'Customer data is never used to train foundation models',
  subprocessors: 'AWS, Cloudflare',
  securityContactEmail: 'security@acme.example.com',
  customNotes: '',
  updatedAt: '2026-12-25T00:00:00.000Z',
};

const DEFAULT_EXPORT: ExportOptions = {
  policy: 'all',
  appendCitations: true,
  csvFormulaShield: true,
  includeUnansweredGaps: true,
};

async function buildComplexFixtureXlsx(): Promise<Uint8Array> {
  const wb = await createWorkbook();

  // Sheet 1: Instructions / Cover (should be auto-excluded)
  const cover = wb.addWorksheet('Instructions');
  cover.addRow(['Northstar Financial — Vendor Security Assessment']);
  cover.addRow(['Please fill Status and Vendor Answer columns on each control sheet.']);
  cover.addRow(['Do not modify formulas or dropdowns.']);

  // Sheet 2: Dropdowns / Lists (should be auto-excluded, provides cross-sheet validation)
  const lists = wb.addWorksheet('Lists');
  lists.getCell('A1').value = 'AllowedStatus';
  lists.getCell('A2').value = 'Yes';
  lists.getCell('A3').value = 'No';
  lists.getCell('A4').value = 'Partial';
  lists.getCell('A5').value = 'N/A';

  // Sheet 3: Controls with header on row 7, merged section banner, formulas, cross-sheet & inline dropdowns, pre-filled row
  const ws = wb.addWorksheet('Security Controls');
  ws.getCell('A1').value = 'Vendor Security Questionnaire v4.2';
  ws.getCell('A2').value = 'Confidential — Complete all rows';
  ws.getCell('A3').value = 'Answered Count:';
  ws.getCell('B3').value = { formula: 'COUNTA(D8:D15)', result: 1 };

  ws.getRow(7).values = [
    'Control ID',
    'Category',
    'Question',
    'Status',
    'Vendor Answer',
    'Evidence Reference',
  ];
  ws.getRow(7).font = { bold: true };
  ws.getColumn(3).width = 55;

  // Row 8: Merged section banner across A8:F8
  ws.mergeCells('A8:F8');
  ws.getCell('A8').value = 'Section 1: Identity & Access Management';

  // Row 9: Pre-filled human answer + richText question
  ws.getCell('A9').value = 'AC-01';
  ws.getCell('B9').value = 'Access';
  ws.getCell('C9').value = {
    richText: [{ text: 'Do you enforce ' }, { text: 'MFA', font: { bold: true } }, { text: ' for all privileged access?' }],
  };
  ws.getCell('D9').value = 'Yes';
  ws.getCell('E9').value = 'Yes, phishing-resistant MFA is enforced via Okta.';
  ws.getCell('F9').value = 'Okta Policy v3';

  // Row 10: Unanswered question with cross-sheet validation
  ws.getCell('A10').value = 'AC-02';
  ws.getCell('B10').value = 'Access';
  ws.getCell('C10').value = 'Do you support SAML 2.0 SSO for enterprise customers?';

  // Row 11: Merged banner #2
  ws.mergeCells('A11:F11');
  ws.getCell('A11').value = 'Section 2: Data Protection';

  // Row 12: Unanswered with hyperlink-like guidance in evidence
  ws.getCell('A12').value = 'DP-01';
  ws.getCell('B12').value = 'Encryption';
  ws.getCell('C12').value = 'Is customer data encrypted at rest using AES-256?';

  // Apply cross-sheet list validation to D9:D12
  for (let r = 9; r <= 12; r++) {
    ws.getCell(`D${r}`).dataValidation = {
      type: 'list',
      allowBlank: true,
      formulae: ["'Lists'!$A$2:$A$5"],
    };
  }

  // Sheet 4: Inline DataValidation dropdown sheet
  const ws2 = wb.addWorksheet('Privacy & AI');
  ws2.addRow(['Ref', 'Question', 'Compliance Status', 'Comments']);
  ws2.addRow(['PR-01', 'Do you train AI models on customer data?', '', '']);
  ws2.getCell('C2').dataValidation = {
    type: 'list',
    allowBlank: true,
    formulae: ['"Compliant,Partially Compliant,Non-Compliant,N/A"'],
  };

  return writeWorkbookBytes(wb);
}

describe('exceljsCompat helpers', () => {
  it('handles every Excel cell value variant without leaking [object Object]', () => {
    expect(extractCellText(null)).toBe('');
    expect(extractCellText(undefined)).toBe('');
    expect(extractCellText('  hello  ')).toBe('hello');
    expect(extractCellText(42)).toBe('42');
    expect(extractCellText(true)).toBe('Yes');
    expect(extractCellText(false)).toBe('No');
    expect(extractCellText(new Date('2026-05-01T12:00:00Z'))).toBe('2026-05-01');
    expect(extractCellText({ richText: [{ text: 'SOC ' }, { text: '2' }] })).toBe('SOC 2');
    expect(extractCellText({ formula: 'SUM(A1:A2)', result: 12 })).toBe('12');
    expect(extractCellText({ formula: 'TODAY()' })).toBe('');
    expect(extractCellText({ text: 'Trust Center', hyperlink: 'https://trust.example.com' })).toBe('Trust Center');
    expect(extractCellText({ error: '#N/A' })).toBe('#N/A');
  });

  it('converts column letters and parses ranges accurately', () => {
    expect(colIndexToLetter(1)).toBe('A');
    expect(colIndexToLetter(27)).toBe('AA');
    expect(letterToColIndex('AA')).toBe(27);
    expect(parseRangeRef('$D$9:$F$12')).toEqual({ startRow: 9, startCol: 4, endRow: 12, endCol: 6 });
  });
});

describe('CSV parser and formula-injection shield', () => {
  it('parses UTF-8 BOM, multiline quoted fields, escaped quotes, and detects TSV/semicolon', () => {
    const csv = '\uFEFFID,Question,Answer\r\n"Q1","Does your app\nsupport ""SSO""?","Yes, SAML 2.0"\r\n';
    const parsed = parseDelimitedText(csv);
    expect(parsed.delimiter).toBe(',');
    expect(parsed.rows).toEqual([
      ['ID', 'Question', 'Answer'],
      ['Q1', 'Does your app\nsupport "SSO"?', 'Yes, SAML 2.0'],
    ]);

    const tsv = 'ID\tQuestion\tAnswer\nQ1\tEncrypted?\tYes\n';
    expect(parseDelimitedText(tsv).delimiter).toBe('\t');

    const semi = 'ID;Question;Answer\nQ1;Encrypted?;Yes\n';
    expect(parseDelimitedText(semi).delimiter).toBe(';');
  });

  it('neutralizes formula injection prefixes on CSV export', () => {
    expect(neutralizeCsvFormula('=cmd|\' /C calc\'!A0')).toBe("'=cmd|' /C calc'!A0");
    expect(neutralizeCsvFormula('+1+1')).toBe("'+1+1");
    expect(neutralizeCsvFormula('-2+3')).toBe("'-2+3");
    expect(neutralizeCsvFormula('@SUM(A1)')).toBe("'@SUM(A1)");
    expect(neutralizeCsvFormula('Safe answer')).toBe('Safe answer');

    const out = serializeCsv([['Q', 'A'], ['Q1', '=HYPERLINK("http://evil")']], {
      formulaShield: true,
      includeBom: false,
    });
    expect(out).toContain("\"'=HYPERLINK(\"\"http://evil\"\")\"");
  });
});

describe('questionnaire detector, parser, and format-preserving exporter', () => {
  it('detects cover/list sheets, offset Row-7 headers, merged banners, cross-sheet & inline dropdowns, and pre-filled answers', async () => {
    const bytes = await buildComplexFixtureXlsx();
    const project = await parseQuestionnaireFile(
      'Northstar-SIG-Lite.xlsx',
      bytes,
      'questionnaires/q1/source.xlsx'
    );

    const cover = project.sheets.find((s) => s.name === 'Instructions')!;
    const lists = project.sheets.find((s) => s.name === 'Lists')!;
    const controls = project.sheets.find((s) => s.name === 'Security Controls')!;
    const privacy = project.sheets.find((s) => s.name === 'Privacy & AI')!;

    expect(cover.included).toBe(false);
    expect(lists.included).toBe(false);
    expect(controls.included).toBe(true);
    expect(privacy.included).toBe(true);

    expect(controls.mapping.headerRow).toBe(7);
    expect(controls.mapping.idCol).toBe(1);
    expect(controls.mapping.questionCol).toBe(3);
    expect(controls.mapping.statusCol).toBe(4);
    expect(controls.mapping.answerCol).toBe(5);
    expect(controls.mapping.evidenceCol).toBe(6);
    expect(controls.mapping.allowedStatuses).toEqual(['Yes', 'No', 'Partial', 'N/A']);

    expect(controls.rows).toHaveLength(3);
    expect(controls.rows[0].excelRow).toBe(9);
    expect(controls.rows[0].section).toBe('Section 1: Identity & Access Management');
    expect(controls.rows[0].question).toBe('Do you enforce MFA for all privileged access?');
    expect(controls.rows[0].existingAnswer).toContain('Okta');
    expect(controls.rows[0].reviewStatus).toBe('draft');

    expect(controls.rows[2].excelRow).toBe(12);
    expect(controls.rows[2].section).toBe('Section 2: Data Protection');
    expect(controls.rows[2].reviewStatus).toBe('unanswered');

    expect(privacy.mapping.allowedStatuses).toEqual([
      'Compliant',
      'Partially Compliant',
      'Non-Compliant',
      'N/A',
    ]);
  });

  it('preserves formulas, styles, widths, merged banners, cover sheets, and dropdowns during round-trip export', async () => {
    const original = await buildComplexFixtureXlsx();
    const project = await parseQuestionnaireFile(
      'Northstar-SIG-Lite.xlsx',
      original,
      'questionnaires/q1/source.xlsx'
    );

    const controls = project.sheets.find((s) => s.name === 'Security Controls')!;
    // Mark AC-02 approved and DP-01 needs_review
    controls.rows[1].statusValue = 'Yes';
    controls.rows[1].answerValue = 'SAML 2.0 SSO is supported on all Enterprise plans.';
    controls.rows[1].reviewStatus = 'approved';
    controls.rows[1].citations = [
      {
        id: '1',
        sourceType: 'evidence',
        sourceName: 'SOC2-Summary.md',
        locator: 'Access Control',
        excerpt: 'SAML 2.0 SSO supported.',
        score: 4.2,
      },
    ];

    controls.rows[2].statusValue = 'Partial';
    controls.rows[2].answerValue = 'AES-256 at rest verified; HSM rotation pending.';
    controls.rows[2].reviewStatus = 'needs_review';

    // Test prefix_draft policy
    const exportedDraft = await exportFilledXlsx(original, project, {
      ...DEFAULT_EXPORT,
      policy: 'prefix_draft',
    });
    const wbDraft = await loadWorkbook(exportedDraft);
    expect(wbDraft.getWorksheet('Instructions')?.getCell('A1').value).toBe(
      'Northstar Financial — Vendor Security Assessment'
    );
    const wsDraft = wbDraft.getWorksheet('Security Controls')!;
    expect((wsDraft.getCell('B3').value as { formula?: string }).formula).toBe('COUNTA(D8:D15)');
    expect(wsDraft.getColumn(3).width).toBe(55);
    expect(wsDraft.getCell('D10').value).toBe('Yes');
    expect(wsDraft.getCell('E10').value).toBe('SAML 2.0 SSO is supported on all Enterprise plans.');
    expect(wsDraft.getCell('E10').alignment?.wrapText).toBe(true);
    expect(wsDraft.getCell('F10').value).toContain('SOC2-Summary.md');
    expect(wsDraft.getCell('F10').alignment?.wrapText).toBe(true);
    expect(wsDraft.getCell('E12').value).toBe('[NEEDS REVIEW] AES-256 at rest verified; HSM rotation pending.');
    expect(wsDraft.getCell('D10').dataValidation?.formulae?.[0]).toBe("'Lists'!$A$2:$A$5");

    // Test approved_only policy leaves needs_review untouched
    const exportedApproved = await exportFilledXlsx(original, project, {
      ...DEFAULT_EXPORT,
      policy: 'approved_only',
    });
    const wbApproved = await loadWorkbook(exportedApproved);
    const wsApproved = wbApproved.getWorksheet('Security Controls')!;
    expect(wsApproved.getCell('D10').value).toBe('Yes');
    expect(wsApproved.getCell('E12').value).toBeNull();
  });

  it('supports live re-parsing with custom column mapping while keeping existing answers', async () => {
    const bytes = await buildComplexFixtureXlsx();
    const project = await parseQuestionnaireFile(
      'Northstar-SIG-Lite.xlsx',
      bytes,
      'questionnaires/q1/source.xlsx'
    );
    const controls = project.sheets.find((s) => s.name === 'Security Controls')!;
    controls.rows[1].answerValue = 'Saved answer before remap';
    controls.rows[1].reviewStatus = 'approved';

    const reparsed = await reparseSheetWithMapping(
      bytes,
      'xlsx',
      'Security Controls',
      { ...controls.mapping, evidenceCol: 6 },
      controls
    );
    expect(reparsed.rows[1].answerValue).toBe('Saved answer before remap');
    expect(reparsed.rows[1].reviewStatus).toBe('approved');
  });

  it('exports formula-safe CSV and XSS-safe HTML/Markdown audit reports', async () => {
    const csvBytes = new TextEncoder().encode(
      'ID,Question,Status,Answer\nQ1,"Test <script>alert(1)</script>?",,\n'
    );
    const project = await parseQuestionnaireFile('test.csv', csvBytes, 'questionnaires/q1/source.csv');
    project.sheets[0].rows[0].statusValue = 'Yes';
    project.sheets[0].rows[0].answerValue = '=1+1 safe? <img src=x onerror=alert(1)>';
    project.sheets[0].rows[0].reviewStatus = 'approved';

    const csvOut = exportFilledCsv(project, DEFAULT_EXPORT);
    expect(csvOut.startsWith('\uFEFF')).toBe(true);
    expect(csvOut).toContain("'=1+1 safe?");

    const html = exportAuditReportHtml(project, SAMPLE_PROFILE);
    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).not.toContain('<img src=x onerror=alert(1)>');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');

    const md = exportAuditReportMarkdown(project, SAMPLE_PROFILE);
    expect(md).toContain('Acme Cloud Corp');
    expect(md).toContain('Q1');
  });

  it('handles 500-row XLSX parse and round-trip export swiftly', async () => {
    const wb = await createWorkbook();
    const ws = wb.addWorksheet('Controls');
    ws.addRow(['ID', 'Category', 'Question', 'Status', 'Answer', 'Evidence']);
    for (let i = 1; i <= 500; i++) {
      ws.addRow([`CTL-${String(i).padStart(3, '0')}`, 'Security', `Does your organization implement control #${i} for encryption and access review?`, '', '', '']);
    }
    const bytes = await writeWorkbookBytes(wb);

    const t0 = performance.now();
    const project = await parseQuestionnaireFile('500-row.xlsx', bytes, 'q/source.xlsx');
    expect(project.sheets[0].rows).toHaveLength(500);
    for (const r of project.sheets[0].rows) {
      r.statusValue = 'Yes';
      r.answerValue = `Implemented per policy section ${r.excelRow}.`;
      r.reviewStatus = 'approved';
    }
    const out = await exportFilledXlsx(bytes, project, DEFAULT_EXPORT);
    const dt = performance.now() - t0;
    expect(out.byteLength).toBeGreaterThan(bytes.byteLength * 0.5);
    expect(dt).toBeLessThan(15_000);
  });
});
