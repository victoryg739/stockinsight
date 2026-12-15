import { describe, it, expect } from 'vitest';
import { buildFcfeValuationPrompt } from '@/app/utils/fcfeLlmPrompt';
import { DEFAULT_FCFE_OPTIONS } from '@/app/constants/fcfeStates';

// "SIMP": the round-number company used by the FCFE e2e spec.
// revenue 10,000M, net income 1,200M, after-tax interest on cash 37.5M, equity 6,000M, debt 2,000M, cash 1,000M,
// 500M shares at $40, Rf 4.5%, ERP 5%, mature ERP 4.6%, unlevered beta 0.9, marginal tax 25%
const M = 1e6;
const stockInfo = [
  { id: 'shortName', value: 'Simple Co' },
  { id: 'sector', value: 'Technology' },
  { id: 'industry', value: 'Software' },
  { id: 'country', value: 'United States' },
  { id: 'currency', value: 'USD' },
  { id: 'longBusinessSummary', value: 'A made-up company with round numbers.' },
];
const fetched = {
  baseRevenue: 10_000 * M,
  netIncome: 1_200 * M,
  afterTaxInterestIncome: 37.5 * M,
  totalEquity: 6_000 * M,
  totalDebt: 2_000 * M,
  cash: 1_000 * M,
  impliedSharesOutstanding: 500 * M,
  currentSharePrice: 40,
  riskFreeRate: 4.5,
  equityRiskPremium: 5,
  matureMarketErp: 4.6,
  marginalTaxRate: 25,
  unleveredBeta: 0.9,
  industryLeveredBeta: 1.15,
};
const inputs = { yrsConvergence: 5, debtRatio: 9.09 };

const params = {
  symbol: 'SIMP',
  stockInfo,
  inputs,
  fetched,
  options: DEFAULT_FCFE_OPTIONS,
  countryOptions: 'United States',
  industryOptions: 'Software (Internet)',
};

describe('buildFcfeValuationPrompt', () => {
  const prompt = buildFcfeValuationPrompt(params);

  it('describes the company', () => {
    expect(prompt).toContain('Simple Co (ticker: SIMP)');
    expect(prompt).toContain('Software (Internet)');
    expect(prompt).toContain('A made-up company with round numbers.');
  });

  it('quotes the base year the way the model sees it', () => {
    // net income without after-tax interest on cash: (1,200 - 37.5) / 10,000
    expect(prompt).toContain('Net margin (net income ÷ revenue): 11.63%');
    expect(prompt).toContain('Revenue: 10,000 million USD');
    expect(prompt).toContain('Market capitalisation: 20,000 million USD');
    // sales to capital = 10,000 / (6,000 + 2,000 - 1,000)
    expect(prompt).toContain('Sales-to-capital ratio (base year): 1.43');
    expect(prompt).toContain('debt ÷ (debt + market equity)): 9.09%');
  });

  it('quotes the discount rate and terminal values the page shows', () => {
    // beta 0.9 x (1 + 0.75 x 0.1) = 0.9675 -> 0.97; ke = 4.5 + 0.9675 x 5 = 9.3375 -> 9.34
    expect(prompt).toContain('Beta used: 0.97');
    expect(prompt).toContain('Cost of equity, years 1-5: 9.34%');
    expect(prompt).toContain('9.1% by year 10'); // 4.5 + 4.6
    expect(prompt).toContain('Perpetuity growth rate: 4.5%; terminal return on equity: 9.1%');
  });

  it('is the equity model, not the firm model', () => {
    expect(prompt).toContain('FCFE (free cash flow to equity)');
    expect(prompt).toContain('Net Margin Yr 1');
    expect(prompt).toContain('Net Margin In Yr 10');
    expect(prompt).not.toContain('Operating Margin');
    expect(prompt).not.toContain('opMargin');
    expect(prompt).not.toContain('WACC');
    expect(prompt).toContain('+ cash');
  });

  it('requests JSON keys that match the page input ids', () => {
    for (const key of ['revGrowthYr1', 'revGrowthYr2to5', 'netMarginYr1', 'netMarginYr10', 'salesToCapYr1', 'salesToCapYr2to5', 'salesToCapYr6to10', 'probability']) {
      expect(prompt).toContain(`"${key}"`);
    }
    const json = prompt.match(/```json\n([\s\S]*?)\n```/);
    expect(json).not.toBeNull();
    const parsed = JSON.parse(json![1]);
    expect(Object.keys(parsed)).toEqual(['bear', 'base', 'bull']);
  });

  it('mentions the convergence years the page uses', () => {
    expect(prompt).toContain('linearly over 5 years');
    expect(buildFcfeValuationPrompt({ ...params, inputs: { ...inputs, yrsConvergence: 3 } })).toContain('linearly over 3 years');
  });

  it('bank mode: lender rules, no cash added, revenue to equity, no debt funding', () => {
    const bank = buildFcfeValuationPrompt({ ...params, options: { ...DEFAULT_FCFE_OPTIONS, bankMode: true } });
    expect(bank).toContain('bank mode');
    expect(bank).toContain('cash is NOT added');
    expect(bank).toContain('Revenue to Equity Yr 1');
    expect(bank).not.toContain('Sales to Capital Yr 1');
    // revenue / book equity = 10,000 / 6,000; net income is as reported (interest on cash stays in)
    expect(bank).toContain('Revenue-to-book-equity ratio (base year): 1.67');
    expect(bank).toContain('Net margin (net income ÷ revenue): 12%');
    expect(bank).toContain('Beta used: 1.15 (industry levered beta)');
    expect(bank).toContain('debt ratio = 0');
    expect(bank).not.toContain('Share of reinvestment funded with new debt');
    expect(bank).not.toContain('+ cash');
  });

  it('copes with a company that has no data yet', () => {
    const empty = buildFcfeValuationPrompt({ ...params, fetched: {}, inputs: {} });
    expect(empty).not.toContain('NaN');
    expect(empty).not.toContain('undefined');
    expect(empty).toContain('not available');
  });
});
