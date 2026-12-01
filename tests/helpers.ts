import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";

export const execFileAsync = promisify(execFile);

/** The built CLI. `npm test` builds it first (see the pretest script). */
export const CLI_PATH = path.resolve("dist/cli/main.js");

const tempDirs: string[] = [];

/** Make a temp dir that cleanupTempDirs removes. Call `afterEach(cleanupTempDirs)` in the test file. */
export async function makeTempDir(prefix: string): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

export async function cleanupTempDirs(): Promise<void> {
  while (tempDirs.length > 0) {
    await fs.rm(tempDirs.pop()!, { recursive: true, force: true });
  }
}

/** A real 1x1 PNG. */
export const TINY_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

/** A PNG header with the given size. image-size reads the dimensions from it. */
export function fakePng(width: number, height: number): Buffer {
  const buf = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(buf, 0);
  buf.writeUInt32BE(13, 8); // IHDR length
  buf.write("IHDR", 12, "ascii");
  buf.writeUInt32BE(width, 16);
  buf.writeUInt32BE(height, 20);
  buf[24] = 8; // bit depth
  buf[25] = 2; // colour type (RGB)
  return buf;
}

export const GOOD_PNG = fakePng(1200, 630);
export const SQUARE_PNG = fakePng(1200, 1200);

export const SAMPLE_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630"><rect width="1200" height="630" fill="#000"/></svg>`;

export const minimalHtml = `<!doctype html>
<html><head>
  <title>Hello from Example</title>
  <meta property="og:title" content="Hello from Example" />
  <meta property="og:description" content="A small test page that Example uses to check its social preview tags." />
  <meta property="og:image" content="./og.png" />
  <meta name="twitter:card" content="summary_large_image" />
  <link rel="canonical" href="https://example.com/" />
</head><body></body></html>`;

/** A small site: two pages, an image, and a node_modules page that should be skipped. */
export async function tempSite(): Promise<string> {
  const dir = await makeTempDir("shipcard-");
  await fs.mkdir(path.join(dir, "blog"), { recursive: true });
  await fs.mkdir(path.join(dir, "node_modules", "pkg"), { recursive: true });
  await fs.writeFile(path.join(dir, "index.html"), minimalHtml);
  await fs.writeFile(path.join(dir, "blog", "post.html"), minimalHtml);
  await fs.writeFile(path.join(dir, "node_modules", "pkg", "ignored.html"), minimalHtml);
  await fs.writeFile(path.join(dir, "og.png"), TINY_PNG);
  return dir;
}
