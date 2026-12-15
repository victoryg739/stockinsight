import { convRound2Dp, convToMillion } from "../../utils/helper";

/** Like the app's helpers, but undefined results read "N/A" instead of a misleading 0. */
export function fmt(value: number | null | undefined, unit: string): string {
    if (value === null || value === undefined) return "";
    if (typeof value !== "number" || !Number.isFinite(value)) return "N/A";
    if (unit === "$") return convToMillion(value);
    if (unit === "%") return `${convRound2Dp(value)}%`;
    if (unit === "x") return value.toFixed(4);
    return convRound2Dp(value);
}

export const fmtMoney = (v: number) => (Number.isFinite(v) ? `$${convToMillion(v)}M` : "N/A");
export const fmtPct = (v: number) => (Number.isFinite(v) ? `${convRound2Dp(v)}%` : "N/A");
export const fmtNum = (v: number) => (Number.isFinite(v) ? convRound2Dp(v) : "N/A");
