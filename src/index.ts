export { audit } from "./audit/index.js";
export { extractMeta, extractMetaWithStats, type MetaExtraction } from "./meta/extract.js";
export {
  scorePage,
  statusFromScore,
  pageStatus,
  hasDuplicateCoreTags,
  findDuplicateCoreTags,
  type ScoreOptions,
} from "./scoring/score.js";
export { isValidTwitterCard } from "./meta/twitter-card.js";
export { assessImage, validateImage, type ImageAssessment } from "./image/validate.js";
export { auditHtml } from "./audit/html.js";
export { auditUrl } from "./audit/url.js";
export { auditFolder, NoHtmlFilesError } from "./audit/folder.js";
export { auditSitemap, auditUrls } from "./audit/sitemap.js";
export { parseSitemapXml } from "./discovery/sitemap-xml.js";
export { describeFetchError, NotHtmlError } from "./util/http.js";
export { renderTerminal, type RenderTerminalOptions } from "./render/terminal.js";
export { summarize } from "./audit/summarize.js";
export { GOLD_CODES, goldGaps, goldStatus } from "./audit/gold.js";
export { SEARCH_ACCESS_LABELS } from "./audit/verdict.js";
export { platformPreviews } from "./platforms/preview.js";
export { renderPreviewHtml } from "./render/preview-html.js";
export {
  SCHEMA_VERSION,
  toBriefReport,
  toJsonReport,
  type BriefIssue,
  type BriefPage,
  type BriefReport,
  type ImageSpec,
  type JsonAction,
  type JsonPage,
  type JsonReport,
  type JsonReportOptions,
} from "./render/json.js";
export {
  compareReports,
  evaluateBaseline,
  renderBaselineSummary,
  renderDiffSummary,
  type BaselineResult,
  type IssueKey,
  type PageDelta,
  type ReportDiff,
} from "./audit/compare.js";
export {
  renderGithubAnnotations,
  renderPrComment,
  renderSarif,
  type CiRenderOptions,
  type PrCommentOptions,
  type SarifLog,
} from "./render/ci.js";
export {
  detectFramework,
  inferSiteUrlFromProject,
  ogImageHint,
  sourceFilesForPage,
} from "./frameworks/detect.js";
export { fixBundle, fixesForPage } from "./fixes/suggest.js";
export { applyFixes } from "./fixes/apply.js";
export {
  fixSite,
  unifiedDiff,
  type FixPageOutcome,
  type FixSiteOptions,
  type FixSiteResult,
} from "./fixes/run.js";
export {
  generateLlmsTxt,
  type GenerateLlmsOptions,
  type GenerateLlmsResult,
} from "./generators/llms.js";
export {
  generateOgImage,
  OG_THEMES,
  renderOgImageSvg,
  renderSvgToPng,
  type GenerateOgImageOptions,
  type GenerateOgImageResult,
  type OgImageSvgInput,
  type OgTheme,
} from "./generators/og-image.js";
export {
  shrinkImage,
  type ShrinkFormat,
  type ShrinkImageOptions,
  type ShrinkImageResult,
} from "./generators/shrink.js";
export { publicPageUrl, refreshLinks, type RefreshLink } from "./platforms/refresh.js";
export type { Fix, FixCategory } from "./fixes/types.js";
export {
  CONFIG_FILENAME,
  ConfigError,
  loadConfig,
  validateConfig,
  type ConfigFormat,
  type LoadedConfig,
  type ShipcardConfig,
} from "./config/load.js";
export {
  checkPageSignals,
  checkSite,
  discoverSite,
  llmsTxtProblems,
  pageUrlPath,
  parseXRobotsTag,
} from "./discovery/index.js";
export {
  BOT_PRESETS,
  formatBotHttpError,
  resolveBotUserAgent,
  resolveUserAgent,
  type BotPreset,
  type ResolvedBot,
} from "./util/bots.js";
export { CRAWLERS, type Crawler, type CrawlerPurpose } from "./discovery/crawlers.js";
export { isAllowed, parseRobotsTxt, type RobotsTxt } from "./discovery/robots.js";
export {
  CODES,
  issue,
  lookupCode,
  type CodeInfo,
  type CodeLookupResult,
  type WarningCode,
} from "./codes.js";
export { initAgentSetup, type InitAction, type InitOptions, type InitResult } from "./cli/init.js";
export {
  handleMcpMessage,
  MCP_TOOLS,
  runMcpServer,
  type JsonRpcRequest,
  type JsonRpcResponse,
} from "./mcp/server.js";
export {
  ShipcardGateError,
  type PluginAuditOutcome,
  type ShipcardPluginOptions,
} from "./integrations/shared.js";
export { VERSION as version } from "./version.js";
export { OUTPUT_FORMATS, PLATFORMS } from "./types.js";
export type {
  AuditOptions,
  AuditReport,
  BlockedCrawler,
  CardLayout,
  CheckResult,
  CheckStatus,
  ConfigOverride,
  Discoverability,
  FrameworkId,
  FrameworkInfo,
  Gold,
  ImageAudit,
  OutputFormat,
  PageReport,
  PageSignalSummary,
  PageStatus,
  Platform,
  PlatformConfig,
  PlatformField,
  PlatformImage,
  PlatformPreview,
  SearchAccess,
  SearchAccessStatus,
  Severity,
  SiteWarning,
  SkippedPage,
  SocialMeta,
  TargetType,
  Warning,
} from "./types.js";
