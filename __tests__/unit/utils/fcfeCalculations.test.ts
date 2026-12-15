import { describe, it, expect } from 'vitest';
import {
    runFcfeValuation,
    FcfeInputs,
    clampConvergenceYears,
    calcMarketDebtRatio,
    calcAutoSalesToCap,
} from '@/app/utils/fcfeCalculations';
import * as FinCalc from '@/app/utils/financialCalculations';

const BASE: FcfeInputs = {
    baseRevenue: 1_000,
    baseNetIncome: 80,
    revGrowthYr1: 10,
    revGrowthYr2to5: 10,
    netMarginYr1: 10,
    netMarginYr10: 10,
    yrsConvergence: 5,
    salesToCapYr1: 2,
    salesToCapYr2to5: 2,
    salesToCapYr6to10: 2,
    debtRatio: 25,
    initialCostOfEquity: 10,
    terminalCostOfEquity: 8,
    terminalGrowth: 4,
    terminalRoe: 8,
    terminalRiskFreeRate: 4,
    startingEquity: 500,
    cash: 100,
    sharesOutstanding: 10,
};

/**
 * The same valuation written out longhand, without financialCalculations.ts, from the
 * FCFF Simple Ginzu rules: growth flat for years 2-5 then a straight line to perpetuity
 * growth by year 10; margin converges linearly to its target; reinvestment in year t
 * funds year t+1's revenue change; discount rate flat for years 1-5 then a straight
 * line to the terminal rate.
 */
function longhand(i: FcfeInputs) {
    const g = (t: number) =>
        t === 1 ? i.revGrowthYr1 : t <= 5 ? i.revGrowthYr2to5 : t <= 10 ? i.revGrowthYr2to5 - ((i.revGrowthYr2to5 - i.terminalGrowth) * (t - 5)) / 5 : i.terminalGrowth;
    const n = i.yrsConvergence;
    const margin = (t: number) => (t === 1 ? i.netMarginYr1 : t <= n ? i.netMarginYr10 - ((i.netMarginYr10 - i.netMarginYr1) / n) * (n - t) : i.netMarginYr10);
    const ke = (t: number) => (t <= 5 ? i.initialCostOfEquity : t <= 10 ? i.initialCostOfEquity - ((i.initialCostOfEquity - i.terminalCostOfEquity) * (t - 5)) / 5 : i.terminalCostOfEquity);
    const sc = (t: number) => (t === 1 ? i.salesToCapYr1 : t <= 5 ? i.salesToCapYr2to5 : i.salesToCapYr6to10);
    const rev = [i.baseRevenue];
    for (let t = 1; t <= 11; t++) rev.push(rev[t - 1] * (1 + g(t) / 100));
    let pv = 0;
    let factor = 1;
    const fcfe: number[] = [];
    for (let t = 1; t <= 10; t++) {
        const ni = rev[t] * (margin(t) / 100);
        const reinvest = (rev[t + 1] - rev[t]) / sc(t);
        const f = ni - (1 - i.debtRatio / 100) * reinvest;
        fcfe.push(f);
        factor /= 1 + ke(t) / 100;
        pv += f * factor;
    }
    const niT = rev[11] * (i.netMarginYr10 / 100);
    const fcfeT = niT * (1 - i.terminalGrowth / i.terminalRoe);
    const tv = fcfeT / ((i.terminalCostOfEquity - i.terminalGrowth) / 100);
    const equity = pv + tv * factor + i.cash;
    return { fcfe, fcfeT, tv, equity, perShare: equity / i.sharesOutstanding };
}

