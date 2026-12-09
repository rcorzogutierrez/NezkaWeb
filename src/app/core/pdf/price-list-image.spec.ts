import { testProduce } from '../../../testing/produce-service.mock';
import { GROUP_H, ROW_H, columnHeight, layoutPriceListImage } from './price-list-image';

describe('price list picture layout', () => {
  it('splits the list in two even columns and repeats a cut group title', () => {
    const items = [
      ...Array.from({ length: 10 }, (_, i) =>
        testProduce({ id: `f${i}`, name: `F${i}`, category: 'fruits' }),
      ),
      ...Array.from({ length: 2 }, (_, i) =>
        testProduce({ id: `h${i}`, name: `H${i}`, category: 'herbs' }),
      ),
    ];
    const { columns, bodyH } = layoutPriceListImage(items);
    const [left, right] = columns;
    expect(left.filter((e) => e.kind === 'item')).toHaveLength(7);
    expect(right[0]).toEqual({ kind: 'group', category: 'fruits', cont: true });
    expect(bodyH).toBe(Math.max(columnHeight(left), columnHeight(right)));
    expect(bodyH).toBe(GROUP_H + 7 * ROW_H);
  });

  it('never leaves a group title alone at the bottom of a column', () => {
    const items = [
      testProduce({ id: 'a', name: 'A', category: 'fruits' }),
      testProduce({ id: 'b', name: 'B', category: 'herbs' }),
    ];
    const [left] = layoutPriceListImage(items).columns;
    expect(left.at(-1)?.kind).toBe('item');
  });
});
