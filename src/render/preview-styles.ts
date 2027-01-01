/**
 * Styles for the --preview report, matching shipcard.blendlines.com: a painted
 * green front, white working ground, hairline rows, and cards that look like
 * the app they simulate. The report stays one offline file, so it names the
 * site's typeface but does not embed it.
 */
export const PREVIEW_STYLES = `
:root {
  --front: #0b4635;
  --on-front: #ffffff;
  --on-front-soft: #cfe5db;
  --lamp: #ffbd2e;
  --gold-bg: linear-gradient(135deg, #fff3bf 0%, #f5be3b 38%, #ffe07d 66%, #c88412 100%);
  --gold-border: #b8780a;
  --gold-ink: #2b1a00;
  --bg: #ffffff;
  --tint: #edf5f1;
  --line: #cddcd5;
  --ink: #0c2a21;
  --muted: #4a6359;
  --link: #0b5c43;
  --pass: #0b6b45;
  --warn: #875000;
  --fail: #b3261e;
  --code-bg: #0c2a21;
  --code-fg: #eaf4ef;
  --mock-bg: #ffffff;
  --mock-alt: #f0f2f5;
  --mock-line: #d5dade;
  --mock-ink: #16191c;
  --mock-muted: #5b6570;
  --mock-link: #1264a3;
  --radius: 14px;
  --radius-sm: 9px;
  --sans: "Rethink Sans", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
  --mono: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  color-scheme: light;
}
*, *::before, *::after { box-sizing: border-box; }
body { margin: 0; background: var(--bg); color: var(--ink); font: 400 16px/1.5 var(--sans); -webkit-font-smoothing: antialiased; }
h1, h2, h3, p, dl, dd, ol, ul { margin: 0; }
ol, ul { padding: 0; list-style: none; }
code { font-family: var(--mono); font-size: 0.88em; }
a { color: var(--link); text-underline-offset: 3px; }
:focus-visible { outline: 3px solid var(--link); outline-offset: 2px; border-radius: 4px; }
.container { width: 100%; max-width: 1248px; margin-inline: auto; padding-inline: 24px; }
.muted { color: var(--muted); }

.front { background: var(--front); color: var(--on-front); }
.topbar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 4px 24px; padding-block: 20px; }
.brand { font-size: 26px; font-weight: 800; letter-spacing: -0.03em; }
.run { display: flex; flex-wrap: wrap; gap: 4px 20px; color: var(--on-front-soft); font-size: 15px; }
.headline { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: end; gap: 24px 48px; padding-block: 20px 44px; }
.headline h1 { font-size: 40px; font-weight: 800; line-height: 1.08; letter-spacing: -0.03em; text-wrap: balance; }
.target { margin-top: 12px; color: var(--on-front-soft); font-size: 17px; overflow-wrap: anywhere; }
.access { display: flex; gap: 9px; margin-top: 14px; font-size: 17px; }
.access .icon { margin-top: 0.3em; }
.access strong { font-weight: 600; }
.gold-banner { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; margin-top: 14px; font-size: 17px; }
.gold-tag { display: inline-flex; align-items: center; gap: 5px; padding: 3px 11px 3px 9px; border: 1px solid var(--gold-border); border-radius: 999px; background: var(--gold-bg); color: var(--gold-ink); font-size: 14px; font-weight: 800; letter-spacing: 0.02em; line-height: 1.3; box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.72), 0 1px 3px rgba(0, 0, 0, 0.28); }
.gold-next .icon { color: var(--lamp); }
.score-label { margin-top: 18px; color: var(--on-front-soft); font-size: 17px; font-weight: 600; text-align: right; }
.score { font-size: 112px; font-weight: 800; line-height: 0.8; letter-spacing: -0.04em; font-variant-numeric: tabular-nums; }

.panel { margin-top: 32px; padding: 20px 24px; border-radius: var(--radius); background: var(--tint); }
.panel h2 { font-size: 17px; font-weight: 600; }
.states { display: flex; flex-wrap: wrap; gap: 8px 32px; margin-top: 8px; }
.panel .notes { margin-top: 14px; }

.icon { flex: none; }
.state { display: inline-flex; align-items: flex-start; gap: 7px; font-weight: 600; }
.state .icon { margin-top: 0.25em; }
.tone-pass { color: var(--pass); }
.tone-warn { color: var(--warn); }
.tone-fail { color: var(--fail); }
.tone-info { color: var(--muted); }

.page { padding-top: 44px; }
.page + .page { margin-top: 56px; border-top: 1px solid var(--line); }
.page-head { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: 6px 24px; margin-bottom: 28px; }
.page-head h2 { min-width: 0; font-size: 28px; font-weight: 800; line-height: 1.15; letter-spacing: -0.025em; overflow-wrap: anywhere; }

.preview-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 44px 32px; align-items: start; }
.platform { min-width: 0; }
.platform-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 12px; }
.platform-head h3 { font-size: 17px; font-weight: 600; line-height: 1.35; }
.platform-head .state { align-items: center; font-size: 15px; white-space: nowrap; }
.platform-head .icon { margin-top: 0; }
.details { margin-top: 12px; font-size: 14px; }
.details div { display: grid; grid-template-columns: 88px minmax(0, 1fr); gap: 8px; padding-block: 5px; }
.details div + div { border-top: 1px solid var(--line); }
.details dt { color: var(--muted); }
.details dd { display: flex; flex-wrap: wrap; align-items: baseline; gap: 2px 8px; }
.details .flag { font-weight: 600; }
.notes { display: grid; gap: 6px; margin-top: 10px; }
.note { display: flex; gap: 8px; font-size: 15px; line-height: 1.4; }
.note .icon { margin-top: 2px; }
.note span { min-width: 0; overflow-wrap: anywhere; }

.mock { display: flex; flex-direction: column; overflow: hidden; border: 1px solid var(--mock-line); border-radius: 12px; background: var(--mock-bg); color: var(--mock-ink); }
.mock-media { overflow: hidden; aspect-ratio: 1.91; background: var(--mock-alt); }
.mock-media img { display: block; width: 100%; height: 100%; object-fit: cover; }
.mock-body { min-width: 0; padding: 0.8em 1em 0.95em; }
.mock-host { overflow: hidden; color: var(--mock-muted); font-size: 0.8125em; text-overflow: ellipsis; white-space: nowrap; }
.mock-title, .mock-desc { display: -webkit-box; overflow: hidden; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow-wrap: anywhere; }
.mock-title { font-weight: 600; line-height: 1.3; }
.mock-desc { margin-top: 3px; color: var(--mock-muted); font-size: 0.875em; line-height: 1.4; }
.mock-side { flex-direction: row; }
.mock-side .mock-media { flex: 0 0 34%; aspect-ratio: 1; }
.mock-side .mock-body { flex: 1; align-self: center; }
.mock-none { padding: 20px 16px; border-style: dashed; color: var(--mock-muted); }

.mock-meta .mock-body { background: var(--mock-alt); }
.mock-meta .mock-host { text-transform: uppercase; }
.mock-linkedin .mock-body { display: flex; flex-direction: column; }
.mock-linkedin .mock-host { order: 2; margin-top: 3px; }
.mock-linkedin.has-img .mock-desc, .mock-x.has-img:not(.mock-side) .mock-desc { display: none; }
.mock-slack, .mock-discord, .mock-telegram { flex-direction: column-reverse; }
.mock-slack .mock-media, .mock-discord .mock-media, .mock-telegram .mock-media { flex: none; margin: 0 1em 1em; border-radius: 8px; }
.mock-slack.mock-side, .mock-discord.mock-side, .mock-telegram.mock-side { flex-direction: row-reverse; }
.mock-slack.mock-side .mock-media, .mock-discord.mock-side .mock-media, .mock-telegram.mock-side .mock-media { width: 22%; margin: 1em 1em 1em 0; }
.mock-slack .mock-host { color: var(--mock-ink); font-weight: 600; }
.mock-slack .mock-title { color: var(--mock-link); }
.mock-discord { background: #2b2d31; color: #dbdee1; }
.mock-discord .mock-host, .mock-discord .mock-desc { color: #c4c9ce; }
.mock-discord .mock-title { color: #3fb8ff; }
.mock-telegram .mock-host { color: var(--mock-link); font-weight: 600; }
.mock-whatsapp { background: #d9fdd3; color: #111b21; }
.mock-whatsapp .mock-body { display: flex; flex-direction: column; }
.mock-whatsapp .mock-host { order: 3; margin-top: 3px; }
.mock-whatsapp .mock-host, .mock-whatsapp .mock-desc { color: #48594f; }
.mock-imessage { border-radius: 18px; background: var(--mock-alt); }
.mock-imessage .mock-body { display: flex; flex-direction: column; }
.mock-imessage .mock-host { order: 2; margin-top: 2px; }
.mock-imessage .mock-desc { display: none; }

.fixes { margin-top: 48px; }
.fixes-head { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: 4px 24px; margin-bottom: 16px; }
.fixes-head h3 { font-size: 22px; font-weight: 800; letter-spacing: -0.02em; }
.fix { display: grid; grid-template-columns: 96px minmax(0, 1fr); gap: 24px; padding-block: 20px; border-top: 1px solid var(--line); }
.fix-pts { font-size: 34px; font-weight: 800; line-height: 1; letter-spacing: -0.03em; font-variant-numeric: tabular-nums; }
.fix-pts.tip { padding-top: 3px; color: var(--muted); font-size: 17px; font-weight: 600; letter-spacing: 0; }
.fix h4 { margin: 0; font-size: 17px; font-weight: 600; line-height: 1.35; }
.fix p { max-width: 72ch; margin-top: 4px; color: var(--muted); }
.code-block { margin: 12px 0 0; padding: 14px 16px; overflow-x: auto; border-radius: var(--radius-sm); background: var(--code-bg); color: var(--code-fg); font: 14px/1.55 var(--mono); white-space: pre; }
.fix-bundle { padding-top: 16px; border-top: 1px solid var(--line); }
.fix-bundle summary { cursor: pointer; font-weight: 600; }
.refresh-links { margin-top: 28px; color: var(--muted); }

.footer { margin-top: 72px; padding-block: 28px; background: var(--tint); color: var(--muted); }

@media (max-width: 960px) {
  .preview-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
@media (max-width: 640px) {
  .container { padding-inline: 18px; }
  .headline { grid-template-columns: minmax(0, 1fr); padding-block: 12px 32px; }
  .headline h1 { font-size: 32px; }
  .score { font-size: 88px; }
  .score-label { text-align: left; }
  .preview-grid { grid-template-columns: minmax(0, 1fr); }
  .fix { grid-template-columns: minmax(0, 1fr); gap: 8px; }
}
@media print {
  .front, .mock, .code-block { print-color-adjust: exact; -webkit-print-color-adjust: exact; }
}
`;