describe('runFcfeValuation', () => {
    it('year 1 by hand: FCFE = net income - (1 - debt ratio) x reinvestment', () => {
        const r = runFcfeValuation(BASE);
        expect(r.revenue[1]).toBeCloseTo(1_100, 9);
        expect(r.netIncome[1]).toBeCloseTo(110, 9);
        expect(r.reinvestment[0]).toBeCloseTo((1_210 - 1_100) / 2, 9); // funds year 2's growth
        expect(r.debtFunded[0]).toBeCloseTo(13.75, 9);
        expect(r.equityReinvestment[0]).toBeCloseTo(41.25, 9);
        expect(r.fcfe[0]).toBeCloseTo(68.75, 9);
    });

    it('terminal year: equity reinvestment rate = growth / ROE, value = FCFE / (ke - g)', () => {
        const r = runFcfeValuation(BASE);
        expect(r.terminalReinvestmentRate).toBeCloseTo(50, 12);
        expect(r.fcfe[10]).toBeCloseTo(r.netIncome[11] * 0.5, 9);
        expect(r.terminalValue).toBeCloseTo(r.fcfe[10] / 0.04, 6);
        expect(r.costOfEquity[10]).toBe(8);
    });

    it('matches a longhand calculation for a mixed case (fades, convergence, debt funding)', () => {
        const inp: FcfeInputs = {
            ...BASE,
            baseRevenue: 52_000,
            revGrowthYr1: 18,
            revGrowthYr2to5: 14,
            netMarginYr1: 6,
            netMarginYr10: 15,
            yrsConvergence: 7,
            salesToCapYr1: 1.4,
            salesToCapYr2to5: 1.8,
            salesToCapYr6to10: 2.5,
            debtRatio: 30,
            initialCostOfEquity: 11.2,
            terminalCostOfEquity: 8.6,
            terminalGrowth: 3.9,
            terminalRoe: 12,
            terminalRiskFreeRate: 4.1,
            cash: 4_200,
            sharesOutstanding: 1_300,
        };
        const r = runFcfeValuation(inp);
        const l = longhand(inp);
        l.fcfe.forEach((f, k) => expect(r.fcfe[k]).toBeCloseTo(f, 8));
        expect(r.fcfe[10]).toBeCloseTo(l.fcfeT, 8);
        expect(r.terminalValue).toBeCloseTo(l.tv, 6);
        expect(r.equityValue).toBeCloseTo(l.equity, 6);
        expect(r.valuePerShare).toBeCloseTo(l.perShare, 9);
        expect(r.warnings).toEqual([]);
    });

    it('uses the FCFF page functions for growth, margins and the discount-rate fade', () => {
        const r = runFcfeValuation({ ...BASE, revGrowthYr1: 20, revGrowthYr2to5: 15, netMarginYr1: 5, netMarginYr10: 12, yrsConvergence: 4 });
        expect(r.growthRates).toEqual(FinCalc.calcRevenueGrowth(20, 15, 4));
        expect(r.netMargin.slice(1)).toEqual(FinCalc.calcEBITMargin(8, 5, 12, 4).slice(1));
        expect(r.costOfEquity).toEqual(FinCalc.calcWACC(10, 8));
        expect(r.reinvestment).toEqual(FinCalc.calcReinvestment(r.revenue, 2, 2, 2, 4, 8, 1).slice(0, 10));
    });

    it('an all-equity company is worth exactly what the FCFF page computes', () => {
        // No debt, no tax line (net margin = after-tax operating margin), cost of equity = WACC,
        // terminal ROE = terminal ROIC: FCFE and FCFF are the same cash flows (Damodaran).
        const inp: FcfeInputs = {
            ...BASE,
            baseRevenue: 9_000,
            revGrowthYr1: 22,
            revGrowthYr2to5: 16,
            netMarginYr1: 12,
            netMarginYr10: 20,
            yrsConvergence: 6,
            salesToCapYr1: 1.7,
            salesToCapYr2to5: 2.1,
            salesToCapYr6to10: 2.6,
            debtRatio: 0,
            initialCostOfEquity: 9.4,
            terminalCostOfEquity: 8.3,
            terminalGrowth: 4.1,
            terminalRoe: 8.3,
            terminalRiskFreeRate: 4.1,
            cash: 1_500,
            sharesOutstanding: 400,
        };
        const r = runFcfeValuation(inp);

        const growth = FinCalc.calcRevenueGrowth(22, 16, 4.1);
        const revenue = FinCalc.calcRevenue(9_000, growth);
        const margin = FinCalc.calcEBITMargin(10, 12, 20, 6);
        const ebitAfterTax = FinCalc.calcEbitAfterTax(FinCalc.calcEbit(revenue, margin), FinCalc.calcTaxRate(0, 0));
        const reinvestment = FinCalc.calcReinvestment(revenue, 1.7, 2.1, 2.6, 4.1, 8.3, ebitAfterTax[11]);
        const fcff = FinCalc.calcFcff(ebitAfterTax, reinvestment);
        const wacc = FinCalc.calcWACC(9.4, 8.3);
        const factors = FinCalc.calcCumulatedDiscountFactor(wacc);
        const sumPv = FinCalc.calcSumOfPvFcff10Yrs(FinCalc.calcPvFcff(fcff, factors));
        const pvTv = FinCalc.calcPVTerminalValue(FinCalc.calcTerminalValue(fcff[10], wacc[10], growth[10]), factors[9]);
        const fcffEquity = FinCalc.calcEquityValue(FinCalc.calcEnterpriseValue(pvTv, sumPv), 0, 0, 1_500, 0, 0);

        r.fcfe.forEach((f, k) => expect(f).toBeCloseTo(fcff[k], 8));
        expect(r.equityValue).toBeCloseTo(fcffEquity, 6);
        expect(r.valuePerShare).toBeCloseTo(FinCalc.calcImpliedSharePrice(fcffEquity, 400), 9);
    });

    it('debt funding raises FCFE by the borrowed share of reinvestment', () => {
        const none = runFcfeValuation({ ...BASE, debtRatio: 0 });
        const some = runFcfeValuation({ ...BASE, debtRatio: 40 });
        for (let k = 0; k < 10; k++) expect(some.fcfe[k] - none.fcfe[k]).toBeCloseTo(0.4 * none.reinvestment[k], 9);
        expect(some.fcfe[10]).toBeCloseTo(none.fcfe[10], 9); // terminal reinvestment comes from g / ROE
    });

    it('ROE check: book equity grows by equity reinvestment; ROE is on equity a year earlier', () => {
        const r = runFcfeValuation(BASE);
        const { bookEquity, roe, salesToCap } = r.roeCheck;
        expect(salesToCap).toEqual(Array(10).fill(2));
        expect(bookEquity[0]).toBe(500);
        expect(bookEquity[1]).toBeCloseTo(500 + 41.25, 9);
        expect(roe[0]).toBeCloseTo(16, 9); // 80 / 500
        expect(roe[1]).toBeCloseTo(22, 9); // 110 / 500
        expect(roe[2]).toBeCloseTo((r.netIncome[2] / bookEquity[1]) * 100, 9);
        expect(roe[11]).toBe(8);
        expect(roe).toHaveLength(12);
        expect(bookEquity).toHaveLength(11);
    });

    it('arrays have the FCFF page shapes', () => {
        const r = runFcfeValuation(BASE);
        expect(r.revenue).toHaveLength(12);
        expect(r.netMargin).toHaveLength(12);
        expect(r.netIncome).toHaveLength(12);
        expect(r.growthRates).toHaveLength(11);
        expect(r.fcfe).toHaveLength(11);
        expect(r.costOfEquity).toHaveLength(11);
        expect(r.reinvestment).toHaveLength(10);
        expect(r.cumulativeDiscountFactor).toHaveLength(10);
        expect(r.pvFcfe).toHaveLength(10);
        expect(r.netIncome[0]).toBe(80);
        expect(r.netMargin[0]).toBeCloseTo(8, 12);
    });
});

