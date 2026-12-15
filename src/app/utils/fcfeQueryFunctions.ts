import axios from "axios";
import { mapFcfeFundamentals, FcfeFundamentals } from "./fcfeData";
import { encodeParams } from "./helper";

/**
 * Everything the FCFE page needs from Yahoo, through the app's existing proxy routes.
 * The TTM income statement is required (its failure means an unknown symbol); the
 * others degrade to empty so one missing statement doesn't block the valuation.
 */
export async function fetchFcfeFundamentals(symbol: string): Promise<{ fundamentals: FcfeFundamentals; riskFreeRate: number }> {
    const s = encodeURIComponent(symbol);
    const optional = (url: string) => axios.get(url).then((r) => r.data).catch(() => null);

    const [ttmIncome, quarterlyBalance, rf] = await Promise.all([
        axios.get(`/api/ttm/income-statement?symbol=${s}`).then((r) => r.data),
        optional(`/api/quarterly/balance-sheet?symbol=${s}`),
        optional(`/api/risk-free-rate`),
    ]);

    const riskFreeRate = Number(rf?.regularMarketPrice) || 0;
    return {
        fundamentals: mapFcfeFundamentals({ ttmIncome, quarterlyBalance, riskFreeRate }),
        riskFreeRate,
    };
}

export interface IndustryEquity {
    unleveredBeta: number | null;
    leveredBeta: number | null;
    costOfEquity: number | null; // %
}

export async function fetchIndustryEquity(industry: string): Promise<IndustryEquity | null> {
    try {
        const { data } = await axios.get(`/api/aswath-data/industry-equity?industry=${encodeParams(industry)}`);
        return data;
    } catch {
        return null;
    }
}
