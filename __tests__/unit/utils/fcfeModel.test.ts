import { describe, it, expect } from 'vitest';
import {
    toValueMap,
    resolveBeta,
    resolveTerminal,
    resolveInitialCostOfEquity,
    buildFcfeInputs,
    valueFcfe,
    toValuationModelRows,
    toRoeRows,
    toValuationOutputRows,
} from '@/app/utils/fcfeModel';
import { runFcfeValuation } from '@/app/utils/fcfeCalculations';
import * as FinCalc from '@/app/utils/financialCalculations';
import {
    DEFAULT_FCFE_OPTIONS,
    FCFE_INPUT_FIELDS,
    FCFE_FETCHED_INPUT_FIELDS,
    FCFE_INPUT_ROWS,
    FCFE_VARIABLE_INPUT_IDS,
    FCFE_VARIABLE_FETCHED_IDS,
    relevantFcfeVariableIds,
    FcfeOptions,
} from '@/app/constants/fcfeStates';
import { INPUT_FIELDS } from '@/app/constants/states';

/** A company as the page holds it (the e2e test's mock company). */
const FETCHED = {
    baseRevenue: 10_000_000_000,
    netIncome: 1_200_000_000,
    afterTaxInterestIncome: 40_000_000,
    totalEquity: 6_000_000_000,
    totalDebt: 2_000_000_000,
    cash: 1_000_000_000,
    impliedSharesOutstanding: 500_000_000,
    currentSharePrice: 40,
    riskFreeRate: 4.2,
    equityRiskPremium: 4.6,
    matureMarketErp: 4.6,
    marginalTaxRate: 25,
    unleveredBeta: 0.9,
    industryLeveredBeta: 1.15,
};
const INPUTS = {
    revGrowthYr1: 12,
    revGrowthYr2to5: 9,
    revGrowthPerpetuity: 3,
    netMarginYr1: 12,
    netMarginYr10: 14,
    yrsConvergence: 5,
    salesToCapYr1: 1.43,
    salesToCapYr2to5: 1.43,
    salesToCapYr6to10: 1.43,
    debtRatio: 9.09,
    terminalCostOfEquity: 9,
    terminalRoe: 15,
    terminalRfr: 3.5,
    ownBeta: 1.3,
};

const expectTerminal = (actual: Record<string, number>, expected: Record<string, number>) => {
    expect(Object.keys(actual).sort()).toEqual(Object.keys(expected).sort());
    for (const k of Object.keys(expected)) expect(actual[k], k).toBeCloseTo(expected[k], 12);
};

