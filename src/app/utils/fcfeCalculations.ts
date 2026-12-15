/**
 * FCFE valuation laid out like the FCFF page (Damodaran's FCFF Simple Ginzu), but
 * for equity. Same inputs and the same fades, taken from financialCalculations.ts so
 * the two pages can't drift apart:
 *
 *   revenue growth    year 1, years 2-5, then a straight line to perpetuity growth over years 6-10
 *   margin            year 1 -> year-10 target over the years of convergence (net margin here)
 *   sales to capital  year 1, years 2-5, years 6-10: reinvestment = next year's revenue change / ratio
 *   discount rate     cost of equity for years 1-5, a straight line to the terminal one over years 6-10
 *
 * Equity-specific (Damodaran, Investment Valuation ch. 14):
 *   net income        revenue x net margin (net income without interest earned on cash,
 *                     because cash is added at the end; banks keep it, cash is operating)
 *   FCFE              net income - (1 - debt ratio) x reinvestment: lenders fund the
 *                     debt-ratio share of reinvestment, shareholders the rest
 *   terminal year     equity reinvestment rate = perpetuity growth / terminal ROE
 *                     (the FCFF page's g / terminal ROIC); terminal ROE defaults to the
 *                     terminal cost of equity, as terminal ROIC defaults to terminal WACC
 *   value of equity   PV of FCFE + PV of terminal value + cash (no debt to subtract:
 *                     interest and borrowing are already in the cash flows)
 *
 * Banks (bank mode): sales to capital becomes revenue to book equity and the debt ratio
 * is 0, so equity reinvestment is the book equity a lender must add to grow.
 *
 * Units: rates in percent, money in full currency units. Arrays follow the FCFF page:
 * 12 entries = base year, years 1-10, terminal year.
 */
import * as FinCalc from "./financialCalculations";

export const PROJECTION_YEARS = 10;

export interface FcfeInputs {
    baseRevenue: number;
    baseNetIncome: number; // base-year column only (net income less after-tax interest on cash; banks: as reported)
    revGrowthYr1: number;
    revGrowthYr2to5: number;
    netMarginYr1: number;
    netMarginYr10: number;
    yrsConvergence: number;
    salesToCapYr1: number;
    salesToCapYr2to5: number;
    salesToCapYr6to10: number;
    debtRatio: number; // % of reinvestment financed with new debt (0 in bank mode)
    initialCostOfEquity: number;
    terminalCostOfEquity: number;
    terminalGrowth: number;
    terminalRoe: number;
    terminalRiskFreeRate: number; // only to warn when perpetuity growth is above it
    startingEquity: number; // book equity the ROE check starts from (net of cash unless bank mode)
    cash: number; // added to the value (0 in bank mode)
    sharesOutstanding: number;
}

export type FcfeWarning =
    | "salesToCapNotPositive"
    | "debtRatioOutOfRange"
    | "terminalKeNotAboveGrowth"
    | "terminalGrowthAboveRiskFree"
    | "terminalRoeNotPositive"
    | "noShares";

export interface FcfeRoeCheck {
    salesToCap: number[]; // 10: years 1-10
    bookEquity: number[]; // 11: base, years 1-10 (grows by equity reinvestment)
    roe: number[]; // 12: base, years 1-10 (net income / book equity a year earlier), terminal
}

export interface FcfeResult {
    growthRates: number[]; // 11: years 1-10, terminal
    revenue: number[]; // 12
    netMargin: number[]; // 12
    netIncome: number[]; // 12
    reinvestment: number[]; // 10: years 1-10, funds the next year's revenue growth
    debtFunded: number[]; // 10: the debt-ratio share of reinvestment
    equityReinvestment: number[]; // 11: years 1-10, terminal
    fcfe: number[]; // 11: years 1-10, terminal
    costOfEquity: number[]; // 11: years 1-10, terminal
    cumulativeDiscountFactor: number[]; // 10
    pvFcfe: number[]; // 10
    sumPvFcfe: number;
    terminalReinvestmentRate: number; // % of terminal net income
    terminalValue: number;
    pvTerminalValue: number;
    equityValueOperatingAssets: number;
    cashAdded: number;
    equityValue: number;
    valuePerShare: number;
    roeCheck: FcfeRoeCheck;
    warnings: FcfeWarning[];
}

const finite = (x: number) => (Number.isFinite(x) ? x : 0);

/** Years of convergence as the FCFF margin fade needs it: a whole number of years, 1-10. */
export function clampConvergenceYears(years: number): number {
    if (!Number.isFinite(years)) return 1;
    return Math.min(Math.max(Math.round(years), 1), PROJECTION_YEARS);
}

/** Damodaran's default share of reinvestment funded with debt: debt / (debt + market value of equity), %. */
export function calcMarketDebtRatio(totalDebt: number, marketEquity: number): number | null {
    const debt = Math.max(finite(totalDebt), 0);
    if (!(marketEquity > 0)) return null;
    return Math.round((debt / (debt + marketEquity)) * 10_000) / 100;
}

/**
 * Sales-to-capital the FCFF page way: revenue / (book equity + debt - cash), 2 dp.
 * Bank mode: revenue / book equity, because a lender's debt is raw material and the
 * capital it must add to grow is equity. Null when the base isn't positive.
 */
export function calcAutoSalesToCap(baseRevenue: number, totalEquity: number, totalDebt: number, cash: number, bankMode: boolean): number | null {
    const capital = bankMode ? finite(totalEquity) : FinCalc.calcInvestedCapital(finite(totalEquity), finite(totalDebt), finite(cash));
    if (!(baseRevenue > 0) || !(capital > 0)) return null;
    return FinCalc.calcSalesToCap(baseRevenue, capital);
}

