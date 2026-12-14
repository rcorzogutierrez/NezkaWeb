import { refKey } from './category';
import { type Product, compareRefs } from './product';

/**
 * QuickBooks item codes for the Nezka products, from the QuickBooks "Item Listing" of
 * 7 Dec 2026 (item list e-mail), matched by Ref. Loaded once from the Products page tasks.
 * Generated from codigos-quickbooks/Codigos_QuickBooks_vs_app.xlsx.
 */

/** Ref. and code that match without doubt. */
export const SURE_CODES: readonly (readonly [ref: string, code: string, name: string])[] = [
  ['01', 'NCHTJ', 'NEZKA CHICOTICOS SABOR JAMON 6/1'],
  ['02', 'NPCJ', 'NEZKA PLANTAIN CHIPS JAR 6/28oz'],
  ['03', 'NSPCJ', 'NEZKA SWEET PLANTAIN CHIPS JAR 6/28oz GLU...'],
  ['06', 'NTTJ', 'NEZKA TOSTONES JAR6/13.5OZ'],
  ['07', 'NSWCC', 'NEZKA SWEETE CONDENSED CREAM 13.5 OZ'],
  ['08', 'NEVC', 'NEZCA EVAPORATED CREAMER 24/12 OZ'],
  ['09', 'NEVFM', 'NEZKA EVAPORATED FLLED MILK'],
  ['11', 'NGCFF', 'NEZCA GROUND CAFFE 20X250GR'],
  ['12', 'NMN', 'NEZKA MANGO NECTAR 24/250ML'],
  ['13', 'NGNT', 'NEZKA GUAVA NECTAR 24/250ML'],
  ['14', 'NCKB', 'NEZKA CHICKEN BOUILLON(CALDO DE POLLO)'],
  ['16', 'NCFN', 'NEZKA COLOR FRIJOLES NEGROS'],
  ['17', 'NKMXS', 'NEZKA MIX SEASONING 8.81 OZ'],
  ['20', 'NSNKCO', 'NEZKA SNACK CRAKERS ORIGINAL 3.52'],
  ['21', 'NSNKCH', 'NEZKA SNACK CRACKERS HAM'],
  ['25', 'NMMX', 'NEZKA MANGO MAX'],
  ['26', 'NDBTC', 'NEZKA DANISH BUTTER COOKIES(340gr)'],
  ['30', 'NKCHCO', 'NEZKA KREMER BISCUIT CHOCOLATE'],
  ['32', 'NKRBCO', 'NEZKA KREME-E BISCUITS ORANGE'],
  ['39', 'MBWDL', 'MY BIT WAFER DULCE LECHE(80GR)'],
  ['40', 'MBWST', 'MY BIT WAFER STRAMBERRY(80GR)'],
  ['42', 'MBRCHO', 'MY BIT ROSQUINHAS CHOCOLATE(250GR)'],
  ['44', 'MBRCC', 'MY BIT ROQUINHAS COCO'],
  ['45', 'NKLLPP', 'NEZKA LOLLIPOP'],
  ['47', 'BKMMCC', 'BAKEMATE MLIK SHORT CAKE COOKIES'],
  ['49', 'NDPPL', 'NEZCA DISPOSABLE PLATES N9'],
  ['56', 'NCM', 'NEZCA COCONUT MILK 13.5fl oz'],
  ['57', 'LLCCM', 'LA LELA COCONUT MILK 13.5 OZ'],
  ['59', 'MNCRK', 'MINI CRAKERS'],
  ['64', 'NMY', 'NEZKA MAYONEZA12/500GM'],
  ['65', 'NKSPG', 'NEZKA SPAGETTI 16 OZ'],
  ['66', 'NMCN', 'NEZKA MACARONI'],
  ['67', 'NMCCH', 'NEZKA MACARONI CHEESE 7.25 OZ'],
  ['68', 'NWDV', 'NEZKA WHITE DESTILLED VINEGAR 32 OZ'],
  ['69', 'NSTS', 'NEZKA SARDINE TOMATOES SAUCE'],
  ['70', 'NCCW', 'NEZKA COCONUT WATER 16.57fl oz'],
  ['71', 'NCCWP', 'NEZCA COCONUT WATER PULPA'],
  ['72', 'NCCMNM', 'NEZCA COCONUT MILK NATA DE COO-MANGO'],
  ['73', 'NCCMNC', 'NEZKA COCONUT MILK WHITH NATA DE COCO ...'],
  ['74', 'NCCMNCB', 'NEZKA COCONUT MILK NATA DE COCO-BANANA'],
  ['75', 'NCCMNCS', 'NEZKA COCONUTMILK NATA DE COCO-SOURS...'],
  ['76', 'NCCMNCP', 'NEZKA COCONUT MILK NATA DE COCO- PINEAP...'],
  ['77', 'NCCMNCST', 'NEZCA COCONUT MILK NATA DE COCO-STRAM...'],
  ['85', 'BKMEC', 'BAKE MATE ECLAIRS'],
  ['106', 'NAZT', 'AZUCAR TURBINADA 12/2 LBS'],
  ['107', 'NAZB', 'AZUCAR BROWN 12/2 LBS'],
  ['108', 'NAZBD', 'NEZKA SUGAR BROWN DARK'],
  ['63', 'NBCHSW', 'NEZKA BRO-CHOCO SANWICH 24/100g'],
  ['80', 'COFL', 'CORN FLAKE 12 oz'],
  ['81', 'FRFL', 'FROSTED FLAKES'],
];

