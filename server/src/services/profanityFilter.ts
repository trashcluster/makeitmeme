function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function filterText(text: string, words: string[], enabled: boolean): string {
  if (!enabled || !text || !Array.isArray(words) || words.length === 0) {
    return text;
  }

  const normalized = Array.from(
    new Set(
      words
        .map((w) => (typeof w === 'string' ? w.trim() : ''))
        .filter((w) => w.length > 0),
    ),
  ).sort((a, b) => b.length - a.length);

  if (normalized.length === 0) {
    return text;
  }

  const pattern = normalized.map(escapeRegExp).join('|');
  // Use ASCII word-char lookaround so both regular words (\b semantics) and
  // punctuation-containing custom terms (e.g. "f*ck", "a$$") match safely.
  const regex = new RegExp(`(?<![A-Za-z0-9_])(?:${pattern})(?![A-Za-z0-9_])`, 'gi');

  return text.replace(regex, (match) => '*'.repeat(match.length));
}
