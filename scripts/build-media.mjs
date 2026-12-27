// Regenerates docs/og.png, docs/logo.png and docs/shipcard-preview.png with headless Chrome.
// The preview is a real audit rendered by renderPreviewHtml(), not a mock-up.
// Run with `npm run media`. Set CHROME_PATH if Chrome is elsewhere.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { audit, renderPreviewHtml } from "../dist/index.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CHROME = process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const FONT = path.join(ROOT, "scripts/fonts/rethink-sans-latin.woff2");

const work = fs.mkdtempSync(path.join(os.tmpdir(), "shipcard-media-"));
const fontFace = `@font-face { font-family: "Rethink Sans"; font-weight: 400 800; src: url("data:font/woff2;base64,${fs.readFileSync(FONT, "base64")}") format("woff2"); }`;

function capture(html, out, { width, height, scale }) {
  const file = path.join(work, `${path.basename(out, ".png")}.html`);
  fs.writeFileSync(file, html);
  execFileSync(
    CHROME,
    [
      "--headless=new",
      "--hide-scrollbars",
      "--default-background-color=00000000",
      "--allow-file-access-from-files",
      `--user-data-dir=${path.join(work, "chrome")}`,
      `--window-size=${width},${height}`,
      `--force-device-scale-factor=${scale}`,
      "--virtual-time-budget=4000",
      `--screenshot=${out}`,
      pathToFileURL(file).href,
    ],
    { stdio: "ignore", timeout: 60_000 },
  );
  console.log(`Wrote ${path.relative(ROOT, out)}`);
}

try {
  const og = path.join(ROOT, "docs/og.png");
  capture(ogHtml(), og, { width: 1200, height: 630, scale: 1 });

  const logo = fs.readFileSync(path.join(ROOT, "docs/logo.svg"), "utf8");
  capture(
    `<!doctype html><style>body{margin:0}svg{display:block;width:512px;height:512px}</style>${logo}`,
    path.join(ROOT, "docs/logo.png"),
    { width: 512, height: 512, scale: 1 },
  );

  const dist = path.join(work, "dist");
  fs.mkdirSync(dist);
  fs.copyFileSync(og, path.join(dist, "og.png"));
  for (const [name, body] of Object.entries(sampleSite())) fs.writeFileSync(path.join(dist, name), body);
  process.chdir(work);
  const report = await audit("./dist", { offline: true });
  report.target.input = "./dist";
  const html = renderPreviewHtml(report, { embedLocalImages: true });
  capture(html, path.join(ROOT, "docs/shipcard-preview.png"), { width: 1260, height: 1180, scale: 1.5 });
} finally {
  process.chdir(ROOT);
  fs.rmSync(work, { recursive: true, force: true });
}

function sampleSite() {
  const url = "https://shipcard.example/";
  const title = "shipcard: check link previews before you deploy";
  const description = "Audit Open Graph, X cards, robots.txt, sitemaps, llms.txt, and JSON-LD straight from your built HTML.";
  return {
    "index.html": `<!doctype html><html lang="en"><head><title>${title}</title>
      <meta property="og:title" content="${title}"><meta property="og:description" content="${description}">
      <meta property="og:image" content="${url}og.png"><meta property="og:image:alt" content="shipcard">
      <meta property="og:url" content="${url}"><meta name="twitter:card" content="summary_large_image">
      <link rel="canonical" href="${url}">
      <script type="application/ld+json">{"@context":"https://schema.org","@type":"WebSite","name":"shipcard","url":"${url}"}</script>
      </head><body><h1>shipcard</h1></body></html>`,
    "robots.txt": `User-agent: *\nAllow: /\nSitemap: ${url}sitemap.xml\n`,
    "sitemap.xml": `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>${url}</loc></url></urlset>`,
    "llms.txt": `# shipcard\n\n> ${description}\n\n- [Home](${url})\n`,
  };
}

function ogHtml() {
  return `<!doctype html><meta charset="utf-8"><style>${fontFace}
  * { box-sizing: border-box; margin: 0; }
  body { width: 1200px; height: 630px; overflow: hidden; background: #0b4635; color: #fff; font-family: "Rethink Sans", system-ui, sans-serif; -webkit-font-smoothing: antialiased; }
  main { display: grid; grid-template-columns: 1fr 432px; gap: 64px; height: 100%; padding: 60px 64px; }
  .copy { display: flex; flex-direction: column; justify-content: space-between; }
  .brand { font-size: 40px; font-weight: 800; letter-spacing: -0.03em; }
  h1 { font-size: 78px; font-weight: 800; line-height: 1.02; letter-spacing: -0.035em; }
  .cmd { align-self: flex-start; padding: 15px 22px; border-radius: 12px; background: #ffbd2e; color: #0c2a21; font: 600 25px ui-monospace, Menlo, monospace; }
  .cards { display: flex; flex-direction: column; justify-content: center; gap: 28px; }
  .card { overflow: hidden; border-radius: 16px; background: #fff; color: #16191c; }
  .card p { padding: 0 20px; }
  .host { padding-top: 14px !important; color: #5b6570; font-size: 18px; }
  .title { padding-bottom: 17px !important; font-size: 24px; font-weight: 700; }
  .broken { background: #07382a; color: #cfe5db; }
  .broken .host { color: #cfe5db; }
  .good { box-shadow: 0 22px 64px -6px rgb(255 189 46 / .32); }
  .art { display: grid; place-items: center; height: 226px; background: #cfe5db; color: #0b4635; font-size: 66px; font-weight: 800; letter-spacing: -0.04em; }
  </style><main>
    <div class="copy"><div class="brand">shipcard</div><h1>Catch broken link cards before you deploy</h1><div class="cmd">npx @otterolie/shipcard</div></div>
    <div class="cards">
      <div class="card broken"><p class="host">your-site.com</p><p class="title">Vite App</p></div>
      <div class="card good"><div class="art">Your launch</div><p class="host">your-site.com</p><p class="title">A card worth clicking</p></div>
    </div>
  </main>`;
}
