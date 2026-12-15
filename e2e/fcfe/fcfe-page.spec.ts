import { test, expect, Page, Route } from '@playwright/test';
import { mockAuth } from '../helpers/auth';
import { mockFcffApis } from '../helpers/mock-apis';
import AXP_IS from '../../__tests__/fixtures/yahoo/AXP_ttm_income.json';
import AXP_BS from '../../__tests__/fixtures/yahoo/AXP_quarterly_balance.json';

/**
 * The FCFE page end to end, with every API mocked. "SIMP" is a made-up company with
 * round numbers; the expected values come from a longhand calculation written
 * independently of the app (FCFF Simple Ginzu rules, equity cash flows):
 *
 *   revenue 10,000M, net income 1,200M, interest income 50M at a 25% tax rate
 *   equity 6,000M, debt 2,000M, cash 1,000M, 500M shares at $40 (market cap 20,000M)
 *   Rf 4.5%, ERP 5%, mature ERP 4.6%, industry unlevered beta 0.9
 *
 *   sales to capital = 10,000 / (6,000 + 2,000 - 1,000) = 1.43   (as the FCFF page)
 *   debt-funded share = 2,000 / 22,000 = 9.09%
 *   beta = 0.9 x (1 + 0.75 x 0.1) = 0.9675, cost of equity = 4.5 + 0.9675 x 5 = 9.3375%
 *   terminal cost of equity = ROE = 4.5 + 4.6 = 9.1%, perpetuity growth = 4.5%
 *   defaults (15/12% growth, 10% margin): $36.18; with 12/10% growth and 12% -> 14% net margin: $49.47
 */
const M = 1e6;
const TTM_END = '1790726400000'; // 2026-09-30

const SIMP = {
    ttmIncome: {
        [TTM_END]: {
            'Total Revenue': 10_000 * M,
            'Net Income Common Stockholders': 1_200 * M,
            'Net Income': 1_200 * M,
            'Interest Income': 50 * M,
            'Pretax Income': 1_600 * M,
            'Tax Provision': 400 * M,
            'Operating Income': 1_700 * M,
        },
    },
    quarterlyBalance: [
        { date: '2026-09-30', values: { 'Total Equity Gross Minority Interest': 6_000 * M, 'Stockholders Equity': 6_000 * M, 'Cash Cash Equivalents And Short Term Investments': 1_000 * M, 'Total Debt': 2_000 * M } },
        { date: '2026-06-30', values: { 'Stockholders Equity': null } },
        { date: '2025-09-30', values: { 'Total Equity Gross Minority Interest': 5_500 * M, 'Stockholders Equity': 5_500 * M, 'Cash Cash Equivalents And Short Term Investments': 900 * M, 'Total Debt': 2_100 * M } },
    ],
    stockInfo: {
        currentPrice: 40, impliedSharesOutstanding: 500 * M, shortName: 'Simple Co',
        longBusinessSummary: 'A made-up company with round numbers.',
        country: 'United States', financialCurrency: 'USD', industry: 'Software', sector: 'Technology',
        trailingPE: 20, forwardPE: 18, trailingPegRatio: 1, bookValue: 12, debtToEquity: 33, fiftyTwoWeekLow: 30,
        lastFiscalYearEnd: 1764460800,
    },
    industry: { unleveredBeta: 0.9, leveredBeta: 1.15, costOfEquity: 9.5 },
};

const json = (route: Route, body: unknown, status = 200) =>
    route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

async function mockCompany(page: Page, co: Record<string, any>, symbol: string) {
    await page.route(`**/api/ttm/income-statement?symbol=${symbol}`, (r) => json(r, co.ttmIncome));
    await page.route(`**/api/quarterly/balance-sheet?symbol=${symbol}`, (r) => json(r, co.quarterlyBalance));
    await page.route(`**/api/stock-info?symbol=${symbol}`, (r) => json(r, co.stockInfo));
    await page.route('**/api/aswath-data/industry-equity**', (r) => json(r, co.industry));
}

async function mockMarket(page: Page) {
    await mockAuth(page);
    await mockFcffApis(page);
    // registered after mockFcffApis, so these win
    await page.route('**/api/risk-free-rate', (r) => json(r, { regularMarketPrice: 4.5 }));
    await page.route('**/api/aswath-data/country-risk-premium**', (r) =>
        json(r, { equity_risk_premium: 5, corporate_tax_rate: 25, mature_market_erp: 4.6 }));
    await page.route('**/api/valuation-groups', (r) => json(r, []));
    await page.route('**/api/logo**', (r) => r.fulfill({ status: 404, body: '' }));
}

