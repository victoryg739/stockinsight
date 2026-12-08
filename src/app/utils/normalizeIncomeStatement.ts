// Yahoo Finance stopped publishing the "TotalRevenue" line (seen Dec 2026):
// revenue now arrives only as "Operating Revenue", and for some tickers
// "Interest Expense" is gone from the TTM statement too. The rest of the app
// reads the old field names, so fill them back in at the API boundary.

type Values = Record<string, number | null | undefined>;
type Row = { date: string; values: Values };

export function normalizeIncomeValues(values: Values): Values {
    if (!values || typeof values !== "object") return values;
    const out = { ...values };
    if (out["Total Revenue"] == null && out["Operating Revenue"] != null) {
        out["Total Revenue"] = out["Operating Revenue"];
    }
    if (out["Interest Expense"] == null && out["Interest Expense Non Operating"] != null) {
        out["Interest Expense"] = out["Interest Expense Non Operating"];
    }
    // "EBITDA" was dropped too; rebuild it the way Yahoo defined it (EBIT + D&A)
    if (out["EBITDA"] == null && out["EBIT"] != null && out["Reconciled Depreciation"] != null) {
        out["EBITDA"] = (out["EBIT"] as number) + (out["Reconciled Depreciation"] as number);
    }
    return out;
}

/**
 * Yahoo also dropped "Total Liabilities Net Minority Interest" for some tickers
 * (e.g. NVDA, every year). Current + non-current liabilities equals it exactly
 * wherever both are reported, and matches the 10-K "Total liabilities".
 */
export function normalizeBalanceValues(values: Values): Values {
    if (!values || typeof values !== "object") return values;
    const out = { ...values };
    const cl = out["Current Liabilities"];
    const ncl = out["Total Non Current Liabilities Net Minority Interest"];
    if (out["Total Liabilities Net Minority Interest"] == null && cl != null && ncl != null) {
        out["Total Liabilities Net Minority Interest"] = cl + ncl;
    }
    return out;
}

/** Annual / quarterly balance sheet shape: [{ date, values }] */
export function normalizeBalanceRows(rows: unknown): unknown {
    if (!Array.isArray(rows)) return rows;
    return rows.map((r: Row) => (r && r.values ? { ...r, values: normalizeBalanceValues(r.values) } : r));
}

/** Annual / quarterly shape: [{ date, values }] */
export function normalizeIncomeRows(rows: unknown): unknown {
    if (!Array.isArray(rows)) return rows;
    return rows.map((r: Row) => (r && r.values ? { ...r, values: normalizeIncomeValues(r.values) } : r));
}

/** TTM shape: { [timestampMs]: values } */
export function normalizeIncomeTtm(data: unknown): unknown {
    if (!data || typeof data !== "object" || Array.isArray(data)) return data;
    return Object.fromEntries(
        Object.entries(data as Record<string, Values>).map(([k, v]) => [k, normalizeIncomeValues(v)])
    );
}

/**
 * Sum "Interest Expense" over the four most recent quarters, or null when any
 * of them is missing (a partial sum would understate TTM).
 */
export function ttmInterestFromQuarters(rows: unknown): number | null {
    if (!Array.isArray(rows)) return null;
    const last4 = [...(normalizeIncomeRows(rows) as Row[])]
        .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
        .slice(0, 4)
        .map((r) => r.values?.["Interest Expense"]);
    if (last4.length < 4 || last4.some((v) => typeof v !== "number")) return null;
    return (last4 as number[]).reduce((a, b) => a + b, 0);
}
