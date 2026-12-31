import sharp from "sharp";

import {
  parseRecipeImageDataUrl,
  RECIPE_IMAGE_JPEG_QUALITY,
  RECIPE_IMAGE_MAX_DIMENSION,
  RECIPE_IMAGE_MAX_INPUT_BYTES,
  RECIPE_IMAGE_MAX_STORED_BYTES,
} from "@/lib/recipe-image";

/**
 * Server-side recipe photo normalization.
 *
 * Every upload — browser form, bot API patch, MCP tool, or an image discovered during a URL
 * import — goes through here: rotate by EXIF, fit inside 1600x1600 without upscaling, and
 * re-encode as a compact JPEG. That makes the stored bytes predictable regardless of the
 * client, strips metadata (including GPS), and prevents a tiny image bomb from being accepted.
 */

export type RecipeImageErrorCode = "INVALID_IMAGE" | "IMAGE_TOO_LARGE";

export class RecipeImageError extends Error {
  readonly code: RecipeImageErrorCode;

  constructor(code: RecipeImageErrorCode) {
    super(code);
    this.name = "RecipeImageError";
    this.code = code;
  }
}

export type NormalizedRecipeImage = {
  /** A plain (non-shared) buffer, matching what Prisma expects for a Bytes column. */
  data: Uint8Array<ArrayBuffer>;
  mimeType: "image/jpeg";
};

export async function normalizeRecipeImageBuffer(input: Uint8Array): Promise<NormalizedRecipeImage> {
  if (input.byteLength === 0) throw new RecipeImageError("INVALID_IMAGE");
  if (input.byteLength > RECIPE_IMAGE_MAX_INPUT_BYTES) {
    throw new RecipeImageError("IMAGE_TOO_LARGE");
  }

  let output: Buffer;
  try {
    output = await sharp(Buffer.from(input), {
      failOn: "error",
      limitInputPixels: 50_000_000,
    })
      .rotate()
      .resize({
        width: RECIPE_IMAGE_MAX_DIMENSION,
        height: RECIPE_IMAGE_MAX_DIMENSION,
        fit: "inside",
        withoutEnlargement: true,
      })
      .jpeg({ quality: Math.round(RECIPE_IMAGE_JPEG_QUALITY * 100), mozjpeg: true })
      .toBuffer();
  } catch {
    throw new RecipeImageError("INVALID_IMAGE");
  }

  if (output.byteLength > RECIPE_IMAGE_MAX_STORED_BYTES) {
    throw new RecipeImageError("IMAGE_TOO_LARGE");
  }

  const data = new Uint8Array(output.byteLength);
  data.set(output);
  return { data, mimeType: "image/jpeg" };
}

export async function normalizeRecipeImageDataUrl(
  dataUrl: string,
): Promise<NormalizedRecipeImage> {
  const parsed = parseRecipeImageDataUrl(dataUrl);
  if (!parsed) throw new RecipeImageError("INVALID_IMAGE");
  return normalizeRecipeImageBuffer(Buffer.from(parsed.base64, "base64"));
}

/** Encodes fetched image bytes as a data URL for the shared form-value pipeline. */
export function recipeImageBytesToDataUrl(bytes: Uint8Array, mimeType: string): string {
  const safeMime =
    mimeType === "image/png" || mimeType === "image/webp" || mimeType === "image/gif"
      ? mimeType
      : "image/jpeg";
  return `data:${safeMime};base64,${Buffer.from(bytes).toString("base64")}`;
}
