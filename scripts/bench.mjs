import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { audit } from "../dist/index.js";

const PAGES = Number(process.env.BENCH_PAGES ?? 1000);

function makePng(width, height) {
  const buf = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(buf, 0);
  buf.writeUInt32BE(13, 8);
  buf.write("IHDR", 12, "ascii");
  buf.writeUInt32BE(width, 16);
  buf.writeUInt32BE(height, 20);
  buf[24] = 8;
  buf[25] = 2;
  return buf;
}

const dir = await fs.mkdtemp(path.join(os.tmpdir(), "shipcard-bench-"));
try {
  await fs.writeFile(path.join(dir, "og.png"), makePng(1200, 630));
  await fs.writeFile(path.join(dir, "robots.txt"), "User-agent: *\nAllow: /\nSitemap: https://bench.example/sitemap.xml\n");
  await fs.writeFile(path.join(dir, "sitemap.xml"), "<urlset></urlset>");
  await fs.writeFile(path.join(dir, "llms.txt"), "# Bench\n> Benchmark fixture site.\n## Pages\n- [Home](https://bench.example/)\n");

  const BATCH = 64;
  for (let start = 0; start < PAGES; start += BATCH) {
    const writes = [];
    for (let i = start; i < Math.min(start + BATCH, PAGES); i++) {
      const html = `<!doctype html><html lang="en"><head>
        <title>Bench Page ${i} | Acme</title>
        <meta property="og:title" content="Bench Page ${i} | Acme" />
        <meta property="og:description" content="Benchmark page number ${i} with a realistic description length for auditing." />
        <meta property="og:image" content="https://bench.example/og.png" />
        <meta property="og:image:alt" content="Bench preview ${i}" />
        <meta name="twitter:card" content="summary_large_image" />
        <link rel="canonical" href="https://bench.example/page-${i}.html" />
        <script type="application/ld+json">{"@context":"https://schema.org","@type":"WebPage","name":"Page ${i}"}</script>
      </head><body><main><h1>Page ${i}</h1></main></body></html>`;
      writes.push(fs.writeFile(path.join(dir, `page-${i}.html`), html));
    }
    await Promise.all(writes);
  }

  const start = performance.now();
  const report = await audit(dir, { offline: true });
  const elapsedMs = performance.now() - start;
  const pagesPerSec = Math.round((report.summary.pagesScanned / elapsedMs) * 1000);

  console.log(
    `Audited ${report.summary.pagesScanned} offline pages in ${elapsedMs.toFixed(1)} ms (${pagesPerSec} pages/s, score ${report.summary.score}/100)`,
  );

  if (process.env.BENCH_MAX_MS !== undefined) {
    const maxMs = Number(process.env.BENCH_MAX_MS);
    if (!Number.isFinite(maxMs) || maxMs <= 0) {
      console.error(`Invalid BENCH_MAX_MS: "${process.env.BENCH_MAX_MS}"`);
      process.exitCode = 1;
    } else if (elapsedMs > maxMs) {
      console.error(`Benchmark exceeded ${maxMs} ms budget (${elapsedMs.toFixed(1)} ms)`);
      process.exitCode = 1;
    }
  }
} finally {
  await fs.rm(dir, { recursive: true, force: true });
}
