import { InjectionToken } from '@angular/core';
import { PhotoError, drawScaled } from '../products/photo';

/** A photo kept with a produce item: its id, the fingerprint of the original file, a thumbnail. */
export interface ProducePhotoRef {
  readonly id: string;
  /** SHA-256 of the file as it was picked: the same picture never goes in twice. */
  readonly hash: string;
  /** Small JPEG data URL for lists. */
  readonly thumb: string;
}

export const PRODUCE_PHOTOS_COLLECTION = 'producePhotos';
/** Most photos an item keeps; `firestore.rules` checks the same. */
export const PRODUCE_PHOTOS_MAX = 4;
/** Longest side of the kept photo: sharp on a phone, a few hundred kB. */
export const PRODUCE_PHOTO_MAX_SIDE = 1080;
/** Longest side of the thumbnail kept in the item. */
export const PRODUCE_THUMB_MAX_SIDE = 160;
/** A Firestore document holds 1 MiB; the rules stop the picture below 1,000,000 characters. */
const MAX_DATA_URL = 950_000;

/** What happened when a photo was added to an item. */
export type AddPhotoOutcome = 'added' | 'duplicate' | 'full';

/** The photos list of an item as stored, keeping only well-formed entries. */
export function toPhotoRefs(value: unknown): readonly ProducePhotoRef[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter(
      (p): p is ProducePhotoRef =>
        !!p &&
        typeof p === 'object' &&
        typeof (p as ProducePhotoRef).id === 'string' &&
        typeof (p as ProducePhotoRef).hash === 'string' &&
        typeof (p as ProducePhotoRef).thumb === 'string',
    )
    .map(({ id, hash, thumb }) => ({ id, hash, thumb }))
    .slice(0, PRODUCE_PHOTOS_MAX);
}

/** SHA-256 of the file, in hex: two picks of the same picture give the same fingerprint. */
export async function photoHash(file: Blob): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** The picture made small for keeping (JPEG data URL) and its thumbnail. */
export interface PreparedPhoto {
  readonly hash: string;
  readonly data: string;
  readonly thumb: string;
}

/**
 * Makes the picture ready to keep: its fingerprint, a 1080 px JPEG and a thumbnail, both as data
 * URLs. JPEG, not WebP: WhatsApp can turn a WebP picture into a sticker.
 */
export async function preparePhoto(file: Blob): Promise<PreparedPhoto> {
  const hash = await photoHash(file);
  const canvas = await drawScaled(file, PRODUCE_PHOTO_MAX_SIDE);
  let data = '';
  for (const quality of [0.82, 0.7, 0.55]) {
    data = canvas.toDataURL('image/jpeg', quality);
    if (data.length < MAX_DATA_URL) break;
  }
  if (data.length >= MAX_DATA_URL) throw new PhotoError('tooBig');
  const thumb = (await drawScaled(file, PRODUCE_THUMB_MAX_SIDE)).toDataURL('image/jpeg', 0.8);
  return { hash, data, thumb };
}

/** preparePhoto, through injection so tests can stand in for the canvas. */
export const PREPARE_PRODUCE_PHOTO = new InjectionToken<typeof preparePhoto>(
  'PREPARE_PRODUCE_PHOTO',
  { factory: () => preparePhoto },
);

/** A data URL back into a Blob, to stamp and share it. */
export function dataUrlToBlob(dataUrl: string): Blob {
  const [head, body = ''] = dataUrl.split(',', 2);
  const type = /data:([^;]+)/.exec(head)?.[1] ?? 'image/jpeg';
  const bytes = Uint8Array.from(atob(body), (c) => c.charCodeAt(0));
  return new Blob([bytes], { type });
}
