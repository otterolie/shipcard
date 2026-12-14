import { DEFAULT_FETCH_TIMEOUT_MS, MAX_HTML_BYTES } from "../limits.js";
import { VERSION } from "../version.js";

/** User-Agent header sent on all shipcard HTTP requests. */
export const USER_AGENT = `shipcard/${VERSION}`;

/** Extract a readable error string from an unknown thrown value. */
export function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/** Read an HTTP response body into a Buffer, aborting if it exceeds `maxBytes`. */
export async function readBoundedBytes(
  response: Response,
  controller: AbortController,
  maxBytes: number,
): Promise<Buffer> {
  const limitMb = Math.round(maxBytes / (1024 * 1024));
  const declared = Number(response.headers?.get?.("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) {
    controller.abort();
    throw new Error(`Response exceeds ${limitMb} MB limit`);
  }

  if (response.body && typeof response.body.getReader === "function") {
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        controller.abort();
        throw new Error(`Response exceeds ${limitMb} MB limit`);
      }
      chunks.push(value);
    }
    return Buffer.concat(chunks);
  }

  const buf =
    typeof response.arrayBuffer === "function"
      ? Buffer.from(await response.arrayBuffer())
      : Buffer.from(await response.text(), "utf8");
  if (buf.byteLength > maxBytes) {
    throw new Error(`Response exceeds ${limitMb} MB limit`);
  }
  return buf;
}

/** Read an HTTP response body as UTF-8 text, aborting if it exceeds `maxBytes`. */
export async function readTextBounded(
  response: Response,
  controller: AbortController,
  maxBytes = MAX_HTML_BYTES,
): Promise<string> {
  const buf = await readBoundedBytes(response, controller, maxBytes);
  return buf.toString("utf8");
}

export type FetchTextOptions = {
  timeoutMs?: number;
  maxBytes?: number;
  accept?: string;
  fetchImpl?: typeof fetch;
};

/**
 * Fetch an HTML document with a timeout, standard User-Agent, Content-Type check,
 * and bounded body read. Throws `NotHtmlError` for non-HTML responses.
 */
export async function fetchHtmlPage(
  url: string,
  options: FetchTextOptions = {},
): Promise<{ html: string; finalUrl: string }> {
  const fetchFn = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? DEFAULT_FETCH_TIMEOUT_MS;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    let response: Response;
    try {
      response = await fetchFn(url, {
        redirect: "follow",
        signal: controller.signal,
        headers: {
          "user-agent": USER_AGENT,
          accept: options.accept ?? "text/html,application/xhtml+xml;q=0.9,*/*;q=0.1",
        },
      });
    } catch (err) {
      throw new Error(`Failed to fetch ${url}: ${describeFetchError(err, { timeoutMs })}`, { cause: err });
    }

    if (!response.ok) {
      throw new Error(`Failed to fetch ${url}: HTTP ${response.status} ${response.statusText}`.trim());
    }

    const finalUrl = response.url || url;
    if (!isHtmlResponse(response)) {
      throw new NotHtmlError(finalUrl, mediaType(response)!);
    }

    const html = await readTextBounded(response, controller, options.maxBytes ?? MAX_HTML_BYTES);
    return { html, finalUrl };
  } finally {
    clearTimeout(timer);
  }
}

/** The media type of a response, lowercased and without parameters, or null when absent. */
export function mediaType(response: Response): string | null {
  return response.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() || null;
}

/**
 * Whether a response can be audited as an HTML page. A missing Content-Type is
 * given the benefit of the doubt; anything else must be HTML or XHTML.
 */
export function isHtmlResponse(response: Response): boolean {
  const type = mediaType(response);
  return type === null || type === "text/html" || type === "application/xhtml+xml";
}

/** Thrown when a URL answers with something other than an HTML page (e.g. /llms.txt). */
export class NotHtmlError extends Error {
  readonly contentType: string;
  constructor(url: string, contentType: string) {
    super(`${url} is ${contentType}, not an HTML page`);
    this.name = "NotHtmlError";
    this.contentType = contentType;
  }
}

