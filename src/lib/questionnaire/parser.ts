import type {
  ColumnMapping,
  ParsedSheet,
  QuestionRow,
  QuestionnaireFormat,
  QuestionnaireProject,
  SheetPreviewRow,
} from '../types';
import { parseDelimitedText } from './csv';
import {
  classifySheetName,
  detectMappingFromMatrix,
  detectMergedSectionBanners,
  extractSheetDropdownOptions,
} from './detector';
import { extractCellText, loadWorkbook, type ExcelWorkbook, type ExcelWorksheet } from './exceljsCompat';

function makeId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function sheetToMatrix(ws: ExcelWorksheet, maxRows = 5000): {
  matrix: string[][];
  rowNumbers: number[];
  totalCols: number;
} {
  const actualRows = Math.min(ws.rowCount || 0, maxRows);
  const totalCols = Math.max(ws.columnCount || 0, 1);
  const matrix: string[][] = [];
  const rowNumbers: number[] = [];

  for (let r = 1; r <= actualRows; r++) {
    const row = ws.getRow(r);
    const cells: string[] = [];
    for (let c = 1; c <= totalCols; c++) {
      cells.push(extractCellText(row.getCell(c).value));
    }
    matrix.push(cells);
    rowNumbers.push(r);
  }
  return { matrix, rowNumbers, totalCols };
}

function buildRowsFromMatrix(
  sheetName: string,
  matrix: string[][],
  mapping: ColumnMapping,
  mergedBanners: Map<number, string>,
  nowIso: string
): QuestionRow[] {
  if (mapping.questionCol === null) return [];

  const qIdx = mapping.questionCol - 1;
  const idIdx = mapping.idCol !== null ? mapping.idCol - 1 : -1;
  const catIdx = mapping.categoryCol !== null ? mapping.categoryCol - 1 : -1;
  const guidIdx = mapping.guidanceCol !== null ? mapping.guidanceCol - 1 : -1;
  const statusIdx = mapping.statusCol !== null ? mapping.statusCol - 1 : -1;
  const ansIdx = mapping.answerCol !== null ? mapping.answerCol - 1 : -1;
  const evIdx = mapping.evidenceCol !== null ? mapping.evidenceCol - 1 : -1;

  const rows: QuestionRow[] = [];
  let currentSection = '';
  let autoCounter = 1;

  for (let r = mapping.headerRow; r < matrix.length; r++) {
    const excelRow = r + 1;
    const cells = matrix[r] ?? [];

    // Check explicit merged section banner first.
    const mergedBanner = mergedBanners.get(excelRow);
    if (mergedBanner) {
      currentSection = mergedBanner;
      continue;
    }

    const nonEmptyIndices: number[] = [];
    for (let c = 0; c < cells.length; c++) {
      if (cells[c] && cells[c].trim().length > 0) nonEmptyIndices.push(c);
    }
    if (nonEmptyIndices.length === 0) continue;

    // Heuristic unmerged section header: single short populated cell where status/answer/evidence are empty.
    const statusText = statusIdx >= 0 ? (cells[statusIdx] ?? '').trim() : '';
    const answerText = ansIdx >= 0 ? (cells[ansIdx] ?? '').trim() : '';
    const evidenceText = evIdx >= 0 ? (cells[evIdx] ?? '').trim() : '';
    const rawQuestion = (cells[qIdx] ?? '').trim();

    if (
      nonEmptyIndices.length === 1 &&
      !statusText &&
      !answerText &&
      !evidenceText &&
      cells[nonEmptyIndices[0]].length <= 90 &&
      !cells[nonEmptyIndices[0]].endsWith('?')
    ) {
      currentSection = cells[nonEmptyIndices[0]].trim();
      continue;
    }

    if (!rawQuestion || rawQuestion.length < 3) continue;

    // Skip repeated header rows inside long questionnaires.
    const normQ = rawQuestion.toLowerCase();
    if (
      (normQ === 'question' || normQ === 'requirement' || normQ === 'control description') &&
      statusText.toLowerCase() === 'status'
    ) {
      continue;
    }

    const rawId = idIdx >= 0 ? (cells[idIdx] ?? '').trim() : '';
    const rowKey = rawId || `R-${String(autoCounter).padStart(2, '0')}`;
    autoCounter++;

    const category = catIdx >= 0 ? (cells[catIdx] ?? '').trim() : '';
    const guidance = guidIdx >= 0 ? (cells[guidIdx] ?? '').trim() : '';
    const hasPreFilled = answerText.length > 0 || statusText.length > 0;

    rows.push({
      id: `${sheetName.replace(/[^A-Za-z0-9]/g, '_')}__r${excelRow}`,
      sheetName,
      excelRow,
      rowKey,
      section: currentSection || category,
      category: category || currentSection,
      question: rawQuestion,
      guidance,
      allowedStatuses: [...mapping.allowedStatuses],
      existingStatus: statusText,
      existingAnswer: answerText,
      existingEvidence: evidenceText,
      statusValue: statusText || null,
      answerValue: answerText,
      evidenceRefValue: evidenceText,
      confidence: hasPreFilled ? 'medium' : 'none',
      reviewStatus: hasPreFilled ? 'draft' : 'unanswered',
      matchType: hasPreFilled ? 'human' : 'none',
      reviewReason: hasPreFilled
        ? 'Pre-filled value detected in uploaded file; review before exporting.'
        : undefined,
      gaps: [],
      citations: [],
      updatedAt: nowIso,
    });
  }

  return rows;
}

