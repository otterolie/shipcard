import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defaultBuildDirForFramework, detectFramework, inferSiteUrlFromProject } from "../frameworks/detect.js";
import type { FrameworkInfo } from "../types.js";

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
## Link previews and search access (shipcard)

After changing HTML, metadata, \`robots.txt\`, \`sitemap.xml\`, or \`llms.txt\`, build the site and run:

\`\`\`bash
npx @otterolie/shipcard . --offline --brief --failures-only
\`\`\`

- Start with \`actions[]\` and edit the \`sourceFiles\` listed for this framework, not build output.
- Replace every bracketed placeholder with real text or the real \`https://\` address.
- Check with the user before unblocking crawlers in \`robots.txt\` or removing \`noindex\`.
`;

const MCP_ENTRY = {
  command: "npx",
  args: ["-y", "@otterolie/shipcard", "mcp"],
};

/**
 * Scaffold shipcard files into a repository (.mcp.json, agent skill, AGENTS.md note,
 * starter shipcard.config.json, and/or GitHub Actions workflow). Safe to run more than once.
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
      const parsed: unknown = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        throw new Error(`Existing ${rel} must be a JSON object; please fix it before running shipcard init.`);
      }
      existing = parsed as Record<string, unknown>;
    } catch (err) {
      if (err instanceof Error && err.message.startsWith(`Existing ${rel}`)) throw err;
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
  // Only `output: "export"` writes ./out. The project folder works for every Next.js build.
  if (!framework || framework.id.startsWith("nextjs")) return ".";
  return defaultBuildDirForFramework(framework);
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
    $schema: "https://otterolie.github.io/shipcard/schema/config.schema.json",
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
  const isHugo = framework?.id === "hugo";
  const installAndBuild = isHugo
    ? "      - run: hugo"
    : "      - run: npm ci\n      - run: npm run build";
  const workflow = `name: Link previews (shipcard)

on:
  pull_request:
  push:
    branches: [main]

permissions:
  contents: read
  pull-requests: write # for the report comment

jobs:
  shipcard:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
      - uses: actions/setup-node@v7
        with:
          node-version: 22
${installAndBuild}
      - uses: otterolie/shipcard-action@v1
        with:
          target: ${target}
          fail-on: fail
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