const CAUSE_HINTS: Record<string, string> = {
  ENOTFOUND: "the domain name did not resolve; check the spelling and your DNS",
  EAI_AGAIN: "DNS lookup failed temporarily; check your network and try again",
  ECONNREFUSED: "nothing accepted the connection; check that the server is running",
  ECONNRESET: "the server closed the connection",
  ETIMEDOUT: "the connection timed out; check your network, or raise --timeout",
  ENETUNREACH: "the network is unreachable; check your connection",
  EHOSTUNREACH: "the host is unreachable; check your connection",
  UND_ERR_CONNECT_TIMEOUT: "the connection timed out; check your network, or raise --timeout",
  UND_ERR_HEADERS_TIMEOUT: "the server did not respond in time; raise --timeout",
  UND_ERR_SOCKET: "the connection dropped",
  CERT_HAS_EXPIRED: "the server's TLS certificate has expired",
  DEPTH_ZERO_SELF_SIGNED_CERT: "the server uses a self-signed TLS certificate",
  SELF_SIGNED_CERT_IN_CHAIN: "the server's TLS certificate chain is self-signed",
  UNABLE_TO_VERIFY_LEAF_SIGNATURE: "the server's TLS certificate could not be verified",
  ERR_TLS_CERT_ALTNAME_INVALID: "the TLS certificate does not match the host name",
};

type ErrorLike = { name?: unknown; message?: unknown; code?: unknown; cause?: unknown; errors?: unknown; address?: unknown; port?: unknown };

/**
 * Turn a fetch failure into a message that names the cause. Node's fetch throws
 * a bare "fetch failed" and keeps the reason (ETIMEDOUT, ENOTFOUND, or an
 * AggregateError with one error per address) in `err.cause`.
 */
export function describeFetchError(err: unknown, opts: { timeoutMs?: number } = {}): string {
  const e = (err ?? {}) as ErrorLike;
  if (e.name === "AbortError" || e.name === "TimeoutError") {
    return opts.timeoutMs
      ? `timed out after ${opts.timeoutMs} ms (raise --timeout to wait longer)`
      : "timed out (raise --timeout to wait longer)";
  }

  const message = typeof e.message === "string" && e.message ? e.message : String(err);
  const cause = e.cause as ErrorLike | undefined;
  if (!cause || typeof cause !== "object") return message;

  const parts = causeParts(cause);
  if (parts.length === 0) return message;
  const codes = parts.map((p) => p.code).filter((c): c is string => !!c);
  const hint = codes.map((c) => CAUSE_HINTS[c]).find(Boolean);
  const detail = [...new Set(parts.map((p) => p.text))].join("; ");
  if (message.includes(detail)) return message;
  return `${message}: ${detail}${hint ? ` (${hint})` : ""}`;
}

function causeParts(cause: ErrorLike): Array<{ code: string | null; text: string }> {
  // happy-eyeballs: one error per address tried
  if (Array.isArray(cause.errors) && cause.errors.length > 0) {
    return cause.errors.flatMap((sub) => causeParts((sub ?? {}) as ErrorLike));
  }
  const code = typeof cause.code === "string" ? cause.code : null;
  const where =
    typeof cause.address === "string"
      ? ` ${cause.address}${typeof cause.port === "number" ? `:${cause.port}` : ""}`
      : "";
  const msg = typeof cause.message === "string" ? cause.message : "";
  if (code) {
    // Node messages usually start with the code already ("connect ECONNREFUSED 127.0.0.1:443").
    const text = msg && msg.includes(code) ? msg : `${code}${where}${msg ? ` ${msg}` : ""}`;
    return [{ code, text: text.trim() }];
  }
  if (msg) return [{ code: null, text: msg }];
  if (cause.cause && typeof cause.cause === "object") return causeParts(cause.cause as ErrorLike);
  return [];
}
