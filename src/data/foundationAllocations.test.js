import { describe, expect, it } from 'vitest';
import startSmallLedger from '../../docs/recipients/startsmall_daf/Grants-2020-2023.csv?raw';
import { donations, donorsById, historicalDonorsById, recipientsById } from './generatedData';
import {
  calculateCategoryBreakdownForDonationFromCombined,
  calculateDonorStatsFromCombined,
  createCombinedAssumptions,
  createDefaultAssumptions,
  getCostPerLifeFromCombined,
  getCostPerLifeForRecipientCategoryFromCombined,
} from '../utils/assumptionsDataHelpers';
import { normalizeUserAssumptions } from '../utils/assumptionsAPIHelpers';

const defaults = createDefaultAssumptions();
const combined = createCombinedAssumptions(defaults);
const portions = (fund, cause, model = combined) =>
  donations
    .filter((row) => row.recipientId === fund)
    .map((row) =>
      calculateCategoryBreakdownForDonationFromCombined(model, row).find((part) => part.categoryId === cause)
    );
const cost = (model, id, cause) => getCostPerLifeForRecipientCategoryFromCombined(model, id, cause, 2021);
const disable = (recipient, category, effectId) =>
  createCombinedAssumptions(
    defaults,
    normalizeUserAssumptions(
      {
        recipients: { [recipient]: { categories: { [category]: { effects: [{ effectId, disabled: true }] } } } },
      },
      defaults
    )
  );

describe('fund allocations', () => {
  it.each([
    ['musk-foundation', 'ai-risk', 4_000_000],
    ['musk-foundation-california', 'ai-risk', 3_500_000],
    ['good-ventures', 'ai-capabilities', 30_000_000],
    ['chan-zuckerberg-initiative', 'pandemics', 2_501_909],
    ['paulson-family-foundation', 'global-health', 22_000_000],
    ['thiel-foundation', 'ai-risk', 1_654_000],
    ['stephen-a-schwarzman-foundation', 'science-tech', 177_200_000],
    ['khao-kheow-open-zoo', 'other', 150_000],
  ])('keeps %s / %s at the documented amount across all donor credits', (fund, cause, amount) => {
    expect(portions(fund, cause).reduce((sum, part) => sum + part.amount, 0)).toBeCloseTo(amount, 4);
  });

  it('keeps veterinary care and shared computing facilities out of the specialized cause estimates', () => {
    const fund = 'stephen-a-schwarzman-foundation';
    expect(recipientsById[fund].categories).not.toHaveProperty('animal-welfare');
    expect(recipientsById[fund].categories).not.toHaveProperty('ai-capabilities');
    expect(portions(fund, 'other').reduce((sum, part) => sum + part.amount, 0)).toBeGreaterThanOrEqual(25_100_000);
  });

  it('reconciles Start Small to grants by purpose and leaves undistributed funds in Other', () => {
    const [deposit] = donations.filter((row) => row.recipientId === 'startsmall-daf');
    const grants = startSmallLedger.trim().split('\n').slice(1);
    const amounts = {};
    let paid = 0;
    for (const line of grants) {
      // Only the last column (grantee name) can contain quoted commas.
      const [, dollars, cause] = line.split(',', 3);
      amounts[cause] = (amounts[cause] ?? 0) + Number(dollars);
      paid += Number(dollars);
    }
    expect(grants).toHaveLength(387);
    expect(paid).toBe(634_681_561);
    expect(amounts).not.toHaveProperty('pandemics');
    amounts.other += deposit.creditedAmount - paid;
    const parts = calculateCategoryBreakdownForDonationFromCombined(combined, deposit);
    expect(Object.fromEntries(parts.map(({ categoryId, amount }) => [categoryId, Math.round(amount)]))).toEqual(
      amounts
    );
  });

  it('keeps foundation estimates independent of edits to the charities they fund', () => {
    const model = disable('future-of-life-institute', 'ai-risk', 'population');
    expect(cost(model, 'future-of-life-institute', 'ai-risk')).toBe(Infinity);
    for (const id of ['musk-foundation', 'musk-foundation-california', 'good-ventures']) {
      expect(cost(model, id, 'ai-risk')).toBe(cost(combined, id, 'ai-risk'));
    }
    expect(cost(disable('musk-foundation', 'ai-risk', 'population'), 'musk-foundation', 'ai-risk')).toBe(Infinity);
  });

  it.each([
    [
      'education',
      ['gates-foundation', 'musk-foundation', 'startsmall-daf', 'thiel-foundation', 'benificus-foundation'],
    ],
    ['science-tech', ['arcadia-fund', 'startsmall-daf']],
  ])('applies changes to %s across funds with multiple grantees', (cause, funds) => {
    const model = createCombinedAssumptions(defaults, {
      categories: { [cause]: { effects: [{ effectId: 'standard', costPerQALY: 1_000 }] } },
    });
    const editedCost = getCostPerLifeFromCombined(model, cause, 2021);
    expect(editedCost).not.toBe(getCostPerLifeFromCombined(combined, cause, 2021));
    for (const fund of funds) {
      expect(cost(model, fund, cause)).toBe(editedCost);
    }
  });

  it('inherits the cause cost at Good Ventures and keeps both Musk foundations’ own estimates', () => {
    const model = createCombinedAssumptions(defaults, {
      categories: { 'ai-risk': { effects: [{ effectId: 'population', costPerMicroprobability: 3_000_000 }] } },
    });
    expect(cost(model, 'good-ventures', 'ai-risk')).toBe(getCostPerLifeFromCombined(model, 'ai-risk', 2021));
    for (const id of ['musk-foundation', 'musk-foundation-california']) {
      expect(cost(model, id, 'ai-risk')).toBe(cost(combined, 'future-of-life-institute', 'ai-risk'));
    }
  });

  it('keeps historical profiles and recipients accessible without contaminating live totals', () => {
    const ranked = calculateDonorStatsFromCombined(combined);
    for (const id of ['warren-buffett', 't-denny-sanford']) {
      expect(donorsById).not.toHaveProperty(id);
      expect(ranked.some((row) => row.id === id)).toBe(false);
      expect(donations.some((row) => row.donorId === id)).toBe(false);
      const profile = historicalDonorsById[id];
      expect(profile.donations.length).toBeGreaterThan(0);
      for (const row of profile.donations) {
        expect(row.date <= profile.deathDate).toBe(true);
        expect(recipientsById).toHaveProperty(row.recipientId);
      }
    }
    expect(historicalDonorsById).not.toHaveProperty('barbara-picower');
    expect(recipientsById).not.toHaveProperty('bezos-unidentified-climate');
  });
});
