export function matchesSearchTerm(keywords, term) {
  if (!term) return false;
  const normalized = term.trim().toLowerCase();
  if (!normalized) return false;
  return keywords.some((keyword) => String(keyword).toLowerCase().includes(normalized));
}
