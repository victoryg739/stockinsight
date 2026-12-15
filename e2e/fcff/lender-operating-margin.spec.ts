import { test, expect, Page } from '@playwright/test';
import { mockAuth } from '../helpers/auth';
import { mockFcffApis } from '../helpers/mock-apis';
import { seedFcffState, AAPL_STATE } from '../helpers/seed-state';

/**
 * Banks and card lenders (AXP, JPM) come from Yahoo with no Operating Income or
 * EBIT line. The Fundamental Data popout shows a pre-tax margin for them instead
 * of a blank operating margin, and the DCF page warns that the base EBIT margin
 * could not be filled in (it lands at 0%).
 *
 * Figures: AXP 10-K, already normalized the way /api/annual/* returns them.
 */
const AXP_INCOME = [
  {
    date: '2025-12-31',
    values: {
      'Operating Revenue': 72_230e6, 'Total Revenue': 72_230e6, 'Net Interest Income': 17_364e6,
      'Interest Income': 25_598e6, 'Interest Expense': 8_234e6, 'Pretax Income': 13_795e6,
      'Tax Provision': 2_962e6, 'Net Income': 10_833e6,
    },
  },
  {
    date: '2024-12-31',
    values: {
      'Operating Revenue': 65_949e6, 'Total Revenue': 65_949e6, 'Net Interest Income': 15_543e6,
      'Interest Income': 23_795e6, 'Interest Expense': 8_252e6, 'Pretax Income': 12_895e6,
      'Tax Provision': 2_766e6, 'Net Income': 10_129e6,
    },
  },
  {
    date: '2023-12-31',
    values: {
      'Operating Revenue': 60_515e6, 'Total Revenue': 60_515e6, 'Net Interest Income': 13_134e6,
      'Interest Income': 19_983e6, 'Interest Expense': 6_849e6, 'Pretax Income': 10_513e6,
      'Tax Provision': 2_139e6, 'Net Income': 8_374e6,
    },
  },
  // Yahoo's near-empty placeholder year
  { date: '2021-12-31', values: { 'Occupancy And Equipment': 2_431e6 } },
];

const bs = (assets: number, liabilities: number, equity: number, debt: number, cash: number) => ({
  'Total Assets': assets, 'Total Liabilities Net Minority Interest': liabilities,
  'Stockholders Equity': equity, 'Total Equity Gross Minority Interest': equity,
  'Total Debt': debt, 'Cash And Cash Equivalents': cash, 'Net Debt': debt - cash,
});
const AXP_BALANCE = [
  { date: '2025-12-31', values: bs(300_052e6, 266_578e6, 33_474e6, 57_759e6, 47_708e6) },
  { date: '2024-12-31', values: bs(271_461e6, 241_197e6, 30_264e6, 51_089e6, 40_552e6) },
  { date: '2023-12-31', values: bs(261_108e6, 233_051e6, 28_057e6, 49_159e6, 46_530e6) },
];

const json = (body: unknown) => ({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });

async function mockAxpStatements(page: Page) {
  await page.route('**/api/annual/income-statement**', (route) => route.fulfill(json(AXP_INCOME)));
  await page.route('**/api/annual/balance-sheet**', (route) => route.fulfill(json(AXP_BALANCE)));
  await page.route('**/api/finnhub/sec-filings**', (route) => route.fulfill(json([])));
}

/** What the page holds after fetching AXP: revenue fills in, the EBIT margin can't (NaN -> 0). */
const LENDER_STATE = {
  ...AAPL_STATE,
  symbol: 'AXP',
  fetchedInputs: AAPL_STATE.fetchedInputs.map((i) => {
    if (i.id === 'baseRevenue') return { ...i, value: 77_588_000_000 };
    if (i.id === 'baseEbitMargin') return { ...i, value: 0 };
    return i;
  }),
};

const WARNING = 'missing-ebit-margin-warning';

test.describe('Lenders with no operating income line', () => {
  test.beforeEach(async ({ page }) => {
    await mockAuth(page);
    await mockFcffApis(page);
  });

  test('DCF warns that the base EBIT margin could not be filled in', async ({ page }) => {
    await seedFcffState(page, LENDER_STATE);
    await page.goto('/fcff?symbol=AXP');

    const warning = page.getByTestId(WARNING);
    await expect(warning).toBeVisible();
    await expect(warning).toContainText('base EBIT margin is 0%');

    // Entering a margin by hand clears it
    await page.getByRole('button', { name: 'Show More' }).click();
    await page.locator('#baseEbitMargin').fill('19');
    await expect(warning).toBeHidden();
  });

  test('no warning for a company that reports operating income', async ({ page }) => {
    await seedFcffState(page);
    await page.goto('/fcff?symbol=AAPL');

    await expect(page.getByTestId('implied-share-price')).toBeVisible();
    await expect(page.getByTestId(WARNING)).toHaveCount(0);
  });

  test('Fundamental Data shows a pre-tax margin and no NaN ROIC', async ({ page }) => {
    await mockAxpStatements(page);
    await seedFcffState(page, LENDER_STATE);
    await page.goto('/fcff?symbol=AXP');

    await page.getByRole('button', { name: 'Fundamental Data' }).click();

    // 13,795 / 72,230 = 19.10%; 12,895 / 65,949 = 19.55%; 10,513 / 60,515 = 17.37%
    const margin = page.getByRole('row', { name: /Pre-tax Margin \(%\)/ });
    await expect(margin).toContainText('19.10%');
    await expect(margin).toContainText('19.55%');
    await expect(margin).toContainText('17.37%');
    // (13,795 - 12,895) / 12,895 = 6.98%
    await expect(page.getByRole('row', { name: /Pre-tax Income Growth Rate/ })).toContainText('6.98%');
    await expect(page.getByRole('row', { name: /^Operating Margin/ })).toHaveCount(0);

    const roic = page.getByRole('row', { name: /Return on Invested Capital \(ROIC\)/ });
    await expect(roic).toContainText('N/A');
    await expect(roic).not.toContainText('NaN');
    // ROE still computes: 10,833 / 33,474 = 32.36%
    await expect(page.getByRole('row', { name: /Return on Equity \(ROE\)/ })).toContainText('32.36%');
  });
});
