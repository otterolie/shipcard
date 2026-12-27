// Required JSON-LD properties for the schema.org types that Google documents
// requirements for. Types with only recommended properties (Article,
// Organization) and retired rich results (FAQPage) are left alone on purpose:
// a warning there would not change how the page appears.
// https://developers.google.com/search/docs/appearance/structured-data/search-gallery

type Node = Record<string, unknown>;

type Rule = (node: Node, resolve: (value: unknown) => Node[]) => string[];

const RULES: Record<string, Rule> = {
  Product: (node, resolve) => {
    const missing = absent(node, ["name"]);
    if (!has(node, "offers") && !has(node, "review") && !has(node, "aggregateRating")) {
      missing.push("one of offers, review or aggregateRating");
    }
    for (const offer of resolve(node.offers)) missing.push(...missingFromOffer(offer, resolve));
    return missing;
  },
  LocalBusiness: (node) => absent(node, ["name", "address"]),
  BreadcrumbList: (node, resolve) => {
    if (!has(node, "itemListElement")) return ["itemListElement"];
    const items = resolve(node.itemListElement);
    return items.flatMap((item, i) => {
      const target = isNode(item.item) ? item.item : {};
      const missing = absent(item, ["position"]);
      if (!has(item, "name") && !has(target, "name")) missing.push("name");
      // Google uses the page's own URL when the last breadcrumb has no item.
      if (!has(item, "item") && i < items.length - 1) missing.push("item");
      return missing.map((field) => `itemListElement[${i}].${field}`);
    });
  },
};

/** Google reads site-name markup from the home page only. */
const HOME_RULES: Record<string, Rule> = {
  ...RULES,
  WebSite: (node) => absent(node, ["name", "url"]),
};

/** One "Type is missing ..." sentence per incomplete node, for parsed JSON-LD blocks of one page. */
export function missingJsonLdFields(blocks: unknown[], options: { home?: boolean } = {}): string[] {
  const rules = options.home ? HOME_RULES : RULES;
  const nodes = blocks.flatMap(topLevelNodes);

  // The same @id can be described in several places; its properties add up.
  const byId = new Map<string, Node>();
  for (const node of nodes) {
    const id = node["@id"];
    if (typeof id === "string") byId.set(id, { ...byId.get(id), ...node });
  }
  const full = (node: Node): Node => {
    const id = node["@id"];
    return typeof id === "string" ? { ...byId.get(id), ...node } : node;
  };
  const resolve = (value: unknown): Node[] =>
    (Array.isArray(value) ? value : [value]).filter(isNode).map(full).filter((n) => !isReference(n));

  const problems = new Set<string>();
  for (const raw of nodes) {
    const node = full(raw);
    if (isReference(node)) continue;
    for (const type of typesOf(node)) {
      if (!Object.hasOwn(rules, type)) continue;
      const missing = [...new Set(rules[type](node, resolve))];
      if (missing.length > 0) problems.add(`${type} is missing ${missing.join(", ")}.`);
    }
  }
  return [...problems];
}

function missingFromOffer(offer: Node, resolve: (value: unknown) => Node[]): string[] {
  const types = typesOf(offer);
  if (types.includes("AggregateOffer")) {
    return absent(offer, ["lowPrice", "priceCurrency"]).map((f) => `offers.${f}`);
  }
  if (types.length > 0 && !types.includes("Offer")) return [];
  const priced = has(offer, "price") || resolve(offer.priceSpecification).some((spec) => has(spec, "price"));
  return priced ? [] : ["offers.price"];
}

function topLevelNodes(block: unknown): Node[] {
  if (Array.isArray(block)) return block.flatMap(topLevelNodes);
  if (!isNode(block)) return [];
  return block["@graph"] ? [...topLevelNodes(block["@graph"]), block] : [block];
}

function typesOf(node: Node): string[] {
  const type = node["@type"];
  return (Array.isArray(type) ? type : [type])
    .filter((t): t is string => typeof t === "string")
    .map((t) => t.replace(/^(?:https?:\/\/schema\.org\/|schema:)/i, ""));
}

/** True for `{ "@type": "...", "@id": "..." }`, which points at a node described elsewhere. */
function isReference(node: Node): boolean {
  return "@id" in node && Object.keys(node).every((k) => k.startsWith("@"));
}

function isNode(value: unknown): value is Node {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function has(node: Node, key: string): boolean {
  const value = node[key];
  if (value === undefined || value === null) return false;
  if (typeof value === "string") return value.trim() !== "";
  return !Array.isArray(value) || value.length > 0;
}

function absent(node: Node, keys: string[]): string[] {
  return keys.filter((key) => !has(node, key));
}