function buildPreviewRows(matrix: string[][], maxPreview = 18): SheetPreviewRow[] {
  const out: SheetPreviewRow[] = [];
  for (let r = 0; r < Math.min(matrix.length, maxPreview); r++) {
    out.push({
      excelRow: r + 1,
      cells: matrix[r].slice(0, 14),
    });
  }
  return out;
}

function parseWorksheet(
  ws: ExcelWorksheet,
  wb: ExcelWorkbook,
  nowIso: string,
  overrideMapping?: Partial<ColumnMapping>
): ParsedSheet {
  const { matrix, totalCols } = sheetToMatrix(ws);
  const effectiveCols = Math.max(totalCols, ...matrix.slice(0, 25).map((r) => r.length), 0);

  const detected = detectMappingFromMatrix(matrix);
  const baseMapping: ColumnMapping = {
    ...detected.mapping,
    ...overrideMapping,
    autoDetected: overrideMapping ? false : detected.mapping.autoDetected,
  };

  // Resolve allowed dropdown values from Excel DataValidations unless caller explicitly overrode them.
  if (!overrideMapping?.allowedStatuses) {
    baseMapping.allowedStatuses = extractSheetDropdownOptions(
      ws,
      wb,
      baseMapping.headerRow,
      baseMapping.statusCol
    );
  }

  const headerIdx = Math.max(0, baseMapping.headerRow - 1);
  const headers = (matrix[headerIdx] ?? []).slice(0, Math.max(effectiveCols, 1));
  const mergedBanners = detectMergedSectionBanners(ws, baseMapping.headerRow, effectiveCols);
  const rows = buildRowsFromMatrix(ws.name, matrix, baseMapping, mergedBanners, nowIso);

  const classInfo = classifySheetName(
    ws.name,
    matrix.length,
    effectiveCols,
    baseMapping.questionCol !== null && rows.length > 0
  );

  // If the workbook has only one sheet, never silently exclude it if it has questions.
  const included =
    overrideMapping !== undefined
      ? rows.length > 0
      : wb.worksheets.length === 1 && rows.length > 0
        ? true
        : classInfo.included;

  return {
    name: ws.name,
    included,
    classification: classInfo.classification,
    classificationReason: classInfo.reason,
    totalRows: matrix.length,
    totalCols: effectiveCols,
    headers,
    mapping: baseMapping,
    previewRows: buildPreviewRows(matrix),
    rows,
  };
}

export function detectQuestionnaireFormat(filename: string): QuestionnaireFormat {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.tsv')) return 'tsv';
  if (lower.endsWith('.csv')) return 'csv';
  return 'xlsx';
}

export function detectAllowedStatusesFromRows(
  matrix: string[][],
  headerRow: number,
  statusCol: number | null
): string[] {
  if (statusCol === null) return [];
  const counts = new Map<string, number>();
  for (let r = headerRow; r < matrix.length; r++) {
    const val = (matrix[r]?.[statusCol - 1] ?? '').trim();
    if (val && val.length <= 32) {
      counts.set(val, (counts.get(val) ?? 0) + 1);
    }
  }
  const unique = Array.from(counts.keys());
  // Only infer enum dropdown if values look compact and repeated like Yes/No/Partial/N/A.
  if (unique.length >= 2 && unique.length <= 8) {
    const commonVocab = /^(yes|no|partial|partially|n\/a|na|not applicable|in progress|planned|compliant|non-compliant|true|false|supported|not supported|roadmap)$/i;
    if (unique.every((v) => commonVocab.test(v))) {
      return unique;
    }
  }
  return [];
}

