import { longDate } from '../estimates/estimate';
import { COMPANY_LINES, COMPANY_NAME } from '../pdf/pdf-kit';
import { formatMoney } from '../products/product';
import { PRODUCE_CATEGORY_PDF, type Produce, type ProduceCategory, produceName } from './produce';

/** Picture next to each group's title. */
const GROUP_EMOJI: Record<ProduceCategory, string> = {
  fruits: '🍎',
  vegetables: '🥦',
  greens: '🥬',
  herbs: '🌿',
  roots: '🥔',
  other: '🛒',
};

/**
 * Picture for an item, from the first word of its name that has one. Order matters: "Grape
 * Tomatoes" are tomatoes, "Sweet Potato" a sweet potato, so the more specific words come first.
 * Only pictures that phones from before 2023 show too.
 */
const EMOJI_BY_WORD: readonly (readonly [RegExp, string])[] = [
  [/granny/i, '🍏'],
  [/apple juice|juice/i, '🧃'],
  [/olive oil|oil/i, '🫒'],
  [/pineapple/i, '🍍'],
  [/apple/i, '🍎'],
  [/avocado/i, '🥑'],
  [/plantain/i, '🍌'],
  [/banana/i, '🍌'],
  [/blueberr/i, '🫐'],
  [/strawberr/i, '🍓'],
  [/watermelon/i, '🍉'],
  [/cantaloupe|honeydew|melon/i, '🍈'],
  [/kiwi/i, '🥝'],
  [/lemon|lime/i, '🍋'],
  [/orange|tangerine|mandarin/i, '🍊'],
  [/papaya|mango/i, '🥭'],
  [/grape tomato|plum tomato|tomato/i, '🍅'],
  [/grape/i, '🍇'],
  [/pear/i, '🍐'],
  [/peach/i, '🍑'],
  [/cherr/i, '🍒'],
  [/coconut/i, '🥥'],
  [/onion|leek|shallot/i, '🧅'],
  [/garlic/i, '🧄'],
  [/boniato|sweet potato|yam/i, '🍠'],
  [/potato/i, '🥔'],
  [/carrot/i, '🥕'],
  [/broccoli/i, '🥦'],
  [/corn/i, '🌽'],
  [/cucumber|zucchini/i, '🥒'],
  [/eggplant/i, '🍆'],
  [/jalape|chili|habanero/i, '🌶️'],
  [/pepper/i, '🫑'],
  [/calabaza|pumpkin|squash/i, '🎃'],
  [/mushroom/i, '🍄'],
  [/ginger/i, '🫚'],
  [/beet|radish|turnip|malanga|yuca/i, '🌱'],
  [/salad|spring mix|arugula/i, '🥗'],
  [/basil|cilantro|parsley|mint|rosemary|dill|oregano|thyme|sage|spinach|kale/i, '🌿'],
  [/lettuce|romaine|cabbage|celery|bok choy|red leaf|chayote/i, '🥬'],
];

const CATEGORY_EMOJI: Record<ProduceCategory, string> = {
  fruits: '🍏',
  vegetables: '🥬',
  greens: '🥬',
  herbs: '🌿',
  roots: '🥔',
  other: '✔️',
};

export function produceEmoji(item: Pick<Produce, 'name' | 'category'>): string {
  return EMOJI_BY_WORD.find(([word]) => word.test(item.name))?.[1] ?? CATEGORY_EMOJI[item.category];
}

export function groupEmoji(category: ProduceCategory): string {
  return GROUP_EMOJI[category];
}

/**
 * Items per message. WhatsApp folds a long message behind "Read more"; a group this size stays
 * open on a phone screen, and a longer group is split in parts.
 */
export const LINES_PER_MESSAGE = 20;

/**
 * "🥑 Avocado Hass #1 60 ct *$35.95*": WhatsApp shows the text between asterisks in bold. With
 * brands (only when asked for), they follow the pack: "… 24 ct · Queen Victoria *$32.00*".
 */
export function whatsappLine(item: Produce, brands = false): string {
  let name = item.unit ? `${produceName(item)} ${item.unit}` : produceName(item);
  if (brands && item.brands.length) name += ` · ${item.brands.join(', ')}`;
  const price = item.price === null ? 'Call' : formatMoney(item.price);
  return `${produceEmoji(item)} ${name} *${price}*`;
}

/** What changes the text: only what came in, and which items have photos sent with it. */
export interface WhatsappExtra {
  /** The list holds only what came in: the heading says "Just arrived". */
  readonly arrived?: boolean;
  /** Items with photos: their line ends in 📷. */
  readonly withPhotos?: ReadonlySet<string>;
  /** Say the brands of each item (off unless the person turns it on). */
  readonly brands?: boolean;
}

/**
 * The price list as WhatsApp messages: a heading, then one message per group (or per part of a
 * long group), each short enough to show whole. In English, like the PDF.
 */
export function whatsappMessages(
  items: readonly Produce[],
  date: string,
  extra: WhatsappExtra = {},
): string[] {
  const photos = extra.withPhotos;
  const heading = [
    `🥑 *${COMPANY_NAME.toUpperCase()}* 🥑`,
    extra.arrived ? `🚚 Just arrived · ${longDate(date)}` : `Price list · ${longDate(date)}`,
    '_Price and availability subject to change_',
    `📞 ${COMPANY_LINES[3]}`,
  ].join('\n');
  const messages = [heading];
  const groups = new Map<ProduceCategory, Produce[]>();
  for (const item of items) {
    const group = groups.get(item.category);
    if (group) group.push(item);
    else groups.set(item.category, [item]);
  }
  for (const [category, list] of groups) {
    const parts = Math.ceil(list.length / LINES_PER_MESSAGE);
    const size = Math.ceil(list.length / parts);
    for (let i = 0; i < parts; i++) {
      const title = `${groupEmoji(category)} *${PRODUCE_CATEGORY_PDF[category]}*${parts > 1 ? ` (${i + 1}/${parts})` : ''}`;
      const lines = list
        .slice(i * size, (i + 1) * size)
        .map((item) => whatsappLine(item, extra.brands) + (photos?.has(item.id) ? ' 📷' : ''));
      messages.push([title, ...lines].join('\n'));
    }
  }
  return messages;
}
