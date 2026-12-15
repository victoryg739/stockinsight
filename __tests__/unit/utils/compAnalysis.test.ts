import { describe, it, expect, vi, afterEach } from 'vitest';
import axios from 'axios';
import { averageCompMetrics, emptyCompRow, CompRow } from '@/app/utils/compAnalysis';
import { fetchCompAnalysis } from '@/app/utils/queryAPIFunctions';


const row = (over: Partial<CompRow>): CompRow => ({ ...emptyCompRow('X'), ...over });

describe('averageCompMetrics', () => {
    it('averages each metric over the tickers that have it', () => {
        const avg = averageCompMetrics([
            row({ ticker: 'V', ebitMargin: 60, peRatio: 30, roic: 40 }),
            row({ ticker: 'MA', ebitMargin: 50, peRatio: 36, roic: 50 }),
        ]);
        expect(avg).toEqual({ avgEbitMargin: 55, avgPeRatio: 33, avgRoic: 45 });
    });

    it('skips a lender instead of counting it as 0% margin / NaN ROIC', () => {
        const axp = row({ ticker: 'AXP', ebit: null, ebitMargin: null, roic: null, peRatio: 20, noOperatingIncome: true });
        const avg = averageCompMetrics([axp, row({ ticker: 'V', ebitMargin: 60, peRatio: 30, roic: 40 })]);
        expect(avg).toEqual({ avgEbitMargin: 60, avgPeRatio: 25, avgRoic: 40 });
    });

    it('skips failed fetches, empty rows and NaN', () => {
        const avg = averageCompMetrics([
            emptyCompRow('BAD'),
            null,
            row({ ticker: '', ebitMargin: 99 }),
            row({ ticker: 'NAN', ebitMargin: NaN, roic: NaN }),
            row({ ticker: 'V', ebitMargin: 60, roic: 40 }),
        ]);
        expect(avg.avgEbitMargin).toBe(60);
        expect(avg.avgRoic).toBe(40);
    });

    it('treats a 0 P/E as missing (Yahoo has none for loss-makers)', () => {
        expect(averageCompMetrics([row({ ticker: 'A', peRatio: 0 }), row({ ticker: 'B', peRatio: 20 })]).avgPeRatio).toBe(20);
    });

    it('is null (shown as "—"), not 0, when nothing can be averaged', () => {
        const axp = row({ ticker: 'AXP', noOperatingIncome: true });
        expect(averageCompMetrics([axp, row({ ticker: 'JPM', noOperatingIncome: true })])).toEqual({
            avgEbitMargin: null,
            avgPeRatio: null,
            avgRoic: null,
        });
    });

    it('keeps loss-making (negative) margins in the average', () => {
        expect(averageCompMetrics([row({ ticker: 'A', ebitMargin: -10 }), row({ ticker: 'B', ebitMargin: 30 })]).avgEbitMargin).toBe(10);
    });
});

describe('fetchCompAnalysis', () => {
    const mockGet = (income: Record<string, number>, trailingPE = 20) =>
        vi.spyOn(axios, 'get').mockImplementation(async (url: string) => {
            if (url.includes('/api/ttm/income-statement')) return { data: { '1790726400000': income } };
            if (url.includes('/api/stock-info')) return { data: { shortName: 'Co', trailingPE } };
            return {
                data: [
                    {
                        date: '2026-09-30',
                        values: {
                            'Total Equity Gross Minority Interest': 100,
                            'Total Debt': 50,
                            'Cash Cash Equivalents And Short Term Investments': 50,
                        },
                    },
                ],
            };
        });

    afterEach(() => vi.restoreAllMocks());

    it('returns null EBIT, margin and ROIC for a lender (AXP TTM to Sep 2026) and flags it', async () => {
        // Bank template: no Operating Income / EBIT / As Reported line
        mockGet({ 'Total Revenue': 77_588, 'Pretax Income': 15_470, 'Tax Provision': 3_214, 'Net Income': 12_256 });
        const r = await fetchCompAnalysis('AXP');
        expect(r).toMatchObject({ ticker: 'AXP', revenue: 77_588, ebit: null, ebitMargin: null, roic: null, noOperatingIncome: true });
        expect(r?.peRatio).toBe(20);
    });

    it('computes EBIT, margin and ROIC for a normal company', async () => {
        mockGet({ 'Total Revenue': 1000, 'Total Operating Income As Reported': 300, 'Pretax Income': 300, 'Tax Provision': 60 });
        const r = await fetchCompAnalysis('AAA');
        expect(r?.ebit).toBe(300);
        expect(r?.ebitMargin).toBeCloseTo(30);
        // 300 × (1 − 20%) / (100 + 50 − 50) = 240%
        expect(r?.roic).toBeCloseTo(240);
        expect(r?.noOperatingIncome).toBe(false);
    });

    it('returns an all-null row when the fetch fails, so averages skip it', async () => {
        vi.spyOn(axios, 'get').mockRejectedValue(new Error('down'));
        vi.spyOn(console, 'error').mockImplementation(() => {});
        expect(await fetchCompAnalysis('BAD')).toEqual(emptyCompRow('BAD'));
    });
});
