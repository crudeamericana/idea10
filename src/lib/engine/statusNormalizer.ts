export interface StatusNormalizationResult {
  normalized: string | null;
  matchedAllowed: boolean;
  warning?: string;
}

const SYNONYM_GROUPS: string[][] = [
  ['yes', 'true', 'compliant', 'fully compliant', 'implemented', 'supported', 'met', 'y', 'in place', 'fully implemented'],
  ['no', 'false', 'non-compliant', 'non compliant', 'not implemented', 'not supported', 'not met', 'n', 'no support'],
  ['partial', 'partially', 'partially compliant', 'partially implemented', 'in progress', 'planned', 'roadmap', 'hybrid', 'conditional', 'with exceptions'],
  ['n/a', 'na', 'not applicable', 'none', 'not in scope'],
];

function findGroupIndex(norm: string): number {
  for (let i = 0; i < SYNONYM_GROUPS.length; i++) {
    if (SYNONYM_GROUPS[i].includes(norm)) return i;
  }
  return -1;
}

/**
 * Enforces exact Excel DataValidation dropdown values when `allowedStatuses` is non-empty.
 * Attempts exact -> case-insensitive -> synonym group match. Never invents an unsupported dropdown value.
 */
export function normalizeStatusValue(
  rawStatus: string | null | undefined,
  allowedStatuses: string[]
): StatusNormalizationResult {
  const cleaned = (rawStatus ?? '').trim();
  if (!cleaned) {
    return { normalized: null, matchedAllowed: true };
  }

  if (allowedStatuses.length === 0) {
    return { normalized: cleaned, matchedAllowed: true };
  }

  // Exact match
  const exact = allowedStatuses.find((opt) => opt === cleaned);
  if (exact) return { normalized: exact, matchedAllowed: true };

  // Case-insensitive match
  const lower = cleaned.toLowerCase();
  const ci = allowedStatuses.find((opt) => opt.toLowerCase() === lower);
  if (ci) return { normalized: ci, matchedAllowed: true };

  // Synonym group mapping
  const groupIdx = findGroupIndex(lower);
  if (groupIdx >= 0) {
    const groupHit = allowedStatuses.find((opt) => findGroupIndex(opt.toLowerCase()) === groupIdx);
    if (groupHit) return { normalized: groupHit, matchedAllowed: true };
  }

  // Prefix / contains fallback for compound labels like "Yes - Implemented"
  const prefixHit = allowedStatuses.find(
    (opt) => lower.startsWith(`${opt.toLowerCase()} `) || lower.startsWith(`${opt.toLowerCase()}-`)
  );
  if (prefixHit) return { normalized: prefixHit, matchedAllowed: true };

  return {
    normalized: null,
    matchedAllowed: false,
    warning: `Model status "${cleaned}" does not match allowed Excel dropdown values (${allowedStatuses.join(', ')}).`,
  };
}
