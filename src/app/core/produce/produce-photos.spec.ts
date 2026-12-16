import { dataUrlToBlob, photoHash, toPhotoRefs } from './produce-photos';

describe('produce photos', () => {
  it('gives the same fingerprint to the same picture and another to a different one', async () => {
    const a = await photoHash(new Blob(['same bytes']));
    expect(a).toHaveLength(64);
    expect(await photoHash(new Blob(['same bytes']))).toBe(a);
    expect(await photoHash(new Blob(['other bytes']))).not.toBe(a);
  });

  it('keeps only well-formed photos, at most 4', () => {
    const ok = { id: 'p', hash: 'h', thumb: 't' };
    expect(toPhotoRefs('x')).toEqual([]);
    expect(toPhotoRefs([ok, { id: 3 }, null, ok, ok, ok, ok])).toHaveLength(4);
  });

  it('turns a data URL back into a JPEG blob', async () => {
    const blob = dataUrlToBlob('data:image/jpeg;base64,' + btoa('jpg'));
    expect(blob.type).toBe('image/jpeg');
    expect(await blob.text()).toBe('jpg');
  });
});
