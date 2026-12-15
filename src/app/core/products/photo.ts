/** Longest side of a stored photo, as in the desktop app. */
export const PHOTO_MAX_SIDE = 600;
/** Largest file accepted before resizing; `storage.rules` caps the stored file at 2 MB. */
export const PHOTO_MAX_INPUT_BYTES = 15 * 1024 * 1024;

export class PhotoError extends Error {
  constructor(readonly code: 'notImage' | 'tooBig') {
    super(code);
  }
}

/**
 * Scales the picture down to PHOTO_MAX_SIDE on a white background (the photos are product
 * shots on white) and encodes it as WebP, so the list loads fast on a phone.
 */
export async function preparePhoto(file: Blob): Promise<Blob> {
  const canvas = await drawScaled(file, PHOTO_MAX_SIDE);
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, 'image/webp', 0.85),
  );
  if (!blob) throw new PhotoError('notImage');
  return blob;
}

/** Longest side of the thumbnail kept in the product document. */
export const THUMB_MAX_SIDE = 128;

/**
 * A small JPEG as a data URL, stored with the product. The PDFs draw it without downloading
 * from Storage (which a page cannot read into a canvas without a CORS setup on the bucket).
 */
export async function photoThumb(file: Blob): Promise<string> {
  const canvas = await drawScaled(file, THUMB_MAX_SIDE);
  return canvas.toDataURL('image/jpeg', 0.82);
}

/** The picture scaled down to `maxSide` on white; throws PhotoError when it is not usable. */
export async function drawScaled(file: Blob, maxSide: number): Promise<HTMLCanvasElement> {
  if (file.size > PHOTO_MAX_INPUT_BYTES) throw new PhotoError('tooBig');
  if (file.type && !file.type.startsWith('image/')) throw new PhotoError('notImage');
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new PhotoError('notImage');
  }
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new PhotoError('notImage');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, width, height);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  return canvas;
}
