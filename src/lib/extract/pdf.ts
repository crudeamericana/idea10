import type { EvidenceSection } from '../types';

export interface ExtractResult {
  sections: EvidenceSection[];
  warning?: string;
}

export interface PdfTextItemLike {
  str?: string;
}

export interface PdfPageLike {
  getTextContent(): Promise<{ items: PdfTextItemLike[] }>;
}

export interface PdfDocumentLike {
  numPages: number;
  getPage(pageNumber: number): Promise<PdfPageLike>;
  destroy(): Promise<void>;
}

export type PdfLoader = (bytes: Uint8Array) => Promise<PdfDocumentLike>;

async function defaultPdfLoader(bytes: Uint8Array): Promise<PdfDocumentLike> {
  const pdfjs = await import('pdfjs-dist');
  pdfjs.GlobalWorkerOptions.workerSrc = new URL(
    'pdfjs-dist/build/pdf.worker.min.mjs',
    import.meta.url
  ).toString();
  const loadingTask = pdfjs.getDocument({ data: bytes.slice() });
  return (await loadingTask.promise) as unknown as PdfDocumentLike;
}

export async function extractPdfEvidence(
  filename: string,
  bytes: Uint8Array,
  pdfLoader: PdfLoader = defaultPdfLoader
): Promise<ExtractResult> {
  let pdf: PdfDocumentLike | null = null;
  try {
    pdf = await pdfLoader(bytes);
    const sections: EvidenceSection[] = [];
    for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
      const page = await pdf.getPage(pageNum);
      const content = await page.getTextContent();
      const text = content.items
        .map((item) => (typeof item.str === 'string' ? item.str : ''))
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim();
      if (text.length > 0) {
        sections.push({
          locator: `p. ${pageNum}`,
          heading: `Page ${pageNum}`,
          text,
        });
      }
    }
    if (sections.length === 0) {
      return {
        sections: [],
        warning: `No extractable text found in "${filename}" (${pdf.numPages} page${pdf.numPages === 1 ? '' : 's'}). It appears to be scanned or image-only.`,
      };
    }
    return { sections };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      sections: [],
      warning: `Could not extract text from PDF "${filename}": ${message}`,
    };
  } finally {
    if (pdf) {
      try {
        await pdf.destroy();
      } catch {
        // Ignore teardown failures.
      }
    }
  }
}
