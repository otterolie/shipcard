import { MAX_HTML_BYTES } from "../limits.js";

/** Read an HTTP response body as UTF-8 text, aborting if it exceeds `maxBytes`. */
export async function readTextBounded(
  response: Response,
  controller: AbortController,
  maxBytes = MAX_HTML_BYTES,
): Promise<string> {
  const declared = Number(response.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) {
    controller.abort();
    throw new Error(`Response exceeds ${Math.round(maxBytes / (1024 * 1024))} MB limit`);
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
        throw new Error(`Response exceeds ${Math.round(maxBytes / (1024 * 1024))} MB limit`);
      }
      chunks.push(value);
    }
    return Buffer.concat(chunks).toString("utf8");
  }

  const text = await response.text();
  if (Buffer.byteLength(text, "utf8") > maxBytes) {
    throw new Error(`Response exceeds ${Math.round(maxBytes / (1024 * 1024))} MB limit`);
  }
  return text;
}
