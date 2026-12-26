import type {
  CompanyProfile,
  EvidenceIndex,
  ExportOptions,
  QuestionRow,
  QuestionnaireProject,
} from '../types';
import { APP_BRAND } from '../brand';
import { serializeCsv } from './csv';
import { createWorkbook, loadWorkbook, writeWorkbookBytes } from './exceljsCompat';

export interface ResolvedExportCellValues {
  status: string;
  answer: string;
  evidence: string;
  included: boolean;
}

export function resolveRowExportValues(
  row: QuestionRow,
  options: ExportOptions
): ResolvedExportCellValues {
  const isApproved = row.reviewStatus === 'approved';
  const isFlagged = row.reviewStatus === 'needs_review' || row.reviewStatus === 'error';
  const isDraft = row.reviewStatus === 'draft';
  const hasContent = Boolean(row.answerValue.trim() || (row.statusValue && row.statusValue.trim()));

  if (!hasContent) {
    return { status: row.existingStatus, answer: row.existingAnswer, evidence: row.existingEvidence, included: false };
  }

  if (options.policy === 'approved_only' && !isApproved) {
    return { status: '', answer: '', evidence: '', included: false };
  }

  if (options.policy === 'blank_flagged' && isFlagged) {
    return { status: '', answer: '', evidence: '', included: false };
  }

  let status = (row.statusValue ?? '').trim();
  let answer = row.answerValue.trim();

  if (options.policy === 'prefix_draft' && (isDraft || isFlagged)) {
    const prefix = isFlagged ? '[NEEDS REVIEW] ' : '[DRAFT] ';
    if (answer && !answer.startsWith(prefix.trim())) {
      answer = `${prefix}${answer}`;
    }
  }

  let evidence = row.evidenceRefValue.trim();
  if (options.appendCitations && row.citations.length > 0) {
    const citeSummary = row.citations
      .map((c) => `${c.sourceName}${c.locator ? ` (${c.locator})` : ''}`)
      .filter((v, idx, arr) => arr.indexOf(v) === idx)
      .join('; ');
    if (citeSummary) {
      if (!evidence) {
        evidence = citeSummary;
      } else if (!evidence.includes(citeSummary)) {
        evidence = `${evidence} | ${citeSummary}`;
      }
    }
  }

  return { status, answer, evidence, included: true };
}

/**
 * Exports a format-preserving .xlsx file by loading untouched `originalBytes` and updating
 * ONLY the mapped target cells (`statusCol`, `answerCol`, `evidenceCol`) at exact coordinates.
 * When `project.format` is CSV/TSV, generates a clean styled .xlsx workbook instead.
 */
export async function exportFilledXlsx(
  originalBytes: Uint8Array | null,
  project: QuestionnaireProject,
  options: ExportOptions
): Promise<Uint8Array> {
  if (project.format === 'xlsx' && originalBytes && originalBytes.byteLength > 0) {
    const wb = await loadWorkbook(originalBytes);

    for (const sheet of project.sheets) {
      if (!sheet.included) continue;
      const ws = wb.getWorksheet(sheet.name);
      if (!ws) continue;

      const { statusCol, answerCol, evidenceCol } = sheet.mapping;
      for (const row of sheet.rows) {
        const vals = resolveRowExportValues(row, options);
        if (!vals.included && options.policy !== 'all') {
          if (options.policy === 'approved_only' || options.policy === 'blank_flagged') {
            continue;
          }
        }
        if (!vals.included) continue;

        const xlRow = ws.getRow(row.excelRow);
        if (statusCol !== null && vals.status !== '') {
          xlRow.getCell(statusCol).value = vals.status;
        }
        if (answerCol !== null && vals.answer !== '') {
          const ansCell = xlRow.getCell(answerCol);
          ansCell.value = vals.answer;
          ansCell.alignment = {
            ...(ansCell.alignment ?? {}),
            wrapText: true,
            vertical: ansCell.alignment?.vertical ?? 'top',
          };
        }
        if (evidenceCol !== null && vals.evidence !== '') {
          const evCell = xlRow.getCell(evidenceCol);
          evCell.value = vals.evidence;
          evCell.alignment = {
            ...(evCell.alignment ?? {}),
            wrapText: true,
            vertical: evCell.alignment?.vertical ?? 'top',
          };
        }
        xlRow.commit();
      }
    }

    return writeWorkbookBytes(wb);
  }

  // Fallback for CSV/TSV origins: emit a clean styled workbook.
  const wb = await createWorkbook();
  wb.creator = APP_BRAND.name;
  for (const sheet of project.sheets) {
    if (!sheet.included) continue;
    const safeSheetName = sheet.name.replace(/[*?:\\/[\]]/g, '_').slice(0, 31) || 'Responses';
    const ws = wb.addWorksheet(safeSheetName);
    ws.columns = [
      { header: 'ID', key: 'id', width: 12 },
      { header: 'Category', key: 'category', width: 22 },
      { header: 'Question', key: 'question', width: 52 },
      { header: 'Status', key: 'status', width: 16 },
      { header: 'Answer', key: 'answer', width: 64 },
      { header: 'Evidence / Citations', key: 'evidence', width: 36 },
      { header: 'Review State', key: 'review', width: 16 },
    ];
    const headerRow = ws.getRow(1);
    headerRow.font = { bold: true };
    headerRow.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FFE8E5DE' },
    };
    ws.views = [{ state: 'frozen', ySplit: 1 }];

    for (const row of sheet.rows) {
      const vals = resolveRowExportValues(row, options);
      ws.addRow({
        id: row.rowKey,
        category: row.category,
        question: row.question,
        status: vals.included ? vals.status : '',
        answer: vals.included ? vals.answer : '',
        evidence: vals.included ? vals.evidence : '',
        review: row.reviewStatus,
      });
    }
  }
  return writeWorkbookBytes(wb);
}