describe('fcfeModel', () => {
    it('the main inputs are the FCFF page inputs, ids, labels and defaults, with net margin for operating margin', () => {
        const fcff = new Map(INPUT_FIELDS.map((f) => [f.id, f]));
        for (const id of ['revGrowthYr1', 'revGrowthYr2to5', 'yrsConvergence', 'salesToCapYr1', 'salesToCapYr2to5', 'salesToCapYr6to10']) {
            const f = FCFE_INPUT_FIELDS.find((x) => x.id === id)!;
            expect(f.label).toBe(fcff.get(id)!.label);
            expect(f.value).toBe(fcff.get(id)!.value);
        }
        expect(FCFE_INPUT_FIELDS.find((x) => x.id === 'netMarginYr1')!.value).toBe(fcff.get('opMarginYr1')!.value);
        expect(FCFE_INPUT_FIELDS.find((x) => x.id === 'netMarginYr10')!.value).toBe(fcff.get('opMarginYr10')!.value);
        expect(FCFE_INPUT_ROWS.flat().every((id) => FCFE_INPUT_FIELDS.some((f) => f.id === id))).toBe(true);
    });

    it('toValueMap turns the field arrays into numbers, blanks and partial typing into 0', () => {
        const m = toValueMap([{ id: 'a', value: '4.5' }, { id: 'b', value: '' }, { id: 'c', value: '-' }, { id: 'd', value: 7 }]);
        expect(m).toEqual({ a: 4.5, b: 0, c: 0, d: 7 });
        expect(toValueMap(undefined)).toEqual({});
    });

    it('default field arrays have unique ids; every popout variable is a real field', () => {
        for (const fields of [FCFE_INPUT_FIELDS, FCFE_FETCHED_INPUT_FIELDS]) {
            const ids = fields.map((f) => f.id);
            expect(new Set(ids).size).toBe(ids.length);
        }
        FCFE_VARIABLE_INPUT_IDS.forEach((id) => expect(FCFE_INPUT_FIELDS.some((f) => f.id === id), id).toBe(true));
        FCFE_VARIABLE_FETCHED_IDS.forEach((id) => expect(FCFE_FETCHED_INPUT_FIELDS.some((f) => f.id === id), id).toBe(true));
    });

    describe('beta and cost of equity', () => {
        it('bottom-up: relevers the industry unlevered beta with debt / market equity', () => {
            const b = resolveBeta({}, FETCHED, DEFAULT_FCFE_OPTIONS);
            expect(b.debtToEquity).toBeCloseTo(0.1, 12); // 2B / (500M x $40)
            expect(b.beta).toBeCloseTo(0.9 * (1 + 0.75 * 0.1), 12);
            expect(b.beta).toBeCloseTo(FinCalc.calcLeveredBeta(0.9, 25, 20_000_000_000, 2_000_000_000), 12);
            expect(resolveInitialCostOfEquity({}, FETCHED, DEFAULT_FCFE_OPTIONS)).toBeCloseTo(4.2 + b.beta * 4.6, 12);
        });
        it('bank mode: industry levered beta as is', () => {
            const b = resolveBeta({}, FETCHED, { ...DEFAULT_FCFE_OPTIONS, bankMode: true });
            expect(b.beta).toBe(1.15);
            expect(b.source).toBe('bank');
        });
        it('own beta wins when switched on', () => {
            const b = resolveBeta({ ownBeta: 0.8 }, FETCHED, { ...DEFAULT_FCFE_OPTIONS, useOwnBeta: true });
            expect(b.beta).toBe(0.8);
            expect(b.source).toBe('own');
        });
    });

    describe('terminal assumptions (the FCFF page overrides)', () => {
        it('defaults: ke = Rf + mature ERP, ROE = ke, growth = Rf', () => {
            expectTerminal(resolveTerminal(INPUTS, FETCHED, DEFAULT_FCFE_OPTIONS), { terminalRfr: 4.2, terminalCostOfEquity: 8.8, terminalGrowth: 4.2, terminalRoe: 8.8 });
        });
        it('each override replaces its default; the terminal risk-free rate feeds the others', () => {
            const rfr = resolveTerminal(INPUTS, FETCHED, { ...DEFAULT_FCFE_OPTIONS, overrideTerminalRfr: true });
            expectTerminal(rfr, { terminalRfr: 3.5, terminalCostOfEquity: 8.1, terminalGrowth: 3.5, terminalRoe: 8.1 });
            const all: FcfeOptions = {
                ...DEFAULT_FCFE_OPTIONS,
                overrideTerminalCostOfEquity: true,
                overrideTerminalRoe: true,
                overrideRevGrowthPerpetuity: true,
                overrideTerminalRfr: true,
            };
            expectTerminal(resolveTerminal(INPUTS, FETCHED, all), { terminalRfr: 3.5, terminalCostOfEquity: 9, terminalGrowth: 3, terminalRoe: 15 });
        });
    });

    describe('buildFcfeInputs', () => {
        it('normal company: interest on cash out of base net income, cash added, equity net of cash', () => {
            const i = buildFcfeInputs(INPUTS, FETCHED, DEFAULT_FCFE_OPTIONS);
            expect(i.baseNetIncome).toBe(1_160_000_000);
            expect(i.cash).toBe(1_000_000_000);
            expect(i.startingEquity).toBe(5_000_000_000);
            expect(i.debtRatio).toBe(9.09);
            expect(i.terminalGrowth).toBe(4.2);
        });
        it('bank mode: nothing stripped, no cash added, no debt funding, equity as reported', () => {
            const i = buildFcfeInputs(INPUTS, FETCHED, { ...DEFAULT_FCFE_OPTIONS, bankMode: true });
            expect(i.baseNetIncome).toBe(1_200_000_000);
            expect(i.cash).toBe(0);
            expect(i.debtRatio).toBe(0);
            expect(i.startingEquity).toBe(6_000_000_000);
            expect(i.initialCostOfEquity).toBeCloseTo(4.2 + 1.15 * 4.6, 12);
        });
        it('valueFcfe = runFcfeValuation(buildFcfeInputs(...))', () => {
            const r = valueFcfe(INPUTS, FETCHED, DEFAULT_FCFE_OPTIONS);
            expect(r.valuePerShare).toBe(runFcfeValuation(buildFcfeInputs(INPUTS, FETCHED, DEFAULT_FCFE_OPTIONS)).valuePerShare);
            expect(Number.isFinite(r.valuePerShare)).toBe(true);
        });
    });

    it('popout variables follow the switches', () => {
        const d = relevantFcfeVariableIds(DEFAULT_FCFE_OPTIONS);
        expect(d.inputIds).toContain('debtRatio');
        expect(d.inputIds).not.toContain('terminalRoe');
        expect(d.fetchedIds).toEqual(['riskFreeRate', 'equityRiskPremium', 'matureMarketErp', 'unleveredBeta']);
        const bank = relevantFcfeVariableIds({ ...DEFAULT_FCFE_OPTIONS, bankMode: true, overrideTerminalRoe: true, overrideTerminalCostOfEquity: true });
        expect(bank.inputIds).not.toContain('debtRatio');
        expect(bank.inputIds).toEqual(expect.arrayContaining(['terminalRoe', 'terminalCostOfEquity']));
        expect(bank.fetchedIds).toEqual(['riskFreeRate', 'equityRiskPremium', 'industryLeveredBeta']);
        expect(relevantFcfeVariableIds({ ...DEFAULT_FCFE_OPTIONS, useOwnBeta: true }).fetchedIds).not.toContain('unleveredBeta');
    });

    it('table rows: 12 columns (base, years 1-10, terminal), blanks where a cell does not apply', () => {
        const r = valueFcfe(INPUTS, FETCHED, DEFAULT_FCFE_OPTIONS);
        const rows = toValuationModelRows(r);
        rows.forEach((row) => expect(row.value, row.id).toHaveLength(12));
        const byId = Object.fromEntries(rows.map((row) => [row.id, row.value]));
        expect(byId.fcfe).toEqual([null, ...r.fcfe]);
        expect(byId.fcfeRevenue).toEqual(r.revenue);
        expect(byId.fcfeReinvestment[0]).toBeNull();
        expect(byId.fcfeReinvestment[11]).toBeNull();
        expect(byId.fcfePv.slice(1, 11)).toEqual(r.pvFcfe);
        toRoeRows(r).forEach((row) => expect(row.value, row.id).toHaveLength(12));
        const out = Object.fromEntries(toValuationOutputRows(r).map((o) => [o.id, o.value]));
        expect(out.equityValue).toBeCloseTo(out.sumPvFcfe + out.pvTerminalValue + out.cashAdded, 3);
    });
});
