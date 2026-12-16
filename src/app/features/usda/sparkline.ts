import { Component, computed, input } from '@angular/core';

/** Size of the drawing in its own units; it scales to the box it is given. */
const W = 120;
const H = 32;
const PAD = 2;

/**
 * The small trend line of a USDA row: the middle price of each day, with a dotted line at the
 * first day's level. Decorative: the row says the numbers in words.
 */
@Component({
  selector: 'app-sparkline',
  host: { class: 'block', 'aria-hidden': 'true' },
  template: `
    @if (path(); as p) {
      <svg [attr.viewBox]="box" preserveAspectRatio="none" class="block h-full w-full">
        <line
          x1="0"
          [attr.x2]="width"
          [attr.y1]="p.base"
          [attr.y2]="p.base"
          class="stroke-line-strong"
          stroke-dasharray="2 4"
          vector-effect="non-scaling-stroke"
        />
        <polyline
          [attr.points]="p.points"
          fill="none"
          stroke-width="2"
          stroke-linejoin="round"
          vector-effect="non-scaling-stroke"
          [class]="tone()"
        />
      </svg>
    }
  `,
})
export class Sparkline {
  /** One value per day, oldest first; null where the day has none. */
  readonly values = input.required<readonly (number | null)[]>();
  /** Up, down or flat: the colour of the line. */
  readonly trend = input<'up' | 'down' | 'flat'>('flat');

  protected readonly box = `0 0 ${W} ${H}`;
  protected readonly width = W;

  protected readonly tone = computed(() =>
    this.trend() === 'up'
      ? 'stroke-success-700'
      : this.trend() === 'down'
        ? 'stroke-danger-700'
        : 'stroke-ink-muted',
  );

  protected readonly path = computed(() => {
    const all = this.values();
    const known = all
      .map((v, i) => ({ v, i }))
      .filter((p): p is { v: number; i: number } => p.v !== null);
    if (known.length < 2) return null;
    const low = Math.min(...known.map((p) => p.v));
    const high = Math.max(...known.map((p) => p.v));
    const span = high - low || 1;
    const y = (v: number) => (high === low ? H / 2 : PAD + ((high - v) * (H - 2 * PAD)) / span);
    const x = (i: number) => (i * W) / Math.max(1, all.length - 1);
    return {
      points: known.map((p) => `${x(p.i).toFixed(1)},${y(p.v).toFixed(1)}`).join(' '),
      base: y(known[0].v).toFixed(1),
    };
  });
}
