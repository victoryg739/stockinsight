import { describe, it, expect } from 'vitest';
import {
    normalizeIncomeValues,
    normalizeIncomeRows,
    normalizeIncomeTtm,
    ttmInterestFromQuarters,
    normalizeBalanceValues,
    normalizeBalanceRows,
    lacksOperatingIncome,
    isLenderFormatStatement,
} from '@/app/utils/normalizeIncomeStatement';

describe('normalizeIncomeValues', () => {
    it('fills Total Revenue from Operating Revenue when Yahoo omits it', () => {
        expect(normalizeIncomeValues({ 'Operating Revenue': 100 })['Total Revenue']).toBe(100);
    });

    it('keeps an existing Total Revenue', () => {
        expect(normalizeIncomeValues({ 'Total Revenue': 120, 'Operating Revenue': 100 })['Total Revenue']).toBe(120);
    });

    it('fills Interest Expense from the non-operating line', () => {
        expect(normalizeIncomeValues({ 'Interest Expense Non Operating': 7 })['Interest Expense']).toBe(7);
    });

    it('leaves fields missing when there is nothing to fall back to', () => {
        const v = normalizeIncomeValues({ EBIT: 1 });
        expect(v['Total Revenue']).toBeUndefined();
        expect(v['Interest Expense']).toBeUndefined();
    });
});

describe('row and TTM shapes', () => {
    it('normalizes [{date, values}] rows', () => {
        const rows = normalizeIncomeRows([{ date: '2026-01-31', values: { 'Operating Revenue': 5 } }]) as any[];
        expect(rows[0].values['Total Revenue']).toBe(5);
        expect(rows[0].date).toBe('2026-01-31');
    });

    it('normalizes {timestamp: values} TTM objects', () => {
        const ttm = normalizeIncomeTtm({ '1793404800000': { 'Operating Revenue': 9 } }) as any;
        expect(ttm['1793404800000']['Total Revenue']).toBe(9);
    });

    it('passes non-matching payloads through', () => {
        expect(normalizeIncomeRows({ error: 'x' })).toEqual({ error: 'x' });
        expect(normalizeIncomeTtm([1])).toEqual([1]);
    });
});

describe('ttmInterestFromQuarters', () => {
    const q = (date: string, ie?: number) => ({ date, values: ie === undefined ? {} : { 'Interest Expense': ie } });

    it('sums the four most recent quarters regardless of input order', () => {
        const rows = [q('2025-07-31', 62), q('2026-04-30', 102), q('2025-10-31', 61), q('2026-07-31', 227), q('2026-01-31', 73)];
        expect(ttmInterestFromQuarters(rows)).toBe(227 + 102 + 73 + 61);
    });

    it('returns null if any of the last four quarters is missing', () => {
        expect(ttmInterestFromQuarters([q('2026-09-30'), q('2026-06-30', 1), q('2026-03-31', 1), q('2025-12-31', 1)])).toBeNull();
    });

    it('returns null with fewer than four quarters', () => {
        expect(ttmInterestFromQuarters([q('2026-09-30', 1)])).toBeNull();
    });
});

describe('getOperatingIncome', () => {
    it('prefers the as-reported (GAAP) figure over Yahoo adjusted operating income', async () => {
        const { getOperatingIncome } = await import('@/app/utils/queryAPIFunctions');
        // CELH TTM to 2026-09-30: Yahoo adjusted 581.9M, 10-Q GAAP 412.4M
        expect(getOperatingIncome({ 'Operating Income': 581.9, 'Total Operating Income As Reported': 412.4, EBIT: 440.1 })).toBe(412.4);
        expect(getOperatingIncome({ 'Operating Income': 100, EBIT: 90 })).toBe(100);
        expect(getOperatingIncome({ EBIT: 90 })).toBe(90);
    });
});

