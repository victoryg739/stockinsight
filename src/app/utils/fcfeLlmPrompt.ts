import { convToMillion } from "./helper";
import { calcAutoSalesToCap } from "./fcfeCalculations";
import { baseNetIncome, resolveBeta, resolveInitialCostOfEquity, resolveTerminal, ValueMap } from "./fcfeModel";
import type { FcfeOptions } from "../constants/fcfeStates";

interface Field {
    id: string;
    label?: string;
    value: string | number;
}

export interface FcfePromptParams {
    symbol: string;
    stockInfo: Field[];
    /** Input and fetched-input values by id, as the page's valuation uses them. */
    inputs: ValueMap;
    fetched: ValueMap;
    options: FcfeOptions;
    countryOptions: string;
    industryOptions: string;
}

const findValue = (fields: Field[], id: string): string | number => {
    const field = fields.find((f) => f.id === id);
    return field ? field.value : "";
};

const fmtMillion = (n: number, currency: string): string =>
    n ? `${convToMillion(n)} million ${currency}` : "not available";

const fmtPct = (n: number): string => (Number.isFinite(n) ? `${Number(n.toFixed(2))}%` : "not available");

/**
 * Builds a self-contained prompt the user can paste into any LLM to get suggested
 * values for the 7 driver inputs of the FCFE DCF model (the FCFF prompt's
 * counterpart). The explanation of how each driver is used mirrors fcfeCalculations.ts,
 * and the numbers come from the same fcfeModel helpers the page uses. The requested
 * JSON keys match the app's input ids exactly.
 */
