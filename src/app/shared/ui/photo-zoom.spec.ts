import { MAX_ZOOM, clampPan, clampZoom } from './photo-zoom';

describe('photo zoom limits', () => {
  it('keeps the zoom between the whole photo and the maximum', () => {
    expect(clampZoom(0.5)).toBe(1);
    expect(clampZoom(2)).toBe(2);
    expect(clampZoom(50)).toBe(MAX_ZOOM);
  });

  it('does not let the photo move past its edges', () => {
    expect(clampPan(100, 1, 400)).toBe(0);
    expect(clampPan(500, 2, 400)).toBe(200);
    expect(clampPan(-500, 2, 400)).toBe(-200);
    expect(clampPan(50, 2, 400)).toBe(50);
  });
});