const input = (page: Page, id: string) => page.locator(`#${id}`);
const cell = (page: Page, row: string, i: number) => page.getByTestId(`fcfe-cell-${row}-${i}`);

/** The story used in most tests: 12% then 10% revenue growth, net margin 12% rising to 14%. */
async function enterStory(page: Page) {
    await input(page, 'revGrowthYr1').fill('12');
    await input(page, 'revGrowthYr2to5').fill('10');
    await input(page, 'netMarginYr1').fill('12');
    await input(page, 'netMarginYr10').fill('14');
}

async function openSimp(page: Page) {
    await page.goto('/fcfe?symbol=SIMP');
    await expect(page.getByTestId('fcfe-page')).toBeVisible();
    await expect(input(page, 'salesToCapYr1')).toHaveValue('1.43');
}

test.describe('FCFE page', () => {
    test.beforeEach(async ({ page }) => {
        await mockMarket(page);
        await mockCompany(page, SIMP, 'SIMP');
    });

    test('the FCFF page inputs, defaults and auto-fill', async ({ page }) => {
        await openSimp(page);
        const inputs = page.getByTestId('fcfe-inputs-section');
        for (const label of ['Rev Growth Yr 1', 'Rev Growth (Yrs 2-5)', 'Net Margin Yr 1', 'Net Margin In Yr 10', 'Years of Convergence', 'Sales to Capital Yr 1', 'Sales to Capital Yr 2 to 5', 'Sales to Capital Yr 6 to 10', 'Reinvestment Funded by Debt']) {
            await expect(inputs.getByText(label, { exact: true })).toBeVisible();
        }
        await expect(input(page, 'revGrowthYr1')).toHaveValue('15');
        await expect(input(page, 'revGrowthYr2to5')).toHaveValue('12');
        await expect(input(page, 'yrsConvergence')).toHaveValue('5');
        await expect(input(page, 'salesToCapYr2to5')).toHaveValue('1.43');
        await expect(input(page, 'salesToCapYr6to10')).toHaveValue('1.43');
        await expect(input(page, 'debtRatio')).toHaveValue('9.09');
        await expect(page.getByTestId('fcfe-base-net-margin')).toHaveText('11.63%'); // (1,200 - 50 x 0.75) / 10,000
        await expect(page.getByTestId('fcfe-stat-beta')).toContainText('0.97');
        await expect(page.getByTestId('fcfe-stat-ke')).toContainText('9.34%');
        await expect(page.getByTestId('fcfe-stat-ke-terminal')).toContainText('9.1%');
        await expect(page.getByTestId('fcfe-bank-mode-banner')).toHaveCount(0);
        await expect(page.getByTestId('implied-share-price')).toHaveText('$36.18');
    });

    test('header: no subtitle, a gap under the search box, and FCFF / FCFE in the navbar', async ({ page }) => {
        await openSimp(page);
        await expect(page.getByText('value of equity = PV of free cash flow to equity')).toHaveCount(0);
        const nav = page.locator('nav');
        await expect(nav.getByRole('link', { name: 'FCFF', exact: true })).toHaveAttribute('href', '/fcff');
        await expect(nav.getByRole('link', { name: 'FCFE', exact: true })).toHaveAttribute('href', '/fcfe');
        await expect(nav.getByRole('link', { name: 'FCFE', exact: true })).toHaveAttribute('aria-current', 'page');
        // the stock info card sits clear of the search box, as on the FCFF page
        const searchBox = await page.getByPlaceholder(/search/i).first().boundingBox();
        const card = await page.getByTestId('fcfe-page').locator('> div').first().boundingBox();
        expect(searchBox && card && card.y - (searchBox.y + searchBox.height)).toBeGreaterThanOrEqual(24);
    });

    test('Copy AI Prompt copies an FCFE prompt built from this page', async ({ page, context }) => {
        await context.grantPermissions(['clipboard-read', 'clipboard-write']);
        await openSimp(page);
        await page.getByRole('button', { name: 'Copy AI Prompt' }).click();
        await expect(page.getByRole('button', { name: 'Prompt Copied!' })).toBeVisible();
        const text = await page.evaluate(() => navigator.clipboard.readText());
        expect(text).toContain('FCFE (free cash flow to equity)');
        expect(text).toContain('Simple Co (ticker: SIMP)');
        expect(text).toContain('Net margin (net income ÷ revenue): 11.63%'); // the page's base net margin
        expect(text).toContain('Sales-to-capital ratio (base year): 1.43');
        expect(text).toContain('Beta used: 0.97');
        expect(text).toContain('Cost of equity, years 1-5: 9.34%');
        expect(text).toContain('"netMarginYr10"');
        expect(text).not.toContain('Operating Margin');
    });

    test('your assumptions value the company like the longhand calculation, with the FCFF fades', async ({ page }) => {
        await openSimp(page);
        await enterStory(page);
        await expect(page.getByTestId('implied-share-price')).toHaveText('$49.47');

        // Revenue growth: years 2-5 flat, then a straight line to perpetuity growth (4.5%) by year 10
        await expect(cell(page, 'fcfeRevenueGrowth', 1)).toHaveText('12%');
        await expect(cell(page, 'fcfeRevenueGrowth', 5)).toHaveText('10%');
        await expect(cell(page, 'fcfeRevenueGrowth', 6)).toHaveText('8.9%');
        await expect(cell(page, 'fcfeRevenueGrowth', 10)).toHaveText('4.5%');
        // Net margin converges over 5 years, as the FCFF operating margin does
        await expect(cell(page, 'fcfeNetMargin', 0)).toHaveText('11.63%');
        await expect(cell(page, 'fcfeNetMargin', 2)).toHaveText('12.8%');
        await expect(cell(page, 'fcfeNetMargin', 5)).toHaveText('14%');
        // FCFE = net income - (1 - 9.09%) x reinvestment; year 1: 1,344 - 783.22 + 71.19
        await expect(cell(page, 'fcfeNetIncome', 1)).toHaveText('1,344');
        await expect(cell(page, 'fcfeReinvestment', 1)).toHaveText('783.22');
        await expect(cell(page, 'fcfeDebtFunded', 1)).toHaveText('71.19');
        await expect(cell(page, 'fcfe', 1)).toHaveText('631.98');
        await expect(cell(page, 'fcfe', 10)).toHaveText('2,524.84');
        await expect(cell(page, 'fcfe', 11)).toHaveText('1,676.26'); // terminal: NI x (1 - 4.5 / 9.1)
        // Cost of equity: flat for years 1-5, then a straight line to the terminal 9.1%
        await expect(cell(page, 'fcfeCostOfEquity', 5)).toHaveText('9.34%');
        await expect(cell(page, 'fcfeCostOfEquity', 7)).toHaveText('9.24%');
        await expect(cell(page, 'fcfeCostOfEquity', 10)).toHaveText('9.1%');
        await expect(cell(page, 'fcfePv', 10)).toHaveText('1,040.82');
        await expect(page.getByTestId('fcfe-output-terminalValue')).toContainText('36,440.39');
        await expect(page.getByTestId('fcfe-output-cashAdded')).toContainText('$1,000M');
        await expect(page.getByTestId('fcfe-output-equityValue')).toContainText('24,734.73');
        // ROE check table
        await expect(page.getByTestId('fcfe-roe-table')).toBeVisible();
        await expect(cell(page, 'fcfeRoe', 11)).toHaveText('9.1%');
    });

    test('assumption overrides: greyed defaults, switching on seeds the value', async ({ page }) => {
        await openSimp(page);
        await enterStory(page);
        await expect(page.getByTestId('fcfe-override-terminalRoe-auto')).toHaveText('9.10%');
        await page.locator('#fcfe-override-terminalRoe-button').click();
        await expect(page.locator('#fcfe-override-terminalRoe-input')).toHaveValue('9.1');
        await expect(page.getByTestId('implied-share-price')).toHaveText('$49.47');
        await page.locator('#fcfe-override-terminalRoe-input').fill('15');
        await expect(page.getByTestId('implied-share-price')).toHaveText('$61.03');

        // perpetuity growth above the risk-free rate is flagged
        await page.locator('#fcfe-override-revGrowthPerpetuity-button').click();
        await page.locator('#fcfe-override-revGrowthPerpetuity-input').fill('5');
        await expect(page.getByTestId('fcfe-warning-terminalGrowthAboveRiskFree')).toBeVisible();
        // terminal cost of equity at or below growth: no value
        await page.locator('#fcfe-override-terminalCostOfEquity-button').click();
        await page.locator('#fcfe-override-terminalCostOfEquity-input').fill('5');
        await expect(page.getByTestId('fcfe-warning-terminalKeNotAboveGrowth')).toBeVisible();
        await expect(page.getByTestId('fcfe-output-valuePerShare')).toContainText('N/A');
    });

    test('typed-over inputs stay put; bank mode switches sales to capital to revenue to equity', async ({ page }) => {
        await openSimp(page);
        await input(page, 'salesToCapYr1').fill('2');
        await page.locator('#fcfe-toggle-bankMode-button').click();
        await expect(page.getByTestId('fcfe-bank-mode-banner')).toBeVisible();
        await expect(page.getByText('Revenue to Equity Yr 2 to 5', { exact: true })).toBeVisible();
        await expect(input(page, 'salesToCapYr2to5')).toHaveValue('1.67'); // 10,000 / 6,000
        await expect(input(page, 'salesToCapYr1')).toHaveValue('2'); // yours, kept
        await expect(input(page, 'debtRatio')).toHaveValue('0');
        await expect(page.getByTestId('fcfe-output-cashAdded')).toContainText('$0M');
        await expect(page.getByTestId('fcfe-stat-beta')).toContainText('1.15');
        await page.locator('#fcfe-toggle-bankMode-button').click();
        await expect(input(page, 'salesToCapYr2to5')).toHaveValue('1.43');
        await expect(input(page, 'debtRatio')).toHaveValue('9.09');
    });

    test('a zero sales to capital warns', async ({ page }) => {
        await openSimp(page);
        await input(page, 'salesToCapYr6to10').fill('0');
        await expect(page.getByTestId('fcfe-warning-salesToCapNotPositive')).toBeVisible();
        await expect(cell(page, 'fcfeReinvestment', 6)).toHaveText('0');
    });

    test('state survives a reload without refetching', async ({ page }) => {
        let incomeCalls = 0;
        page.on('request', (req) => {
            if (req.url().includes('/api/ttm/income-statement')) incomeCalls++;
        });
        await openSimp(page);
        await enterStory(page);
        await input(page, 'salesToCapYr1').fill('2');
        await expect(page.getByTestId('implied-share-price')).not.toHaveText('$49.47');
        const value = await page.getByTestId('implied-share-price').textContent();
        await page.waitForTimeout(800); // debounced save
        await page.reload();
        await expect(page.getByTestId('implied-share-price')).toHaveText(value!);
        await expect(input(page, 'salesToCapYr1')).toHaveValue('2');
        expect(incomeCalls).toBe(1);
    });

    test('search box: loads fresh, and a saved ticker is refetched rather than mixed with old state', async ({ page }) => {
        await page.route('**/api/finnhub/stock-symbols', (r) => json(r, []));
        await mockCompany(page, { ...SIMP, stockInfo: { ...SIMP.stockInfo, shortName: 'Second Co' } }, 'SECO');
        let simpLoads = 0;
        page.on('request', (req) => {
            if (req.url().includes('/api/ttm/income-statement?symbol=SIMP')) simpLoads++;
        });
        const search = async (sym: string) => {
            await page.locator('#simple-search').fill(sym);
            await page.locator('button[type="submit"]').first().click();
        };

        await page.goto('/fcfe');
        await search('SIMP');
        await expect(page).toHaveURL(/\/fcfe\?symbol=SIMP/);
        await expect(page.getByTestId('fcfe-page')).toBeVisible();
        await enterStory(page);
        await expect(page.getByTestId('implied-share-price')).toHaveText('$49.47');
        await page.waitForTimeout(800); // saved to sessionStorage

        await search('SECO');
        await expect(page).toHaveURL(/\/fcfe\?symbol=SECO/);
        await expect(page.getByText('Second Co')).toBeVisible();

        // Searching SIMP again is a fresh fetch: your inputs are gone, the defaults are back
        await search('SIMP');
        await expect(page).toHaveURL(/\/fcfe\?symbol=SIMP/);
        await expect(page.getByTestId('implied-share-price')).toHaveText('$36.18');
        await expect(input(page, 'revGrowthYr1')).toHaveValue('15');
        expect(simpLoads).toBe(2);
    });

    test('unknown symbol shows the error screen', async ({ page }) => {
        await page.route('**/api/ttm/income-statement?symbol=NOPE', (r) => json(r, { error: 'No data found' }, 404));
        await page.route('**/api/stock-info?symbol=NOPE', (r) => json(r, {}, 404));
        await page.goto('/fcfe?symbol=NOPE');
        await expect(page.getByText('No such symbol. Please enter valid symbol')).toBeVisible();
    });

    test('sensitivity analysis varies the FCFE inputs', async ({ page }) => {
        await openSimp(page);
        await enterStory(page);
        await expect(page.getByTestId('implied-share-price')).toHaveText('$49.47');
        await page.getByTestId('fcfe-tool-sensitivity').click();
        const select = page.locator('select').filter({ has: page.locator('option', { hasText: 'Select a variable' }) });
        await expect(select.locator('option', { hasText: 'Initial WACC' })).toHaveCount(0); // FCFF-only
        await expect(select.locator('option', { hasText: 'Net Margin In Yr 10' })).toHaveCount(1);
        await select.selectOption({ label: 'Rev Growth (Yrs 2-5) (10%)' });
        await page.getByRole('button', { name: 'Run Analysis' }).click();
        // at the current input the value is the page's own value
        await expect(page.getByRole('cell', { name: '$49.47' }).first()).toBeVisible();
    });

    test('Monte Carlo runs the FCFE route', async ({ page }) => {
        await openSimp(page);
        await enterStory(page);
        await expect(page.getByTestId('implied-share-price')).toHaveText('$49.47');
        await page.getByTestId('fcfe-tool-montecarlo').click();
        await page.locator('input[type="number"][max="1000000"]').fill('2000');
        const popout = page.locator('div.fixed').filter({ hasText: 'Simulation Settings' }).last();
        await popout.getByText('Net Margin In Yr 10', { exact: true }).click(); // enable one variable
        const responsePromise = page.waitForResponse((r) => r.url().includes('/api/monte-carlo-fcfe'));
        await page.getByRole('button', { name: 'Run Simulation' }).click();
        const response = await responsePromise;
        expect(response.status()).toBe(200);
        const body = await response.json();
        expect(body.validCount).toBe(2000);
        // margin drawn around 14%: the median stays near $49.47
        expect(body.median).toBeGreaterThan(44);
        expect(body.median).toBeLessThan(55);
        const sent = JSON.parse(response.request().postData() || '{}');
        expect(sent.fcfe.inputs.netMarginYr10).toBe(14);
        expect(sent.variables.map((v: any) => v.id)).toEqual(['netMarginYr10']);
    });

    test('save posts an FCFE valuation with its ROE table', async ({ page }) => {
        let posted: any = null;
        await page.route('**/api/valuation', async (r) => {
            if (r.request().method() === 'POST') {
                posted = r.request().postDataJSON();
                return json(r, { id: 991, ...posted });
            }
            return json(r, []);
        });
        await openSimp(page);
        await enterStory(page);
        await page.getByRole('button', { name: /save valuation/i }).first().click();
        await expect(page.getByTestId('fcfe-save-popout')).toBeVisible();
        await expect(page.getByTestId('fcfe-save-value')).toContainText('$49.47');
        await expect(page.getByTestId('fcfe-save-popout').getByText('3. Check Your Net Margins')).toBeVisible();
        await page.getByTestId('fcfe-save-submit').click();
        await expect(page.getByTestId('fcfe-save-popout')).toHaveCount(0);

        expect(posted.symbol).toBe('SIMP');
        expect(posted.impliedSharePrice).toBeCloseTo(49.46946, 4);
        expect(posted.overrideFlags.modelType).toBe('fcfe');
        expect(posted.overrideFlags.fcfeModelVersion).toBe(2);
        expect(posted.overrideFlags.fcfeManualEdits.salesToCapYr1).toBe(false);
        expect(posted.roic_data.fcfeRoeRows.map((r: any) => r.id)).toEqual(['fcfeSalesToCap', 'fcfeBookEquity', 'fcfeRoe']);
        expect(posted.valuationModel.find((r: any) => r.id === 'fcfe').value).toHaveLength(12);
        expect(posted.inputs.find((f: any) => f.id === 'netMarginYr10').value).toBe(14);
    });
});

