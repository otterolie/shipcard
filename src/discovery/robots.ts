// A small robots.txt reader following RFC 9309: user-agent groups,
// allow/disallow rules with * and $, the longest matching rule wins, and
// allow wins a tie. Also collects Sitemap: lines.

export type RobotsRule = { allow: boolean; pattern: string };
export type RobotsGroup = { agents: string[]; rules: RobotsRule[] };
export type RobotsTxt = { groups: RobotsGroup[]; sitemaps: string[] };

export function parseRobotsTxt(text: string): RobotsTxt {
  const groups: RobotsGroup[] = [];
  const sitemaps: string[] = [];
  let current: RobotsGroup | null = null;
  let lastWasAgent = false;

  for (const rawLine of text.split(/\r\n|\r|\n/)) {
    const line = rawLine.replace(/#.*$/, "").trim();
    const colon = line.indexOf(":");
    if (colon <= 0) continue;
    const field = line.slice(0, colon).trim().toLowerCase();
    const value = line.slice(colon + 1).trim();

    if (field === "user-agent") {
      if (!value) continue;
      // Consecutive user-agent lines share one group.
      if (!current || !lastWasAgent) {
        current = { agents: [], rules: [] };
        groups.push(current);
      }
      current.agents.push(value.toLowerCase());
      lastWasAgent = true;
    } else if (field === "allow" || field === "disallow") {
      lastWasAgent = false;
      // An empty Disallow allows everything, so it adds no rule.
      if (current && value) current.rules.push({ allow: field === "allow", pattern: value });
    } else if (field === "sitemap") {
      lastWasAgent = false;
      if (value) sitemaps.push(value);
    } else {
      // Non-rule directives (Crawl-delay, Host, unknown) break consecutive User-agent grouping.
      lastWasAgent = false;
    }
  }

  return { groups, sitemaps };
}

/**
 * Can `userAgent` (a product token like "GPTBot") fetch `path`? Uses the
 * groups naming that crawler, or the * groups when none do.
 */
export function isAllowed(robots: RobotsTxt, userAgent: string, path = "/"): boolean {
  const token = userAgent.toLowerCase();
  let groups = robots.groups.filter((g) => g.agents.includes(token));
  if (groups.length === 0) groups = robots.groups.filter((g) => g.agents.includes("*"));

  let best: RobotsRule | null = null;
  for (const rule of groups.flatMap((g) => g.rules)) {
    if (!patternMatches(rule.pattern, path)) continue;
    if (
      !best ||
      rule.pattern.length > best.pattern.length ||
      (rule.pattern.length === best.pattern.length && rule.allow && !best.allow)
    ) {
      best = rule;
    }
  }
  return best ? best.allow : true;
}

/** Linear-time RFC 9309 wildcard matcher (* and trailing $ anchor) without RegExp backtracking. */
function patternMatches(pattern: string, target: string): boolean {
  const anchored = pattern.endsWith("$");
  const body = anchored ? pattern.slice(0, -1) : pattern;
  let pi = 0;
  let ti = 0;
  let starIdx = -1;
  let matchIdx = 0;

  while (pi < body.length || (anchored && ti < target.length)) {
    if (pi < body.length && body[pi] === "*") {
      starIdx = pi++;
      matchIdx = ti;
    } else if (pi < body.length && ti < target.length && body[pi] === target[ti]) {
      pi++;
      ti++;
    } else if (starIdx !== -1 && ti < target.length) {
      pi = starIdx + 1;
      ti = ++matchIdx;
    } else if (!anchored && pi === body.length) {
      return true;
    } else {
      return false;
    }
  }
  return true;
}
