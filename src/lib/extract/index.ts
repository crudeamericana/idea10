import type { EvidenceFormat, EvidenceSection, PriorQaPair } from '../types';
import { parseQuestionnaireFile } from '../questionnaire/parser';
import { extractDocxEvidence } from './docx';
import { extractPdfEvidence, type ExtractResult } from './pdf';
import { extractJsonEvidence, extractMarkdownOrTextEvidence } from './text';

export function detectEvidenceFormat(filename: string): EvidenceFormat {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.pdf')) return 'pdf';
  if (lower.endsWith('.docx')) return 'docx';
  if (lower.endsWith('.md') || lower.endsWith('.markdown')) return 'md';
  if (lower.endsWith('.json')) return 'json';
  if (lower.endsWith('.csv') || lower.endsWith('.tsv')) return 'csv';
  if (lower.endsWith('.xlsx')) return 'xlsx';
  return 'txt';
}

export async function extractPriorQuestionnairePairs(
  filename: string,
  bytes: Uint8Array
): Promise<PriorQaPair[]> {
  const project = await parseQuestionnaireFile(filename, bytes, `evidence/${filename}`);
  const pairs: PriorQaPair[] = [];
  for (const sheet of project.sheets) {
    for (const row of sheet.rows) {
      const answer = row.existingAnswer.trim();
      const status = row.existingStatus.trim();
      if (!row.question.trim() || (!answer && !status)) continue;
      pairs.push({
        question: row.question.trim(),
        status,
        answer: answer || status,
        category: row.category || row.section || sheet.name,
        sourceSheet: sheet.name,
      });
    }
  }
  return pairs;
}

export async function extractEvidenceDocument(
  filename: string,
  bytes: Uint8Array
): Promise<ExtractResult & { format: EvidenceFormat; priorPairs?: PriorQaPair[] }> {
  const format = detectEvidenceFormat(filename);

  if (format === 'pdf') {
    const res = await extractPdfEvidence(filename, bytes);
    return { ...res, format };
  }
  if (format === 'docx') {
    const res = await extractDocxEvidence(filename, bytes);
    return { ...res, format };
  }
  if (format === 'xlsx' || format === 'csv') {
    try {
      const pairs = await extractPriorQuestionnairePairs(filename, bytes);
      const sections: EvidenceSection[] = pairs.map((p, idx) => ({
        locator: `${p.sourceSheet} #${idx + 1}`,
        heading: p.category || p.sourceSheet,
        text: `Q: ${p.question}\nStatus: ${p.status || 'N/A'}\nA: ${p.answer}`,
      }));
      if (sections.length === 0) {
        return {
          format,
          sections: [],
          priorPairs: [],
          warning: `No answered Q&A rows detected in "${filename}".`,
        };
      }
      return { format, sections, priorPairs: pairs };
    } catch (err) {
      return {
        format,
        sections: [],
        warning: `Failed to parse spreadsheet evidence "${filename}": ${err instanceof Error ? err.message : String(err)}`,
      };
    }
  }

  const text = new TextDecoder('utf-8').decode(bytes);
  if (format === 'json') {
    return { ...extractJsonEvidence(filename, text), format };
  }
  return { ...extractMarkdownOrTextEvidence(filename, text), format };
}
