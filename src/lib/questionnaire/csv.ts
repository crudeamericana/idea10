export type CsvDelimiter = ',' | '\t' | ';';

export function stripUtf8Bom(text: string): string {
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

/** Auto-detects delimiter across the first few non-empty lines outside quotes. */
export function detectDelimiter(raw: string, hint?: CsvDelimiter): CsvDelimiter {
  if (hint) return hint;
  const text = stripUtf8Bom(raw);
  const candidates: CsvDelimiter[] = [',', '\t', ';'];
  const sampleLines: string[] = [];
  let inQuotes = false;
  let line = '';
  for (let i = 0; i < text.length && sampleLines.length < 8; i++) {
    const ch = text[i];
    if (ch === '"') {
      if (inQuotes && text[i + 1] === '"') {
        line += '""';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
      continue;
    }
    if ((ch === '\n' || ch === '\r') && !inQuotes) {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      if (line.trim().length > 0) sampleLines.push(line);
      line = '';
      continue;
    }
    if (!inQuotes) line += ch;
  }
  if (line.trim().length > 0 && sampleLines.length < 8) sampleLines.push(line);

  let best: CsvDelimiter = ',';
  let bestScore = -1;
  for (const delim of candidates) {
    const counts = sampleLines.map((l) => l.split(delim).length - 1);
    const total = counts.reduce((a, b) => a + b, 0);
    if (total === 0) continue;
    const avg = total / Math.max(1, counts.length);
    const variance =
      counts.reduce((sum, c) => sum + (c - avg) ** 2, 0) / Math.max(1, counts.length);
    // Prefer consistent column count across lines and higher count when tied.
    const score = avg / (1 + variance);
    if (score > bestScore) {
      bestScore = score;
      best = delim;
    }
  }
  return best;
}

/**
 * RFC 4180 CSV/TSV parser supporting UTF-8 BOM, quoted multiline cells, and escaped `""`.
 */
export function parseDelimitedText(
  raw: string,
  forcedDelimiter?: CsvDelimiter
): { delimiter: CsvDelimiter; rows: string[][] } {
  const text = stripUtf8Bom(raw);
  const delimiter = detectDelimiter(text, forcedDelimiter);
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];

    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
      continue;
    }

    if (ch === delimiter) {
      row.push(field.trim());
      field = '';
      continue;
    }

    if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field.trim());
      field = '';
      // Keep rows that have at least one non-empty cell or appear before content ends.
      rows.push(row);
      row = [];
      continue;
    }

    field += ch;
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field.trim());
    rows.push(row);
  }

  // Trim trailing completely empty rows.
  while (rows.length > 0 && rows[rows.length - 1].every((c) => c === '')) {
    rows.pop();
  }

  return { delimiter, rows };
}

const FORMULA_PREFIX_RE = /^[=+\-@\t\r]/;

/**
 * Neutralizes spreadsheet formula injection (CWE-1236) by prefixing dangerous leading chars with `'`.
 */
export function neutralizeCsvFormula(value: string): string {
  if (!value) return '';
  if (FORMULA_PREFIX_RE.test(value)) {
    return `'${value}`;
  }
  return value;
}

export function escapeCsvCell(value: string, formulaShield: boolean): string {
  const safe = formulaShield ? neutralizeCsvFormula(value) : value;
  const needsQuotes =
    safe.includes(',') || safe.includes('"') || safe.includes('\n') || safe.includes('\r');
  if (!needsQuotes) return safe;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function serializeCsv(
  rows: string[][],
  options: { formulaShield?: boolean; includeBom?: boolean } = {}
): string {
  const formulaShield = options.formulaShield ?? true;
  const includeBom = options.includeBom ?? true;
  const lines = rows.map((row) =>
    row.map((cell) => escapeCsvCell(cell ?? '', formulaShield)).join(',')
  );
  const body = lines.join('\r\n');
  return includeBom ? `\uFEFF${body}` : body;
}
