"use client";
import React, { useMemo, useState } from "react";
import { RiArrowDropDownLine, RiArrowDropUpLine } from "react-icons/ri";
import InputBox from "../InputBox";
import ImpliedValue from "../ImpliedValue";
import CustomTooltip from "../CustomTooltip";
import FcfeValuationTable from "./FcfeValuationTable";
import FcfeEquityValue from "./FcfeEquityValue";
import { fmtNum, fmtPct } from "./FcfeFormat";
import { DEFAULT_FCFE_OPTIONS, FCFE_INPUT_ROWS, FCFE_MODEL_VERSION, FcfeOptions } from "../../constants/fcfeStates";
import { resolveBeta, resolveTerminal, resolveInitialCostOfEquity, toValueMap } from "../../utils/fcfeModel";

/**
 * A saved FCFE valuation on its detail page, read-only and laid out like the FCFE page
 * itself (Inputs, Assumptions, Cost of Equity, Valuation). The numbers are re-derived
 * from the saved inputs with the same model functions the page uses.
 */
interface Props {
  valuation: any;
  currentPrice: number | undefined;
}

const header = (title: string) => (
  <div className="uppercase font-bold text-2xl text-center my-10 tracking-wider dark:text-white">{title}</div>
);

const card = (children: React.ReactNode, testId?: string) => (
  <div
    className="mt-10 mx-5 px-5 py-10 bg-white dark:bg-gray-800 rounded-2xl drop-shadow-md border dark:border-gray-700"
    data-testid={testId}
  >
    {children}
  </div>
);

const tableTitle = (title: string, extraClass = "mb-10") => (
  <div className={`flex flex-col items-center ${extraClass}`}>
    <h2 className="font-medium text-xl mb-4 text-gray-700 dark:text-gray-200">{title}</h2>
    <div className="w-full h-0.5 bg-gray-200 dark:bg-gray-600"></div>
  </div>
);

const stat = (label: string, value: string, testId?: string, hint?: string) => (
  <div className="bg-gray-100 dark:bg-gray-700 p-3 rounded-md" data-testid={testId}>
    <div className="text-xs text-gray-600 dark:text-gray-400 flex items-center">
      {label}
      {hint && <CustomTooltip content={hint} placement="right" />}
    </div>
    <div className="text-md font-semibold dark:text-white">{value}</div>
  </div>
);

