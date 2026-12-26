import type { EvidenceSection } from '../types';
import type { ExtractResult } from './pdf';

export function extractMarkdownOrTextEvidence(
  filename: string,
  text: string
): ExtractResult {
  const cleaned = text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').trim();
  if (!cleaned) {
    return { sections: [], warning: `"${filename}" is empty.` };
  }

  const lines = cleaned.split('\n');
  const sections: EvidenceSection[] = [];
  let heading = filename.replace(/\.[^.]+$/, '');
  let body: string[] = [];

  const flush = () => {
    const content = body.join('\n').trim();
    if (!content) return;
    sections.push({
      locator: heading,
      heading,
      text: content,
    });
    body = [];
  };

  for (const line of lines) {
    const headingMatch = line.match(/^#{1,4}\s+(.+)$/);
    if (headingMatch) {
      flush();
      heading = headingMatch[1].trim();
    } else {
      body.push(line);
    }
  }
  flush();

  return { sections };
}

export function extractJsonEvidence(filename: string, text: string): ExtractResult {
  try {
    const parsed = JSON.parse(text.replace(/^\uFEFF/, '')) as unknown;
    const sections: EvidenceSection[] = [];
    if (Array.isArray(parsed)) {
      parsed.forEach((item, idx) => {
        sections.push({
          locator: `Entry ${idx + 1}`,
          heading: `Entry ${idx + 1}`,
          text: typeof item === 'string' ? item : JSON.stringify(item, null, 2),
        });
      });
    } else if (parsed && typeof parsed === 'object') {
      for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
        sections.push({
          locator: k,
          heading: k,
          text: typeof v === 'string' ? v : JSON.stringify(v, null, 2),
        });
      }
    } else {
      sections.push({
        locator: filename,
        heading: filename,
        text: String(parsed),
      });
    }
    return { sections };
  } catch (err) {
    return {
      sections: [],
      warning: `Invalid JSON in "${filename}": ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}
