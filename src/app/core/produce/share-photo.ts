import { InjectionToken } from '@angular/core';
import { PhotoError, drawScaled } from '../products/photo';

/** Longest side of a photo sent on WhatsApp: sharp on a phone, a few hundred kB at most. */
export const SHARE_PHOTO_MAX_SIDE = 1280;
/** WhatsApp takes at most 30 pictures in one send. */
export const SHARE_PHOTOS_MAX = 30;

/**
 * A photo taken for the price list, made small in the browser with the item's name on a band
 * at the bottom, so the customer knows which item each picture is. It never goes to Firebase:
 * it lives in the page until it is sent. JPEG, not WebP: WhatsApp can turn a WebP picture into a
 * sticker.
 */
export async function labeledPhoto(file: Blob, label: string, name: string): Promise<File> {
  const canvas = await drawScaled(file, SHARE_PHOTO_MAX_SIDE);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new PhotoError('notImage');
  const { width, height } = canvas;
  const size = Math.max(14, Math.round(Math.min(width, height) * 0.045));
  const band = Math.round(size * 2);
  ctx.fillStyle = 'rgb(0 0 0 / 0.6)';
  ctx.fillRect(0, height - band, width, band);
  ctx.fillStyle = '#fff';
  ctx.font = `600 ${size}px 'Figtree Variable', system-ui, sans-serif`;
  ctx.textBaseline = 'middle';
  ctx.fillText(label, Math.round(size * 0.7), height - band / 2, width - size * 1.4);
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, 'image/jpeg', 0.82),
  );
  if (!blob) throw new PhotoError('notImage');
  return new File([blob], name, { type: 'image/jpeg' });
}

/** "Avocado_Hass_1_2.jpg": the item's name, safe for any phone, and its number. */
export function sharePhotoName(itemName: string, n: number): string {
  const base = itemName
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^A-Za-z0-9]+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 40);
  return `${base || 'Photo'}_${n}.jpg`;
}

/** labeledPhoto, through injection so tests can stand in for the canvas. */
export const LABELED_PHOTO = new InjectionToken<typeof labeledPhoto>('LABELED_PHOTO', {
  factory: () => labeledPhoto,
});
