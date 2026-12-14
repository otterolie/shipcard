import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { detectFramework, inferSiteUrlFromProject } from "../frameworks/detect.js";
import type { FrameworkInfo } from "../types.js";

// Sets up shipcard inside a project so coding agents find it on their own:
// .mcp.json for MCP clients, .agents/skills/shipcard/SKILL.md for skills,
// and an optional short note in AGENTS.md. Safe to run more than once.

export type InitOptions = {
  mcp?: boolean;
  skill?: boolean;
  agents?: boolean;
  config?: boolean;
  ci?: boolean;
  dryRun?: boolean;
};

export type InitAction = {
  file: string;
  status: "created" | "updated" | "unchanged";
  detail: string;
};

export type InitResult = {
  rootDir: string;
  framework: string | null;
  dryRun: boolean;
  actions: InitAction[];
};

const AGENTS_SNIPPET_MARKER = "<!-- shipcard:agent-guide -->";
const AGENTS_SNIPPET = `
${AGENTS_SNIPPET_MARKER}
## Social cards & AI discoverability (shipcard)

Before shipping changes that touch HTML, metadata, \`robots.txt\`, \`sitemap.xml\`, or \`llms.txt\`, run:

\`\`\`bash
npx @otterolie/shipcard . --offline --brief --failures-only
\`\`\`

- Start with \`actions[]\` and edit the \`sourceFiles\` listed for this framework, not build output.
- Replace every bracketed placeholder with real copy and a real \`https://\` production URL.
- Check with the user before unblocking crawlers in \`robots.txt\` or removing \`noindex\`.
`;

const MCP_ENTRY = {
  command: "npx",
  args: ["-y", "@otterolie/shipcard", "mcp"],
};

/**
 * Wire shipcard into a repository for AI coding agents (.mcp.json, .agents/skills/shipcard/SKILL.md,
 * and an optional AGENTS.md note). Idempotent and non-destructive.
 */
export async function initAgentSetup(
  targetDir: string,
  options: InitOptions = {},
): Promise<InitResult> {
  const rootDir = path.resolve(targetDir);
  const dryRun = !!options.dryRun;
  const useDefault = !options.mcp && !options.skill && !options.agents && !options.config && !options.ci;
  const doMcp = useDefault || !!options.mcp;
  const doSkill = useDefault || !!options.skill;
  const doAgents = !!options.agents;
  const doConfig = !!options.config;
  const doCi = !!options.ci;

  const [framework, inferredSiteUrl] = await Promise.all([
    detectFramework(rootDir),
    doConfig || doCi ? inferSiteUrlFromProject(rootDir) : Promise.resolve(null),
  ]);
  const actions: InitAction[] = [];

  if (doMcp) {
    actions.push(await ensureMcpConfig(rootDir, dryRun));
  }
  if (doSkill) {
    actions.push(await ensureSkillFile(rootDir, dryRun));
  }
  if (doAgents) {
    actions.push(await ensureAgentsNote(rootDir, dryRun));
  }
  if (doConfig) {
    actions.push(await ensureConfigFile(rootDir, framework, inferredSiteUrl, dryRun));
  }
  if (doCi) {
    actions.push(await ensureCiWorkflow(rootDir, framework, dryRun));
  }

  return {
    rootDir,
    framework: framework?.name ?? null,
    dryRun,
    actions,
  };
}

async function ensureMcpConfig(rootDir: string, dryRun: boolean): Promise<InitAction> {
  const mcpPath = path.join(rootDir, ".mcp.json");
  const rel = ".mcp.json";
  let existing: Record<string, unknown> = {};
  let existed = false;

  const raw = await fsp.readFile(mcpPath, "utf8").catch(() => null);
  if (raw !== null) {
    existed = true;
    try {
      existing = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      throw new Error(`Existing ${rel} is not valid JSON; please fix it before running shipcard init.`);
    }
  }

  const servers =
    existing.mcpServers && typeof existing.mcpServers === "object" && !Array.isArray(existing.mcpServers)
      ? { ...(existing.mcpServers as Record<string, unknown>) }
      : {};

  if ("shipcard" in servers) {
    return { file: rel, status: "unchanged", detail: "shipcard MCP server already configured" };
  }

  servers.shipcard = MCP_ENTRY;
  const next = JSON.stringify({ ...existing, mcpServers: servers }, null, 2) + "\n";

  if (!dryRun) {
    await fsp.writeFile(mcpPath, next, "utf8");
  }
  return {
    file: rel,
    status: existed ? "updated" : "created",
    detail: "Added shipcard MCP stdio server (npx -y @otterolie/shipcard mcp)",
  };
}