export function buildFcfeValuationPrompt(params: FcfePromptParams): string {
    const { symbol, stockInfo, inputs, fetched, options, countryOptions, industryOptions } = params;
    const bank = options.bankMode;

    const shortName = findValue(stockInfo, "shortName") || symbol;
    const sector = findValue(stockInfo, "sector") || "not available";
    const industry = findValue(stockInfo, "industry") || "not available";
    const country = findValue(stockInfo, "country") || countryOptions;
    const currency = String(findValue(stockInfo, "currency") || "USD");
    const summaryRaw = String(findValue(stockInfo, "longBusinessSummary") || "");
    const summary = summaryRaw.length > 600 ? `${summaryRaw.slice(0, 600)}…` : summaryRaw;

    const baseRevenue = fetched.baseRevenue || 0;
    const netIncome = baseNetIncome(fetched, bank);
    const baseNetMargin = baseRevenue ? (netIncome / baseRevenue) * 100 : NaN;
    const totalDebt = fetched.totalDebt || 0;
    const totalEquity = fetched.totalEquity || 0;
    const cash = fetched.cash || 0;
    const price = fetched.currentSharePrice || 0;
    const shares = fetched.impliedSharesOutstanding || 0;
    const marketCap = price * shares;
    const riskFreeRate = fetched.riskFreeRate || 0;
    const erp = fetched.equityRiskPremium || 0;

    const baseSalesToCap = calcAutoSalesToCap(baseRevenue, totalEquity, totalDebt, cash, bank);
    const debtRatio = bank ? 0 : inputs.debtRatio || 0;
    const yrsConvergence = Math.min(Math.max(Math.round(inputs.yrsConvergence || 5), 1), 10);

    const beta = resolveBeta(inputs, fetched, options);
    const costOfEquity = resolveInitialCostOfEquity(inputs, fetched, options);
    const terminal = resolveTerminal(inputs, fetched, options);

    const capitalLabel = bank ? "Revenue-to-book-equity ratio" : "Sales-to-capital ratio";
    const ratioName = bank ? "Revenue to Equity" : "Sales to Capital";

    const modelNote = bank
        ? `This company is valued **as a lender (bank mode)**: its debt and cash are raw material of the business, not financing. So cash is NOT added to the value (interest earned stays in net income), nothing is funded with new debt, the beta is the industry's levered beta, and "sales to capital" is replaced by **revenue to book equity**: the book equity the bank must add to grow.`
        : `Interest earned on cash is excluded from net income (cash is added to the value at the end instead).`;

    return `You are an equity research analyst helping me build a 10-year FCFE (free cash flow to equity) DCF valuation for this company in the style of Aswath Damodaran (the equity version of his "fcffsimpleginzu" model). Damodaran's method starts with a **story** about the business — how it wins, how big the market it can capture is, how profitable it becomes for its shareholders, and how much capital that growth consumes — and only then converts that story into numbers. Do the same here.

## Company
- Name: ${shortName} (ticker: ${symbol})
- Sector / Industry: ${sector} / ${industry}
- Damodaran industry group used for this valuation: ${industryOptions}
- Country of incorporation: ${country}
- Reporting currency: ${currency}
${summary ? `- Business summary: ${summary}\n` : ""}
## Base-year financials (trailing 12 months)
- Revenue: ${fmtMillion(baseRevenue, currency)}
- Net income to common shareholders${bank ? "" : " (excluding after-tax interest earned on cash)"}: ${fmtMillion(netIncome, currency)}
- Net margin (net income ÷ revenue): ${fmtPct(baseNetMargin)}
- Total debt: ${fmtMillion(totalDebt, currency)}
- Book equity: ${fmtMillion(totalEquity, currency)}
- Cash & short-term investments: ${fmtMillion(cash, currency)}
- Market capitalisation: ${fmtMillion(marketCap, currency)} (share price ${price ? `${price} ${currency}` : "not available"}, shares outstanding ${shares ? shares.toLocaleString("en-US") : "not available"})
- ${capitalLabel} (base year): ${baseSalesToCap ?? "not available"}
${bank ? "" : `- Share of reinvestment funded with new debt (debt ÷ (debt + market equity)): ${fmtPct(debtRatio)}\n`}
## Discount rate and terminal assumptions (already set by the model, not for you to change)
- Risk-free rate (10-yr treasury): ${fmtPct(riskFreeRate)}; country equity risk premium: ${fmtPct(erp)}
- Beta used: ${Number.isFinite(beta.beta) ? Number(beta.beta.toFixed(2)) : "not available"}${bank ? " (industry levered beta)" : beta.source === "own" ? " (my own estimate)" : " (industry unlevered beta relevered for this company's debt)"}
- Cost of equity, years 1-5: ${fmtPct(costOfEquity)}, moving in a straight line to ${fmtPct(terminal.terminalCostOfEquity)} by year 10
- Perpetuity growth rate: ${fmtPct(terminal.terminalGrowth)}; terminal return on equity: ${fmtPct(terminal.terminalRoe)}

## How the model works
${modelNote}
FCFE = Net income − (1 − debt ratio) × Reinvestment${bank ? " (debt ratio = 0 for a lender)" : ""}, discounted at the cost of equity. Value of equity = PV of FCFE + PV of terminal value${bank ? "" : " + cash"}; there is no debt to subtract, because interest and borrowing are already in the cash flows. Per-share value = value of equity ÷ shares outstanding.

## How the model uses each input
- **Rev Growth Yr 1 (%)**: revenue growth applied in year 1 only (use management guidance / near-term momentum).
- **Rev Growth Yrs 2-5 (%)**: constant annual growth for years 2-5; in years 6-10 growth declines linearly to the perpetuity growth rate shown above.
- **Net Margin Yr 1 (%)**: net income ÷ revenue in year 1 — *after* interest and taxes (this is a net margin, not an operating margin).
- **Net Margin In Yr 10 (%)**: the target net margin the company converges to linearly over ${yrsConvergence} years, then holds through year 10 and the terminal year.
- **${ratioName} Yr 1 / Yrs 2-5 / Yrs 6-10 (ratio)**: reinvestment efficiency; each year's reinvestment = next year's revenue increase ÷ ${bank ? "revenue-to-equity" : "sales-to-capital"} ratio. A higher ratio means less capital is consumed per dollar of new revenue. ${bank ? "For a bank this is revenue per dollar of book equity it must add." : "Compare with the company's base-year ratio and Damodaran's industry averages."}${bank ? "" : ` Shareholders fund ${fmtPct(100 - debtRatio)} of that reinvestment; lenders fund the rest.`}

## Your task
Write three scenarios for this company: **Bear**, **Base** (your single highest-probability, most-likely case), and **Bull**. For each scenario, give:

1. **The story** (3-5 sentences) — what has to be true about the market, competitive position, execution, and profitability for this outcome. Ground it in the business description and base-year numbers above. Think in Damodaran's terms: does the company hold or lose market share, does its moat (if any) survive competition, do margins for shareholders improve or get competed away${bank ? " (think credit losses, funding costs and capital requirements for a lender)" : " (think about interest costs and taxes, not just operating costs)"}, and can growth be funded efficiently or does it require heavy new capital?
2. **A probability** for the scenario — the three should sum to 100%, with Base carrying the most weight since it's the most likely outcome.
3. **Values for the 7 drivers** that follow directly from that story: Rev Growth Yr 1, Rev Growth Yrs 2-5, Net Margin Yr 1, Net Margin In Yr 10, ${ratioName} Yr 1, ${ratioName} Yrs 2-5, ${ratioName} Yrs 6-10.

Sanity-check each scenario's implied return on equity (net income ÷ book equity): it should stay plausible and fade toward the terminal return on equity above, not stay sky-high forever. Flag any input where you have low confidence.

Then end your answer with a single JSON code block using EXACTLY this structure and these keys, with plain numbers only (percentages as numbers, e.g. 12.5 means 12.5%, probability as a number out of 100)${bank ? "; the salesToCap keys hold the revenue-to-book-equity ratios" : ""}:

\`\`\`json
{
  "bear": { "probability": 0, "revGrowthYr1": 0, "revGrowthYr2to5": 0, "netMarginYr1": 0, "netMarginYr10": 0, "salesToCapYr1": 0, "salesToCapYr2to5": 0, "salesToCapYr6to10": 0 },
  "base": { "probability": 0, "revGrowthYr1": 0, "revGrowthYr2to5": 0, "netMarginYr1": 0, "netMarginYr10": 0, "salesToCapYr1": 0, "salesToCapYr2to5": 0, "salesToCapYr6to10": 0 },
  "bull": { "probability": 0, "revGrowthYr1": 0, "revGrowthYr2to5": 0, "netMarginYr1": 0, "netMarginYr10": 0, "salesToCapYr1": 0, "salesToCapYr2to5": 0, "salesToCapYr6to10": 0 }
}
\`\`\``;
}
