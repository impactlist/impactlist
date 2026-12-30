import { expect, test } from '@playwright/test';

// Seed the previous release's storage format once. Reloading must exercise
// what the app actually wrote, so do not reseed on navigation.
test('calculator upgrades old names and keeps unavailable donations editable across reloads', async ({ page }) => {
  await page.goto('/');
  const saved = ['Bezos Day One Fund', 'Chan Zuckerberg Initiative', 'University of Toronto'].map(
    (recipientName, index) => ({
      id: String(index),
      recipientName,
      amount: 100,
      date: '2023',
      isCustomRecipient: false,
    })
  );
  await page.evaluate((records) => window.localStorage.setItem('specificDonations', JSON.stringify(records)), saved);
  await page.goto('/calculator');

  const total = page.getByTestId('calculator-total-donated-value');
  await expect(total).toHaveText('$200');
  await expect(page.getByRole('link', { name: 'Bezos Day One Fund (Families Fund)' })).toHaveAttribute(
    'href',
    '/recipient/bezos-day-one-fund'
  );
  await expect(page.getByRole('link', { name: 'Chan Zuckerberg Initiative Foundation' })).toHaveAttribute(
    'href',
    '/recipient/chan-zuckerberg-initiative'
  );
  const readDonations = () => page.evaluate(() => JSON.parse(window.localStorage.getItem('specificDonations')));
  await expect.poll(readDonations).toMatchObject([
    { ...saved[0], recipientId: 'bezos-day-one-fund', recipientName: 'Bezos Day One Fund (Families Fund)' },
    { ...saved[1], recipientId: 'chan-zuckerberg-initiative', recipientName: 'Chan Zuckerberg Initiative Foundation' },
    { ...saved[2], recipientId: 'university-of-toronto' },
  ]);

  await page.reload();
  const row = page.getByRole('row').filter({ hasText: 'University of Toronto' });
  await expect(row).toContainText('Needs review');
  await expect(row.getByRole('link')).toHaveCount(0);
  await row.getByTitle('Edit donation').click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Search for a recipient').fill('Against Malaria Foundation');
  await dialog.getByRole('option', { name: /Against Malaria Foundation/ }).click();
  await dialog.getByRole('button', { name: 'Update Donation' }).click();
  await expect(total).toHaveText('$300');
  await page.reload();
  await expect(total).toHaveText('$300');
  await expect(page.getByText('Needs review')).toHaveCount(0);
  expect((await readDonations())[2]).toEqual({
    ...saved[2],
    recipientName: 'Against Malaria Foundation',
    recipientId: 'against-malaria-foundation',
  });
});

test('sharing a migrated set and opening its link preserves the full local original', async ({ page }) => {
  const compatible = { globalParameters: { discountRate: 0.03 } };
  const original = {
    id: 'original',
    label: 'Older set',
    source: 'local',
    reference: null,
    assumptions: {
      ...compatible,
      recipients: {
        'university-of-toronto': { categories: { education: { effects: [{ effectId: 'standard', disabled: true }] } } },
      },
    },
  };
  await page.goto('/');
  await page.evaluate((entry) => {
    window.localStorage.setItem('savedAssumptions:v1', JSON.stringify([entry]));
    window.localStorage.setItem('activeAppliedAssumptions:v1', JSON.stringify(entry.assumptions));
  }, original);

  const reference = 'older-set';
  let snapshot;
  await page.route('**/api/shared-assumptions', async (route) => {
    snapshot = { ...route.request().postDataJSON(), id: '0123456789ab', reference };
    await route.fulfill({ json: snapshot });
  });
  await page.route('**/api/shared-assumptions/' + reference, (route) => route.fulfill({ json: snapshot }));
  await page.goto('/assumptions');
  await page.getByRole('button', { name: 'Share', exact: true }).click();
  await page.getByRole('button', { name: 'Create Link' }).click();
  await expect(page.getByText('Share link created.')).toBeVisible();
  expect(snapshot.assumptions).toEqual(compatible);

  await page.goto('/?shared=' + reference);
  await expect(page).toHaveURL('/');
  const stored = await page.evaluate(() => JSON.parse(window.localStorage.getItem('savedAssumptions:v1')));
  expect(stored).toMatchObject([{ ...original, reference }]);
  expect(await page.evaluate(() => JSON.parse(window.localStorage.getItem('activeAppliedAssumptions:v1')))).toEqual(
    compatible
  );
});
