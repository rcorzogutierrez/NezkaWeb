import { sharePhotoName } from './share-photo';

describe('sharePhotoName', () => {
  it('makes a plain file name from the item and its number', () => {
    expect(sharePhotoName('Avocado Hass #1', 2)).toBe('Avocado_Hass_1_2.jpg');
    expect(sharePhotoName('Limón / Lime', 1)).toBe('Limon_Lime_1.jpg');
    expect(sharePhotoName('###', 3)).toBe('Photo_3.jpg');
  });
});
