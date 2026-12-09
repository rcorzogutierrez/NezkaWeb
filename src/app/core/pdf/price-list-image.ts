import { longDate } from '../estimates/estimate';
import { PRODUCE_CATEGORY_PDF, type Produce, type ProduceCategory } from '../produce/produce';
import { produceEmoji } from '../produce/whatsapp';
import { formatMoney } from '../products/product';
import { BLUE, COMPANY_LINES, COMPANY_NAME, INK, LINE, MUTED, ROW_ALT, WHITE } from './pdf-kit';

/**
 * The price list as one compact picture for WhatsApp: two columns on a phone-wide image, so the
 * whole list fits on one screen and opens sharp when tapped. Same groups and colors as the PDF.
 */

/** Pixel width; WhatsApp keeps up to about 1600 px, and a phone shows 1080 sharp. */
export const IMAGE_W = 1080;
const PAD = 24;
const GAP = 22;
const COL_W = (IMAGE_W - 2 * PAD - GAP) / 2;
const HEADER_H = 150;
const FOOTER_H = 64;
export const GROUP_H = 40;
export const ROW_H = 38;
/** Space under a group before the next one in the same column. */
export const GROUP_GAP = 14;

export type ImageEntry =
  | { readonly kind: 'group'; readonly category: ProduceCategory; readonly cont: boolean }
  | { readonly kind: 'item'; readonly item: Produce };

export interface ImageLayout {
  readonly columns: readonly [readonly ImageEntry[], readonly ImageEntry[]];
  /** Height of the taller column. */
  readonly bodyH: number;
}

function entriesOf(items: readonly Produce[]): ImageEntry[] {
  const out: ImageEntry[] = [];
  let last: ProduceCategory | null = null;
  for (const item of items) {
    if (item.category !== last) {
      out.push({ kind: 'group', category: item.category, cont: false });
      last = item.category;
    }
    out.push({ kind: 'item', item });
  }
  return out;
}

export function columnHeight(entries: readonly ImageEntry[]): number {
  let h = 0;
  entries.forEach((e, i) => {
    if (e.kind === 'item') h += ROW_H;
    else h += (i ? GROUP_GAP : 0) + GROUP_H;
  });
  return h;
}

/**
 * Splits the list in two columns of about the same height. A group cut in two repeats its title
 * at the top of the right column, marked as continued.
 */
export function layoutPriceListImage(items: readonly Produce[]): ImageLayout {
  const all = entriesOf(items);
  let best: ImageLayout = { columns: [all, []], bodyH: columnHeight(all) };
  for (let k = 1; k < all.length; k++) {
    // Never leave a group title alone at the bottom of the left column.
    if (all[k - 1].kind === 'group') continue;
    const left = all.slice(0, k);
    const right = all.slice(k);
    const head = right[0];
    if (head.kind === 'item') {
      right.unshift({ kind: 'group', category: head.item.category, cont: true });
    }
    const bodyH = Math.max(columnHeight(left), columnHeight(right));
    if (bodyH < best.bodyH) best = { columns: [left, right], bodyH };
  }
  return best;
}

export interface PriceListImageInput {
  readonly items: readonly Produce[];
  /** ISO date printed on the picture. */
  readonly date: string;
  readonly logo: CanvasImageSource | null;
  /** The logo's size in pixels, to keep its proportions. */
  readonly logoSize?: { readonly width: number; readonly height: number };
}

const SANS = 'system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';
const EMOJI = '"Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif';

function font(ctx: CanvasRenderingContext2D, size: number, weight = 400): void {
  ctx.font = `${weight} ${size}px ${SANS}`;
}

/** Cuts the text with "…" so it fits in the width. */
function fit(ctx: CanvasRenderingContext2D, text: string, width: number): string {
  if (ctx.measureText(text).width <= width) return text;
  let t = text;
  while (t.length > 1 && ctx.measureText(`${t}…`).width > width) t = t.slice(0, -1);
  return `${t.trimEnd()}…`;
}

