/**
 * Turns the FCFE page's state (input arrays + switches) into FcfeInputs. The page,
 * the sensitivity popout and the Monte Carlo API route all go through here, so a
 * value is always computed the same way wherever it is shown.
 */
import { FcfeInputs, FcfeResult, runFcfeValuation } from "./fcfeCalculations";
import * as FinCalc from "./financialCalculations";
import type { FcfeOptions } from "../constants/fcfeStates";

export type ValueMap = Record<string, number>;

/** [{ id, value }] -> { id: number }; blank or partial entries ("", "-", "1.") become NaN-safe numbers. */
export function toValueMap(fields: { id: string; value: unknown }[] | undefined): ValueMap {
    const out: ValueMap = {};
    for (const f of fields ?? []) {
        const n = typeof f.value === "number" ? f.value : parseFloat(String(f.value));
        out[f.id] = Number.isFinite(n) ? n : 0;
    }
    return out;
}

export interface BetaBreakdown {
    unleveredBeta: number;
    debtToEquity: number; // book debt / market value of equity
    bottomUpBeta: number; // relevered industry beta, or the industry levered beta in bank mode
    beta: number; // what the valuation uses
    source: "own" | "bank" | "bottomUp";
}

/**
 * Bottom-up beta. Non-financial companies: industry unlevered beta relevered with
 * debt / market equity (Hamada), as on the FCFF page. Bank mode: Damodaran's industry
 * levered beta as is, because a lender's debt is raw material, not financial leverage.
 */
export function resolveBeta(inputs: ValueMap, fetched: ValueMap, options: FcfeOptions): BetaBreakdown {
    const marketEquity = (fetched.impliedSharesOutstanding || 0) * (fetched.currentSharePrice || 0);
    const debt = Math.max(fetched.totalDebt || 0, 0);
    const debtToEquity = marketEquity > 0 ? debt / marketEquity : 0;
    const unleveredBeta = fetched.unleveredBeta || 0;
    const bottomUpBeta = options.bankMode
        ? fetched.industryLeveredBeta || unleveredBeta
        : unleveredBeta * (1 + (1 - (fetched.marginalTaxRate || 0) / 100) * debtToEquity);
    if (options.useOwnBeta) {
        return { unleveredBeta, debtToEquity, bottomUpBeta, beta: inputs.ownBeta ?? 0, source: "own" };
    }
    return { unleveredBeta, debtToEquity, bottomUpBeta, beta: bottomUpBeta, source: options.bankMode ? "bank" : "bottomUp" };
}

/** Cost of equity for years 1-5: risk-free rate + beta x country equity risk premium. */
export function resolveInitialCostOfEquity(inputs: ValueMap, fetched: ValueMap, options: FcfeOptions): number {
    return FinCalc.calcCostOfEquity(fetched.riskFreeRate ?? 0, resolveBeta(inputs, fetched, options).beta, fetched.equityRiskPremium ?? 0);
}

/**
 * The FCFF page's four Assumption Overrides, resolved by its own function with the
 * cost of equity in place of WACC and ROE in place of ROIC: terminal cost of equity =
 * terminal risk-free rate + mature-market ERP (beta 1), terminal ROE = terminal cost
 * of equity, perpetuity growth = terminal risk-free rate, unless overridden.
 */
export function resolveTerminal(inputs: ValueMap, fetched: ValueMap, options: FcfeOptions) {
    const t = FinCalc.resolveTerminalAssumptions(fetched.matureMarketErp ?? 0, fetched.riskFreeRate ?? 0, inputs.revGrowthPerpetuity ?? 0, inputs.terminalRoe ?? 0, {
        overrideTerminalWacc: options.overrideTerminalCostOfEquity,
        terminalWaccCustom: inputs.terminalCostOfEquity ?? 0,
        overrideTerminalRoic: options.overrideTerminalRoe,
        overrideRevGrowthPerpetuity: options.overrideRevGrowthPerpetuity,
        overrideTerminalRfr: options.overrideTerminalRfr,
        terminalRfrCustom: inputs.terminalRfr ?? 0,
    });
    return { terminalRfr: t.terminalRfr, terminalCostOfEquity: t.terminalWacc, terminalGrowth: t.effectiveGrowthTerminal, terminalRoe: t.roicTerminalYear };
}

/** Base-year net income: without after-tax interest on cash (cash is added separately), except for banks. */
export function baseNetIncome(fetched: ValueMap, bankMode: boolean): number {
    return (fetched.netIncome ?? 0) - (bankMode ? 0 : fetched.afterTaxInterestIncome ?? 0);
}

