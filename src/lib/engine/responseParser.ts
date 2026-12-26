import { z } from 'zod';

export const AiRowResponseSchema = z.object({
  status: z.string().nullable().optional().default(null),
  answer: z.string().min(1),
  confidence: z.enum(['high', 'medium', 'low']).catch('low'),
  cited_ids: z.array(z.string()).catch([]),
  gaps: z.array(z.string()).catch([]),
  needs_review: z.boolean().catch(true),
  review_reason: z.string().optional().default(''),
});

export type AiRowResponse = z.infer<typeof AiRowResponseSchema>;

export interface ParsedRowResponse {
  parsed: AiRowResponse;
  repaired: boolean;
  parseWarning?: string;
}

function stripMarkdownFences(raw: string): string {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced) return fenced[1].trim();
  return trimmed;
}

function extractBalancedJsonObject(text: string): string | null {
  const start = text.indexOf('{');
  if (start === -1) return null;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
      continue;
    }
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) return text.slice(start, i + 1);
    }
  }
  return null;
}

function repairCommonJsonIssues(jsonStr: string): string {
  // Remove trailing commas before } or ]
  let fixed = jsonStr.replace(/,\s*([}\]])/g, '$1');
  // Escape literal unescaped newlines/tabs inside JSON strings
  let out = '';
  let inStr = false;
  let esc = false;
  for (let i = 0; i < fixed.length; i++) {
    const ch = fixed[i];
    if (inStr) {
      if (esc) {
        esc = false;
        out += ch;
      } else if (ch === '\\') {
        esc = true;
        out += ch;
      } else if (ch === '"') {
        inStr = false;
        out += ch;
      } else if (ch === '\n') {
        out += '\\n';
      } else if (ch === '\r') {
        out += '\\r';
      } else if (ch === '\t') {
        out += '\\t';
      } else {
        out += ch;
      }
    } else {
      if (ch === '"') inStr = true;
      out += ch;
    }
  }
  return out;
}

function tryCoerceLooseObject(obj: unknown): AiRowResponse | null {
  if (!obj || typeof obj !== 'object') return null;
  const raw = obj as Record<string, unknown>;
  const answer =
    typeof raw.answer === 'string' && raw.answer.trim()
      ? raw.answer.trim()
      : typeof raw.response === 'string' && raw.response.trim()
        ? raw.response.trim()
        : '';
  if (!answer) return null;

  const citedRaw = Array.isArray(raw.cited_ids)
    ? raw.cited_ids
    : Array.isArray(raw.citations)
      ? raw.citations
      : [];
  const gapsRaw = Array.isArray(raw.gaps) ? raw.gaps : [];

  const candidate = {
    status: typeof raw.status === 'string' ? raw.status : null,
    answer,
    confidence:
      raw.confidence === 'high' || raw.confidence === 'medium' || raw.confidence === 'low'
        ? raw.confidence
        : 'low',
    cited_ids: citedRaw.map((x) => String(x)),
    gaps: gapsRaw.map((x) => String(x)),
    needs_review: typeof raw.needs_review === 'boolean' ? raw.needs_review : true,
    review_reason: typeof raw.review_reason === 'string' ? raw.review_reason : '',
  };

  const validated = AiRowResponseSchema.safeParse(candidate);
  return validated.success ? validated.data : null;
}

/**
 * Multi-stage resilient JSON parser for small local & BYOK models.
 * Handles markdown code fences, prose-wrapped JSON, trailing commas, unescaped newlines,
 * and falls back conservatively to low-confidence review text rather than crashing a batch.
 */
export function parseAiRowResponse(rawOutput: string): ParsedRowResponse {
  const cleaned = stripMarkdownFences(rawOutput);

  // Stage 1: Direct parse
  try {
    const obj = JSON.parse(cleaned);
    const validated = AiRowResponseSchema.safeParse(obj);
    if (validated.success) {
      return { parsed: validated.data, repaired: false };
    }
    const coerced = tryCoerceLooseObject(obj);
    if (coerced) {
      return { parsed: coerced, repaired: true };
    }
  } catch {
    // Fall through to Stage 2
  }

  // Stage 2: Extract balanced object + repair syntax quirks
  const extracted = extractBalancedJsonObject(cleaned);
  if (extracted) {
    try {
      const repairedJson = repairCommonJsonIssues(extracted);
      const obj = JSON.parse(repairedJson);
      const coerced = tryCoerceLooseObject(obj);
      if (coerced) {
        return {
          parsed: coerced,
          repaired: true,
          parseWarning: 'Recovered malformed JSON output from model.',
        };
      }
    } catch {
      // Fall through to conservative plain-text fallback
    }
  }

  // Stage 3: Safe fallback — keep text for human inspection, force low confidence & review flag
  const fallbackText = cleaned.replace(/\s+/g, ' ').trim().slice(0, 1200);
  return {
    parsed: {
      status: null,
      answer: fallbackText || 'Unable to parse a valid response from the model.',
      confidence: 'low',
      cited_ids: [],
      gaps: ['Model did not return valid structured JSON; please review and assign status manually.'],
      needs_review: true,
      review_reason: 'Malformed model output recovered safely for manual review.',
    },
    repaired: true,
    parseWarning: 'Model output was not valid JSON; downgraded to low-confidence draft.',
  };
}
