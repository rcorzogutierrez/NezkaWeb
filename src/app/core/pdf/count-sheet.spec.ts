import { jsPDF } from 'jspdf';
import { drawCountResult, drawCountSheet } from './count-sheet';

describe('count sheet PDF', () => {
  const brand = { logo: null, mascots: null };

  /** The text drawn on the pages, to look for names and brands. */
  function text(doc: jsPDF): string {
    return new TextDecoder('latin1').decode(doc.output('arraybuffer'));
  }

  it('gives each brand its own line under the item, and shows the note', () => {
    const doc = new jsPDF({ unit: 'pt', format: 'letter', compress: false });
    const pages = drawCountSheet(
      doc,
      [
        {
          name: 'Lettuce Iceberg',
          note: 'California',
          unit: '24 ct',
          category: 'greens',
          brands: ['Queen Victoria', 'American Classic'],
        },
        { name: 'Leek', unit: 'case', category: 'vegetables' },
      ],
      brand,
    );
    expect(pages).toBe(1);
    const out = text(doc);
    expect(out).toContain('Lettuce Iceberg \\(California\\)');
    expect(out).toContain('Queen Victoria');
    expect(out).toContain('American Classic');
  });

  it('prints the pallet base of each item and brand, and only when some has one', () => {
    const doc = new jsPDF({ unit: 'pt', format: 'letter', compress: false });
    drawCountSheet(
      doc,
      [
        {
          name: 'Lettuce Iceberg',
          unit: '24 ct',
          category: 'greens',
          brands: ['Queen Victoria', 'American Classic'],
          brandBases: { 'Queen Victoria': 14 },
        },
        { name: 'Tomato Roma', unit: '25 lbs', category: 'vegetables', palletBase: 23 },
      ],
      brand,
    );
    const out = text(doc);
    expect(out).toContain('Base = cases per layer');
    expect(out).toContain('(14)');
    expect(out).toContain('(23)');

    const plain = new jsPDF({ unit: 'pt', format: 'letter', compress: false });
    drawCountSheet(plain, [{ name: 'Leek', unit: 'case', category: 'vegetables' }], brand);
    expect(text(plain)).not.toContain('(Base)');
    expect(text(plain)).not.toContain('cases per layer');
  });

  it('shows how many of each brand on the result', () => {
    const doc = new jsPDF({ unit: 'pt', format: 'letter', compress: false });
    drawCountResult(
      doc,
      {
        day: '2026-12-31',
        countedBy: 'Luis',
        status: 'open',
        closedByName: '',
        closedAt: null,
        salesThrough: '',
        total: 1,
        lines: [
          {
            name: 'Green Onion',
            unit: '',
            category: 'vegetables',
            counted: 9,
            app: 9,
            initial: false,
            reason: 'count',
            brands: [
              { brand: 'Queen Victoria', counted: 6 },
              { brand: 'Nova Fresh', counted: 3 },
            ],
          },
        ],
      },
      brand,
    );
    const out = text(doc);
    expect(out).toContain('Queen Victoria');
    expect(out).toContain('Nova Fresh');
  });

  it('adds a total under items that are the same product', () => {
    const doc = new jsPDF({ unit: 'pt', format: 'letter', compress: false });
    const line = {
      unit: '24 ct',
      category: 'greens',
      initial: false,
      reason: 'count',
      group: 'Lettuce Iceberg',
    } as const;
    drawCountResult(
      doc,
      {
        day: '2026-12-31',
        countedBy: 'Luis',
        status: 'open',
        closedByName: '',
        closedAt: null,
        salesThrough: '',
        total: 3,
        lines: [
          { ...line, name: 'Lettuce Iceberg (California)', counted: 161, app: 0 },
          { ...line, name: 'Lettuce Iceberg (Canada)', counted: 75, app: 281 },
          { ...line, name: 'Lettuce Romaine', group: 'Lettuce Romaine', counted: 4, app: 4 },
        ],
      },
      brand,
    );
    const out = text(doc);
    expect(out).toContain('Lettuce Iceberg · total');
    expect(out).toContain('236');
    expect(out).toContain('-45');
    expect(out).not.toContain('Lettuce Romaine · total');
  });
});
