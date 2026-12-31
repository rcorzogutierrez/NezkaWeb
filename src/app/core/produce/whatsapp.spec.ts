import { testProduce } from '../../../testing/produce-service.mock';
import { LINES_PER_MESSAGE, produceEmoji, whatsappLine, whatsappMessages } from './whatsapp';

describe('WhatsApp price list text', () => {
  it('picks a picture from the name, then from the group', () => {
    expect(produceEmoji({ name: 'Avocado Hass #1', category: 'fruits' })).toBe('🥑');
    expect(produceEmoji({ name: 'Apple Granny Smith', category: 'fruits' })).toBe('🍏');
    expect(produceEmoji({ name: 'Grape Tomatoes', category: 'vegetables' })).toBe('🍅');
    expect(produceEmoji({ name: 'Red Grape Seedless', category: 'fruits' })).toBe('🍇');
    expect(produceEmoji({ name: 'Boniato Oriental Jumbo', category: 'roots' })).toBe('🍠');
    expect(produceEmoji({ name: 'Yellow Onion Medium', category: 'roots' })).toBe('🧅');
    expect(produceEmoji({ name: 'Pineapple', category: 'fruits' })).toBe('🍍');
    expect(produceEmoji({ name: 'Watermelon #3', category: 'fruits' })).toBe('🍉');
    expect(produceEmoji({ name: 'Mystery', category: 'herbs' })).toBe('🌿');
  });

  it('writes one line per item with the price in bold, or Call', () => {
    expect(
      whatsappLine(testProduce({ name: 'Avocado Hass #1', unit: '60 ct', price: 35.95 })),
    ).toBe('🥑 Avocado Hass #1 60 ct *$35.95*');
    expect(whatsappLine(testProduce({ name: 'Corn', unit: '', price: null }))).toBe(
      '🌽 Corn *Call*',
    );
  });

  it('puts the note in brackets, and the brands only when asked for', () => {
    const item = testProduce({
      name: 'Lettuce Iceberg',
      note: 'California',
      unit: '24 ct',
      category: 'greens',
      price: 32,
      brands: ['Queen Victoria', 'American Classic'],
    });
    expect(whatsappLine(item)).toContain('Lettuce Iceberg (California) 24 ct *$32.00*');
    expect(whatsappLine(item, true)).toContain(
      'Lettuce Iceberg (California) 24 ct · Queen Victoria, American Classic *$32.00*',
    );
    expect(whatsappMessages([item], '2026-12-31').join('\n')).not.toContain('Queen');
    expect(whatsappMessages([item], '2026-12-31', { brands: true }).join('\n')).toContain(
      'Queen Victoria',
    );
  });

  it('sends a heading, then one message per group, splitting long groups', () => {
    const fruits = Array.from({ length: LINES_PER_MESSAGE + 5 }, (_, i) =>
      testProduce({ id: `f${i}`, name: `Apple ${i}`, category: 'fruits', price: 10 }),
    );
    const herbs = [
      testProduce({ id: 'b', name: 'Basil', unit: '', category: 'herbs', price: 6.5 }),
    ];
    const messages = whatsappMessages([...fruits, ...herbs], '2026-12-09');
    expect(messages).toHaveLength(4);
    expect(messages[0]).toContain('ELPIDIO JR. PRODUCE CO.');
    expect(messages[0]).toContain('December 9, 2026');
    expect(messages[1].split('\n')[0]).toBe('🍎 *FRUITS* (1/2)');
    expect(messages[1].split('\n')).toHaveLength(14);
    expect(messages[2].split('\n')[0]).toBe('🍎 *FRUITS* (2/2)');
    expect(messages[3]).toBe('🌿 *HERBS*\n🌿 Basil *$6.50*');
  });

  it('says what just arrived and marks the items whose photos follow', () => {
    const items = [
      testProduce({
        id: 'a',
        name: 'Avocado Hass #1',
        unit: '60 ct',
        category: 'fruits',
        price: 35.95,
      }),
      testProduce({ id: 'b', name: 'Banana', unit: '', category: 'fruits', price: 22 }),
    ];
    const messages = whatsappMessages(items, '2026-12-15', {
      arrived: true,
      withPhotos: new Set(['a', 'gone']),
    });
    expect(messages[0]).toContain('🚚 Just arrived · December 15, 2026');
    expect(messages[1]).toBe(
      '🍎 *FRUITS*\n🥑 Avocado Hass #1 60 ct *$35.95* 📷\n🍌 Banana *$22.00*',
    );
    // The photos go in the same send, with this text under them: no footer about them.
    expect(messages).toHaveLength(2);
  });

  it('adds no photo line when none of the listed items has photos', () => {
    const items = [
      testProduce({ id: 'b', name: 'Banana', unit: '', category: 'fruits', price: 22 }),
    ];
    const messages = whatsappMessages(items, '2026-12-15', { withPhotos: new Set(['x']) });
    expect(messages.join('\n')).not.toContain('📷');
    expect(messages[0]).toContain('Price list');
  });
});
