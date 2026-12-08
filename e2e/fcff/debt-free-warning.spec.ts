import { test, expect } from '@playwright/test';
import { mockAuth } from '../helpers/auth';
import { mockFcffApis } from '../helpers/mock-apis';
import { seedFcffState, AAPL_STATE } from '../helpers/seed-state';

/**
 * Yahoo omits "Total Debt" for debt-free companies (e.g. ANET, MNST, ISRG), so the
 * sales-to-capital auto-fill never runs and reinvestment silently falls back to zero.
 * The page must warn the user instead of quietly overstating value.
 */
const DEBT_FREE_STATE = {
  ...AAPL_STATE,
  symbol: 'NODEBT',
  inputs: AAPL_STATE.inputs.map((i) => (i.id.startsWith('salesToCap') ? { ...i, value: 0 } : i)),
  fetchedInputs: AAPL_STATE.fetchedInputs.map((i) => (i.id === 'totalDebt' ? { ...i, value: 0 } : i)),
  salesToCapManuallyEdited: { salesToCapYr1: false, salesToCapYr2to5: false, salesToCapYr6to10: false },
};

const WARNING = 'debt-free-sales-to-cap-warning';

test.describe('Debt-free company: sales-to-capital warning', () => {
  test.beforeEach(async ({ page }) => {
    await mockAuth(page);
    await mockFcffApis(page);
  });

  test('shows the warning when sales to capital could not be auto-filled', async ({ page }) => {
    await seedFcffState(page, DEBT_FREE_STATE);
    await page.goto('/fcff?symbol=NODEBT');

    await expect(page.getByTestId(WARNING)).toBeVisible();
    await expect(page.getByTestId(WARNING)).toContainText('reinvestment is set to zero');
  });

  test('warning stays until all three sales-to-capital values are entered', async ({ page }) => {
    await seedFcffState(page, DEBT_FREE_STATE);
    await page.goto('/fcff?symbol=NODEBT');
    const warning = page.getByTestId(WARNING);
    await expect(warning).toBeVisible();

    await page.locator('#salesToCapYr1').fill('2');
    await page.locator('#salesToCapYr2to5').fill('2');
    await expect(warning).toBeVisible();

    await page.locator('#salesToCapYr6to10').fill('2');
    await expect(warning).toBeHidden();
  });

  test('no warning for a company that has debt', async ({ page }) => {
    await seedFcffState(page);
    await page.goto('/fcff?symbol=AAPL');

    await expect(page.getByTestId('implied-share-price')).toBeVisible();
    await expect(page.getByTestId(WARNING)).toHaveCount(0);
  });
});
