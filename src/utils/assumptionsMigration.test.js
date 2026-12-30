import { describe, expect, it } from 'vitest';
import { createDefaultAssumptions } from './assumptionsDataHelpers';
import { normalizeStoredAssumptions, normalizeUserAssumptions } from './assumptionsAPIHelpers';
import { recipientHistory } from '../constants/recipientHistory';

const defaults = createDefaultAssumptions();
const education = { effects: [{ effectId: 'standard', overrides: { costPerQALY: 1234 } }] };
const toronto = { categories: { education } };
const globalParameters = { discountRate: 0.035 };

describe('reading assumptions saved before a recipient update', () => {
  it('preserves edits on the same recipient and on unrelated causes without redirecting obsolete edits', () => {
    const housing = { effects: [{ effectId: 'standard', multipliers: { costPerQALY: 2 } }] };
    const categories = { education: { effects: [{ effectId: 'standard', costPerQALY: 555 }] } };
    const input = {
      globalParameters,
      categories,
      recipients: {
        'university-of-toronto': toronto,
        'bezos-day-one-fund': { categories: { education, housing } },
        'day-1-academies': { categories: { education: { effects: [{ effectId: 'standard', disabled: true }] } } },
      },
    };
    const original = globalThis.structuredClone(input);
    const result = normalizeStoredAssumptions(input, defaults);
    expect(result.assumptions).toEqual({
      globalParameters,
      categories,
      recipients: {
        'bezos-day-one-fund': { categories: { housing } },
        'day-1-academies': original.recipients['day-1-academies'],
      },
    });
    expect(result.skipped).toEqual(['University of Toronto', expect.stringContaining('(Education)')]);
    expect(input).toEqual(original);
    expect(normalizeStoredAssumptions(result.assumptions, defaults)).toEqual({
      assumptions: result.assumptions,
      skipped: [],
    });
    expect(() => normalizeUserAssumptions(input, defaults)).toThrow(/unknown recipient/);
  });

  it.each([
    ['startsmall-daf', 'pandemics'],
    ['stephen-a-schwarzman-foundation', 'animal-welfare'],
    ['stephen-a-schwarzman-foundation', 'ai-capabilities'],
    ['khao-kheow-open-zoo', 'animal-welfare'],
  ])('skips the former %s / %s override without applying it to a new cause', (id, cause) => {
    const { effectId } = defaults.categories[cause].effects[0];
    const input = {
      globalParameters,
      recipients: { [id]: { categories: { [cause]: { effects: [{ effectId, disabled: true }] } } } },
    };
    const result = normalizeStoredAssumptions(input, defaults);
    expect(result.assumptions).toEqual({ globalParameters });
    expect(result.skipped).toEqual([expect.stringContaining(defaults.categories[cause].name)]);
    expect(() => normalizeUserAssumptions(input, defaults)).toThrow();
  });

  it('recognizes exactly the historical category associations and honors any that return to the site', () => {
    const recipients = {};
    for (const [id, former] of Object.entries(recipientHistory)) {
      const categories = {};
      for (const category of former.categories) {
        const { effectId } = defaults.categories[category].effects[0];
        categories[category] = { effects: [{ effectId, disabled: true }] };
      }
      recipients[id] = { categories };
    }
    const restored = { name: 'University of Toronto', categories: { education: { fraction: 1 } } };
    const result = normalizeStoredAssumptions(
      { recipients, globalParameters },
      { ...defaults, recipients: { ...defaults.recipients, 'university-of-toronto': restored } }
    );
    expect(result.assumptions.globalParameters).toEqual(globalParameters);
    expect(result.assumptions.recipients['university-of-toronto']).toEqual(recipients['university-of-toronto']);
    for (const [id, entry] of Object.entries(result.assumptions.recipients)) {
      if (id === 'university-of-toronto') continue;
      for (const category of Object.keys(entry.categories)) {
        expect(defaults.recipients[id].categories).toHaveProperty(category);
      }
    }
  });

  it('reports a retired reset even when the underlying category defaults would prune it', () => {
    const reset = { effects: [{ effectId: 'standard', multipliers: { costPerQALY: 1 } }] };
    const recipients = { 'university-of-toronto': { categories: { education: reset } } };
    expect(normalizeStoredAssumptions({ recipients }, defaults)).toEqual({
      assumptions: null,
      skipped: ['University of Toronto'],
    });
  });

  it.each([
    [{ categories: { housing: education } }, /not associated/],
    [{ categories: { education: { effects: [{ effectId: 'fake' }] } } }, /unknown effect/],
    [{ categories: { education: { effects: [{ effectId: 'standard', disabled: 1 }] } } }, /boolean/],
    [{ categories: { education: { effects: [{ effectId: 'standard', overrides: { costPerQALY: 0 } }] } } }, /zero/],
    [JSON.parse('{"__proto__":{}}'), /Forbidden key/],
  ])('rejects malformed retired recipient data before pruning it', (entry, expected) => {
    expect(() =>
      normalizeStoredAssumptions({ recipients: { 'university-of-toronto': entry }, globalParameters }, defaults)
    ).toThrow(expected);
  });

  it('automatically handles a future removal of a currently available recipient', () => {
    const recipients = { ...defaults.recipients };
    delete recipients['day-1-academies'];
    const saved = { globalParameters, recipients: { 'day-1-academies': toronto } };
    expect(normalizeStoredAssumptions(saved, { ...defaults, recipients })).toEqual({
      assumptions: { globalParameters },
      skipped: ['Day 1 Academies (Bezos Academy)'],
    });
  });

  it('still rejects unknown recipients alongside known retirements', () => {
    const recipients = { 'university-of-toronto': toronto, invented: toronto };
    expect(() => normalizeStoredAssumptions({ recipients, globalParameters }, defaults)).toThrow(/unknown recipient/);
  });
});