describe('EBITDA fill', () => {
    it('rebuilds EBITDA as EBIT + D&A when Yahoo omits it', () => {
        expect(normalizeIncomeValues({ EBIT: 100, 'Reconciled Depreciation': 20 })['EBITDA']).toBe(120);
    });
    it('keeps a reported EBITDA and leaves it missing without inputs', () => {
        expect(normalizeIncomeValues({ EBITDA: 99, EBIT: 100, 'Reconciled Depreciation': 20 })['EBITDA']).toBe(99);
        expect(normalizeIncomeValues({ EBIT: 100 })['EBITDA']).toBeUndefined();
    });
});

describe('normalizeBalanceValues', () => {
    it('fills total liabilities from current + non-current (NVDA FY26 10-K: 49,510M)', () => {
        const v = normalizeBalanceValues({ 'Current Liabilities': 32_163, 'Total Non Current Liabilities Net Minority Interest': 17_347 });
        expect(v['Total Liabilities Net Minority Interest']).toBe(49_510);
    });
    it('keeps a reported total and does not guess from partial data', () => {
        expect(normalizeBalanceValues({ 'Total Liabilities Net Minority Interest': 5, 'Current Liabilities': 1, 'Total Non Current Liabilities Net Minority Interest': 1 })['Total Liabilities Net Minority Interest']).toBe(5);
        expect(normalizeBalanceValues({ 'Current Liabilities': 1 })['Total Liabilities Net Minority Interest']).toBeUndefined();
    });
    it('maps [{date, values}] rows', () => {
        const rows = normalizeBalanceRows([{ date: '2026-01-31', values: { 'Current Liabilities': 1, 'Total Non Current Liabilities Net Minority Interest': 2 } }]) as any[];
        expect(rows[0].values['Total Liabilities Net Minority Interest']).toBe(3);
    });
});

// AXP FY2025 10-K: revenue net of interest expense 72,229M, pretax income 13,795M.
// Yahoo returns it in its bank format: no Operating Income / EBIT / As Reported line.
const AXP_FY2025 = {
    'Operating Revenue': 72_230e6,
    'Total Revenue': 72_230e6,
    'Net Interest Income': 17_364e6,
    'Pretax Income': 13_795e6,
    'Net Income': 10_833e6,
};

describe('lender (bank-format) income statements', () => {
    it('flags a year with pretax income but no operating income line (AXP)', () => {
        expect(lacksOperatingIncome(AXP_FY2025)).toBe(true);
    });

    it('does not flag companies that report any operating line', () => {
        expect(lacksOperatingIncome({ ...AXP_FY2025, 'Operating Income': 1 })).toBe(false);
        expect(lacksOperatingIncome({ ...AXP_FY2025, 'Total Operating Income As Reported': 1 })).toBe(false);
        // insurers: no Operating Income but EBIT is there
        expect(lacksOperatingIncome({ ...AXP_FY2025, EBIT: 1 })).toBe(false);
    });

    it('does not flag an empty year', () => {
        expect(lacksOperatingIncome({})).toBe(false);
        expect(lacksOperatingIncome(null)).toBe(false);
    });

    it('treats a statement as lender format only if every year with revenue lacks operating income', () => {
        // Yahoo appends a near-empty placeholder year (no revenue) — it must not count either way
        const axp = [
            { date: '2025-12-31', values: AXP_FY2025 },
            { date: '2024-12-31', values: { ...AXP_FY2025, 'Total Revenue': 65_949e6 } },
            { date: '2021-12-31', values: { 'Occupancy And Equipment': 2_431e6 } },
        ];
        expect(isLenderFormatStatement(axp)).toBe(true);

        const mixed = [axp[0], { date: '2024-12-31', values: { 'Total Revenue': 1, 'Operating Income': 1 } }];
        expect(isLenderFormatStatement(mixed)).toBe(false);
    });

    it('is false for missing or empty data', () => {
        expect(isLenderFormatStatement(undefined)).toBe(false);
        expect(isLenderFormatStatement([])).toBe(false);
        expect(isLenderFormatStatement({ error: 'No data found' })).toBe(false);
    });

    it('pre-tax margin for AXP FY2025 is 19.1%, the figure the popout shows', () => {
        expect((AXP_FY2025['Pretax Income'] / AXP_FY2025['Total Revenue']) * 100).toBeCloseTo(19.1, 1);
    });
});
