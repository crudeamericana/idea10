import type * as ExcelJSType from 'exceljs';

export type ExcelWorkbook = ExcelJSType.Workbook;
export type ExcelWorksheet = ExcelJSType.Worksheet;
export type ExcelCellValue = ExcelJSType.CellValue;

interface ExcelJSModule {
  Workbook: new () => ExcelWorkbook;
}

let cachedModule: ExcelJSModule | null = null;

async function getExcelJS(): Promise<ExcelJSModule> {
  if (cachedModule) return cachedModule;
  const mod = (await import('exceljs')) as unknown as {
    Workbook?: new () => ExcelWorkbook;
    default?: { Workbook?: new () => ExcelWorkbook };
  };
  const resolved =
    mod.Workbook
      ? (mod as ExcelJSModule)
      : mod.default?.Workbook
        ? (mod.default as ExcelJSModule)
        : (globalThis as unknown as { ExcelJS?: ExcelJSModule }).ExcelJS;

  if (!resolved?.Workbook) {
    throw new Error('Failed to load ExcelJS Workbook constructor.');
  }
  cachedModule = resolved;
  return cachedModule;
}

export async function createWorkbook(): Promise<ExcelWorkbook> {
  const ExcelJS = await getExcelJS();
  return new ExcelJS.Workbook();
}

export async function loadWorkbook(bytes: Uint8Array): Promise<ExcelWorkbook> {
  const wb = await createWorkbook();
  // Copy into a clean ArrayBuffer slice so Node Buffer/Uint8Array views never confuse ExcelJS.
  const copy = bytes.slice();
  await wb.xlsx.load(copy.buffer as ArrayBuffer);
  return wb;
}

export async function writeWorkbookBytes(wb: ExcelWorkbook): Promise<Uint8Array> {
  const buf = await wb.xlsx.writeBuffer();
  if (buf instanceof Uint8Array) return buf;
  return new Uint8Array(buf as ArrayBuffer);
}

/**
 * Converts any ExcelJS cell value variant into clean, predictable plain text.
 * Guarantees "[object Object]" never leaks into the UI or exports.
 */
export function extractCellText(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return '';
    return value.toISOString().slice(0, 10);
  }
  if (typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    if (Array.isArray(obj.richText)) {
      return obj.richText
        .map((part) => {
          if (part && typeof part === 'object' && 'text' in part) {
            return String((part as { text?: unknown }).text ?? '');
          }
          return '';
        })
        .join('')
        .trim();
    }
    if ('result' in obj && obj.result !== undefined && obj.result !== null) {
      return extractCellText(obj.result);
    }
    if ('text' in obj && typeof obj.text === 'string') {
      return obj.text.trim();
    }
    if ('error' in obj && typeof obj.error === 'string') {
      return obj.error.trim();
    }
    if ('hyperlink' in obj && typeof obj.hyperlink === 'string') {
      return obj.hyperlink.trim();
    }
    if ('formula' in obj && typeof obj.formula === 'string') {
      return '';
    }
  }
  return '';
}

/** 1-based column index -> Excel column letters (1 -> "A", 27 -> "AA"). */
export function colIndexToLetter(index: number): string {
  if (index <= 0 || !Number.isFinite(index)) return 'A';
  let n = Math.floor(index);
  let out = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

/** Excel column letters -> 1-based column index ("A" -> 1, "AA" -> 27). */
export function letterToColIndex(letters: string): number {
  const clean = letters.replace(/[^A-Za-z]/g, '').toUpperCase();
  if (!clean) return 0;
  let result = 0;
  for (let i = 0; i < clean.length; i++) {
    result = result * 26 + (clean.charCodeAt(i) - 64);
  }
  return result;
}

/** Parses an A1-style cell ref like "$C$12" or "AB4" into 1-based { row, col }. */
export function parseCellRef(ref: string): { row: number; col: number } | null {
  const match = ref.trim().match(/^\$?([A-Za-z]+)\$?(\d+)$/);
  if (!match) return null;
  const col = letterToColIndex(match[1]);
  const row = Number.parseInt(match[2], 10);
  if (col < 1 || !Number.isFinite(row) || row < 1) return null;
  return { row, col };
}

/**
 * Formats an Excel range reference like "A2:A6" or "C4:D10" into 1-based bounds.
 */
export function parseRangeRef(
  range: string
): { startRow: number; startCol: number; endRow: number; endCol: number } | null {
  const trimmed = range.trim();
  const parts = trimmed.split(':');
  if (parts.length === 1) {
    const single = parseCellRef(parts[0]);
    if (!single) return null;
    return {
      startRow: single.row,
      startCol: single.col,
      endRow: single.row,
      endCol: single.col,
    };
  }
  if (parts.length !== 2) return null;
  const a = parseCellRef(parts[0]);
  const b = parseCellRef(parts[1]);
  if (!a || !b) return null;
  return {
    startRow: Math.min(a.row, b.row),
    startCol: Math.min(a.col, b.col),
    endRow: Math.max(a.row, b.row),
    endCol: Math.max(a.col, b.col),
  };
}
