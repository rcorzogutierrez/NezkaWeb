import {
  compareRefs,
  formatMoney,
  matchesProductSearch,
  missingInfo,
  withoutUpcPending,
  normalizeProduct,
  normalizeUpc,
  replaceProduct,
  sameRef,
  parsePrice,
  priceText,
  unitPrice,
  unitPriceFromBox,
} from './product';
import { testProduct } from '../../../testing/products-service.mock';

describe('product helpers', () => {
  it('parses prices the way people type them', () => {
    expect(parsePrice('')).toBe(0);
    expect(parsePrice(' 24 ')).toBe(24);
    expect(parsePrice('24.5')).toBe(24.5);
    expect(parsePrice('$1,234.50')).toBe(1234.5);
    expect(parsePrice('24.555')).toBeNull();
    expect(parsePrice('abc')).toBeNull();
    expect(parsePrice('-3')).toBeNull();
    expect(parsePrice('1000000')).toBeNull();
  });

  it('shows the price with cents, or empty for none', () => {
    expect(priceText(24)).toBe('24.00');
    expect(priceText(0)).toBe('');
    expect(formatMoney(1234.5)).toBe('$1,234.50');
  });

  it('trims the text and rounds the price to cents', () => {
    const data = normalizeProduct({
      ...testProduct(),
      description: ' Mango ',
      pricePerBox: 24.499,
    });
    expect(data.description).toBe('Mango');
    expect(data.pricePerBox).toBe(24.5);
  });

  it('compares UPCs without spaces or dashes', () => {
    expect(normalizeUpc('0 12345-67890 5')).toBe('012345678905');
  });

  it('sorts numeric references first, in numeric order', () => {
    const list = ['10', 'B', '2', 'A'].map((ref) => testProduct({ ref }));
    expect(list.sort(compareRefs).map((p) => p.ref)).toEqual(['2', '10', 'A', 'B']);
  });

  it('lists what is missing, like the desktop app', () => {
    expect(missingInfo(testProduct())).toEqual([
      'upc',
      'size',
      'pack',
      'pallet',
      'price',
      'photo',
      'boxWeight',
    ]);
    const done = testProduct({
      upc: '123',
      size: '14 oz',
      pack: '24',
      qtyPerPallet: '100',
      pricePerBox: 20,
      photoUrl: 'https://x/y.webp',
      notes: 'upc por confirmar',
      boxWeight: 12,
    });
    expect(missingInfo(done)).toEqual(['upcToConfirm']);
    expect(missingInfo({ ...done, notes: withoutUpcPending(done.notes) })).toEqual([]);
  });

  it('drops only the "UPC por confirmar" lines from the notes', () => {
    const notes =
      'REFRESCO DE LECHE, SABOR MANGO\nQTY PER CONTAINER: 1700\nUPC POR CONFIRMAR: 5 CÓDIGOS PARA 6 SABORES';
    expect(withoutUpcPending(notes)).toBe(
      'REFRESCO DE LECHE, SABOR MANGO\nQTY PER CONTAINER: 1700',
    );
    expect(withoutUpcPending('Upc por confirmar')).toBe('');
    expect(withoutUpcPending('Sin cambios')).toBe('Sin cambios');
  });

  it('searches by description, ref and UPC without accents', () => {
    const p = testProduct({ description: 'Guayaba en almíbar', upc: '0 1234-5' });
    expect(matchesProductSearch(p, 'almibar guay')).toBe(true);
    expect(matchesProductSearch(p, '012345')).toBe(true);
    expect(matchesProductSearch(p, '12 guayaba')).toBe(true);
    expect(matchesProductSearch(p, 'mango')).toBe(false);
  });

  it('treats one to three digits as an exact reference', () => {
    const ref5 = testProduct({ ref: '05', description: 'Guayaba', upc: '7501050123' });
    const ref50 = testProduct({ ref: '50', description: 'Mango 05 kg', upc: '0705059' });
    for (const q of ['5', '05', '005', '05.']) {
      expect(matchesProductSearch(ref5, q)).toBe(true);
      expect(matchesProductSearch(ref50, q)).toBe(false);
    }
    expect(matchesProductSearch(ref50, '50')).toBe(true);
    expect(matchesProductSearch(ref5, '50')).toBe(false);
    expect(matchesProductSearch(ref5, '05 guay')).toBe(true);
    expect(matchesProductSearch(testProduct({ ref: '' }), '5')).toBe(false);
  });

  it('finds a UPC by its start or by six digits or more', () => {
    const p = testProduct({ ref: '07', upc: '7501-0501 2345' });
    expect(matchesProductSearch(p, '7501')).toBe(true);
    expect(matchesProductSearch(p, '0501')).toBe(false);
    expect(matchesProductSearch(p, '050123')).toBe(true);
    expect(matchesProductSearch(p, '999999')).toBe(false);
  });
});

describe('unitPriceFromBox', () => {
  it('divides the case price by a plain number of units', () => {
    expect(unitPriceFromBox(21, '24')).toBe(0.88);
    expect(unitPriceFromBox(24, ' 12 ')).toBe(2);
    expect(unitPriceFromBox(24, '4/750PC')).toBeNull();
    expect(unitPriceFromBox(24, 'N12')).toBeNull();
    expect(unitPriceFromBox(24, '0')).toBeNull();
    expect(unitPriceFromBox(0, '24')).toBeNull();
  });
});

describe('sameRef', () => {
  it('ignores case and spaces, and never matches an empty reference', () => {
    expect(sameRef(' a-7', 'A-7 ')).toBe(true);
    expect(sameRef('12', '012')).toBe(false);
    expect(sameRef('', '')).toBe(false);
  });
});

describe('replaceProduct', () => {
  it('takes the new values and keeps the old ones where the new entry is empty', () => {
    const current = testProduct({
      ref: '12',
      description: 'Mango Pulp',
      upc: '012345678905',
      size: '14 oz',
      notes: 'Old notes',
      pricePerBox: 24,
      pricePerUnit: 1.1,
      active: false,
    });
    const incoming = testProduct({ ref: '12', description: 'Mango Pulp 400 g', size: '' });
    const merged = replaceProduct(current, incoming);
    expect(merged).toMatchObject({
      ref: '12',
      description: 'Mango Pulp 400 g',
      upc: '012345678905',
      size: '14 oz',
      notes: 'Old notes',
      pricePerBox: 24,
      pricePerUnit: 1.1,
      active: true,
    });
    // A new price per box brings its automatic price per unit with it.
    expect(replaceProduct(current, { ...incoming, pricePerBox: 30 })).toMatchObject({
      pricePerBox: 30,
      pricePerUnit: 0,
    });
  });
});

describe('unitPrice', () => {
  it('prefers the price typed by hand, else works it out', () => {
    expect(unitPrice({ pricePerUnit: 1.1, pricePerBox: 21, pack: '24' })).toBe(1.1);
    expect(unitPrice({ pricePerUnit: 0, pricePerBox: 21, pack: '24' })).toBe(0.88);
    expect(unitPrice({ pricePerUnit: 0, pricePerBox: 21, pack: 'N12' })).toBe(0);
  });
});
