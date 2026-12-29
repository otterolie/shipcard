// Keeps release manifests in sync with package.json during `npm version`.
import fs from "node:fs";

const readJson = (rel) => JSON.parse(fs.readFileSync(new URL(`../${rel}`, import.meta.url), "utf8"));
const writeJson = (rel, data) =>
  fs.writeFileSync(new URL(`../${rel}`, import.meta.url), JSON.stringify(data, null, 2) + "\n");

const { version } = readJson("package.json");

const server = readJson("server.json");
server.version = version;
if (Array.isArray(server.packages)) {
  for (const pkg of server.packages) pkg.version = version;
}
writeJson("server.json", server);

for (const file of [".claude-plugin/plugin.json", ".cursor-plugin/plugin.json", "gemini-extension.json"]) {
  const plugin = readJson(file);
  plugin.version = version;
  writeJson(file, plugin);
}

const marketplace = readJson(".claude-plugin/marketplace.json");
if (marketplace.metadata) marketplace.metadata.version = version;
if (Array.isArray(marketplace.plugins)) {
  for (const p of marketplace.plugins) p.version = version;
}
writeJson(".claude-plugin/marketplace.json", marketplace);

console.log(`Synced manifests to ${version}`);
