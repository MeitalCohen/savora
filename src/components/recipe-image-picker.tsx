"use client";

import { useId, useRef, useState } from "react";

import { he } from "@/lib/i18n/he";
import {
  RECIPE_IMAGE_JPEG_QUALITY,
  RECIPE_IMAGE_MAX_DIMENSION,
  RECIPE_IMAGE_MAX_INPUT_BYTES,
} from "@/lib/recipe-image";

/** Decodes any browser-supported image file into something drawable on a canvas. */
async function decodeImage(file: File): Promise<ImageBitmap | HTMLImageElement> {
  if (typeof createImageBitmap === "function") {
    try {
      return await createImageBitmap(file, { imageOrientation: "from-image" });
    } catch {
      // Fall through to the <img> decoder (older Safari/Chrome combinations).
    }
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    return await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error("decode"));
      image.src = objectUrl;
    });
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

/**
 * Downscales a chosen photo in the browser to at most 1600px on its longest edge and re-encodes
 * it as JPEG. The server repeats the same normalization with `sharp`, so this is purely an
 * upload-size optimization and a faithful preview.
 */
async function resizeImageFile(file: File): Promise<string> {
  if (!file.type.startsWith("image/")) throw new Error("type");
  if (file.size > RECIPE_IMAGE_MAX_INPUT_BYTES) throw new Error("too-large");

  const source = await decodeImage(file);
  const width = "naturalWidth" in source ? source.naturalWidth : source.width;
  const height = "naturalHeight" in source ? source.naturalHeight : source.height;
  if (width === 0 || height === 0) throw new Error("decode");

  const scale = Math.min(1, RECIPE_IMAGE_MAX_DIMENSION / Math.max(width, height));
  const targetWidth = Math.max(1, Math.round(width * scale));
  const targetHeight = Math.max(1, Math.round(height * scale));

  const canvas = document.createElement("canvas");
  canvas.width = targetWidth;
  canvas.height = targetHeight;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("canvas");
  context.drawImage(source, 0, 0, targetWidth, targetHeight);
  if ("close" in source) source.close();

  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, "image/jpeg", RECIPE_IMAGE_JPEG_QUALITY),
  );
  if (!blob) throw new Error("encode");

  return await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("read"));
    reader.readAsDataURL(blob);
  });
}

/**
 * Optional dish-photo field for the recipe editor. The hidden `imageData` input carries the
 * resized data URL and `removeImage` tells the server to clear an existing picture; leaving both
 * empty on edit keeps the current photo.
 */
export function RecipeImagePicker({
  initialImageUrl,
}: {
  initialImageUrl: string | null;
}) {
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<string | null>(initialImageUrl);
  const [imageData, setImageData] = useState("");
  const [removeImage, setRemoveImage] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onFileChange(file: File | undefined) {
    if (!file) return;
    setError(null);
    setBusy(true);
    try {
      const dataUrl = await resizeImageFile(file);
      setImageData(dataUrl);
      setPreview(dataUrl);
      setRemoveImage(false);
    } catch (caught) {
      setError(
        caught instanceof Error && caught.message === "too-large"
          ? he.validation.imageTooLarge
          : he.validation.imageInvalid,
      );
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  function clearImage() {
    setImageData("");
    setPreview(null);
    setRemoveImage(true);
    setError(null);
  }

  return (
    <div className="flex flex-col gap-2">
      <input type="hidden" name="imageData" value={imageData} />
      <input type="hidden" name="removeImage" value={removeImage ? "1" : ""} />
      <input
        ref={inputRef}
        id={inputId}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/gif,image/*"
        className="sr-only"
        onChange={(event) => void onFileChange(event.currentTarget.files?.[0])}
      />

      {preview ? (
        <div className="relative overflow-hidden rounded-2xl border border-line bg-paper">
          {/* eslint-disable-next-line @next/next/no-img-element -- local preview/data URL, no optimizer needed */}
          <img
            src={preview}
            alt={he.form.imageTitle}
            className="aspect-[16/9] w-full object-cover"
          />
          <div className="absolute end-2 top-2 flex flex-wrap justify-end gap-1.5">
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              disabled={busy}
              className="min-h-9 rounded-full border border-line bg-surface px-3 text-xs font-medium text-ink shadow-sm transition-colors hover:bg-paper disabled:opacity-60"
            >
              {busy ? he.form.imageProcessing : he.form.imageChange}
            </button>
            <button
              type="button"
              onClick={clearImage}
              disabled={busy}
              className="min-h-9 rounded-full border border-line bg-surface px-3 text-xs font-medium text-danger shadow-sm transition-colors hover:bg-danger-soft disabled:opacity-60"
            >
              {he.form.imageRemove}
            </button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          disabled={busy}
          className="flex min-h-32 flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-line bg-paper/60 px-4 py-6 text-sm text-muted transition-colors hover:border-accent hover:text-accent disabled:opacity-60"
        >
          <ImageIcon className="size-8" />
          <span className="font-medium">
            {busy ? he.form.imageProcessing : he.form.imageChoose}
          </span>
          <span className="text-xs">{he.form.imageEmpty}</span>
        </button>
      )}

      {error ? (
        <p role="alert" className="text-xs text-danger">
          {error}
        </p>
      ) : null}
      <p className="hint">{he.form.imageHint}</p>
    </div>
  );
}

function ImageIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      className={className}
    >
      <rect x="3" y="4.5" width="18" height="15" rx="2.5" />
      <circle cx="8.5" cy="9.5" r="1.5" />
      <path d="m4 17 5-5 4 4 3-3 4 4" />
    </svg>
  );
}
