import axe from 'axe-core';

/**
 * Runs axe (the accessibility checker) on a rendered screen and returns its violations as
 * readable lines, so `expect(await axeViolations(page)).toEqual([])` shows what broke.
 *
 * jsdom has no layout, so colour contrast cannot be measured here; the brand tokens in
 * styles.css carry that. A screen is tested on its own, without the app shell, so the rules
 * about the page as a whole (one main landmark, one h1, content inside landmarks) are off.
 */
export async function axeViolations(root: Element): Promise<string[]> {
  const result = await axe.run(root, {
    resultTypes: ['violations'],
    rules: {
      'color-contrast': { enabled: false },
      region: { enabled: false },
      'landmark-one-main': { enabled: false },
      'page-has-heading-one': { enabled: false },
    },
  });
  return result.violations.flatMap((v) =>
    v.nodes.map((n) => `${v.id}: ${v.help} → ${n.target.join(' ')}`),
  );
}