export type DoubtReason = 'several' | 'shared' | 'name' | 'size';

/** A product whose code the person has to choose: the reason and the candidates. */
export interface DoubtfulCode {
  readonly ref: string;
  /** Why it is not sure: QuickBooks has several codes for it, uses the code for another
   * product too, names it differently, or gives another size. */
  readonly why: DoubtReason;
  readonly options: readonly (readonly [code: string, name: string])[];
}

export const DOUBTFUL_CODES: readonly DoubtfulCode[] = [
  { ref: '04', why: 'name', options: [['NKML', 'NEZKA MALANGA CHIPS']] },
  {
    ref: '05',
    why: 'several',
    options: [
      ['NCVC', 'NEZKA CASSAVA CHIPS 6/13.5oz'],
      ['NKYK', 'NEZKA YUCA'],
    ],
  },
  {
    ref: '10',
    why: 'several',
    options: [
      ['PWML', 'POWDER MILK'],
      ['LPL', 'LECHE EN POLVO LELA'],
    ],
  },
  { ref: '18', why: 'shared', options: [['NMG', 'NEZKA MARIE GRAND']] },
  { ref: '19', why: 'shared', options: [['NMG', 'NEZKA MARIE GRAND']] },
  {
    ref: '22',
    why: 'several',
    options: [
      ['NJLA', 'NEZKA JUGO DE LIMON AMARILLO 12/32oz'],
      ['NJLV', 'NEZKA JUGO DE LIMON VERDE 12/32oz'],
    ],
  },
  { ref: '24', why: 'size', options: [['NBTN', 'NEZKA BON TON 4.23 OZ']] },
  {
    ref: '27',
    why: 'several',
    options: [
      ['NPBTCK', 'NEZKA PREMIUN BUTTER COOKIES 2.64X150g'],
      ['NBTCK', 'NEZKA BUTTER COOKIE'],
    ],
  },
  {
    ref: '28',
    why: 'several',
    options: [
      ['NBTCK', 'NEZKA BUTTER COOKIE'],
      ['NPBTCK', 'NEZKA PREMIUN BUTTER COOKIES 2.64X150g'],
    ],
  },
  {
    ref: '29',
    why: 'several',
    options: [
      ['NKRBCV', 'NEZKA KREME-E BISCUITS VAINILLA'],
      ['BKMKRV', 'BAKEMATE KREME VAINILL 150GM/1PC/24PKT'],
    ],
  },
  {
    ref: '31',
    why: 'several',
    options: [
      ['NKRBCS', 'NEZKA KREME-E BISCUITS STRAWBERRY'],
      ['BKMKRS', 'BAKEMATE KREME STRAWBERRY 150GM1PC/24...'],
    ],
  },
  {
    ref: '37',
    why: 'several',
    options: [
      ['MBWCH', 'MY BIT WAFER CHOCOLATE'],
      ['MBTWF', 'BIT WAFER CHOCOLATE'],
    ],
  },
  {
    ref: '46',
    why: 'several',
    options: [
      ['BKMJBC', 'BAKEMATE JUICE BURST ASSORTED FILLED CA...'],
      ['JCBR', 'JUICE BURST'],
    ],
  },
  {
    ref: '48',
    why: 'several',
    options: [
      ['NCHMXP', 'NEZKA CHOCOLATE MIX POWDERED'],
      ['CHDKM', 'CHOCOLATE DRINK MIX'],
    ],
  },
  { ref: '51', why: 'name', options: [['BTG', 'BAGS TO GO']] },
  { ref: '58', why: 'name', options: [['NSKCK', 'NEZKA SNACK CRACKERS']] },
  {
    ref: '78',
    why: 'several',
    options: [
      ['RILCC', 'REFRESCO INSTANTANEO LUMINA(COCO)'],
      ['RILG', 'REFRESCO INSTANTANEO LUMINA(GUAVA)'],
      ['RILL', 'REFRESCO INSTANTANEO LUMINA(LIMON)'],
      ['RILM', 'REFRSCO INSTANTANEO LUMINA(MANGO)'],
      ['RILO', 'REFRESCO INSTANTANEO LUMINA DE (ORANGE)'],
      ['RILP', 'REFRESCO INSTANTANEO LUMINA(PINEAPPLE)'],
      ['RILWM', 'REFRESCO INSTANTANEO(WATER MELON)'],
    ],
  },
  {
    ref: '86',
    why: 'several',
    options: [
      ['BKMCF', 'BAKE MATE CAFE'],
      ['CFFCA', 'CAFFE CANDY 600g 12 pounch(4gx150pcs)'],
    ],
  },
  { ref: '99', why: 'name', options: [['SAL', 'SAL']] },
];

