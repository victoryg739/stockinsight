import { describe, it, expect } from 'vitest';
import { mapFcfeFundamentals, pickPriorBalance, latestTtm } from '@/app/utils/fcfeData';
import { normalizeIncomeTtm } from '@/app/utils/normalizeIncomeStatement';
import { extractLatestQuarterValues } from '@/app/utils/helper';
import { calcAutoSalesToCap } from '@/app/utils/fcfeCalculations';
import * as FinCalc from '@/app/utils/financialCalculations';
import AAPL_IS from '../../fixtures/yahoo/AAPL_ttm_income.json';
import AAPL_BS from '../../fixtures/yahoo/AAPL_quarterly_balance.json';
import AXP_IS from '../../fixtures/yahoo/AXP_ttm_income.json';
import AXP_BS from '../../fixtures/yahoo/AXP_quarterly_balance.json';

// Real Yahoo payloads (Dec 2026), TTM to 2026-09-30.
const M = 1e6;

describe('mapFcfeFundamentals — AXP (lender)', () => {
    const f = mapFcfeFundamentals({ ttmIncome: AXP_IS, quarterlyBalance: AXP_BS, riskFreeRate: 4.5 });

    it('revenue, and net income to common rather than total (10-Q TTM: 12,092M vs 12,256M)', () => {
        expect(f.baseRevenue).toBe(77_588 * M);
        expect(f.netIncome).toBe(12_092 * M);
        expect(f.ttmEndDate).toBe('2026-09-30');
    });

    it('is detected as a lender (no operating income line)', () => {
        expect(f.isLender).toBe(true);
    });

    it('latest balance sheet; AXP has no cash + short-term investments line, so cash and equivalents', () => {
        expect(f.latestBalanceDate).toBe('2026-09-30');
        expect(f.totalEquity).toBe(35_797 * M);
        expect(f.totalDebt).toBe(59_953 * M);
        expect(f.cash).toBe(43_131 * M);
    });

    it('uses reported interest income and puts it after tax at the effective rate', () => {
        expect(f.interestIncomeEstimated).toBe(false);
        expect(f.interestIncome).toBe(26_711 * M);
        expect(f.effectiveTaxRate).toBeCloseTo((3_214 / 15_470) * 100, 9);
        expect(f.afterTaxInterestIncome).toBeCloseTo(26_711 * M * (1 - 3_214 / 15_470), 0);
    });
});

describe('mapFcfeFundamentals — AAPL', () => {
    const f = mapFcfeFundamentals({ ttmIncome: AAPL_IS, quarterlyBalance: AAPL_BS, riskFreeRate: 4 });

    it('is not a lender', () => {
        expect(f.isLender).toBe(false);
    });

    it('revenue, net income and the latest balance sheet', () => {
        expect(f.baseRevenue).toBe(478_834 * M);
        expect(f.netIncome).toBe(132_175 * M);
        expect(f.totalEquity).toBe(112_093 * M);
        expect(f.totalDebt).toBe(80_111 * M);
        expect(f.cash).toBe(56_722 * M);
    });

    it('estimates interest on cash when Yahoo reports none (cash a year ago x Rf, after tax), skipping placeholder quarters', () => {
        expect(f.interestIncomeEstimated).toBe(true);
        expect(f.interestIncome).toBeCloseTo(54_697 * M * 0.04, 0); // 2025-09-30, not the empty 2025-06-30 row
        const t = 27_062 / 159_237;
        expect(f.afterTaxInterestIncome).toBeCloseTo(54_697 * M * 0.04 * (1 - t), 0);
    });

    it('auto sales to capital equals what the FCFF page computes from the same payloads', () => {
        // The FCFF page reads the route's normalised TTM statement and the latest quarter
        const is = Object.values(normalizeIncomeTtm(AAPL_IS) as Record<string, Record<string, number>>)[0];
        const q = extractLatestQuarterValues(AAPL_BS as any) as Record<string, number>;
        const fcff = FinCalc.calcSalesToCap(
            is['Total Revenue'],
            FinCalc.calcInvestedCapital(q['Total Equity Gross Minority Interest'], q['Total Debt'], q['Cash Cash Equivalents And Short Term Investments']),
        );
        expect(calcAutoSalesToCap(f.baseRevenue, f.totalEquity, f.totalDebt, f.cash, false)).toBe(fcff);
        expect(fcff).toBe(3.53);
    });
});

describe('helpers', () => {
    it('latestTtm takes the most recent period and tolerates bad payloads', () => {
        expect(latestTtm({ '100': { a: 1 }, '200': { a: 2 } })).toEqual({ endMs: 200, values: { a: 2 } });
        expect(latestTtm({ error: 'No data found' })).toEqual({ endMs: null, values: {} });
        expect(latestTtm(null)).toEqual({ endMs: null, values: {} });
    });

    it('pickPriorBalance needs a quarter within 45 days of one year back', () => {
        const rows = [{ date: '2026-09-30', values: {} }, { date: '2026-03-31', values: {} }];
        expect(pickPriorBalance(rows, Date.parse('2026-09-30'))).toBeNull();
        const withYearAgo = [...rows, { date: '2025-09-27', values: {} }];
        expect(pickPriorBalance(withYearAgo, Date.parse('2026-09-30'))?.date).toBe('2025-09-27');
    });

    it('estimates interest from the latest cash when there is no balance sheet a year back', () => {
        const bs = [{ date: '2026-09-30', values: { 'Stockholders Equity': 10, 'Cash And Cash Equivalents': 200 } }];
        const f = mapFcfeFundamentals({ ttmIncome: { '1790726400000': { 'Net Income': 5, 'Total Revenue': 50 } }, quarterlyBalance: bs, riskFreeRate: 5 });
        expect(f.interestIncome).toBe(10);
        expect(f.totalEquity).toBe(10);
        expect(f.baseRevenue).toBe(50);
    });

    it('empty payloads map to zeros rather than NaN', () => {
        const f = mapFcfeFundamentals({ ttmIncome: {}, quarterlyBalance: [] });
        Object.entries(f).forEach(([k, v]) => {
            if (typeof v === 'number') expect(Number.isFinite(v), k).toBe(true);
        });
        expect(f.ttmEndDate).toBeNull();
    });
});
