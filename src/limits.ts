// Thresholds the checks are built on. Change a number here and every check,
// fix suggestion and message that depends on it follows.

/** Smallest og:image that renders as a large card on Facebook, LinkedIn and X. */
export const RECOMMENDED_IMAGE_WIDTH = 1200;
export const RECOMMENDED_IMAGE_HEIGHT = 630;

/** Most platforms refuse images above this size. */
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

/** Accepted width/height ratio range around the 1.91:1 card shape. */
export const MIN_IMAGE_ASPECT = 1.4;
export const MAX_IMAGE_ASPECT = 2.3;

/** Card text lengths that read well everywhere without being cut. */
export const TITLE_LENGTH = { min: 10, max: 70 } as const;
export const DESCRIPTION_LENGTH = { min: 50, max: 200 } as const;

/** Some crawlers stop reading the HTML after roughly this many bytes. */
export const LATE_META_BYTES = 50 * 1024;

/** Maximum HTML response size fetched on URL and sitemap audits. */
export const MAX_HTML_BYTES = 10 * 1024 * 1024;