const FcfeSavedValuation: React.FC<Props> = ({ valuation, currentPrice }) => {
  const [showMoreInputs, setShowMoreInputs] = useState(false);

  const flags = valuation.override_flags ?? {};
  const options: FcfeOptions = { ...DEFAULT_FCFE_OPTIONS, ...(flags.fcfeOptions ?? {}) };
  // Saved by an earlier FCFE page: its inputs mean something else, so only show what was stored
  const currentVersion = flags.fcfeModelVersion === FCFE_MODEL_VERSION;

  const savedInputs: any[] = Array.isArray(valuation.inputs) ? valuation.inputs : [];
  const savedFetched: any[] = Array.isArray(valuation.fetched_inputs) ? valuation.fetched_inputs : [];
  const field = (id: string) => savedInputs.find((f) => f.id === id);

  const inputMap = useMemo(() => toValueMap(savedInputs), [savedInputs]);
  const fetchedMap = useMemo(() => toValueMap(savedFetched), [savedFetched]);
  const beta = useMemo(() => resolveBeta(inputMap, fetchedMap, options), [inputMap, fetchedMap, options]);
  const terminal = useMemo(() => resolveTerminal(inputMap, fetchedMap, options), [inputMap, fetchedMap, options]);
  const terminalDefaults = useMemo(
    () =>
      resolveTerminal(inputMap, fetchedMap, {
        ...options,
        overrideTerminalCostOfEquity: false,
        overrideTerminalRoe: false,
        overrideRevGrowthPerpetuity: false,
      }),
    [inputMap, fetchedMap, options],
  );
  const costOfEquity = resolveInitialCostOfEquity(inputMap, fetchedMap, options);

  const rowIds = FCFE_INPUT_ROWS.map((row) => row.filter((id) => field(id))).filter((row) => row.length > 0);
  const shownIds = new Set(rowIds.flat());
  const leftover = savedInputs.filter((f) => !shownIds.has(f.id));

  const renderInput = (f: any, readOnlyValue?: number | string) => (
    <InputBox
      key={f.id}
      id={f.id}
      label={options.bankMode && f.id.startsWith("salesToCap") ? String(f.label).replace("Sales to Capital", "Revenue to Equity") : f.label}
      value={readOnlyValue ?? f.value}
      question={f.question}
      unit={f.unit}
      readOnly
    />
  );

  const overrides = [
    {
      id: "terminalCostOfEquity",
      label: "Override Terminal Cost of Equity",
      note: "Default: risk-free rate + mature market ERP",
      enabled: options.overrideTerminalCostOfEquity,
      custom: inputMap.terminalCostOfEquity,
      auto: terminalDefaults.terminalCostOfEquity,
    },
    {
      id: "terminalRoe",
      label: "Override ROE at Terminal Year",
      note: "Default: the terminal cost of equity",
      enabled: options.overrideTerminalRoe,
      custom: inputMap.terminalRoe,
      auto: terminal.terminalCostOfEquity,
    },
    {
      id: "revGrowthPerpetuity",
      label: "Override Perpetuity Growth Rate",
      note: "Default: the risk-free rate",
      enabled: options.overrideRevGrowthPerpetuity,
      custom: inputMap.revGrowthPerpetuity,
      auto: terminal.terminalRfr,
    },
    {
      id: "terminalRfr",
      label: "Override Terminal Risk-Free Rate",
      note: "Default: today's risk-free rate",
      enabled: options.overrideTerminalRfr,
      custom: inputMap.terminalRfr,
      auto: fetchedMap.riskFreeRate || 0,
    },
  ];

  const betaSourceLabel = options.useOwnBeta ? "My own beta" : options.bankMode ? "Industry levered beta" : "Bottom-up (industry beta relevered)";

  return (
    <div data-testid="fcfe-saved-valuation">
      {header("Inputs")}
      {card(
        <>
          <div className="flex flex-wrap justify-center gap-4 mb-10" data-testid="fcfe-saved-company">
            {flags.savedCountryOptions && <div className="min-w-[14rem]">{stat("Country", String(flags.savedCountryOptions), "fcfe-saved-country")}</div>}
            {flags.savedIndustryOptions && <div className="min-w-[14rem]">{stat("Industry", String(flags.savedIndustryOptions), "fcfe-saved-industry")}</div>}
            {options.bankMode && (
              <div className="min-w-[14rem]">
                {stat("Bank mode (lender)", "On", "fcfe-saved-bank-mode", "Cash and interest earned are operating, reinvestment is the book equity needed to grow, nothing is funded by debt, and beta is the industry's levered beta.")}
              </div>
            )}
          </div>
          <div className="flex flex-col gap-y-10" data-testid="fcfe-saved-inputs">
            {rowIds.map((row) => (
              <div key={row.join("-")} className="grid lg:grid-cols-3 grid-cols-2 place-items-center gap-y-10">
                {row.map((id) => (id === "debtRatio" && options.bankMode ? renderInput(field(id), 0) : renderInput(field(id))))}
              </div>
            ))}
            {leftover.length > 0 && !currentVersion && (
              <div className="grid lg:grid-cols-3 grid-cols-2 place-items-center gap-y-10">{leftover.map((f) => renderInput(f))}</div>
            )}
          </div>
          <div className="text-center mt-10">
            <button
              onClick={() => setShowMoreInputs((s) => !s)}
              className="bg-gray-900 dark:bg-gray-700 hover:bg-gray-700 dark:hover:bg-gray-600 text-white py-2 px-3 rounded"
            >
              <div className="flex items-center">
                {showMoreInputs ? "Show Less" : "Show More"}
                {showMoreInputs ? <RiArrowDropUpLine className="ml-1" /> : <RiArrowDropDownLine className="ml-1" />}
              </div>
            </button>
          </div>
          {showMoreInputs && (
            <div className="grid lg:grid-cols-3 grid-cols-2 place-items-center gap-y-10 mt-10" data-testid="fcfe-saved-fetched-inputs">
              {savedFetched.map((f: any) => renderInput(f))}
            </div>
          )}
        </>,
        "fcfe-saved-inputs-section",
      )}

      {currentVersion && (
        <>
          {header("Assumptions")}
          {card(
            <div className="max-w-2xl mx-auto" data-testid="fcfe-saved-assumptions">
              {overrides.map((o) => (
                <div
                  key={o.id}
                  data-testid={`fcfe-saved-override-${o.id}`}
                  className="flex items-center justify-between gap-4 py-4 border-b border-gray-100 dark:border-gray-700 last:border-b-0"
                >
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium text-gray-700 dark:text-gray-200 truncate">{o.label}</div>
                    <div className="text-xs text-gray-500 dark:text-gray-400">{o.note}</div>
                  </div>
                  <div className="flex items-center gap-4 flex-shrink-0">
                    <span
                      className={`text-xs font-semibold ${o.enabled ? "text-blue-600 dark:text-blue-400" : "text-gray-400 dark:text-gray-500"}`}
                    >
                      {o.enabled ? "Override: Yes" : "Override: No"}
                    </span>
                    <div
                      data-testid={`fcfe-saved-override-${o.id}-value`}
                      className={`w-32 px-3 py-2 border rounded-md text-sm text-right ${
                        o.enabled
                          ? "bg-white dark:bg-gray-700 border-gray-300 dark:border-gray-500 text-gray-900 dark:text-gray-100"
                          : "bg-gray-50 dark:bg-gray-700 border-gray-200 dark:border-gray-600 text-gray-400 dark:text-gray-400"
                      }`}
                    >
                      {fmtPct(o.enabled ? o.custom : o.auto)}
                    </div>
                  </div>
                </div>
              ))}
            </div>,
            "fcfe-saved-assumptions-section",
          )}

          {header("Cost of Equity")}
          {card(
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4" data-testid="fcfe-saved-cost-of-equity">
              {stat("Risk-Free Rate", fmtPct(fetchedMap.riskFreeRate || 0))}
              {stat("Equity Risk Premium", fmtPct(fetchedMap.equityRiskPremium || 0))}
              {options.bankMode
                ? stat("Industry Levered Beta", fmtNum(beta.bottomUpBeta))
                : stat("Unlevered Beta", fmtNum(beta.unleveredBeta))}
              {options.bankMode
                ? stat("Debt / Equity", "n/a (lender)")
                : stat("Debt / Equity (market)", fmtPct(beta.debtToEquity * 100))}
              {!options.bankMode && stat("Bottom-up Levered Beta", fmtNum(beta.bottomUpBeta))}
              {stat("Beta Used", fmtNum(beta.beta), "fcfe-saved-beta", betaSourceLabel)}
              {stat("Cost of Equity (Yrs 1-5)", fmtPct(costOfEquity), "fcfe-saved-ke")}
              {stat("Terminal Cost of Equity", fmtPct(terminal.terminalCostOfEquity), "fcfe-saved-ke-terminal")}
            </div>,
            "fcfe-saved-cost-of-equity-section",
          )}
        </>
      )}

      {header("Valuation")}
      {card(
        <>
          {tableTitle("Present Value of Free Cash Flow to Equity")}
          <FcfeValuationTable rows={valuation.valuation_model ?? []} />
          {Array.isArray(valuation.roic_data?.fcfeRoeRows) && (
            <>
              <div className="mt-14">{tableTitle("Return on Equity")}</div>
              <FcfeValuationTable rows={valuation.roic_data.fcfeRoeRows} testId="fcfe-roe-table" />
            </>
          )}
          <div className="mt-14">{tableTitle("Equity Value", "mb-4")}</div>
          <FcfeEquityValue rows={valuation.valuation_output ?? []} valuePerShare={Number(valuation.implied_share_price)} />
          <ImpliedValue title={`${valuation.symbol} FCFE`} value={Number(valuation.implied_share_price)} currentPrice={currentPrice} />
        </>,
        "fcfe-saved-valuation-section",
      )}
    </div>
  );
};

export default FcfeSavedValuation;
