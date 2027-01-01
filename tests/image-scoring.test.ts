import fs from "node:fs/promises";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { audit, fixesForPage } from "../src/index.js";
import { validateImage } from "../src/image/validate.js";
import { cleanupTempDirs, fakePng, GOOD_PNG, makeTempDir } from "./helpers.js";

afterEach(cleanupTempDirs);

const PAGE = "https://acme.example/";
const html = (image: string) => `<!doctype html><html lang="en"><head><title>Acme Rockets</title>
  <link rel="canonical" href="${PAGE}">
  <meta property="og:title" content="Acme Rockets"><meta property="og:url" content="${PAGE}">
  <meta property="og:description" content="Rockets for every size of launch, built and tested in one place.">
  <meta property="og:image" content="${image}"><meta name="twitter:card" content="summary_large_image">
  </head><body><h1>Acme</h1></body></html>`;

const failWith = (code: string): never => {
  throw new TypeError("fetch failed", { cause: Object.assign(new Error(`getaddrinfo ${code} cdn`), { code }) });
};

async function auditLive(image: string, loadImage: () => Response) {
  const fetchImpl = async (input: string | URL | Request) => {
    const url = String(input);
    if (url === PAGE) return new Response(html(image), { headers: { "content-type": "text/html" } });
    if (/robots\.txt|sitemap|llms\.txt/.test(url)) return new Response("", { status: 404 });
    return loadImage();
  };
  const report = await audit(PAGE, { fetchImpl: fetchImpl as typeof fetch });
  const page = report.pages[0]!;
  return { page, codes: page.warnings.map((w) => w.code), fixes: fixesForPage(page, report) };
}

const pngOfSize = (total: number) => () =>
  new Response(GOOD_PNG, {
    status: 206,
    headers: { "content-type": "image/png", "content-range": `bytes 0-${GOOD_PNG.length - 1}/${total}` },
  });

describe("images that cannot be shown cost points", () => {
  it("fails an image whose host does not exist when the page itself loaded", async () => {
    const { page, codes, fixes } = await auditLive("https://acme.examplehttps://cdn.example/og.png", () => failWith("ENOTFOUND"));
    expect(codes).toContain("og-image-not-found");
    expect(codes).not.toContain("og-image-fetch-error");
    expect(page.score).toBe(70);
    expect(page.coverage).toBe(100);
    expect(fixes.map((f) => f.id)).toContain("fix-og-image-unreachable");
  });

  it("still leaves temporary DNS failures and timeouts unchecked", async () => {
    for (const code of ["EAI_AGAIN", "ETIMEDOUT"]) {
      const { page, codes } = await auditLive("https://cdn.example/og.png", () => failWith(code));
      expect(codes).toContain("og-image-fetch-error");
      expect(page.coverage).toBe(70);
    }
  });

  it("does not blame the site when no live page was fetched, as the machine may be offline", async () => {
    const image = await validateImage("https://cdn.example/og.png", {
      baseDir: "/tmp",
      fetchImpl: (async () => failWith("ENOTFOUND")) as typeof fetch,
    });
    expect(image.warnings.map((w) => w.code)).toContain("og-image-fetch-error");
  });

  it("takes the image-readable points for an image over 5 MB and gives one fix", async () => {
    const { page, codes, fixes } = await auditLive("https://cdn.example/og.png", pngOfSize(9 * 1024 * 1024));
    expect(codes).toContain("og-image-too-large");
    expect(page.score).toBe(85);
    expect(page.status).toBe("warn");
    expect(fixes.filter((f) => f.weight > 0).map((f) => [f.id, f.weight])).toEqual([["fix-og-image-too-large", 15]]);
  });

  it("takes 5 points for an image WhatsApp may skip, up to 5 MB", async () => {
    for (const size of [600 * 1024 + 1, 5 * 1024 * 1024]) {
      const { page, fixes } = await auditLive("https://cdn.example/og.png", pngOfSize(size));
      expect(page.score).toBe(95);
      expect(fixes.filter((f) => f.weight > 0).map((f) => [f.id, f.weight])).toEqual([["fix-og-image-whatsapp-size", 5]]);
    }
    expect((await auditLive("https://cdn.example/og.png", pngOfSize(600 * 1024))).page.score).toBe(100);
  });

  it.each([
    [1200, 630, 100],
    [1200, 600, 98],
    [1024, 537, 95],
    [600, 315, 95],
    [500, 262, 90],
  ])("scores a %ix%i image by how close it is to 1200x630", async (width, height, score) => {
    const load = () => new Response(fakePng(width, height), { headers: { "content-type": "image/png" } });
    expect((await auditLive("https://cdn.example/og.png", load)).page.score).toBe(score);
  });
});

// Windows has no POSIX file modes, and root can read everything.
it.skipIf(process.platform === "win32" || process.getuid?.() === 0)("says when an image exists but may not be read", async () => {
  const dir = await makeTempDir("shipcard-noperm-");
  await fs.writeFile(path.join(dir, "og.png"), GOOD_PNG, { mode: 0o000 });
  const image = await validateImage("/og.png", { baseDir: dir });
  expect(image.warnings.map((w) => w.message).join()).toContain("does not have permission to read it");
});