/** A product that gets its code without asking. `name` is the item's name in QuickBooks. */
export interface ReadyCode {
  readonly product: Product;
  readonly code: string;
  readonly name: string;
}

/** A product whose code the person chooses among `options` (or leaves without one). */
export interface CodeChoice {
  readonly product: Product;
  readonly why: DoubtReason;
  readonly options: readonly (readonly [code: string, name: string])[];
}

const SURE_BY_REF = new Map(SURE_CODES.map(([ref, code, name]) => [refKey(ref), { code, name }]));
const DOUBTFUL_BY_REF = new Map(DOUBTFUL_CODES.map((d) => [refKey(d.ref), d]));

/**
 * The products still without a code that the item list has one for: those that are sure and
 * those the person has to choose (unless set aside on this device, `skipped` ids). Products that
 * already have a code are never touched.
 */
export function pendingProductCodes(
  products: readonly Product[],
  skipped: ReadonlySet<string> = new Set(),
): {
  readonly ready: ReadyCode[];
  readonly choose: CodeChoice[];
} {
  const ready: ReadyCode[] = [];
  const choose: CodeChoice[] = [];
  for (const product of [...products].sort(compareRefs)) {
    if (product.code.trim() || !product.ref.trim()) continue;
    const key = refKey(product.ref);
    const sure = SURE_BY_REF.get(key);
    if (sure) {
      ready.push({ product, ...sure });
      continue;
    }
    const doubt = DOUBTFUL_BY_REF.get(key);
    if (doubt && !skipped.has(product.id))
      choose.push({ product, why: doubt.why, options: doubt.options });
  }
  return { ready, choose };
}