test.describe('FCFE bank mode (AXP, real Yahoo data)', () => {
    test('auto-detects a lender: revenue to equity, no debt funding, no cash added, industry levered beta', async ({ page }) => {
        await mockMarket(page);
        await mockCompany(
            page,
            {
                ttmIncome: AXP_IS,
                quarterlyBalance: AXP_BS,
                stockInfo: { ...SIMP.stockInfo, shortName: 'American Express', currentPrice: 309.88, impliedSharesOutstanding: 690 * M },
                industry: { unleveredBeta: 0.44, leveredBeta: 0.76, costOfEquity: 7.34 },
            },
            'AXP',
        );
        await page.goto('/fcfe?symbol=AXP');
        await expect(page.getByTestId('fcfe-page')).toBeVisible();
        await expect(page.getByTestId('fcfe-bank-mode-banner')).toBeVisible();
        await expect(page.getByTestId('fcfe-toggle-bankMode')).toContainText('auto-detected');
        await expect(page.getByText('Revenue to Equity Yr 1', { exact: true })).toBeVisible();
        await expect(input(page, 'salesToCapYr1')).toHaveValue('2.17'); // 77,588 / 35,797
        await expect(input(page, 'debtRatio')).toHaveValue('0');
        // interest is a lender's revenue, so nothing is stripped: 12,092 / 77,588
        await expect(page.getByTestId('fcfe-base-net-margin')).toHaveText('15.58%');
        await expect(page.getByTestId('fcfe-output-cashAdded')).toContainText('$0M');
        await expect(page.getByTestId('fcfe-stat-beta')).toContainText('0.76');
        await expect(page.getByTestId('implied-share-price')).not.toHaveText('N/A');
    });
});

