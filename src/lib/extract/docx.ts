import type { EvidenceSection } from '../types';
import type { ExtractResult } from './pdf';

export async function extractDocxEvidence(
  filename: string,
  bytes: Uint8Array
): Promise<ExtractResult> {
  try {
    const mammoth = await import('mammoth');
    const mod = (mammoth.default ?? mammoth) as {
      extractRawText: (input: { arrayBuffer: ArrayBuffer }) => Promise<{ value: string }>;
    };
    const copy = bytes.slice();
    const res = await mod.extractRawText({ arrayBuffer: copy.buffer as ArrayBuffer });
    const raw = (res.value ?? '').replace(/\r\n/g, '\n').trim();
    if (!raw) {
      return {
        sections: [],
        warning: `No extractable text found in DOCX "${filename}".`,
      };
    }
    const paragraphs = raw
      .split(/\n{2,}/)
      .map((p) => p.trim())
      .filter(Boolean);

    const sections: EvidenceSection[] = [];
    let currentHeading = 'Document';
    let buffer: string[] = [];
    let secIdx = 1;

    const flush = () => {
      if (buffer.length === 0) return;
      sections.push({
        locator: `Section ${secIdx}`,
        heading: currentHeading,
        text: buffer.join('\n\n'),
      });
      secIdx++;
      buffer = [];
    };

    for (const p of paragraphs) {
      if (p.length <= 72 && !/[.!?:;]$/.test(p) && p.split(/\s+/).length <= 10) {
        if (buffer.length > 0) flush();
        currentHeading = p;
      } else {
        buffer.push(p);
        if (buffer.join(' ').length > 2200) {
          flush();
        }
      }
    }
    flush();

    return { sections };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      sections: [],
      warning: `Could not extract text from DOCX "${filename}": ${msg}`,
    };
  }
}
