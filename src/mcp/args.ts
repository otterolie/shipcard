// Checks tool arguments against the tool's input schema. A misspelled argument
// must fail loudly: ignoring it would audit the wrong folder and look like success.

type PropertySchema = { type: string; enum?: readonly string[]; items?: { type: string } };
export type InputSchema = {
  required?: readonly string[];
  properties: Record<string, PropertySchema>;
};

/** What is wrong with the arguments and how to fix it, or null when they are valid. */
export function argumentProblem(args: Record<string, unknown>, schema: InputSchema): string | null {
  const known = Object.keys(schema.properties);
  const unknown = Object.keys(args).filter((key) => !known.includes(key));
  if (unknown.length > 0) {
    return `Unknown argument${unknown.length > 1 ? "s" : ""}: ${unknown.join(", ")}. Valid arguments: ${known.join(", ")}.`;
  }
  for (const key of schema.required ?? []) {
    if (args[key] === undefined || args[key] === null) return `${key} is required.`;
  }
  for (const [key, value] of Object.entries(args)) {
    // Some clients send null for optional arguments they leave out.
    if (value === undefined || value === null) continue;
    const property = schema.properties[key];
    if (!matchesType(value, property)) {
      const kind = property.items ? `array of ${property.items.type}s` : property.type;
      return `${key} must be ${/^[aeiou]/.test(kind) ? "an" : "a"} ${kind}.`;
    }
  }
  return null;
}

function matchesType(value: unknown, property: PropertySchema): boolean {
  if (property.type === "array") {
    return Array.isArray(value) && value.every((v) => typeof v === property.items?.type);
  }
  if (property.type === "integer") return Number.isInteger(value);
  return typeof value === property.type;
}