export function buildFcfeInputs(inputs: ValueMap, fetched: ValueMap, options: FcfeOptions): FcfeInputs {
    const t = resolveTerminal(inputs, fetched, options);
    const bank = options.bankMode;
    return {
        baseRevenue: fetched.baseRevenue ?? 0,
        baseNetIncome: baseNetIncome(fetched, bank),
        revGrowthYr1: inputs.revGrowthYr1 ?? 0,
        revGrowthYr2to5: inputs.revGrowthYr2to5 ?? 0,
        netMarginYr1: inputs.netMarginYr1 ?? 0,
        netMarginYr10: inputs.netMarginYr10 ?? 0,
        yrsConvergence: inputs.yrsConvergence ?? 0,
        salesToCapYr1: inputs.salesToCapYr1 ?? 0,
        salesToCapYr2to5: inputs.salesToCapYr2to5 ?? 0,
        salesToCapYr6to10: inputs.salesToCapYr6to10 ?? 0,
        debtRatio: bank ? 0 : inputs.debtRatio ?? 0,
        initialCostOfEquity: resolveInitialCostOfEquity(inputs, fetched, options),
        terminalCostOfEquity: t.terminalCostOfEquity,
        terminalGrowth: t.terminalGrowth,
        terminalRoe: t.terminalRoe,
        terminalRiskFreeRate: t.terminalRfr,
        startingEquity: (fetched.totalEquity ?? 0) - (bank ? 0 : fetched.cash ?? 0),
        cash: bank ? 0 : fetched.cash ?? 0,
        sharesOutstanding: fetched.impliedSharesOutstanding ?? 0,
    };
}

export function valueFcfe(inputs: ValueMap, fetched: ValueMap, options: FcfeOptions): FcfeResult {
    return runFcfeValuation(buildFcfeInputs(inputs, fetched, options));
}

type Row = { id: string; label: string; unit: string; value: (number | null)[] };

/**
 * Rows for the FCFE table and the saved valuation (valuation_model): one array per
 * metric over [base year, years 1-10, terminal year], null where a cell doesn't apply.
 */
export function toValuationModelRows(r: FcfeResult): Row[] {
    const yearsThenTerminal = (a: number[]) => [null, ...a]; // 11 values: years 1-10, terminal
    const yearsOnly = (a: number[]) => [null, ...a, null]; // 10 values: years 1-10
    return [
        { id: "fcfeRevenueGrowth", label: "Revenue Growth", unit: "%", value: yearsThenTerminal(r.growthRates) },
        { id: "fcfeRevenue", label: "Revenue", unit: "$", value: r.revenue },
        { id: "fcfeNetMargin", label: "Net Margin", unit: "%", value: r.netMargin },
        { id: "fcfeNetIncome", label: "Net Income", unit: "$", value: r.netIncome },
        { id: "fcfeReinvestment", label: "Reinvestment", unit: "$", value: yearsOnly(r.reinvestment) },
        { id: "fcfeDebtFunded", label: "Less: Funded by Debt", unit: "$", value: yearsOnly(r.debtFunded) },
        { id: "fcfeEquityReinvestment", label: "Equity Reinvestment", unit: "$", value: yearsThenTerminal(r.equityReinvestment) },
        { id: "fcfe", label: "Free Cash Flow to Equity", unit: "$", value: yearsThenTerminal(r.fcfe) },
        { id: "fcfeCostOfEquity", label: "Cost of Equity", unit: "%", value: yearsThenTerminal(r.costOfEquity) },
        { id: "fcfeCumulativeFactor", label: "Cumulated Discount Factor", unit: "x", value: yearsOnly(r.cumulativeDiscountFactor) },
        { id: "fcfePv", label: "Present Value of FCFE", unit: "$", value: yearsOnly(r.pvFcfe) },
    ];
}

/** Rows for the ROE check table (the FCFF page's ROIC table, for equity). */
export function toRoeRows(r: FcfeResult): Row[] {
    return [
        { id: "fcfeSalesToCap", label: "Sales to Capital", unit: "x", value: [null, ...r.roeCheck.salesToCap, null] },
        { id: "fcfeBookEquity", label: "Book Equity (start of year)", unit: "$", value: [...r.roeCheck.bookEquity, null] },
        { id: "fcfeRoe", label: "Return on Equity", unit: "%", value: r.roeCheck.roe },
    ];
}

/** Rows for valuation_output (shown in millions). */
export function toValuationOutputRows(r: FcfeResult) {
    return [
        { id: "sumPvFcfe", label: "Sum of PV of FCFE (10 Years)", value: r.sumPvFcfe },
        { id: "terminalValue", label: "Terminal Value", value: r.terminalValue },
        { id: "pvTerminalValue", label: "Present Value of Terminal Value", value: r.pvTerminalValue },
        { id: "equityValueOperatingAssets", label: "Value of Equity in Operating Assets", value: r.equityValueOperatingAssets },
        { id: "cashAdded", label: "+ Cash and Short Term Investments", value: r.cashAdded },
        { id: "equityValue", label: "Value of Equity", value: r.equityValue },
    ];
}