/** Draws the picture and returns it as PNG. */
export function drawPriceListImage(doc: Document, input: PriceListImageInput): Promise<Blob> {
  const layout = layoutPriceListImage(input.items);
  const height = HEADER_H + PAD + layout.bodyH + PAD + FOOTER_H;
  const canvas = doc.createElement('canvas');
  canvas.width = IMAGE_W;
  canvas.height = Math.ceil(height);
  const ctx = canvas.getContext('2d');
  if (!ctx) return Promise.reject(new Error('No canvas'));

  ctx.fillStyle = WHITE;
  ctx.fillRect(0, 0, IMAGE_W, canvas.height);
  ctx.textBaseline = 'middle';

  // Header: logo on the left, name, title and date on the right, a blue rule under it.
  let textLeft = PAD;
  if (input.logo && input.logoSize) {
    const h = 104;
    const w = (input.logoSize.width / input.logoSize.height) * h;
    ctx.drawImage(input.logo, PAD, (HEADER_H - h) / 2, w, h);
    textLeft = PAD + w + 20;
  }
  ctx.textAlign = 'right';
  const right = IMAGE_W - PAD;
  font(ctx, 26, 700);
  ctx.fillStyle = INK;
  ctx.fillText(fit(ctx, COMPANY_NAME, right - textLeft), right, 36);
  font(ctx, 34, 800);
  ctx.fillStyle = BLUE;
  ctx.fillText('PRICE LIST', right, 78);
  font(ctx, 22, 600);
  ctx.fillStyle = INK;
  ctx.fillText(longDate(input.date), right, 116);
  ctx.fillStyle = BLUE;
  ctx.fillRect(0, HEADER_H - 6, IMAGE_W, 6);

  // Body.
  const top = HEADER_H + PAD;
  layout.columns.forEach((entries, c) => {
    const x = PAD + c * (COL_W + GAP);
    let y = top;
    let row = 0;
    entries.forEach((e, i) => {
      if (e.kind === 'group') {
        if (i) y += GROUP_GAP;
        ctx.fillStyle = BLUE;
        ctx.beginPath();
        ctx.roundRect(x, y, COL_W, GROUP_H, 6);
        ctx.fill();
        ctx.textAlign = 'left';
        font(ctx, 20, 800);
        ctx.fillStyle = WHITE;
        const title = PRODUCE_CATEGORY_PDF[e.category] + (e.cont ? ' (CONT.)' : '');
        ctx.fillText(fit(ctx, title, COL_W - 24), x + 12, y + GROUP_H / 2 + 1);
        y += GROUP_H;
        row = 0;
        return;
      }
      const item = e.item;
      if (row % 2) {
        ctx.fillStyle = ROW_ALT;
        ctx.fillRect(x, y, COL_W, ROW_H);
      }
      ctx.fillStyle = LINE;
      ctx.fillRect(x, y + ROW_H - 1, COL_W, 1);
      const mid = y + ROW_H / 2 + 1;

      ctx.textAlign = 'left';
      ctx.font = `22px ${EMOJI}`;
      ctx.fillText(produceEmoji(item), x + 6, mid);

      ctx.textAlign = 'right';
      font(ctx, 23, 700);
      ctx.fillStyle = item.price === null ? MUTED : INK;
      const price = item.price === null ? 'Call' : formatMoney(item.price);
      ctx.fillText(price, x + COL_W - 8, mid);
      const priceW = ctx.measureText(price).width;

      ctx.textAlign = 'left';
      const nameX = x + 42;
      const room = COL_W - 42 - priceW - 20;
      font(ctx, 22, 500);
      ctx.fillStyle = INK;
      const name = fit(ctx, item.name, room);
      ctx.fillText(name, nameX, mid);
      if (item.unit && name === item.name) {
        const nameW = ctx.measureText(name).width;
        font(ctx, 18, 500);
        ctx.fillStyle = MUTED;
        const unitRoom = room - nameW - 8;
        if (unitRoom > 30) ctx.fillText(fit(ctx, item.unit, unitRoom), nameX + nameW + 8, mid);
      }
      y += ROW_H;
      row++;
    });
  });

  // Footer: the notice and how to order.
  const footY = canvas.height - FOOTER_H;
  ctx.fillStyle = ROW_ALT;
  ctx.fillRect(0, footY, IMAGE_W, FOOTER_H);
  ctx.textAlign = 'center';
  font(ctx, 17, 700);
  ctx.fillStyle = MUTED;
  ctx.fillText('PRICE AND AVAILABILITY SUBJECT TO CHANGE WITHOUT NOTICE', IMAGE_W / 2, footY + 20);
  font(ctx, 18, 600);
  ctx.fillStyle = INK;
  ctx.fillText(
    `${COMPANY_LINES[3]} · ${COMPANY_LINES[0]} ${COMPANY_LINES[1]}`,
    IMAGE_W / 2,
    footY + 45,
  );

  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('No image'))), 'image/png'),
  );
}
