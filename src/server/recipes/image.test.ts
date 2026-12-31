import sharp from "sharp";
import { describe, expect, it } from "vitest";

import {
  normalizeRecipeImageBuffer,
  normalizeRecipeImageDataUrl,
  RecipeImageError,
} from "./image";

async function png(width: number, height: number): Promise<Buffer> {
  return sharp({
    create: { width, height, channels: 3, background: { r: 200, g: 100, b: 50 } },
  })
    .png()
    .toBuffer();
}

describe("recipe image normalization", () => {
  it("resizes a large photo to fit 1600px and encodes it as JPEG", async () => {
    const result = await normalizeRecipeImageBuffer(await png(2400, 1200));

    expect(result.mimeType).toBe("image/jpeg");
    const meta = await sharp(Buffer.from(result.data)).metadata();
    expect(meta.format).toBe("jpeg");
    expect(meta.width).toBe(1600);
    expect(meta.height).toBe(800);
  });

  it("does not upscale a small photo", async () => {
    const result = await normalizeRecipeImageBuffer(await png(300, 200));
    const meta = await sharp(Buffer.from(result.data)).metadata();
    expect(meta.width).toBe(300);
    expect(meta.height).toBe(200);
  });

  it("accepts a base64 image data URL", async () => {
    const source = await png(20, 10);
    const result = await normalizeRecipeImageDataUrl(
      `data:image/png;base64,${source.toString("base64")}`,
    );
    expect(result.mimeType).toBe("image/jpeg");
  });

  it("rejects bytes that are not an image and unsupported data URLs", async () => {
    await expect(
      normalizeRecipeImageBuffer(new Uint8Array([1, 2, 3, 4])),
    ).rejects.toBeInstanceOf(RecipeImageError);
    await expect(
      normalizeRecipeImageDataUrl("data:text/plain;base64,AAAA"),
    ).rejects.toBeInstanceOf(RecipeImageError);
  });
});
