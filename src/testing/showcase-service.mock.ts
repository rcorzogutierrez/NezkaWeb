import { signal } from '@angular/core';
import { vi } from 'vitest';
import type { Showcase, ShowcaseItem } from '../app/core/website/showcase';
import { ShowcaseService } from '../app/core/website/showcase.service';

/** ShowcaseService without Firebase: `showcase` is what the website shows (null: never published). */
export function createShowcaseServiceMock(published: Showcase | null = null) {
  const showcase = signal<Showcase | null | undefined>(published);
  return {
    showcase,
    watch: vi.fn(() => ({ showcase: showcase.asReadonly(), error: signal(false).asReadonly() })),
    publish: vi.fn(async (items: readonly ShowcaseItem[], showPrices: boolean) => {
      showcase.set({ items, showPrices });
    }),
  };
}

export type ShowcaseServiceMock = ReturnType<typeof createShowcaseServiceMock>;

export function provideShowcaseServiceMock(mock: ShowcaseServiceMock) {
  return { provide: ShowcaseService, useValue: mock };
}
