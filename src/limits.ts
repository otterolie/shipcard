// Thresholds the checks are built on. Change a number here and every check,
// fix suggestion and message that depends on it follows.

/** Recommended og:image size, a 1.91:1 large card on Facebook, LinkedIn and X. */
export const RECOMMENDED_IMAGE_WIDTH = 1200;
export const RECOMMENDED_IMAGE_HEIGHT = 630;

/** Shortest 1200px-wide image accepted: LinkedIn needs 1200x627 for its large card, so 1200x628 passes and 1200x600 does not. */
export const MIN_LARGE_IMAGE_HEIGHT = 627;

/** Most platforms refuse images above this size. */
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

/** WhatsApp often skips link-preview images larger than 600 KB. */
export const WHATSAPP_MAX_IMAGE_BYTES = 600 * 1024;

/** Cap on remote image bytes buffered before aborting the fetch. */
export const MAX_IMAGE_FETCH_BYTES = 20 * 1024 * 1024;

/** Accepted width/height ratio range around the 1.91:1 card shape. */
export const MIN_IMAGE_ASPECT = 1.4;
export const MAX_IMAGE_ASPECT = 2.3;

/** Aspect ratio floor for square-ish cards (summary cards, tall portraits below this fail). */
export const MIN_SQUARE_IMAGE_ASPECT = 0.8;

/** Score cutoffs for pass / warn / fail page statuses. */
export const PASS_SCORE_THRESHOLD = 90;
export const WARN_SCORE_THRESHOLD = 70;

/** Card text lengths that read well everywhere without being cut. */
export const TITLE_LENGTH = { min: 3, max: 70 } as const;
export const DESCRIPTION_LENGTH = { min: 50, max: 200 } as const;

/** Some crawlers stop reading the HTML after roughly this many bytes. */
export const LATE_META_BYTES = 50 * 1024;

/** Maximum HTML response size fetched on URL and sitemap audits. */
export const MAX_HTML_BYTES = 10 * 1024 * 1024;

/** Default network timeouts (ms). */
export const DEFAULT_FETCH_TIMEOUT_MS = 15_000;
export const DEFAULT_PROBE_TIMEOUT_MS = 10_000;
