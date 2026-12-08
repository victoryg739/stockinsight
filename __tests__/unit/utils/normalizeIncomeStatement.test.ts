import { describe, it, expect } from 'vitest';
import {
    normalizeIncomeValues,
    normalizeIncomeRows,
    normalizeIncomeTtm,
    ttmInterestFromQuarters,
    normalizeBalanceValues,
    normalizeBalanceRows,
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
