// Market Insight → comparable-company table.
// null = not available. Banks and card lenders (AXP, JPM) have no operating
// income line, so their EBIT, EBIT margin and ROIC are null and flagged with
// noOperatingIncome; a failed fetch leaves every metric null.

export type CompRow = {
    ticker: string;
    shortName: string;
    revenue: number;
    ebit: number | null;
    ebitMargin: number | null;
    peRatio: number | null;
    roic: number | null;
    noOperatingIncome?: boolean;
};

export const emptyCompRow = (ticker = ""): CompRow => ({
    ticker,
    shortName: "",
    revenue: 0,
    ebit: null,
    ebitMargin: null,
    peRatio: null,
    roic: null,
});

export type CompAverages = { avgEbitMargin: number | null; avgPeRatio: number | null; avgRoic: number | null };

const mean = (values: (number | null | undefined)[]): number | null => {
    const usable = values.filter((v): v is number => typeof v === "number" && Number.isFinite(v));
    return usable.length ? usable.reduce((a, b) => a + b, 0) / usable.length : null;
};

/**
 * Averages over the tickers that have each metric. Missing values are skipped
 * rather than counted as 0, so one lender or failed fetch can't drag the peer
 * EBIT margin down or turn the average ROIC into NaN. A P/E of 0 means Yahoo
 * has none (e.g. loss-making) and is skipped too. null when nothing to average.
 */
export function averageCompMetrics(rows: (CompRow | null | undefined)[]): CompAverages {
    const present = rows.filter((r): r is CompRow => !!r && r.ticker.trim() !== "");
    return {
        avgEbitMargin: mean(present.map((r) => r.ebitMargin)),
        avgPeRatio: mean(present.map((r) => (r.peRatio === 0 ? null : r.peRatio))),
        avgRoic: mean(present.map((r) => r.roic)),
    };
}
