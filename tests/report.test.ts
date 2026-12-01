import fs from "node:fs/promises";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { auditFolder, renderPreviewHtml, renderTerminal } from "../src/index.js";
import { cleanupTempDirs, makeTempDir } from "./helpers.js";

afterEach(cleanupTempDirs);

describe("duplicate titles and descriptions across pages", () => {
  it("flags pages sharing identical title or description in folder audits", async () => {
    const dir = await makeTempDir("shipcard-dupes-");
    for (const name of ["index.html", "about.html", "pricing.html"]) {
      await fs.writeFile(
        path.join(dir, name),
        `<html><head>
          <title>Acme Corp</title>
          <meta property="og:title" content="Acme Corp" />
          <meta property="og:description" content="Same description everywhere" />
        </head></html>`,
      );
    }

    const report = await auditFolder(dir, { validateImages: false });
    expect(report.siteWarnings?.some((w) => w.code === "duplicate-site-title")).toBe(true);
    expect(report.siteWarnings?.some((w) => w.code === "duplicate-site-description")).toBe(true);

    const terminal = renderTerminal(report, { color: false });
    expect(terminal).toContain("Site issues:");
    expect(terminal).toContain('3 pages share the same title: "Acme Corp"');

    const preview = renderPreviewHtml(report);
    expect(preview).toContain("Site-wide issues");
  });
});