test.describe('saved FCFE valuations', () => {
    const SAVED = {
        id: 77,
        symbol: 'SIMP',
        email: 'test@test.com',
        valued_date: 1765238400,
        tags: ['Base Case'],
        description: '## FCFE story',
        implied_share_price: '49.4694',
        roic_data: {
            fcfeRoeRows: [{ id: 'fcfeRoe', label: 'Return on Equity', unit: '%', value: [23.25, 26.88, null, null, null, null, null, null, null, null, null, 9.1] }],
        },
        stock_info: [{ id: 'shortName', label: 'Name', value: 'Simple Co' }, { id: 'mostRecentQuarter', label: 'MRQ', value: '30/09/2026' }],
        inputs: [
            { id: 'revGrowthYr1', label: 'Rev Growth Yr 1', question: '', value: 12, unit: '%' },
            { id: 'revGrowthYr2to5', label: 'Rev Growth (Yrs 2-5)', question: '', value: 10, unit: '%' },
            { id: 'netMarginYr1', label: 'Net Margin Yr 1', question: '', value: 12, unit: '%' },
            { id: 'netMarginYr10', label: 'Net Margin In Yr 10', question: '', value: 14, unit: '%' },
            { id: 'yrsConvergence', label: 'Years of Convergence', question: '', value: 5, unit: 'Yrs' },
            { id: 'salesToCapYr1', label: 'Sales to Capital Yr 1', question: '', value: 1.43, unit: '' },
            { id: 'salesToCapYr2to5', label: 'Sales to Capital Yr 2 to 5', question: '', value: 1.43, unit: '' },
            { id: 'salesToCapYr6to10', label: 'Sales to Capital Yr 6 to 10', question: '', value: 1.43, unit: '' },
            { id: 'debtRatio', label: 'Reinvestment Funded by Debt', question: '', value: 9.09, unit: '%' },
        ],
        fetched_inputs: [
            { id: 'baseRevenue', label: 'Revenue', question: '', value: 10_000 * M, unit: '$' },
            { id: 'netIncome', label: 'Net Income', question: '', value: 1_200 * M, unit: '$' },
            { id: 'afterTaxInterestIncome', label: 'Interest', question: '', value: 37.5 * M, unit: '$' },
            { id: 'totalEquity', label: 'Equity', question: '', value: 6_000 * M, unit: '$' },
            // Different from today's balance sheet: the saved sales to capital must not be refilled from it
            { id: 'totalDebt', label: 'Debt', question: '', value: 9_000 * M, unit: '$' },
            { id: 'cash', label: 'Cash', question: '', value: 1_000 * M, unit: '$' },
            { id: 'impliedSharesOutstanding', label: 'Shares', question: '', value: 500 * M, unit: '' },
            { id: 'currentSharePrice', label: 'Price', question: '', value: 40, unit: '$' },
            { id: 'riskFreeRate', label: 'Rf', question: '', value: 4.5, unit: '%' },
            { id: 'equityRiskPremium', label: 'ERP', question: '', value: 5, unit: '%' },
            { id: 'matureMarketErp', label: 'Mature ERP', question: '', value: 4.6, unit: '%' },
            { id: 'marginalTaxRate', label: 'Tax', question: '', value: 25, unit: '%' },
            { id: 'unleveredBeta', label: 'Beta', question: '', value: 0.9, unit: '' },
        ],
        valuation_model: [
            { id: 'fcfe', label: 'Free Cash Flow to Equity', unit: '$', value: [null, 631.98 * M, 793.74 * M, null, null, null, null, null, null, null, 2_524.84 * M, 1_676.26 * M] },
        ],
        valuation_output: [{ id: 'equityValue', label: 'Value of Equity', value: 24_734.7299 * M }],
        override_flags: {
            modelType: 'fcfe',
            fcfeModelVersion: 2,
            fcfeOptions: { bankMode: false },
            fcfeManualEdits: { salesToCapYr1: false, salesToCapYr2to5: false, salesToCapYr6to10: false, debtRatio: false },
            savedCountryOptions: 'United States',
            savedIndustryOptions: 'Software (System & Application)',
        },
    };

    test.beforeEach(async ({ page }) => {
        await mockMarket(page);
        await page.route('**/api/valuation/77', (r) => json(r, SAVED));
        await page.route('**/api/stock-info?symbol=SIMP', (r) => json(r, SIMP.stockInfo));
        await page.route('**/api/aswath-data/industry-equity**', (r) => json(r, SIMP.industry));
    });

    test('detail page shows the FCFE and ROE tables and edits on /fcfe', async ({ page }) => {
        await page.goto('/myValuations/77');
        await expect(page.getByTestId('valuation-model-type')).toHaveText('FCFE');
        await expect(page.getByTestId('fcfe-cell-fcfe-1')).toHaveText('631.98');
        await expect(page.getByTestId('fcfe-roe-table')).toBeVisible();
        await expect(page.getByTestId('fcfe-cell-fcfeRoe-11')).toHaveText('9.1%');
        await expect(page.getByTestId('fcfe-output-equityValue')).toContainText('24,734.73');
        await page.getByRole('button', { name: /edit valuation/i }).click();
        await expect(page).toHaveURL(/\/fcfe\?editId=77/);
    });

    // A real save holds every FCFE input, including the ones that only matter when an override is on
    const FULL_SAVE = {
        ...SAVED,
        inputs: [
            ...SAVED.inputs,
            { id: 'revGrowthPerpetuity', label: 'Rev Growth Perpetuity', question: '', value: 0, unit: '%' },
            { id: 'terminalCostOfEquity', label: 'Terminal Cost of Equity', question: '', value: 0, unit: '%' },
            { id: 'terminalRoe', label: 'ROE at Terminal Year', question: '', value: 12, unit: '%' },
            { id: 'terminalRfr', label: 'Terminal Risk-Free Rate', question: '', value: 0, unit: '%' },
            { id: 'ownBeta', label: 'Your Beta', question: '', value: 1, unit: '' },
        ],
    };

    test('detail page is laid out like the FCFE page, with no FCFF sections', async ({ page }) => {
        await page.route('**/api/valuation/77', (r) =>
            json(r, { ...FULL_SAVE, override_flags: { ...SAVED.override_flags, fcfeOptions: { bankMode: false, overrideTerminalRoe: true } } }));
        await page.goto('/myValuations/77');
        await expect(page.getByTestId('fcfe-saved-valuation')).toBeVisible();
        for (const heading of ['Inputs', 'Assumptions', 'Cost of Equity', 'Valuation']) {
            await expect(page.getByText(heading, { exact: true }).first()).toBeVisible();
        }
        for (const fcffOnly of ['Return on Invested Capital', 'Present Value of Free Cash Flow', 'Initial WACC']) {
            await expect(page.getByText(fcffOnly, { exact: true })).toHaveCount(0);
        }
        await expect(page.getByText('Present Value of Free Cash Flow to Equity')).toBeVisible();

        // company and the nine FCFE inputs; the override-only fields are not inputs
        await expect(page.getByTestId('fcfe-saved-country')).toContainText('United States');
        await expect(page.getByTestId('fcfe-saved-industry')).toContainText('Software (System & Application)');
        const inputs = page.getByTestId('fcfe-saved-inputs');
        for (const label of ['Rev Growth Yr 1', 'Net Margin In Yr 10', 'Sales to Capital Yr 1', 'Reinvestment Funded by Debt']) {
            await expect(inputs.getByText(label, { exact: true })).toBeVisible();
        }
        for (const label of ['Rev Growth Perpetuity', 'Terminal Cost of Equity', 'ROE at Terminal Year', 'Terminal Risk-Free Rate', 'Your Beta']) {
            await expect(inputs.getByText(label, { exact: true })).toHaveCount(0);
        }
        await expect(inputs.locator('#netMarginYr10')).toHaveValue('14');
        await expect(inputs.locator('#netMarginYr10')).toHaveAttribute('readonly', '');

        // assumptions: the one override that was on shows its value, the rest the defaults
        await expect(page.getByTestId('fcfe-saved-override-terminalRoe')).toContainText('Override: Yes');
        await expect(page.getByTestId('fcfe-saved-override-terminalRoe-value')).toHaveText('12%');
        await expect(page.getByTestId('fcfe-saved-override-terminalCostOfEquity')).toContainText('Override: No');
        await expect(page.getByTestId('fcfe-saved-override-terminalCostOfEquity-value')).toHaveText('9.1%'); // 4.5 + 4.6
        await expect(page.getByTestId('fcfe-saved-override-revGrowthPerpetuity-value')).toHaveText('4.5%');
        await expect(page.getByTestId('fcfe-saved-override-terminalRfr-value')).toHaveText('4.5%');

        // cost of equity from the saved numbers: debt 9,000 / market cap 20,000, beta 0.9 x (1 + 0.75 x 0.45)
        await expect(page.getByTestId('fcfe-saved-beta')).toContainText('1.2');
        await expect(page.getByTestId('fcfe-saved-ke')).toContainText('10.52%');
        await expect(page.getByTestId('fcfe-saved-ke-terminal')).toContainText('9.1%');
        await expect(page.getByText('Your Analysis')).toBeVisible();
    });

    test('detail page of a bank (bank mode) says so and relabels sales to capital', async ({ page }) => {
        await page.route('**/api/valuation/77', (r) =>
            json(r, { ...FULL_SAVE, override_flags: { ...SAVED.override_flags, fcfeOptions: { bankMode: true } } }));
        await page.goto('/myValuations/77');
        await expect(page.getByTestId('fcfe-saved-bank-mode')).toContainText('On');
        await expect(page.getByTestId('fcfe-saved-inputs').getByText('Revenue to Equity Yr 1', { exact: true })).toBeVisible();
        await expect(page.getByTestId('fcfe-saved-inputs').getByText('Sales to Capital Yr 1', { exact: true })).toHaveCount(0);
        await expect(page.getByTestId('fcfe-saved-inputs').locator('#debtRatio')).toHaveValue('0');
        await expect(page.getByText('Industry Levered Beta')).toBeVisible();
    });

    test('detail page of a valuation saved by the earlier FCFE page shows only what was stored', async ({ page }) => {
        await page.route('**/api/valuation/77', (r) =>
            json(r, { ...SAVED, inputs: [{ id: 'highGrowthYears', label: 'High Growth Period', question: '', value: 10, unit: 'Yrs' }], override_flags: { modelType: 'fcfe', savedCountryOptions: 'United States' } }));
        await page.goto('/myValuations/77');
        await expect(page.getByTestId('fcfe-saved-valuation')).toBeVisible();
        await expect(page.getByTestId('fcfe-saved-inputs').getByText('High Growth Period')).toBeVisible();
        await expect(page.getByTestId('fcfe-saved-assumptions')).toHaveCount(0);
        await expect(page.getByTestId('fcfe-saved-cost-of-equity')).toHaveCount(0);
    });

    test('edit mode restores the saved inputs and does not refill them', async ({ page }) => {
        await page.goto('/fcfe?editId=77');
        await expect(page.getByTestId('fcfe-page')).toBeVisible();
        await expect(input(page, 'netMarginYr10')).toHaveValue('14');
        await expect(input(page, 'salesToCapYr1')).toHaveValue('1.43');
        await expect(input(page, 'debtRatio')).toHaveValue('9.09');
        await expect(page.getByTestId('fcfe-legacy-save-banner')).toHaveCount(0);
    });

    test('a valuation saved by the earlier FCFE page opens with default assumptions and says so', async ({ page }) => {
        const legacy = {
            ...SAVED,
            inputs: [{ id: 'highGrowthYears', label: 'High Growth Period', question: '', value: 10, unit: 'Yrs' }],
            override_flags: { modelType: 'fcfe', fcfeOptions: { overrideHighGrowthRoe: true }, savedCountryOptions: 'United States' },
        };
        await page.route('**/api/valuation/78', (r) => json(r, { ...legacy, id: 78 }));
        await page.goto('/fcfe?editId=78');
        await expect(page.getByTestId('fcfe-page')).toBeVisible();
        await expect(page.getByTestId('fcfe-legacy-save-banner')).toBeVisible();
        await expect(input(page, 'revGrowthYr1')).toHaveValue('15');
        await expect(input(page, 'highGrowthYears')).toHaveCount(0);
    });

    test('My Valuations list badges FCFE and re-values on /fcfe', async ({ page }) => {
        await page.route('**/api/valuation?**', (r) => json(r, [{ ...SAVED, valued_date: 1600000000 }]));
        await page.route('**/api/valuation', (r) => json(r, [{ ...SAVED, valued_date: 1600000000 }]));
        await page.goto('/myValuations');
        await expect(page.getByTestId('fcfe-badge').first()).toBeVisible();
        const revalue = page.getByRole('button', { name: /re-value with latest data/i }).first(); // valued in 2020: stale
        await expect(revalue).toBeVisible();
        await revalue.click();
        await expect(page).toHaveURL(/\/fcfe\?symbol=SIMP&fresh=1/);
    });
});
