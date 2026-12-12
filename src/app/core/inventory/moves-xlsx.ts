import { type Cell, type Sheet, xlsx } from '../xlsx/xlsx';
import type { Move, MoveKind } from './inventory';

/** The words the sheet needs, in the language of the app. */
export interface MovesSheetText {
  readonly title: string;
  readonly subtitle: string;
  readonly headers: readonly [string, string, string, string, string, string, string, string];
  readonly kinds: Readonly<Record<MoveKind, string>>;
  readonly when: (m: Move) => string;
}

/** The movements shown, one per row, newest first. */
export function movesSheet(moves: readonly Move[], text: MovesSheetText): Sheet {
  const rows: (Cell | null)[][] = [
    [{ value: text.title, style: 'title' }],
    [{ value: text.subtitle, style: 'subtitle' }],
    [],
    text.headers.map((value) => ({ value, style: 'header' as const })),
  ];
  for (const m of moves) {
    const values = [
      text.when(m),
      text.kinds[m.kind],
      m.name,
      m.unit,
      String(m.qty),
      String(m.after),
      [m.ref, m.party].filter(Boolean).join(' · '),
      m.byName,
    ];
    rows.push(values.map((value) => ({ value, style: 'cell' as const })));
  }
  return {
    name: 'Moves',
    widths: [18, 16, 30, 12, 9, 9, 40, 18],
    rows,
    freeze: { rows: 4, cols: 3 },
    headerRow: 4,
  };
}

export function movesXlsx(moves: readonly Move[], text: MovesSheetText): Blob {
  return xlsx(movesSheet(moves, text));
}