function parseCsvSheet(
  rawText: string,
  format: 'csv' | 'tsv',
  sheetName: string,
  nowIso: string,
  overrideMapping?: Partial<ColumnMapping>
): ParsedSheet {
  const { rows: matrix } = parseDelimitedText(rawText, format === 'tsv' ? '\t' : undefined);
  const totalCols = Math.max(0, ...matrix.map((r) => r.length));
  const detected = detectMappingFromMatrix(matrix);
  const mapping: ColumnMapping = {
    ...detected.mapping,
    ...overrideMapping,
    autoDetected: overrideMapping ? false : detected.mapping.autoDetected,
  };

  if (!overrideMapping?.allowedStatuses) {
    mapping.allowedStatuses = detectAllowedStatusesFromRows(
      matrix,
      mapping.headerRow,
      mapping.statusCol
    );
  }

  const headers = (matrix[Math.max(0, mapping.headerRow - 1)] ?? []).slice(0, Math.max(totalCols, 1));
  const rows = buildRowsFromMatrix(sheetName, matrix, mapping, new Map(), nowIso);

  return {
    name: sheetName,
    included: true,
    classification: rows.length > 0 ? 'questionnaire' : 'empty',
    totalRows: matrix.length,
    totalCols,
    headers,
    mapping,
    previewRows: buildPreviewRows(matrix),
    rows,
  };
}

export async function parseQuestionnaireFile(
  filename: string,
  bytes: Uint8Array,
  sourceRelPath: string,
  idOverride?: string
): Promise<QuestionnaireProject> {
  const format = detectQuestionnaireFormat(filename);
  const nowIso = new Date().toISOString();
  const id = idOverride ?? makeId('q');
  const title = filename.replace(/\.(xlsx|csv|tsv)$/i, '').replace(/[_-]+/g, ' ').trim() || filename;

  let sheets: ParsedSheet[];
  if (format === 'xlsx') {
    const wb = await loadWorkbook(bytes);
    if (wb.worksheets.length === 0) {
      throw new Error(`Workbook "${filename}" contains no worksheets.`);
    }
    sheets = wb.worksheets.map((ws) => parseWorksheet(ws, wb, nowIso));
    // Guarantee at least one sheet with rows is included if heuristics excluded all of them.
    if (!sheets.some((s) => s.included) && sheets.some((s) => s.rows.length > 0)) {
      const firstWithRows = sheets.find((s) => s.rows.length > 0);
      if (firstWithRows) firstWithRows.included = true;
    }
  } else {
    const text = new TextDecoder('utf-8').decode(bytes);
    sheets = [parseCsvSheet(text, format, title, nowIso)];
  }

  return {
    id,
    title,
    originalFilename: filename,
    sourceRelPath,
    format,
    createdAt: nowIso,
    updatedAt: nowIso,
    sheets,
  };
}

/**
 * Re-parses a single worksheet using a user-supplied custom ColumnMapping while preserving
 * any existing working answers matched by `excelRow`.
 */
export async function reparseSheetWithMapping(
  rawBytes: Uint8Array,
  format: QuestionnaireFormat,
  sheetName: string,
  mapping: ColumnMapping,
  previousSheet?: ParsedSheet
): Promise<ParsedSheet> {
  const nowIso = new Date().toISOString();
  let reparsed: ParsedSheet;

  if (format === 'xlsx') {
    const wb = await loadWorkbook(rawBytes);
    const ws = wb.getWorksheet(sheetName);
    if (!ws) {
      throw new Error(`Worksheet "${sheetName}" not found in original workbook.`);
    }
    reparsed = parseWorksheet(ws, wb, nowIso, mapping);
  } else {
    const text = new TextDecoder('utf-8').decode(rawBytes);
    reparsed = parseCsvSheet(text, format, sheetName, nowIso, mapping);
  }

  reparsed.included = previousSheet ? previousSheet.included : reparsed.rows.length > 0;

  if (previousSheet) {
    const prevByRow = new Map(previousSheet.rows.map((r) => [r.excelRow, r]));
    reparsed.rows = reparsed.rows.map((row) => {
      const prev = prevByRow.get(row.excelRow);
      if (!prev || prev.question !== row.question) return row;
      return {
        ...row,
        statusValue: prev.statusValue,
        answerValue: prev.answerValue,
        evidenceRefValue: prev.evidenceRefValue,
        confidence: prev.confidence,
        reviewStatus: prev.reviewStatus,
        matchType: prev.matchType,
        reviewReason: prev.reviewReason,
        gaps: prev.gaps,
        citations: prev.citations,
        smeHint: prev.smeHint,
        approvedAt: prev.approvedAt,
      };
    });
  }

  return reparsed;
}
