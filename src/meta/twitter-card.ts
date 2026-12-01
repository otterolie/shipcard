/** Card types X accepts in twitter:card. */
export const VALID_TWITTER_CARDS: ReadonlySet<string> = new Set([
  "summary",
  "summary_large_image",
  "app",
  "player",
]);

export function isValidTwitterCard(value: string | null | undefined): boolean {
  if (!value) return false;
  return VALID_TWITTER_CARDS.has(value.trim().toLowerCase());
}
