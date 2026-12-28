import { CRAWLERS, type Crawler } from "../discovery/crawlers.js";
import { isAllowed, type RobotsTxt } from "../discovery/robots.js";
import type { AuditReport, PageReport, SearchAccess, SearchAccessStatus } from "../types.js";
import { joinWords } from "../util/text.js";

// The two answers shown first: how links look when shared (the score), and
// whether search engines and AI tools are allowed in. Blocking crawlers can be
// a deliberate choice, so access is reported beside the score, never inside it.

const SEARCH_CRAWLERS = CRAWLERS.filter((c) => c.purpose === "search");

export const SEARCH_ACCESS_LABELS: Record<SearchAccessStatus, string> = {
  open: "Open",
  partial: "Partly blocked",
  blocked: "Blocked",
  unknown: "Unknown",
};

/** What was learned about robots.txt: its rules, "none" when the site has none, or "unreadable" when it did not load. */
export type RobotsState = RobotsTxt | "none" | "unreadable";

const says = (page: PageReport, ...directives: string[]) =>
  !!page.signals?.robots.some((d) => directives.includes(d));

/**
 * Whether search and AI crawlers are allowed to read and show the audited pages.
 * Leave `robots` out when no robots.txt applies (single files, stdin, --offline
 * URLs); only a noindex page has an answer then.
 */
export function searchAccess(
  report: AuditReport,
  robots: RobotsState | undefined,
  pathOf: (page: PageReport) => string,
): SearchAccess | undefined {
  if (report.pages.length === 0) return undefined;
  const single = report.summary.pagesScanned === 1;
  // noindex is normal on a few pages of a site (404s, thank-you pages), so it only counts when nothing else is left.
  const pages = report.pages.filter((p) => !says(p, "noindex", "none"));
  if (pages.length === 0) {
    const subject = single ? "This page is" : "Every page is";
    return { status: "blocked", message: `${subject} marked noindex, which keeps it out of search and AI answers.` };
  }
  if (robots === undefined) return undefined;
  if (robots === "unreadable") {
    return { status: "unknown", message: "robots.txt could not be read, so crawler access is unknown." };
  }

  const where = (affected: number) => {
    if (single) return "this page";
    return affected === pages.length ? "every page" : `${affected} of ${pages.length} pages`;
  };

  if (robots !== "none") {
    const blockedPerPage = pages.map((p) => SEARCH_CRAWLERS.filter((c) => !isAllowed(robots, c.token, pathOf(p))));
    const affected = blockedPerPage.filter((blocked) => blocked.length > 0).length;
    if (affected > 0) {
      if (blockedPerPage.every((blocked) => blocked.length === SEARCH_CRAWLERS.length)) {
        return { status: "blocked", message: `robots.txt blocks every search and AI crawler from ${where(affected)}.` };
      }
      const blocked = new Set<Crawler>(blockedPerPage.flat());
      const names =
        blocked.size === SEARCH_CRAWLERS.length
          ? "search and AI crawlers"
          : joinWords([...new Set(SEARCH_CRAWLERS.filter((c) => blocked.has(c)).map((c) => c.product))]);
      return { status: "partial", message: `robots.txt blocks ${names} from ${where(affected)}.` };
    }
  }

  const unquotable = pages.filter((p) => says(p, "nosnippet")).length;
  if (unquotable > 0) {
    return { status: "partial", message: `nosnippet stops search and AI answers from quoting ${where(unquotable)}.` };
  }
  return { status: "open", message: "robots.txt and the page tags allow search and AI crawlers." };
}

/** One plain sentence covering both answers, for people and for agents that only read the summary. */
export function verdict(report: AuditReport): string {
  const { good, text } = cardVerdict(report);
  const access = report.summary.searchAccess;
  if (!access) return `${text}.`;
  if (access.status === "unknown") return `${text}. ${access.message}`;
  const open = access.status === "open";
  const clause = open ? "search and AI crawlers are allowed." : access.message.replace(/^(This|Every)\b/, (w) => w.toLowerCase());
  return `${text}, ${good === open ? "and" : "but"} ${clause}`;
}

function cardVerdict(report: AuditReport): { good: boolean; text: string } {
  const { pagesScanned: total, failed, warnings, coverage } = report.summary;
  if (total === 0) return { good: false, text: "No pages were scored" };
  const link = total === 1 ? "Your link" : null;
  if (failed > 0) return { good: false, text: `${link ?? `${failed} of ${total} pages`} will not share well` };
  if (warnings > 0) return { good: false, text: `${link ?? `${warnings} of ${total} pages`} could look better when shared` };
  if (coverage < 100) {
    return { good: true, text: `${link ? "Your link passes" : `All ${total} pages pass`} the checks that ran (${coverage}% of them)` };
  }
  return { good: true, text: link ? "Your link looks great when shared" : `All ${total} pages look great when shared` };
}
