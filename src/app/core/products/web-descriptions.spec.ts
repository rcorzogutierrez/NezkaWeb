import { emptyProduct, NO_EXTRA_PHOTOS, type Product } from './product';
import { WEB_DESCRIPTIONS } from './web-descriptions.data';
import { pendingWebDescriptions } from './web-descriptions';

const product = (ref: string, es = '', en = ''): Product => ({
  ...emptyProduct(),
  id: `p${ref}`,
  ref,
  description: `Product ${ref}`,
  photoPath: '',
  photoUrl: '',
  photoThumb: '',
  ...NO_EXTRA_PHOTOS,
  webDescriptionEs: es,
  webDescriptionEn: en,
});

const texts = { '01': { es: 'Uno', en: 'One' }, '12': { es: 'Doce', en: 'Twelve' } };

describe('pendingWebDescriptions', () => {
  it('matches by Ref., with or without the leading zero', () => {
    const pending = pendingWebDescriptions([product('1'), product('012'), product('99')], texts);
    expect(pending.map((p) => [p.product.ref, p.es, p.en])).toEqual([
      ['1', 'Uno', 'One'],
      ['012', 'Doce', 'Twelve'],
    ]);
  });

  it('leaves alone products that already have either description, or no Ref.', () => {
    const pending = pendingWebDescriptions(
      [product('01', 'Mía'), product('12', '', 'Mine'), product('')],
      texts,
    );
    expect(pending).toEqual([]);
  });

  it('keeps every written text within the 300-character limit', () => {
    for (const t of Object.values(WEB_DESCRIPTIONS)) {
      expect(t.es.length).toBeLessThanOrEqual(300);
      expect(t.en.length).toBeLessThanOrEqual(300);
      expect(t.es.trim()).not.toBe('');
      expect(t.en.trim()).not.toBe('');
    }
  });
});