async function ensureSkillFile(rootDir: string, dryRun: boolean): Promise<InitAction> {
  const rel = ".agents/skills/shipcard/SKILL.md";
  const dest = path.join(rootDir, rel);
  const source = resolveBundledSkillPath();
  const content = await fsp.readFile(source, "utf8");

  const current = await fsp.readFile(dest, "utf8").catch(() => null);
  if (current === content) {
    return { file: rel, status: "unchanged", detail: "shipcard agent skill is up to date" };
  }

  if (!dryRun) {
    await fsp.mkdir(path.dirname(dest), { recursive: true });
    await fsp.writeFile(dest, content, "utf8");
  }
  return {
    file: rel,
    status: current === null ? "created" : "updated",
    detail: "Installed shipcard Agent Skill for coding agents",
  };
}

async function ensureAgentsNote(rootDir: string, dryRun: boolean): Promise<InitAction> {
  const rel = "AGENTS.md";
  const agentsPath = path.join(rootDir, rel);
  const current = await fsp.readFile(agentsPath, "utf8").catch(() => null);

  if (current !== null && (current.includes(AGENTS_SNIPPET_MARKER) || current.includes("@otterolie/shipcard"))) {
    return { file: rel, status: "unchanged", detail: "AGENTS.md already references shipcard" };
  }

  const next = current === null ? `# Project Agent Guide\n${AGENTS_SNIPPET}` : `${current.trimEnd()}\n${AGENTS_SNIPPET}`;
  if (!dryRun) {
    await fsp.writeFile(agentsPath, next, "utf8");
  }
  return {
    file: rel,
    status: current === null ? "created" : "updated",
    detail: "Added shipcard pre-ship instructions to AGENTS.md",
  };
}

function defaultBuildTarget(framework?: FrameworkInfo): string {
  switch (framework?.id) {
    case "nextjs-app":
    case "nextjs-pages":
      return "./out";
    case "astro":
    case "vite":
      return "./dist";
    case "nuxt":
      return "./.output/public";
    case "sveltekit":
      return "./build";
    case "hugo":
      return "./public";
    case "eleventy":
      return "./_site";
    default:
      return ".";
  }
}

async function ensureConfigFile(
  rootDir: string,
  framework: FrameworkInfo | undefined,
  siteUrl: string | null,
  dryRun: boolean,
): Promise<InitAction> {
  const rel = "shipcard.config.json";
  const dest = path.join(rootDir, rel);
  const existing = await fsp.readFile(dest, "utf8").catch(() => null);
  if (existing !== null) {
    return { file: rel, status: "unchanged", detail: "shipcard.config.json already exists" };
  }

  const config: Record<string, unknown> = {
    $schema: "./node_modules/@otterolie/shipcard/schema/config.schema.json",
    target: defaultBuildTarget(framework),
    ...(siteUrl ? { siteUrl } : {}),
    offline: true,
    failOn: "fail",
  };
  if (!dryRun) {
    await fsp.writeFile(dest, JSON.stringify(config, null, 2) + "\n", "utf8");
  }
  return {
    file: rel,
    status: "created",
    detail: `Created starter config (target: ${config.target}${siteUrl ? `, siteUrl: ${siteUrl}` : ""})`,
  };
}

async function ensureCiWorkflow(
  rootDir: string,
  framework: FrameworkInfo | undefined,
  dryRun: boolean,
): Promise<InitAction> {
  const rel = ".github/workflows/shipcard.yml";
  const dest = path.join(rootDir, rel);
  const existing = await fsp.readFile(dest, "utf8").catch(() => null);
  if (existing !== null) {
    return { file: rel, status: "unchanged", detail: "shipcard GitHub Actions workflow already exists" };
  }

  const target = defaultBuildTarget(framework);
  const buildStep = framework?.id === "hugo" ? "hugo" : "npm run build";
  const workflow = `name: Social cards (shipcard)

on:
  pull_request:
  push:
    branches: [main]

jobs:
  shipcard:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 22
      - run: npm ci
      - run: ${buildStep}
      - name: Audit social cards and AI discoverability
        run: npx -y @otterolie/shipcard ${target} --offline --format github --fail-on fail
`;
  if (!dryRun) {
    await fsp.mkdir(path.dirname(dest), { recursive: true });
    await fsp.writeFile(dest, workflow, "utf8");
  }
  return {
    file: rel,
    status: "created",
    detail: `Created GitHub Actions workflow auditing ${target}`,
  };
}

function resolveBundledSkillPath(): string {
  const here = path.dirname(fileURLToPath(import.meta.url));
  // Works from both dist/cli/init.js and src/cli/init.ts
  const candidate = path.resolve(here, "../../skills/shipcard/SKILL.md");
  if (fs.existsSync(candidate)) return candidate;
  throw new Error(`Could not locate bundled skill at ${candidate}`);
}
