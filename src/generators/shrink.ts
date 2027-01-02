import fsp from "node:fs/promises";
import path from "node:path";
import { assessImage, type ImageAssessment } from "../image/validate.js";
import { RECOMMENDED_IMAGE_WIDTH, WHATSAPP_MAX_IMAGE_BYTES } from "../limits.js";
import { importOptional } from "../util/optional.js";

export type ShrinkFormat = "jpeg" | "webp";

export type ShrinkImageOptions = {
  /** Output file path, ending in .jpg, .jpeg or .webp. Defaults to `<name>-og.<ext>` next to the input file. */
  output?: string;
  /** Maximum width in pixels (aspect ratio preserved, never enlarged). Default: 1200. */
  width?: number;
  /** Target maximum file size in bytes. Default: 600 KB (WhatsApp safe). */
  maxBytes?: number;
  /** Output format: "jpeg" (widest compatibility) or "webp". Defaults to the one `output` ends in, else "jpeg". */
  format?: ShrinkFormat;
  /** Overwrite an existing output file, which may be the input itself. Default: false. */
  force?: boolean;
};

export type ShrinkImageResult = {
  inputPath: string;
  outputPath: string;
  format: ShrinkFormat;
  beforeBytes: number;
  afterBytes: number;
  savedBytes: number;
  width: number;
  height: number;
  quality: number;
  meetsMaxBytes: boolean;
  assessment: ImageAssessment;
};

type SharpInstance = {
  rotate(): SharpInstance;
  resize(options: { width?: number; withoutEnlargement?: boolean }): SharpInstance;
  flatten(options: { background: string }): SharpInstance;
  jpeg(options: { quality: number; mozjpeg?: boolean }): SharpInstance;
  webp(options: { quality: number }): SharpInstance;
  toBuffer(options: { resolveWithObject: true }): Promise<{ data: Buffer; info: { width: number; height: number } }>;
};

type SharpModule = (input: Buffer) => SharpInstance;

const QUALITIES = [84, 76, 68, 58, 48, 38] as const;

/** The format a file name stands for, or undefined for one that shrinkImage cannot write. */
function formatOf(file: string | undefined): ShrinkFormat | undefined {
  const ext = file && path.extname(file).toLowerCase();
  if (ext === ".webp") return "webp";
  return ext === ".jpg" || ext === ".jpeg" ? "jpeg" : undefined;
}

/**
 * Resize and compress a local og:image asset so it stays under WhatsApp's 600 KB limit.
 * Uses the project's own `sharp`, which shipcard does not install because most runs never need it.
 */
export async function shrinkImage(
  inputFile: string,
  options: ShrinkImageOptions = {},
): Promise<ShrinkImageResult> {
  const inputPath = path.resolve(inputFile);
  const format = options.format ?? formatOf(options.output) ?? "jpeg";
  if (options.output && formatOf(options.output) !== format) {
    const ext = format === "webp" ? ".webp" : ".jpg";
    throw new Error(`The result is a ${format === "webp" ? "WebP" : "JPEG"}, so the output file must end in ${ext}: ${options.output}`);
  }
  const maxWidth = options.width ?? RECOMMENDED_IMAGE_WIDTH;
  const maxBytes = options.maxBytes ?? WHATSAPP_MAX_IMAGE_BYTES;

  const inputBuffer = await fsp.readFile(inputPath).catch(() => {
    throw new Error(`Image file not found: ${inputFile}`);
  });

  const ext = format === "webp" ? ".webp" : ".jpg";
  const defaultOut = path.join(
    path.dirname(inputPath),
    `${path.basename(inputPath, path.extname(inputPath))}-og${ext}`,
  );
  const outputPath = options.output ? path.resolve(options.output) : defaultOut;

  if (!options.force) {
    const exists = await fsp.stat(outputPath).then(() => true, () => false);
    if (exists) {
      throw new Error(`Output file already exists: ${outputPath}. Re-run with --force to overwrite.`);
    }
  }

  let sharpFn: SharpModule;
  try {
    const mod = await importOptional<{ default?: SharpModule }>("sharp");
    if (typeof mod.default !== "function") throw new Error("sharp default export missing");
    sharpFn = mod.default;
  } catch (err) {
    throw new Error(
      `Shrinking images needs the "sharp" package. Install it in your project with "npm i -D sharp" and try again, or run "npx -p @otterolie/shipcard -p sharp shipcard shrink <image>". You can also do it in your browser at https://shipcard.blendlines.com/hall-of-shame.`,
      { cause: err },
    );
  }

  let best: { data: Buffer; width: number; height: number; quality: number } | null = null;
  for (const quality of QUALITIES) {
    let pipeline = sharpFn(inputBuffer).rotate().resize({ width: maxWidth, withoutEnlargement: true });
    pipeline =
      format === "webp"
        ? pipeline.webp({ quality })
        : pipeline.flatten({ background: "#ffffff" }).jpeg({ quality, mozjpeg: true });
    const { data, info } = await pipeline.toBuffer({ resolveWithObject: true });
    best = { data, width: info.width, height: info.height, quality };
    if (data.byteLength <= maxBytes) break;
  }

  if (!best) throw new Error(`Could not compress ${inputFile}.`);

  await fsp.mkdir(path.dirname(outputPath), { recursive: true });
  await fsp.writeFile(outputPath, best.data);
  const assessment = await assessImage(outputPath);

  return {
    inputPath,
    outputPath,
    format,
    beforeBytes: inputBuffer.byteLength,
    afterBytes: best.data.byteLength,
    savedBytes: inputBuffer.byteLength - best.data.byteLength,
    width: best.width,
    height: best.height,
    quality: best.quality,
    meetsMaxBytes: best.data.byteLength <= maxBytes,
    assessment,
  };
}
