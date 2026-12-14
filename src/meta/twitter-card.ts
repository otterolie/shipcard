/** Card types X accepts in twitter:card. */
const VALID_TWITTER_CARDS: ReadonlySet<string> = new Set([
  "summary",
  "summary_large_image",
  "app",
  "player",
]);

export function normalizeTwitterCard(value: string | null | undefined): string | null {
  if (!value) return null;
  const trimmed = value.trim().toLowerCase();
  return trimmed.length > 0 ? trimmed : null;
}

export function isValidTwitterCard(value: string | null | undefined): boolean {
  const card = normalizeTwitterCard(value);
  return card !== null && VALID_TWITTER_CARDS.has(card);
}
