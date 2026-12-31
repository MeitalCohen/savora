/**
 * Shared recipe-photo rules used by the browser uploader, the server validator, the bot API and
 * the MCP tools. The browser downscales before uploading, and the server re-encodes the final
 * image with `sharp`, so a slow phone upload or an oversized bot payload can never fill the DB.
 */
export const RECIPE_IMAGE_MAX_DIMENSION = 1600;
/** JPEG quality used when the browser and the server re-encode a photo. */
export const RECIPE_IMAGE_JPEG_QUALITY = 0.82;
/** Largest image users may pick in the form (before downscaling). */
export const RECIPE_IMAGE_MAX_INPUT_BYTES = 15 * 1024 * 1024;
/** Largest stored image after normalization (JPEG bytes). */
export const RECIPE_IMAGE_MAX_STORED_BYTES = 4 * 1024 * 1024;
/** Largest accepted data-URL string (base64 payload + prefix). */
export const RECIPE_IMAGE_DATA_URL_MAX_LENGTH = 8 * 1024 * 1024;

export const RECIPE_IMAGE_MIME_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"] as const;
export type RecipeImageMimeType = (typeof RECIPE_IMAGE_MIME_TYPES)[number];

const DATA_URL_PATTERN = /^data:(image\/(?:jpeg|png|webp|gif));base64,([A-Za-z0-9+/]+={0,2})$/;

export type ParsedRecipeImageDataUrl = { mimeType: RecipeImageMimeType; base64: string };

/** Parses a base64 image data URL. Returns null for anything else. */
export function parseRecipeImageDataUrl(value: string): ParsedRecipeImageDataUrl | null {
  if (value.length > RECIPE_IMAGE_DATA_URL_MAX_LENGTH) return null;
  const match = DATA_URL_PATTERN.exec(value);
  if (!match) return null;
  return {
    mimeType: match[1] as RecipeImageMimeType,
    base64: match[2],
  };
}

/** True for an empty string (no image yet) or a supported image data URL. */
export function isRecipeImageDataUrl(value: string): boolean {
  return value === "" || parseRecipeImageDataUrl(value) !== null;
}

/** Public URL of a recipe's stored image, versioned so edits bust browser caches. */
export function recipeImageUrl(id: string, version: string | Date): string {
  const stamp = typeof version === "string" ? Date.parse(version) : version.getTime();
  const value = Number.isFinite(stamp) ? stamp : Date.now();
  return `/api/recipes/${encodeURIComponent(id)}/image?v=${value}`;
}
