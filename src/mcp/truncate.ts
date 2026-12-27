// Keeps tool results small enough for an agent's context on sites of any size.

/** Kept per list of findings (pages, actions, issues), and per nested list of plain paths. */
const MAX_ITEMS = 15;
const MAX_NESTED_PATHS = 8;

export type Truncation = { list: string; shown: number; total: number };

/**
 * Shorten long lists anywhere in `data`. Cut lists are named in `truncated`,
 * so an agent knows there is more: "actions[].pages" means some action's pages.
 */
export function truncateLists<T extends object>(data: T): T & { truncated?: Truncation[] } {
  const cuts = new Map<string, Truncation>();

  const visit = (value: unknown, list: string, depth: number): unknown => {
    if (Array.isArray(value)) {
      const max = depth > 1 && typeof value[0] === "string" ? MAX_NESTED_PATHS : MAX_ITEMS;
      if (value.length > max && value.length > (cuts.get(list)?.total ?? 0)) {
        cuts.set(list, { list, shown: max, total: value.length });
      }
      return value.slice(0, max).map((item) => visit(item, `${list}[]`, depth + 1));
    }
    if (value && typeof value === "object") {
      return Object.fromEntries(
        Object.entries(value).map(([key, child]) => [key, visit(child, list ? `${list}.${key}` : key, depth + 1)]),
      );
    }
    return value;
  };

  const result = visit(data, "", 0) as T;
  return cuts.size > 0 ? { ...result, truncated: [...cuts.values()] } : result;
}