describe('warnings and guards', () => {
    it('a missing sales to capital zeroes only its own years and warns', () => {
        const r = runFcfeValuation({ ...BASE, salesToCapYr6to10: 0 });
        expect(r.warnings).toContain('salesToCapNotPositive');
        expect(r.reinvestment.slice(5)).toEqual([0, 0, 0, 0, 0]);
        expect(r.reinvestment[0]).toBeGreaterThan(0);
    });

    it('terminal cost of equity at or below growth: no terminal value, value N/A', () => {
        const r = runFcfeValuation({ ...BASE, terminalCostOfEquity: 4 });
        expect(r.warnings).toContain('terminalKeNotAboveGrowth');
        expect(Number.isNaN(r.terminalValue)).toBe(true);
        expect(Number.isNaN(r.valuePerShare)).toBe(true);
    });

    it('flags growth above the risk-free rate, a non-positive terminal ROE, a bad debt ratio, no shares', () => {
        expect(runFcfeValuation({ ...BASE, terminalGrowth: 4.5 }).warnings).toContain('terminalGrowthAboveRiskFree');
        const zeroRoe = runFcfeValuation({ ...BASE, terminalRoe: 0 });
        expect(zeroRoe.warnings).toContain('terminalRoeNotPositive');
        expect(zeroRoe.terminalReinvestmentRate).toBe(0);
        expect(runFcfeValuation({ ...BASE, debtRatio: 120 }).warnings).toContain('debtRatioOutOfRange');
        const noShares = runFcfeValuation({ ...BASE, sharesOutstanding: 0 });
        expect(noShares.warnings).toContain('noShares');
        expect(Number.isNaN(noShares.valuePerShare)).toBe(true);
    });

    it('years of convergence is a whole number of years from 1 to 10', () => {
        expect(clampConvergenceYears(0)).toBe(1);
        expect(clampConvergenceYears(5.4)).toBe(5);
        expect(clampConvergenceYears(12)).toBe(10);
        expect(clampConvergenceYears(NaN)).toBe(1);
        for (const y of [0, 1, 2.5, 10, 15]) expect(runFcfeValuation({ ...BASE, yrsConvergence: y }).netMargin).toHaveLength(12);
    });

    it('blank inputs give finite zeros rather than NaN cash flows', () => {
        const r = runFcfeValuation({ ...BASE, revGrowthYr1: NaN, netMarginYr1: NaN, debtRatio: NaN });
        expect(r.fcfe.every(Number.isFinite)).toBe(true);
    });
});

describe('auto-filled inputs', () => {
    it('sales to capital is the FCFF page formula; bank mode uses book equity', () => {
        expect(calcAutoSalesToCap(478_834, 112_093, 80_111, 56_722, false)).toBe(
            FinCalc.calcSalesToCap(478_834, FinCalc.calcInvestedCapital(112_093, 80_111, 56_722)),
        );
        expect(calcAutoSalesToCap(77_588, 35_797, 59_953, 43_131, true)).toBe(2.17);
        expect(calcAutoSalesToCap(100, 10, 0, 20, false)).toBeNull(); // capital net of cash is negative
        expect(calcAutoSalesToCap(0, 10, 10, 0, false)).toBeNull();
    });

    it('debt ratio = debt / (debt + market value of equity), 2 dp', () => {
        expect(calcMarketDebtRatio(25, 75)).toBe(25);
        expect(calcMarketDebtRatio(80_111, 4_000_000)).toBe(1.96);
        expect(calcMarketDebtRatio(0, 100)).toBe(0);
        expect(calcMarketDebtRatio(10, 0)).toBeNull();
    });
});
