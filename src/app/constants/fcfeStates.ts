// State for the FCFE page. Inputs mirror the FCFF page's (states.ts) so the two
// pages read the same way: same { id, label, question, value, unit } shape, same ids
// where the meaning is the same, same defaults. Rates in %, money in full dollars.

export interface FcfeField {
    id: string;
    label: string;
    question: string;
    value: number | string;
    unit: string;
}

const SALES_TO_CAP_QUESTION = `## Sales to Capital Ratio

How many dollars of revenue each **$1 of capital** brings in. Growth needs reinvestment: \`reinvestment = increase in revenue ÷ sales to capital\`.

**Auto-filled:** \`Revenue ÷ (Total Equity + Total Debt − Cash)\`, as on the FCFF page.

**Bank mode:** revenue ÷ book equity, the equity a lender must add to grow.`;

/** Your assumptions (the FCFF page's, with net margin in place of operating margin). */
export const FCFE_INPUT_FIELDS: FcfeField[] = [
    {
        id: "revGrowthYr1",
        label: "Rev Growth Yr 1",
        question: `## Revenue Growth — Year 1

As on the FCFF page: separate from Years 2–5 because Year 1 can often be pinned down from **management guidance** or contracts already signed.`,
        value: 15,
        unit: "%",
    },
    {
        id: "revGrowthYr2to5",
        label: "Rev Growth (Yrs 2-5)",
        question: `## Revenue Growth — Years 2–5

- Review the company's **recent revenue growth**
- Compare revenues with the **overall market** and key competitors

From Year 6 growth falls in a straight line to the perpetuity growth rate in Year 10, exactly as on the FCFF page.

**Note:** this can be **negative** for a declining firm.`,
        value: 12,
        unit: "%",
    },
    {
        id: "revGrowthPerpetuity",
        label: "Rev Growth Perpetuity",
        question: "Used when **Override Perpetuity Growth Rate** is on. By default perpetuity growth = the risk-free rate.",
        value: 0,
        unit: "%",
    },
    {
        id: "netMarginYr1",
        label: "Net Margin Yr 1",
        question: `## Net Margin — Year 1

Net income as a share of revenue. FCFE starts from **net income**, after interest and taxes, where the FCFF page starts from operating income.

The base year in the table shows the current trailing-twelve-month net margin (without interest earned on cash, since cash is added to the value separately).`,
        value: 10,
        unit: "%",
    },
    {
        id: "netMarginYr10",
        label: "Net Margin In Yr 10",
        question: `## Target Net Margin (Year 10)

The net margin you expect the company to reach over time.

- **Mature companies:** close to the current net margin
- **Growth / loss-making companies:** the **industry average** or an estimate from the business's economics`,
        value: 10,
        unit: "%",
    },
    {
        id: "yrsConvergence",
        label: "Years of Convergence",
        question: `## Years of Convergence

How many years the net margin takes to move from **Year 1** to the **Year 10** target (1–10).`,
        value: 5,
        unit: "Yrs",
    },
    { id: "salesToCapYr1", label: "Sales to Capital Yr 1", question: SALES_TO_CAP_QUESTION, value: 0, unit: "" },
    { id: "salesToCapYr2to5", label: "Sales to Capital Yr 2 to 5", question: SALES_TO_CAP_QUESTION, value: 0, unit: "" },
    { id: "salesToCapYr6to10", label: "Sales to Capital Yr 6 to 10", question: SALES_TO_CAP_QUESTION, value: 0, unit: "" },
    {
        id: "debtRatio",
        label: "Reinvestment Funded by Debt",
        question: `## Reinvestment Funded by Debt

The share of each year's reinvestment paid for with **new borrowing**; shareholders fund the rest:

\`FCFE = Net Income − (1 − this ratio) × Reinvestment\`

**Auto-filled:** debt ÷ (debt + market value of equity), so the company keeps today's mix of debt and equity (the same mix the levered beta assumes).

Not used in bank mode.`,
        value: 0,
        unit: "%",
    },
    {
        id: "terminalCostOfEquity",
        label: "Terminal Cost of Equity",
        question: "Used when **Override Terminal Cost of Equity** is on.",
        value: 0,
        unit: "%",
    },
    {
        id: "terminalRoe",
        label: "ROE at Terminal Year",
        question: "Used when **Override ROE at Terminal Year** is on.",
        value: 0,
        unit: "%",
    },
    {
        id: "terminalRfr",
        label: "Terminal Risk-Free Rate",
        question: "Used when **Override Terminal Risk-Free Rate** is on.",
        value: 0,
        unit: "%",
    },
    {
        id: "ownBeta",
        label: "Your Beta",
        question: "Used only when **Use my own beta** is on, in place of the bottom-up industry beta.",
        value: 1,
        unit: "",
    },
];

