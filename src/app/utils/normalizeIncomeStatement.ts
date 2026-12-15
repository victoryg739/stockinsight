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
 * Banks and card lenders (AXP, JPM...) come from Yahoo in a financial-company
 * format: revenue is already net of interest expense and there is no
 * Operating Income, EBIT or "As Reported" line at all, because for a lender
 * interest is an operating cost. Pretax income is the nearest GAAP profit line
 * (AXP FY2025: 72,229M revenue net of interest - 5,256M provisions
 * - 53,178M expenses = 13,795M, per the 10-K).
 * Insurers differ: they have no Operating Income but do have EBIT.
 */
export function lacksOperatingIncome(values: Values | null | undefined): boolean {
    if (!values || typeof values !== "object") return false;
    return (
        values["Total Operating Income As Reported"] == null &&
        values["Operating Income"] == null &&
        values["EBIT"] == null &&
        values["Pretax Income"] != null
    );
}

/**
 * True when no year with revenue has an operating-income line, so the whole
 * statement is in the financial-company format (see lacksOperatingIncome).
 * Decided per statement, not per year, so a table never mixes operating and
 * pre-tax margins.
 */
export function isLenderFormatStatement(rows: unknown): boolean {
    if (!Array.isArray(rows)) return false;
    const withRevenue = (rows as Row[]).filter((r) => r?.values?.["Total Revenue"] != null);
    return withRevenue.length > 0 && withRevenue.every((r) => lacksOperatingIncome(r.values));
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
