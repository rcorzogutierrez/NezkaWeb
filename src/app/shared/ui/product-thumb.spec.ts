import { TestBed } from '@angular/core/testing';
import { ProductThumb } from './product-thumb';

const DATA_URL = 'data:image/jpeg;base64,AAAA';
const STORAGE_URL = 'https://firebasestorage.googleapis.com/v0/b/x/o/p.webp?alt=media';

function render(inputs: { thumb?: string; url?: string; alt?: string }) {
  const fixture = TestBed.createComponent(ProductThumb);
  for (const [k, v] of Object.entries(inputs)) fixture.componentRef.setInput(k, v);
  fixture.detectChanges();
  return fixture.nativeElement as HTMLElement;
}

describe('ProductThumb', () => {
  it('shows the thumbnail kept in the product, without downloading the full photo', () => {
    const img = render({ thumb: DATA_URL, url: STORAGE_URL, alt: 'Foto' }).querySelector('img');
    expect(img?.getAttribute('src')).toBe(DATA_URL);
    expect(img?.getAttribute('loading')).toBe('lazy');
    expect(img?.alt).toBe('Foto');
  });

  it('falls back to the full photo when the product has no thumbnail', () => {
    const img = render({ url: STORAGE_URL }).querySelector('img');
    expect(img?.getAttribute('src')).toBe(STORAGE_URL);
  });

  it('draws nothing when there is no photo at all', () => {
    expect(render({}).querySelector('img')).toBeNull();
  });
});
