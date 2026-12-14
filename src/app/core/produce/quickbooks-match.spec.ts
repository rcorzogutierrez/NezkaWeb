import { testProduce } from '../../../testing/produce-service.mock';
import { pendingProduceCodes, suggestCodes } from './quickbooks-match';

const items = [
  ['LE140', 'LEMON 140'],
  ['LE165', 'LEMON 165'],
  ['TP', 'TOMATOES PLUM'],
  ['AB', 'ARRUGULA BABY'],
  ['LK', 'LEEK'],
  ['LKB', 'LEEK BUNCH'],
  ['BS', 'BASIL'],
] as const;

describe('suggestCodes', () => {
  it('puts the item with the same words and numbers first', () => {
    expect(suggestCodes({ name: 'Lemon', unit: '165 ct' }, items)[0]).toEqual([
      'LE165',
      'LEMON 165',
    ]);
  });

  it('reads plurals, word order and a letter off', () => {
    expect(suggestCodes({ name: 'Plum Tomatoes', unit: '' }, items)[0][0]).toBe('TP');
    expect(suggestCodes({ name: 'Baby Arugula', unit: '' }, items)[0][0]).toBe('AB');
  });

  it('leaves out codes already used and names that look like nothing', () => {
    expect(suggestCodes({ name: 'Leek', unit: '' }, items, new Set(['LK']))).toEqual([
      ['LKB', 'LEEK BUNCH'],
    ]);
    expect(suggestCodes({ name: 'Dragon fruit', unit: '' }, items)).toEqual([]);
  });
});

describe('pendingProduceCodes', () => {
  it('lists the items without a code that look like something, and counts the rest', () => {
    const { choose, unmatched } = pendingProduceCodes(
      [
        testProduce({ id: 'leek', name: 'Leek', code: '' }),
        testProduce({ id: 'basil', name: 'Basil', code: 'BS' }),
        testProduce({ id: 'lemon', name: 'Lemon', unit: '140 ct', code: '' }),
        testProduce({ id: 'dragon', name: 'Dragon fruit', code: '' }),
      ],
      items,
      new Set(['lemon']),
    );
    expect(choose.map((c) => c.item.id)).toEqual(['leek']);
    expect(unmatched).toBe(1);
  });
});