/** The inputs shown in the main Inputs grid, in the FCFF page's rows. */
export const FCFE_INPUT_ROWS: string[][] = [
    ["revGrowthYr1", "revGrowthYr2to5"],
    ["netMarginYr1", "netMarginYr10", "yrsConvergence"],
    ["salesToCapYr1", "salesToCapYr2to5", "salesToCapYr6to10"],
    ["debtRatio"],
];

/** Inputs filled from the company's numbers until you type over them. */
export const FCFE_AUTO_FILLED_IDS = ["salesToCapYr1", "salesToCapYr2to5", "salesToCapYr6to10", "debtRatio"] as const;
export type FcfeAutoFilledId = (typeof FCFE_AUTO_FILLED_IDS)[number];
export type FcfeManualEdits = Record<FcfeAutoFilledId, boolean>;
export const NO_MANUAL_EDITS: FcfeManualEdits = { salesToCapYr1: false, salesToCapYr2to5: false, salesToCapYr6to10: false, debtRatio: false };
export const ALL_MANUAL_EDITS: FcfeManualEdits = { salesToCapYr1: true, salesToCapYr2to5: true, salesToCapYr6to10: true, debtRatio: true };

/** Values fetched from Yahoo / Damodaran's data (editable under Show More). */
export const FCFE_FETCHED_INPUT_FIELDS: FcfeField[] = [
    { id: "baseRevenue", label: "Base Revenue", question: "**TTM Revenue**: total revenue over the trailing twelve months.", value: 0, unit: "$" },
    { id: "netIncome", label: "Net Income (TTM, to common)", question: "Trailing-twelve-month net income attributable to common shareholders.", value: 0, unit: "$" },
    {
        id: "afterTaxInterestIncome",
        label: "After-tax Interest Income on Cash",
        question:
            "Interest earned on cash, after tax. Taken out of the base-year net income because cash is added to the value separately (kept in bank mode). Estimated as cash a year ago × risk-free rate when the company doesn't report it.",
        value: 0,
        unit: "$",
    },
    { id: "totalEquity", label: "Total Equity", question: "Book value of equity (latest quarter), as on the FCFF page.", value: 0, unit: "$" },
    { id: "totalDebt", label: "Total Debt", question: "Book value of debt (latest quarter).", value: 0, unit: "$" },
    { id: "cash", label: "Cash and Short Term Investments", question: "Cash and short-term investments (latest quarter), added to the value of equity (not in bank mode).", value: 0, unit: "$" },
    { id: "impliedSharesOutstanding", label: "Shares Outstanding", question: "Shares outstanding.", value: 0, unit: "Shares" },
    { id: "currentSharePrice", label: "Current Share Price", question: "Latest share price.", value: 0, unit: "$" },
    { id: "riskFreeRate", label: "Risk Free Rate", question: "10-year treasury yield.", value: 0, unit: "%" },
    { id: "equityRiskPremium", label: "Country Equity Risk Premium", question: "Damodaran's equity risk premium for the selected country.", value: 0, unit: "%" },
    { id: "matureMarketErp", label: "Mature Market ERP", question: "Damodaran's equity risk premium for a mature market, used for the terminal cost of equity.", value: 0, unit: "%" },
    { id: "marginalTaxRate", label: "Marginal Tax Rate", question: "Corporate tax rate for the selected country, used to relever beta.", value: 0, unit: "%" },
    { id: "unleveredBeta", label: "Industry Unlevered Beta", question: "Damodaran's average unlevered beta for the selected industry.", value: 0, unit: "" },
    {
        id: "industryLeveredBeta",
        label: "Industry Levered Beta",
        question: "Damodaran's average levered (equity) beta for the selected industry; used as is in bank mode, where debt is part of operations.",
        value: 0,
        unit: "",
    },
];