export function runFcfeValuation(inp: FcfeInputs): FcfeResult {
    const warnings: FcfeWarning[] = [];

    // Revenue and net income: the FCFF page's growth fade and margin convergence
    const growthRates = FinCalc.calcRevenueGrowth(finite(inp.revGrowthYr1), finite(inp.revGrowthYr2to5), finite(inp.terminalGrowth));
    const revenue = FinCalc.calcRevenue(finite(inp.baseRevenue), growthRates);
    const baseNetMargin = inp.baseRevenue ? (finite(inp.baseNetIncome) / inp.baseRevenue) * 100 : 0;
    const netMargin = FinCalc.calcEBITMargin(
        baseNetMargin,
        finite(inp.netMarginYr1),
        finite(inp.netMarginYr10),
        clampConvergenceYears(inp.yrsConvergence),
    );
    const netIncome = revenue.map((r, i) => (i === 0 ? finite(inp.baseNetIncome) : r * (netMargin[i] / 100)));

    // Reinvestment: as calcReinvestment on the FCFF page (year k funds year k+1's growth),
    // one period at a time so a missing ratio only zeroes its own years
    const ratios = [inp.salesToCapYr1, ...Array(4).fill(inp.salesToCapYr2to5), ...Array(5).fill(inp.salesToCapYr6to10)].map(finite);
    if (ratios.some((s) => !(s > 0))) warnings.push("salesToCapNotPositive");
    const reinvestment = ratios.map((s, k) => (s > 0 ? (revenue[k + 2] - revenue[k + 1]) / s : 0));

    const debtRatio = finite(inp.debtRatio);
    if (debtRatio < 0 || debtRatio > 100) warnings.push("debtRatioOutOfRange");
    const debtFunded = reinvestment.map((r) => r * (debtRatio / 100));

    // Terminal year: equity reinvestment rate = g / ROE (Damodaran's stable-growth FCFE)
    const terminalGrowth = growthRates[growthRates.length - 1];
    const terminalRoe = finite(inp.terminalRoe);
    if (!(terminalRoe > 0)) warnings.push("terminalRoeNotPositive");
    const terminalReinvestmentRate = terminalRoe > 0 ? (terminalGrowth / terminalRoe) * 100 : 0;
    const terminalNetIncome = netIncome[netIncome.length - 1];
    const equityReinvestment = [
        ...reinvestment.map((r, k) => r - debtFunded[k]),
        terminalNetIncome * (terminalReinvestmentRate / 100),
    ];
    const fcfe = equityReinvestment.map((er, k) => netIncome[k + 1] - er);

    // Discounting: the FCFF page's WACC path with the cost of equity in its place
    const costOfEquity = FinCalc.calcWACC(finite(inp.initialCostOfEquity), finite(inp.terminalCostOfEquity));
    const cumulativeDiscountFactor = FinCalc.calcCumulatedDiscountFactor(costOfEquity);
    const pvFcfe = FinCalc.calcPvFcff(fcfe, cumulativeDiscountFactor);
    const sumPvFcfe = FinCalc.calcSumOfPvFcff10Yrs(pvFcfe);

    const terminalKe = costOfEquity[costOfEquity.length - 1];
    if (!(terminalKe > terminalGrowth)) warnings.push("terminalKeNotAboveGrowth");
    if (terminalGrowth > finite(inp.terminalRiskFreeRate) + 1e-9) warnings.push("terminalGrowthAboveRiskFree");
    const terminalValue = terminalKe > terminalGrowth ? FinCalc.calcTerminalValue(fcfe[fcfe.length - 1], terminalKe, terminalGrowth) : NaN;
    const pvTerminalValue = FinCalc.calcPVTerminalValue(terminalValue, cumulativeDiscountFactor[cumulativeDiscountFactor.length - 1]);

    const equityValueOperatingAssets = sumPvFcfe + pvTerminalValue;
    const cashAdded = finite(inp.cash);
    const equityValue = equityValueOperatingAssets + cashAdded;
    if (!(inp.sharesOutstanding > 0)) warnings.push("noShares");
    const valuePerShare = inp.sharesOutstanding > 0 ? equityValue / inp.sharesOutstanding : NaN;

    // ROE check, the equity version of the FCFF page's ROIC table
    const bookEquity = [finite(inp.startingEquity)];
    for (let k = 0; k < PROJECTION_YEARS; k++) bookEquity.push(bookEquity[k] + equityReinvestment[k]);
    const roeOf = (ni: number, equity: number) => (equity > 0 ? (ni / equity) * 100 : NaN);
    const roe = [
        roeOf(netIncome[0], bookEquity[0]),
        ...Array.from({ length: PROJECTION_YEARS }, (_, k) => roeOf(netIncome[k + 1], bookEquity[k])),
        terminalRoe,
    ];

    return {
        growthRates,
        revenue,
        netMargin,
        netIncome,
        reinvestment,
        debtFunded,
        equityReinvestment,
        fcfe,
        costOfEquity,
        cumulativeDiscountFactor,
        pvFcfe,
        sumPvFcfe,
        terminalReinvestmentRate,
        terminalValue,
        pvTerminalValue,
        equityValueOperatingAssets,
        cashAdded,
        equityValue,
        valuePerShare,
        roeCheck: { salesToCap: ratios, bookEquity, roe },
        warnings,
    };
}
