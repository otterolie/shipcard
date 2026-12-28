import fs from "node:fs/promises";

/** Written near the top of every --preview report, so folder audits can tell it from the site's own pages. */
export const PREVIEW_MARKER = '<meta name="generator" content="shipcard-preview">';

const HEAD_BYTES = 256;

/** True for an HTML file that shipcard --preview wrote, whatever it is called. */
export async function isPreviewFile(file: string): Promise<boolean> {
  let handle;
  try {
    handle = await fs.open(file, "r");
    const { buffer, bytesRead } = await handle.read(Buffer.alloc(HEAD_BYTES), 0, HEAD_BYTES, 0);
    return buffer.toString("utf8", 0, bytesRead).includes(PREVIEW_MARKER);
  } catch {
    // Unreadable files stay in the list, so the audit reports them.
    return false;
  } finally {
    await handle?.close();
  }
}
