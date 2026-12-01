export const escapeRegex = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export const normalizeGradeLabel = (value?: string) =>
  (value || '')
    .trim()
    .replace(/\s+academic\s+program\s*$/i, '')
    .trim();

/**
 * Matches both short ("Class 6") and full ("Class 6 Academic Program") grade labels case-insensitively.
 */
export const buildGradeLevelFilter = (value?: string) => {
  const normalized = normalizeGradeLabel(value);
  if (!normalized) return null;
  return {
    $regex: new RegExp(`^${escapeRegex(normalized)}(\\s+academic\\s+program)?$`, 'i'),
  };
};
