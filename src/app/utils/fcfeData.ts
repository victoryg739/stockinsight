/**
 * Maps the Yahoo statements the app already proxies (/api/ttm/income-statement,
 * /api/quarterly/balance-sheet) to the FCFE page's fetched inputs. Pure: no fetching.
 * Revenue, equity, debt and cash use the same Yahoo fields as the FCFF page, so the
 * auto-filled sales to capital matches it.
 */
import { lacksOperatingIncome } from "./normalizeIncomeStatement";

type Values = Record<string, number | null | undefined>;
type Row = { date: string; values: Values };

export interface FcfeFundamentals {
    ttmEndDate: string | null; // yyyy-mm-dd
    baseRevenue: number;
    netIncome: number; // to common shareholders
    interestIncome: number; // pre-tax interest income (reported or estimated)
    interestIncomeEstimated: boolean; // Yahoo reports none: cash a year ago x risk-free rate
    effectiveTaxRate: number; // %, used to put interest on cash after tax
    afterTaxInterestIncome: number;
    totalEquity: number;
    totalDebt: number;
    cash: number;
    latestBalanceDate: string | null;
    isLender: boolean;
}

const DAY = 86_400_000;
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const first = (...vals: unknown[]): number | null => {
    for (const v of vals) {
        const n = num(v);
        if (n != null) return n;
    }
    return null;
};
const isoDate = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** TTM payloads are { [periodEndMs]: values }; take the most recent period. */
export function latestTtm(data: unknown): { endMs: number | null; values: Values } {
    if (!data || typeof data !== "object" || Array.isArray(data)) return { endMs: null, values: {} };
    const keys = Object.keys(data as object).filter((k) => /^\d+$/.test(k));
    if (keys.length === 0) return { endMs: null, values: {} };
    const k = keys.sort((a, b) => Number(b) - Number(a))[0];
    return { endMs: Number(k), values: ((data as Record<string, Values>)[k] ?? {}) as Values };
}

export const cashOf = (v: Values): number | null =>
    first(v["Cash Cash Equivalents And Short Term Investments"], v["Cash And Cash Equivalents"]);
/** The FCFF page's equity figure, falling back to stockholders' equity. */
export const equityOf = (v: Values): number | null =>
    first(v["Total Equity Gross Minority Interest"], v["Stockholders Equity"], v["Common Stock Equity"]);

/** Rows with a usable equity figure, newest first (Yahoo pads with empty quarters). */
function usableBalanceRows(rows: unknown): Row[] {
    if (!Array.isArray(rows)) return [];
    return (rows as Row[])
        .filter((r) => r && r.values && equityOf(r.values) != null)
        .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
}

/** The balance sheet one year before `anchorMs` (within 45 days), else null. */
export function pickPriorBalance(rows: Row[], anchorMs: number): Row | null {
    const target = anchorMs - 365 * DAY;
    let best: Row | null = null;
    let bestGap = Infinity;
    for (const r of rows) {
        const gap = Math.abs(new Date(r.date).getTime() - target);
        if (gap <= 45 * DAY && gap < bestGap) {
            best = r;
            bestGap = gap;
        }
    }
    return best;
}

export function netIncomeToCommon(v: Values): number | null {
    return first(v["Net Income Common Stockholders"], v["Net Income"]);
}

export function mapFcfeFundamentals(input: {
    ttmIncome: unknown;
    quarterlyBalance: unknown;
    riskFreeRate?: number; // %, only used to estimate interest on cash Yahoo doesn't report
}): FcfeFundamentals {
    const { endMs, values: is } = latestTtm(input.ttmIncome);

    const netIncome = netIncomeToCommon(is) ?? 0;
    const reportedInterest = first(is["Interest Income"], is["Interest Income Non Operating"]);
    const pretax = num(is["Pretax Income"]);
    const tax = num(is["Tax Provision"]);
    const effectiveTaxRate = pretax && pretax > 0 && tax != null ? Math.min(Math.max(tax / pretax, 0), 1) * 100 : 0;

    const balances = usableBalanceRows(input.quarterlyBalance);
    const latest = balances[0] ?? null;
    const anchor = endMs ?? (latest ? new Date(latest.date).getTime() : null);
    const prior = (anchor != null ? pickPriorBalance(balances, anchor) : null) ?? latest;
    // Many filers (e.g. AAPL since FY2024) no longer report interest income. Damodaran's
    // own worked example estimates it the same way: cash a year ago x the interest rate.
    const cashPrior = prior ? cashOf(prior.values) ?? 0 : 0;
    const interestIncome = reportedInterest ?? cashPrior * ((input.riskFreeRate ?? 0) / 100);

    return {
        ttmEndDate: endMs != null ? isoDate(endMs) : null,
        // The TTM route fills "Total Revenue" from "Operating Revenue" (normalizeIncomeTtm); raw payloads only have the latter
        baseRevenue: first(is["Total Revenue"], is["Operating Revenue"]) ?? 0,
        netIncome,
        interestIncome,
        interestIncomeEstimated: reportedInterest == null,
        effectiveTaxRate,
        afterTaxInterestIncome: interestIncome * (1 - effectiveTaxRate / 100),
        totalEquity: latest ? equityOf(latest.values) ?? 0 : 0,
        totalDebt: latest ? num(latest.values["Total Debt"]) ?? 0 : 0,
        cash: latest ? cashOf(latest.values) ?? 0 : 0,
        latestBalanceDate: latest?.date ?? null,
        isLender: lacksOperatingIncome(is),
    };
}
