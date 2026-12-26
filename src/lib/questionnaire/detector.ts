import type { ColumnMapping } from '../types';
import { parseRangeRef, extractCellText, type ExcelWorkbook, type ExcelWorksheet } from './exceljsCompat';

const COVER_SHEET_NAMES = /\b(cover|intro|introduction|instructions?|overview|readme|summary|glossary|definitions?|guide|metadata|about|notes|scoring|legend|contents|toc)\b/i;
const REFERENCE_SHEET_NAMES = /\b(lists?|dropdowns?|lookups?|valid(ation)?s?|options?|codes?|values?|ref|reference)\b/i;

const HEADER_PATTERNS = {
  id: /^(#|id|ref|ref\.?\s*#|control\s*id|item\s*id|question\s*id|q\s*#|q\.?\s*id|req\.?\s*id|number|no\.?|code)$/i,
  category: /(category|domain|section|area|topic|control\s*group|family|theme|capability|pillar)/i,
  question: /(question|requirement|control\s*(description|statement|name|objective)?|assessment\s*item|query|prompt|criteria|inquiry|item\s*description)/i,
  guidance: /(guidance|hint|help|clarification|instruction|context|rationale|description\s*notes|additional\s*info)/i,
  status: /^(status|response|answer\s*\(y\/n\)|yes\/no|y\/n|compliance(\s*status)?|met\??|implemented\??|support(ed)?|rating|result|vendor\s*response|response\s*status|yes\/no\/partial)$/i,
  answer: /(comment|explanation|detail|elaborat|vendor\s*(response|answer|comment|notes)|response\s*(detail|text|explanation|narrative|notes)|answer|description|justification|notes|remediation)/i,
  evidence: /(evidence|reference|artifact|proof|link|url|attachment|document|citation|supporting\s*(doc|evidence|info)|source)/i,
} as const;

export function classifySheetName(
  name: string,
  rowCount: number,
  colCount: number,
  hasDetectedQuestionCol: boolean
): {
  classification: 'questionnaire' | 'cover' | 'reference' | 'empty';
  included: boolean;
  reason?: string;
} {
  if (rowCount === 0 || colCount === 0) {
    return {
      classification: 'empty',
      included: false,
      reason: 'Sheet has no populated cells.',
    };
  }
  if (REFERENCE_SHEET_NAMES.test(name.trim())) {
    return {
      classification: 'reference',
      included: false,
      reason: 'Looks like a dropdown or lookup list sheet.',
    };
  }
  if (COVER_SHEET_NAMES.test(name.trim()) && (!hasDetectedQuestionCol || rowCount < 35)) {
    return {
      classification: 'cover',
      included: false,
      reason: 'Looks like an instructions or cover sheet.',
    };
  }
  if (!hasDetectedQuestionCol && colCount <= 2) {
    return {
      classification: 'reference',
      included: false,
      reason: 'Too few columns to be a questionnaire grid.',
    };
  }
  if (!hasDetectedQuestionCol) {
    return {
      classification: 'cover',
      included: false,
      reason: 'No question column auto-detected; toggle inclusion in Columns & Mapping if needed.',
    };
  }
  return { classification: 'questionnaire', included: true };
}

function scoreHeaderForField(text: string, field: keyof typeof HEADER_PATTERNS): number {
  const norm = text.replace(/\s+/g, ' ').trim();
  if (!norm || norm.length > 80) return 0;

  switch (field) {
    case 'id':
      if (HEADER_PATTERNS.id.test(norm)) return 10;
      if (/\bid\b|#$/i.test(norm) && norm.length <= 24) return 4;
      return 0;
    case 'question':
      if (/^(question|requirement|control\s*description|control\s*statement|assessment\s*question)$/i.test(norm))
        return 12;
      if (/question/i.test(norm) && !/id|#|number|no\.?|type|category/i.test(norm)) return 10;
      if (HEADER_PATTERNS.question.test(norm) && !/\bid\b/i.test(norm)) return 8;
      return 0;
    case 'status':
      if (HEADER_PATTERNS.status.test(norm)) return 11;
      if (/(yes\s*\/\s*no|compliant|compliance|met|status|rating)/i.test(norm) && norm.length <= 36)
        return 7;
      return 0;
    case 'answer':
      if (/^(vendor\s*answer|answer|response\s*detail|response\s*narrative|explanation|comments?)$/i.test(norm))
        return 11;
      if (/^(vendor\s*response|response)$/i.test(norm)) return 7;
      if (HEADER_PATTERNS.answer.test(norm) && !/question|guidance/i.test(norm)) return 6;
      return 0;
    case 'evidence':
      if (/^(evidence|supporting\s*evidence|artifacts?|evidence\s*\/?\s*links?|references?)$/i.test(norm))
        return 11;
      if (HEADER_PATTERNS.evidence.test(norm)) return 8;
      return 0;
    case 'category':
      if (/^(category|domain|control\s*domain|control\s*family|section|topic)$/i.test(norm)) return 10;
      if (HEADER_PATTERNS.category.test(norm)) return 6;
      return 0;
    case 'guidance':
      if (/^(guidance|notes\/guidance|help\s*text|clarification)$/i.test(norm)) return 9;
      if (HEADER_PATTERNS.guidance.test(norm)) return 5;
      return 0;
  }
}

export function detectMappingFromMatrix(
  matrix: string[][],
  maxScanRows = 25
): { mapping: ColumnMapping; score: number } {
  const limit = Math.min(matrix.length, maxScanRows);
  let bestRowIdx = 0;
  let bestScore = -1;
  let bestCols: {
    idCol: number | null;
    categoryCol: number | null;
    questionCol: number | null;
    guidanceCol: number | null;
    statusCol: number | null;
    answerCol: number | null;
    evidenceCol: number | null;
  } = {
    idCol: null,
    categoryCol: null,
    questionCol: null,
    guidanceCol: null,
    statusCol: null,
    answerCol: null,
    evidenceCol: null,
  };

  for (let r = 0; r < limit; r++) {
    const row = matrix[r];
    if (!row) continue;
    const nonEmpty = row.filter((c) => c.trim().length > 0);
    if (nonEmpty.length < 2) continue;

    // Penalize prose sentences masquerading as header rows.
    const longCells = nonEmpty.filter((c) => c.length > 75).length;
    if (longCells >= Math.ceil(nonEmpty.length * 0.5)) continue;

    const assigned = new Set<number>();
    const pickBest = (
      field: keyof typeof HEADER_PATTERNS,
      minScore = 4
    ): { col: number | null; score: number } => {
      let col: number | null = null;
      let score = 0;
      for (let c = 0; c < row.length; c++) {
        if (assigned.has(c)) continue;
        const s = scoreHeaderForField(row[c] ?? '', field);
        if (s > score) {
          score = s;
          col = c + 1; // 1-based
        }
      }
      if (col !== null && score >= minScore) {
        assigned.add(col - 1);
        return { col, score };
      }
      return { col: null, score: 0 };
    };

    const idPick = pickBest('id', 4);
    const qPick = pickBest('question', 6);
    const statusPick = pickBest('status', 6);
    const evidencePick = pickBest('evidence', 6);
    const answerPick = pickBest('answer', 5);
    const categoryPick = pickBest('category', 5);
    const guidancePick = pickBest('guidance', 5);

    // If a sheet has only a "Response" column and no dedicated Status or Answer, keep it in answerCol.
    const totalScore =
      idPick.score +
      qPick.score * 2 +
      statusPick.score * 1.4 +
      answerPick.score * 1.3 +
      evidencePick.score +
      categoryPick.score +
      guidancePick.score * 0.5 -
      longCells * 3 +
      Math.min(nonEmpty.length, 8) * 0.5;

    if (totalScore > bestScore) {
      bestScore = totalScore;
      bestRowIdx = r;
      bestCols = {
        idCol: idPick.col,
        categoryCol: categoryPick.col,
        questionCol: qPick.col,
        guidanceCol: guidancePick.col,
        statusCol: statusPick.col,
        answerCol: answerPick.col,
        evidenceCol: evidencePick.col,
      };
    }
  }

  // Fallback for very simple 2–3 col CSVs with unclear headers.
  if (bestCols.questionCol === null && matrix.length > bestRowIdx + 1) {
    const sampleRows = matrix.slice(bestRowIdx + 1, bestRowIdx + 12);
    const maxCols = Math.max(0, ...matrix.slice(0, 20).map((r) => r?.length ?? 0));
    let longestCol = -1;
    let longestAvg = 0;
    for (let c = 0; c < maxCols; c++) {
      const lengths = sampleRows
        .map((r) => (r?.[c] ?? '').trim().length)
        .filter((l) => l > 0);
      if (lengths.length === 0) continue;
      const avg = lengths.reduce((a, b) => a + b, 0) / lengths.length;
      if (avg > longestAvg) {
        longestAvg = avg;
        longestCol = c + 1;
      }
    }
    if (longestCol > 0 && longestAvg >= 20) {
      bestCols.questionCol = longestCol;
    }
  }

  // If no answer column was matched, look for an empty column after question/status.
  if (bestCols.answerCol === null && bestCols.questionCol !== null) {
    const headerRow = matrix[bestRowIdx] ?? [];
    const fallbackIdx = headerRow.findIndex(
      (h, idx) =>
        idx + 1 !== bestCols.questionCol &&
        idx + 1 !== bestCols.statusCol &&
        idx + 1 !== bestCols.evidenceCol &&
        idx + 1 !== bestCols.idCol &&
        /(detail|notes|response|answer|comment|remark)/i.test(h)
    );
    if (fallbackIdx >= 0) bestCols.answerCol = fallbackIdx + 1;
  }

  return {
    score: bestScore,
    mapping: {
      headerRow: bestRowIdx + 1,
      ...bestCols,
      allowedStatuses: [],
      autoDetected: bestCols.questionCol !== null,
    },
  };
}

/**
 * Resolves Excel DataValidation list formulae:
 *  - Inline strings like `"Yes,No,Partial,N/A"`
 *  - Same-sheet ranges like `$A$2:$A$6`
 *  - Cross-sheet ranges like `'Lists'!$A$2:$A$6` or `Dropdowns!B1:B5`
 */
export function resolveDataValidationFormula(
  formula: string,
  currentSheet: ExcelWorksheet,
  workbook: ExcelWorkbook
): string[] {
  const cleaned = formula.trim().replace(/^=/, '');
  if (!cleaned) return [];

  // Inline quoted list: "Yes,No,Partial,N/A"
  if (cleaned.startsWith('"') && cleaned.endsWith('"')) {
    return cleaned
      .slice(1, -1)
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
  }

  // Cross-sheet reference: 'Sheet Name'!$A$2:$A$6 or SheetName!A1:A5
  const bangIdx = cleaned.lastIndexOf('!');
  let targetSheet: ExcelWorksheet | undefined = currentSheet;
  let rangePart = cleaned;
  if (bangIdx !== -1) {
    let sheetName = cleaned.slice(0, bangIdx).trim();
    if (sheetName.startsWith("'") && sheetName.endsWith("'")) {
      sheetName = sheetName.slice(1, -1).replace(/''/g, "'");
    }
    targetSheet =
      workbook.getWorksheet(sheetName) ??
      workbook.worksheets.find((ws) => ws.name.toLowerCase() === sheetName.toLowerCase());
    rangePart = cleaned.slice(bangIdx + 1).trim();
  }

  if (!targetSheet) return [];
  const bounds = parseRangeRef(rangePart);
  if (!bounds) {
    // Handle comma-separated bare list without quotes only if short
    if (cleaned.includes(',') && !cleaned.includes('!')) {
      return cleaned
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
    }
    return [];
  }

  const values: string[] = [];
  const maxCells = 80;
  for (let r = bounds.startRow; r <= bounds.endRow && values.length < maxCells; r++) {
    for (let c = bounds.startCol; c <= bounds.endCol && values.length < maxCells; c++) {
      const txt = extractCellText(targetSheet.getRow(r).getCell(c).value);
      if (txt && !values.includes(txt)) {
        values.push(txt);
      }
    }
  }
  return values;
}

/**
 * Extracts allowed dropdown values attached to `statusCol` (or the most common list validation below headerRow).
 */
export function extractSheetDropdownOptions(
  ws: ExcelWorksheet,
  workbook: ExcelWorkbook,
  headerRow: number,
  statusCol: number | null
): string[] {
  const internal = ws as unknown as {
    dataValidations?: {
      model?: Record<string, { type?: string; formulae?: unknown[] }>;
    };
  };
  const model = internal.dataValidations?.model;
  if (!model) return [];

  const targetMatches: string[] = [];
  const fallbackMatches: string[] = [];

  for (const [addr, dv] of Object.entries(model)) {
    if (!dv || dv.type !== 'list' || !Array.isArray(dv.formulae) || dv.formulae.length === 0) {
      continue;
    }
    const rawFormula = String(dv.formulae[0] ?? '');
    if (!rawFormula) continue;

    // addr may be a single cell ("D6") or space-separated ranges ("D6:D50 D55:D60")
    const rangeTokens = addr.split(/\s+/);
    let touchesStatusCol = false;
    let belowHeader = false;

    for (const token of rangeTokens) {
      const bounds = parseRangeRef(token);
      if (!bounds) continue;
      if (bounds.endRow > headerRow) belowHeader = true;
      if (
        statusCol !== null &&
        statusCol >= bounds.startCol &&
        statusCol <= bounds.endCol &&
        bounds.endRow > headerRow
      ) {
        touchesStatusCol = true;
      }
    }

    const resolved = resolveDataValidationFormula(rawFormula, ws, workbook);
    if (resolved.length === 0) continue;

    if (touchesStatusCol) {
      for (const v of resolved) {
        if (!targetMatches.includes(v)) targetMatches.push(v);
      }
    } else if (belowHeader && fallbackMatches.length === 0 && resolved.length <= 12) {
      fallbackMatches.push(...resolved);
    }
  }

  return targetMatches.length > 0 ? targetMatches : fallbackMatches;
}

/**
 * Returns a map of 1-based excelRow -> section banner label for rows merged across >=3 columns
 * (or single populated cell in a multi-column row with empty question/answer/status peers).
 */
export function detectMergedSectionBanners(
  ws: ExcelWorksheet,
  headerRow: number,
  totalCols: number
): Map<number, string> {
  const banners = new Map<number, string>();
  const merges: string[] = (ws.model?.merges ?? []) as string[];
  const minBannerSpan = Math.max(2, Math.min(3, totalCols));

  for (const merge of merges) {
    const bounds = parseRangeRef(merge);
    if (!bounds) continue;
    if (bounds.startRow <= headerRow) continue;
    if (bounds.startRow !== bounds.endRow) continue;
    const span = bounds.endCol - bounds.startCol + 1;
    if (span >= minBannerSpan) {
      const text = extractCellText(ws.getRow(bounds.startRow).getCell(bounds.startCol).value);
      if (text && text.length <= 120) {
        banners.set(bounds.startRow, text);
      }
    }
  }
  return banners;
}