export interface FcfeOptions {
    bankMode: boolean;
    overrideTerminalCostOfEquity: boolean;
    overrideTerminalRoe: boolean;
    overrideRevGrowthPerpetuity: boolean;
    overrideTerminalRfr: boolean;
    useOwnBeta: boolean;
}

export const DEFAULT_FCFE_OPTIONS: FcfeOptions = {
    bankMode: false,
    overrideTerminalCostOfEquity: false,
    overrideTerminalRoe: false,
    overrideRevGrowthPerpetuity: false,
    overrideTerminalRfr: false,
    useOwnBeta: false,
};

/** Facts about where the fetched numbers came from, shown next to them. */
export interface FcfeDataNotes {
    ttmEndDate: string | null;
    latestBalanceDate: string | null;
    interestIncomeEstimated: boolean;
    lenderDetected: boolean;
}

export const EMPTY_FCFE_DATA_NOTES: FcfeDataNotes = {
    ttmEndDate: null,
    latestBalanceDate: null,
    interestIncomeEstimated: false,
    lenderDetected: false,
};

/** Bumped when the inputs change meaning, so stored and saved states from another version aren't reused. */
export const FCFE_MODEL_VERSION = 2;

/** Inputs the Monte Carlo and sensitivity popouts may vary. */
export const FCFE_VARIABLE_INPUT_IDS = [
    "revGrowthYr1",
    "revGrowthYr2to5",
    "netMarginYr1",
    "netMarginYr10",
    "yrsConvergence",
    "salesToCapYr1",
    "salesToCapYr2to5",
    "salesToCapYr6to10",
    "debtRatio",
    "revGrowthPerpetuity",
    "terminalCostOfEquity",
    "terminalRoe",
    "terminalRfr",
    "ownBeta",
];
export const FCFE_VARIABLE_FETCHED_IDS = ["riskFreeRate", "equityRiskPremium", "matureMarketErp", "unleveredBeta", "industryLeveredBeta"];

/** The variables that actually move the value under the current switches. */
export function relevantFcfeVariableIds(o: FcfeOptions): { inputIds: string[]; fetchedIds: string[] } {
    const inputIds = [
        "revGrowthYr1",
        "revGrowthYr2to5",
        "netMarginYr1",
        "netMarginYr10",
        "yrsConvergence",
        "salesToCapYr1",
        "salesToCapYr2to5",
        "salesToCapYr6to10",
        !o.bankMode && "debtRatio",
        o.overrideRevGrowthPerpetuity && "revGrowthPerpetuity",
        o.overrideTerminalCostOfEquity && "terminalCostOfEquity",
        o.overrideTerminalRoe && "terminalRoe",
        o.overrideTerminalRfr && "terminalRfr",
        o.useOwnBeta && "ownBeta",
    ].filter((x): x is string => Boolean(x));
    const fetchedIds = [
        "riskFreeRate",
        "equityRiskPremium",
        !o.overrideTerminalCostOfEquity && "matureMarketErp",
        !o.useOwnBeta && (o.bankMode ? "industryLeveredBeta" : "unleveredBeta"),
    ].filter((x): x is string => Boolean(x));
    return { inputIds, fetchedIds };
}