/**
 * Exports all included sheets into a formula-injection-shielded RFC 4180 CSV string.
 */
export function exportFilledCsv(
  project: QuestionnaireProject,
  options: ExportOptions
): string {
  const rows: string[][] = [
    [
      'Sheet',
      'Row ID',
      'Section',
      'Question',
      'Status',
      'Answer',
      'Evidence / Citations',
      'Confidence',
      'Review Status',
      'Gaps',
    ],
  ];

  for (const sheet of project.sheets) {
    if (!sheet.included) continue;
    for (const r of sheet.rows) {
      const vals = resolveRowExportValues(r, options);
      if (!vals.included && !options.includeUnansweredGaps && r.reviewStatus === 'unanswered') {
        continue;
      }
      rows.push([
        sheet.name,
        r.rowKey,
        r.section || r.category,
        r.question,
        vals.included ? vals.status : '',
        vals.included ? vals.answer : '',
        vals.included ? vals.evidence : '',
        r.confidence,
        r.reviewStatus,
        r.gaps.join('; '),
      ]);
    }
  }

  return serializeCsv(rows, {
    formulaShield: options.csvFormulaShield,
    includeBom: true,
  });
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function exportAuditReportMarkdown(
  project: QuestionnaireProject,
  profile: CompanyProfile
): string {
  const allRows = project.sheets.filter((s) => s.included).flatMap((s) => s.rows);
  const approved = allRows.filter((r) => r.reviewStatus === 'approved').length;
  const draft = allRows.filter((r) => r.reviewStatus === 'draft').length;
  const flagged = allRows.filter((r) => r.reviewStatus === 'needs_review' || r.reviewStatus === 'error').length;
  const unanswered = allRows.filter((r) => r.reviewStatus === 'unanswered').length;

  const lines: string[] = [
    `# Audit Evidence Pack — ${project.title}`,
    '',
    `- **Responding Organization:** ${profile.companyName || 'Not set'}`,
    `- **Source File:** \`${project.originalFilename}\``,
    `- **Generated By:** ${APP_BRAND.name} v${APP_BRAND.version} (Local-First)`,
    `- **Generated At:** ${new Date().toISOString()}`,
    `- **Summary:** ${allRows.length} total | ${approved} approved | ${draft} draft | ${flagged} needs review | ${unanswered} unanswered`,
    '',
  ];

  for (const sheet of project.sheets) {
    if (!sheet.included) continue;
    lines.push(`## Sheet: ${sheet.name}`);
    lines.push('');
    for (const r of sheet.rows) {
      lines.push(`### ${r.rowKey} — ${r.question}`);
      lines.push(`- **Status:** ${r.statusValue || '—'} | **Review:** ${r.reviewStatus} | **Confidence:** ${r.confidence}`);
      lines.push(`- **Answer:** ${r.answerValue || '_Unanswered_'}`);
      if (r.evidenceRefValue) lines.push(`- **Evidence Reference:** ${r.evidenceRefValue}`);
      if (r.gaps.length > 0) lines.push(`- **Gaps / Warnings:** ${r.gaps.join('; ')}`);
      if (r.citations.length > 0) {
        lines.push('- **Citations:**');
        for (const c of r.citations) {
          lines.push(`  - **[${c.id}] ${c.sourceName}** (${c.locator}): "${c.excerpt.slice(0, 260).replace(/\s+/g, ' ')}"`);
        }
      }
      lines.push('');
    }
  }
  return lines.join('\n');
}

export function exportAuditReportHtml(
  project: QuestionnaireProject,
  profile: CompanyProfile,
  evidenceIndex?: EvidenceIndex
): string {
  const allRows = project.sheets.filter((s) => s.included).flatMap((s) => s.rows);
  const approved = allRows.filter((r) => r.reviewStatus === 'approved').length;
  const draft = allRows.filter((r) => r.reviewStatus === 'draft').length;
  const flagged = allRows.filter((r) => r.reviewStatus === 'needs_review' || r.reviewStatus === 'error').length;
  const unanswered = allRows.filter((r) => r.reviewStatus === 'unanswered').length;

  const badgeClass = (status: QuestionRow['reviewStatus']) => {
    if (status === 'approved') return 'badge-ok';
    if (status === 'draft') return 'badge-warn';
    if (status === 'needs_review' || status === 'error') return 'badge-err';
    return 'badge-muted';
  };

  const sectionsHtml = project.sheets
    .filter((s) => s.included)
    .map((sheet) => {
      const rowsHtml = sheet.rows
        .map((r) => {
          const cites = r.citations
            .map(
              (c) => `
              <div class="cite">
                <div class="cite-head"><strong>[${escapeHtml(c.id)}] ${escapeHtml(c.sourceName)}</strong> <span>${escapeHtml(c.locator)}</span></div>
                <p>${escapeHtml(c.excerpt)}</p>
              </div>`
            )
            .join('');

          const gaps = r.gaps.length
            ? `<div class="gaps"><strong>Gaps / Warnings:</strong> ${escapeHtml(r.gaps.join('; '))}</div>`
            : '';

          return `
            <article class="qa-card">
              <div class="qa-meta">
                <span class="mono">${escapeHtml(r.rowKey)}</span>
                <span class="muted">${escapeHtml(sheet.name)} · Row ${r.excelRow}</span>
                <span class="badge ${badgeClass(r.reviewStatus)}">${escapeHtml(r.reviewStatus.replace('_', ' '))}</span>
                ${r.statusValue ? `<span class="status-chip">${escapeHtml(r.statusValue)}</span>` : ''}
              </div>
              <h3>${escapeHtml(r.question)}</h3>
              <p class="answer">${r.answerValue ? escapeHtml(r.answerValue) : '<em>Unanswered</em>'}</p>
              ${r.evidenceRefValue ? `<p class="ref"><strong>Evidence Ref:</strong> ${escapeHtml(r.evidenceRefValue)}</p>` : ''}
              ${gaps}
              ${cites ? `<div class="cites">${cites}</div>` : ''}
            </article>`;
        })
        .join('');

      return `<section class="sheet-section"><h2>${escapeHtml(sheet.name)}</h2>${rowsHtml}</section>`;
    })
    .join('');

  const evidenceListHtml = evidenceIndex?.items.length
    ? `<section class="sheet-section"><h2>Indexed Evidence Sources (${evidenceIndex.items.length})</h2><ul>${evidenceIndex.items
        .map(
          (item) =>
            `<li><strong>${escapeHtml(item.filename)}</strong> — ${item.chunkCount} chunks (${escapeHtml(item.format.toUpperCase())})</li>`
        )
        .join('')}</ul></section>`
    : '';

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>Audit Evidence Pack — ${escapeHtml(project.title)}</title>
  <style>
    :root { color-scheme: light; }
    body { font-family: ui-sans-serif, system-ui, -apple-system, sans-serif; color: #17191d; background: #faf9f6; margin: 0; padding: 32px; line-height: 1.5; }
    .wrap { max-width: 960px; margin: 0 auto; }
    header { border-bottom: 2px solid #17191d; padding-bottom: 16px; margin-bottom: 24px; }
    h1 { margin: 0 0 6px; font-size: 24px; letter-spacing: -0.02em; }
    .subtitle { color: #525866; font-size: 13px; margin: 0; }
    .kpis { display: grid; grid-template-columns: repeat(5, 1fr); gap: 10px; margin: 20px 0 28px; }
    .kpi { background: #fff; border: 1px solid #d8d3c8; border-radius: 6px; padding: 12px; }
    .kpi-label { font-size: 11px; text-transform: uppercase; letter-spacing: 0.05em; color: #6c727f; }
    .kpi-val { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 22px; font-weight: 600; margin-top: 2px; }
    .sheet-section { margin-bottom: 32px; }
    h2 { font-size: 16px; border-bottom: 1px solid #d8d3c8; padding-bottom: 6px; margin: 0 0 14px; }
    .qa-card { background: #fff; border: 1px solid #d8d3c8; border-radius: 6px; padding: 14px 16px; margin-bottom: 12px; break-inside: avoid; }
    .qa-meta { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; font-size: 12px; margin-bottom: 6px; }
    .mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-weight: 600; }
    .muted { color: #6c727f; }
    .badge { padding: 2px 8px; border-radius: 4px; font-size: 11px; font-weight: 600; text-transform: uppercase; }
    .badge-ok { background: #dcfce7; color: #166534; }
    .badge-warn { background: #fef3c7; color: #92400e; }
    .badge-err { background: #fee2e2; color: #991b1b; }
    .badge-muted { background: #e5e7eb; color: #374151; }
    .status-chip { background: #eff6ff; color: #1d4ed8; padding: 2px 8px; border-radius: 4px; font-weight: 600; font-size: 11px; }
    h3 { margin: 0 0 8px; font-size: 15px; }
    .answer { margin: 0 0 8px; white-space: pre-wrap; font-size: 14px; }
    .ref { margin: 0 0 8px; font-size: 12px; color: #424854; }
    .gaps { background: #fef2f2; border: 1px solid #fecaca; color: #991b1b; padding: 8px 10px; border-radius: 4px; font-size: 12px; margin-bottom: 8px; }
    .cites { border-top: 1px dashed #d8d3c8; padding-top: 8px; margin-top: 8px; }
    .cite { background: #f5f4f0; padding: 8px 10px; border-radius: 4px; margin-bottom: 6px; font-size: 12px; }
    .cite-head { display: flex; justify-content: space-between; margin-bottom: 3px; }
    .cite p { margin: 0; color: #424854; }
    @media print { body { background: #fff; padding: 12px; } .qa-card { border-color: #cbd5e1; } }
  </style>
</head>
<body>
  <div class="wrap">
    <header>
      <h1>Audit Evidence Pack — ${escapeHtml(project.title)}</h1>
      <p class="subtitle">
        Organization: <strong>${escapeHtml(profile.companyName || 'Unconfigured')}</strong> ·
        Source: <code>${escapeHtml(project.originalFilename)}</code> ·
        Generated locally by ${escapeHtml(APP_BRAND.name)} v${escapeHtml(APP_BRAND.version)} on ${escapeHtml(new Date().toISOString().slice(0, 10))}
      </p>
    </header>
    <div class="kpis">
      <div class="kpi"><div class="kpi-label">Total Controls</div><div class="kpi-val">${allRows.length}</div></div>
      <div class="kpi"><div class="kpi-label">Approved</div><div class="kpi-val" style="color:#15803d">${approved}</div></div>
      <div class="kpi"><div class="kpi-label">Draft</div><div class="kpi-val" style="color:#b45309">${draft}</div></div>
      <div class="kpi"><div class="kpi-label">Needs Review</div><div class="kpi-val" style="color:#b91c1c">${flagged}</div></div>
      <div class="kpi"><div class="kpi-label">Unanswered</div><div class="kpi-val">${unanswered}</div></div>
    </div>
    ${sectionsHtml}
    ${evidenceListHtml}
  </div>
</body>
</html>`;
}
