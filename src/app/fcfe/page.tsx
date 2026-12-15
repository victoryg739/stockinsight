"use client";
import { useState, useEffect, useRef, useMemo, useCallback, Suspense } from "react";
import Image from "next/image";
import { useSession } from "next-auth/react";
import { useRouter, useSearchParams } from "next/navigation";
import { useMutation, useQuery } from "@tanstack/react-query";
import { RiArrowDropDownLine, RiArrowDropUpLine, RiErrorWarningLine } from "react-icons/ri";
import { BsClipboard2Data } from "react-icons/bs";
import { MdCasino } from "react-icons/md";
import { SiMarketo } from "react-icons/si";
import Navbar from "../components/Navbar";
import SearchTicker from "../components/SearchTicker";
import InputBox from "../components/InputBox";
import Dropdown from "../components/DropDown";
import StockInfo from "../components/StockInfo";
import ImpliedValue from "../components/ImpliedValue";
import SaveValuationButton from "../components/SaveValuationButton";
import CustomTooltip from "../components/CustomTooltip";
import CopyLlmPromptButton from "../components/CopyLlmPromptButton";
import FundamentalDataPopoutPage from "../components/PopoutPage/FundamentalDataPopoutPage";
import MonteCarloPopoutPage from "../components/PopoutPage/MonteCarloPopoutPage";
import SensitivityAnalysisPopoutPage from "../components/PopoutPage/SensitivityAnalysisPopoutPage";
import FcfeSaveValuationPopoutPage from "../components/PopoutPage/FcfeSaveValuationPopoutPage";
import FcfeToggle from "../components/fcfe/FcfeToggle";
import FcfeValuationTable from "../components/fcfe/FcfeValuationTable";
import FcfeEquityValue from "../components/fcfe/FcfeEquityValue";
import FcfeAssumptionOverrides, { FcfeOverrideRow } from "../components/fcfe/FcfeAssumptionOverrides";
import { fmtMoney, fmtNum, fmtPct } from "../components/fcfe/FcfeFormat";
import * as States from "../constants/states";
import {
  FCFE_INPUT_FIELDS,
  FCFE_FETCHED_INPUT_FIELDS,
  FCFE_INPUT_ROWS,
  FCFE_AUTO_FILLED_IDS,
  FCFE_MODEL_VERSION,
  DEFAULT_FCFE_OPTIONS,
  EMPTY_FCFE_DATA_NOTES,
  NO_MANUAL_EDITS,
  ALL_MANUAL_EDITS,
  relevantFcfeVariableIds,
  FcfeField,
  FcfeOptions,
  FcfeDataNotes,
  FcfeManualEdits,
  FcfeAutoFilledId,
} from "../constants/fcfeStates";
import { countries, industries } from "../constants/dropdown";
import * as queryFn from "../utils/queryAPIFunctions";
import { fetchFcfeFundamentals, fetchIndustryEquity } from "../utils/fcfeQueryFunctions";
import {
  baseNetIncome,
  resolveBeta,
  resolveTerminal,
  toRoeRows,
  toValueMap,
  toValuationModelRows,
  toValuationOutputRows,
  valueFcfe,
  ValueMap,
} from "../utils/fcfeModel";
import { calcAutoSalesToCap, calcMarketDebtRatio, FcfeWarning } from "../utils/fcfeCalculations";
import { buildFcfeValuationPrompt } from "../utils/fcfeLlmPrompt";
import { encodeParams } from "../utils/helper";
import { saveFcfeState, loadFcfeState } from "../hooks/useFcfeStateStorage";

type FieldType = "inputs" | "fetchedInputs" | "stockInfo";

export default function Page() {
  return (
    <Suspense fallback={<LoadingScreen />}>
      <FCFEPageContent />
    </Suspense>
  );
}

const LoadingScreen = () => (
  <div>
    <Navbar />
    <div className="flex flex-col justify-center items-center h-screen">
      <Image src="/loading.svg" alt="Loading icon" height={400} width={400} className="object-contain mb-4" />
      <p className="font-semibold text-lg text-center mt-5">Loading...</p>
    </div>
  </div>
);

const WARNING_TEXT: Record<FcfeWarning, string> = {
  salesToCapNotPositive:
    "A sales to capital ratio is zero or negative, so reinvestment for those years is set to zero, which overstates the value. Enter all three ratios (Market Insight → Sales to Capital shows the industry range).",
  debtRatioOutOfRange: "Reinvestment funded by debt should be between 0% and 100%.",
  terminalKeNotAboveGrowth:
    "The terminal cost of equity must be higher than perpetuity growth, otherwise the terminal value is undefined. Lower perpetuity growth or raise the terminal cost of equity.",
  terminalGrowthAboveRiskFree: "Perpetuity growth is above the risk-free rate. Damodaran caps growth forever at the risk-free rate.",
  terminalRoeNotPositive: "ROE at the terminal year must be positive to work out how much the company reinvests to keep growing.",
  noShares: "Shares outstanding is zero, so there is no value per share. Enter it under Show More.",
};

const TOOLTIPS = {
  terminalCostOfEquity: `## Terminal Cost of Equity

**Default assumption (No):** Risk-Free Rate + Mature Market ERP

The cost of equity of a mature company with a beta of 1, the FCFF page's terminal WACC on the equity side. Years 6–10 move in a straight line from today's cost of equity to this one, as WACC does on the FCFF page.

**Override (Yes):** Enter a custom terminal cost of equity.`,
  terminalRoe: `## ROE at Terminal Year

**Default assumption (No):** Terminal ROE = Terminal Cost of Equity

Competition erodes excess returns, so in the long run a company earns its cost of equity (the FCFF page sets terminal ROIC = terminal WACC for the same reason). It sets how much the company must reinvest to keep growing: \`reinvestment rate = growth ÷ ROE\`.

**Override (Yes):** Enter a custom terminal ROE, for a company with a lasting moat.`,
  perpetuityGrowth: `## Revenue Growth Rate — Perpetuity

**Default assumption (No):** Terminal growth = Risk-Free Rate (or the terminal risk-free rate if overridden)

No firm can grow faster than the economy forever.

**Override (Yes):** Enter a custom perpetuity growth rate (at or below the risk-free rate).`,
  terminalRfr: `## Risk-Free Rate — Terminal Period

**Default assumption (No):** Today's 10-year treasury yield.

Feeds the terminal cost of equity (when that override is off) and the default perpetuity growth rate.

**Override (Yes):** Enter the long-run risk-free rate you expect.`,
};

function FCFEPageContent() {
  const searchParams = useSearchParams();
  const urlSymbol = searchParams.get("symbol") || "";
  const urlFresh = searchParams.get("fresh") === "1";
  const urlEditId = searchParams.get("editId") || "";
  const { data: session, status } = useSession();
  const router = useRouter();

  const [symbol, setSymbol] = useState("");
  const [searchedSymbol, setSearchedSymbol] = useState("");
  const [symbolBtn, setSymbolBtn] = useState(false);
  const [inputs, setInputs] = useState<FcfeField[]>(FCFE_INPUT_FIELDS);
  const [fetchedInputs, setFetchedInputs] = useState<FcfeField[]>(FCFE_FETCHED_INPUT_FIELDS);
  const [stockInfo, setStockInfo] = useState<any[]>(States.STOCK_INFO);
  const [options, setOptions] = useState<FcfeOptions>(DEFAULT_FCFE_OPTIONS);
  const [dataNotes, setDataNotes] = useState<FcfeDataNotes>(EMPTY_FCFE_DATA_NOTES);
  const [manualEdits, setManualEdits] = useState<FcfeManualEdits>(NO_MANUAL_EDITS);
  const [legacySave, setLegacySave] = useState(false);
  const [countryOptions, setCountryOptions] = useState("United States");
  const [industryOptions, setIndustryOptions] = useState("Software (Internet)");
  const [showMoreInputs, setShowMoreInputs] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [hasData, setHasData] = useState(false);

  const [fundamentalPopup, setFundamentalPopup] = useState(false);
  const [sensitivityPopup, setSensitivityPopup] = useState(false);
  const [monteCarloPopup, setMonteCarloPopup] = useState(false);
  const [savePopup, setSavePopup] = useState(false);
  const [saveDescription, setSaveDescription] = useState("");
  const [saveTags, setSaveTags] = useState<string[]>([]);
  const [saveGroupIds, setSaveGroupIds] = useState<Set<number>>(new Set());

  // Guards for the URL / restore / fetch effects
  const loadedSymbolRef = useRef("");
  const prevUrlSymbolRef = useRef<string | null>(null);
  const editAppliedRef = useRef(false);
  const loadSeqRef = useRef(0);

  const setOption = useCallback(<K extends keyof FcfeOptions>(key: K, value: FcfeOptions[K]) => {
    setOptions((prev) => ({ ...prev, [key]: value }));
  }, []);

  const handleInputChange = useCallback((id: string, newValue: any, type: FieldType): void => {
    // Missing stock-info text (e.g. no business summary) stays a string: StockInfo splits it
    let value = newValue === undefined || newValue === null ? (type === "stockInfo" ? "" : 0) : newValue;
    if (type !== "stockInfo") {
      const s = String(value).trim();
      if (s.endsWith(".") || s === "-" || s === "") value = s;
      else value = isNaN(Number(s)) ? 0 : Number(s);
    }
    // Typing over an auto-filled input keeps it from being refilled
    if (type === "inputs" && (FCFE_AUTO_FILLED_IDS as readonly string[]).includes(id)) {
      setManualEdits((prev) => ({ ...prev, [id as FcfeAutoFilledId]: true }));
    }
    const update = (prev: any[]) => prev.map((f) => (f.id === id ? { ...f, value } : f));
    if (type === "inputs") setInputs(update);
    else if (type === "fetchedInputs") setFetchedInputs(update);
    else setStockInfo(update);
  }, []);

  const setFetchedValues = useCallback((values: Record<string, number>) => {
    setFetchedInputs((prev) => prev.map((f) => (f.id in values && Number.isFinite(values[f.id]) ? { ...f, value: values[f.id] } : f)));
  }, []);

  /** Saved / stored input lists, keeping only today's fields and adding any new ones. */
  const mergeFields = (saved: any[] | undefined, defaults: FcfeField[]) => {
    const list = Array.isArray(saved) ? saved : [];
    return defaults.map((d) => {
      const s = list.find((x: any) => x?.id === d.id);
      return s ? { ...d, value: s.value } : d;
    });
  };

  // ── Data loading ──────────────────────────────────────────────────────────
  const loadErp = useCallback(
    async (country: string) => {
      try {
        await queryFn.fetchEquityRiskPremium(encodeParams(country), handleInputChange as any);
      } catch {
        // keep previous values; the inputs stay editable
      }
    },
    [handleInputChange],
  );

  const loadIndustryBetas = useCallback(
    async (industry: string) => {
      const d = await fetchIndustryEquity(industry);
      if (d) setFetchedValues({ unleveredBeta: d.unleveredBeta ?? 0, industryLeveredBeta: d.leveredBeta ?? 0 });
    },
    [setFetchedValues],
  );

  const loadSymbol = useCallback(
    async (sym: string) => {
      const seq = ++loadSeqRef.current;
      setIsLoading(true);
      setLoadError(false);
      setHasData(false);
      setLegacySave(false);
      setInputs(FCFE_INPUT_FIELDS);
      setFetchedInputs(FCFE_FETCHED_INPUT_FIELDS);
      setStockInfo(States.STOCK_INFO);
      setOptions(DEFAULT_FCFE_OPTIONS);
      setDataNotes(EMPTY_FCFE_DATA_NOTES);
      setManualEdits(NO_MANUAL_EDITS);
      try {
        const [{ fundamentals: f, riskFreeRate }] = await Promise.all([
          fetchFcfeFundamentals(sym),
          queryFn.fetchStockInfo(sym, handleInputChange as any).catch(() => null),
          loadErp(countryOptions),
          loadIndustryBetas(industryOptions),
        ]);
        if (seq !== loadSeqRef.current) return; // a newer search started meanwhile
        if (!f.ttmEndDate) throw new Error("No TTM income statement");
        setFetchedValues({
          baseRevenue: f.baseRevenue,
          netIncome: f.netIncome,
          afterTaxInterestIncome: f.afterTaxInterestIncome,
          totalEquity: f.totalEquity,
          totalDebt: f.totalDebt,
          cash: f.cash,
          riskFreeRate,
        });
        setOptions((o) => ({ ...o, bankMode: f.isLender }));
        setDataNotes({
          ttmEndDate: f.ttmEndDate,
          latestBalanceDate: f.latestBalanceDate,
          interestIncomeEstimated: f.interestIncomeEstimated,
          lenderDetected: f.isLender,
        });
        setHasData(true);
      } catch {
        if (seq === loadSeqRef.current) setLoadError(true);
      } finally {
        if (seq === loadSeqRef.current) setIsLoading(false);
      }
    },
    [countryOptions, industryOptions, handleInputChange, loadErp, loadIndustryBetas, setFetchedValues],
  );

  // Search button (only fires when the button is pressed)
  useEffect(() => {
    if (!symbol.trim()) return;
    const sym = symbol.trim().toUpperCase();
    setSearchedSymbol(sym);
    loadedSymbolRef.current = sym;
    loadSymbol(sym);
    router.push(`/fcfe?symbol=${sym}`, { scroll: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [symbolBtn]);

  // URL: restore from sessionStorage, or fetch
  useEffect(() => {
    if (urlEditId) return;
    if (prevUrlSymbolRef.current === urlSymbol) return;
    prevUrlSymbolRef.current = urlSymbol;
    if (!urlSymbol) return;
    const sym = urlSymbol.toUpperCase();
    // Our own router.push after a search: that symbol is already loading fresh,
    // so don't restore an older session state over it.
    if (loadedSymbolRef.current === sym) return;
    const saved = !urlFresh ? loadFcfeState(sym) : null;
    if (saved) {
      setSymbol(saved.symbol);
      setSearchedSymbol(saved.symbol);
      setInputs(mergeFields(saved.inputs, FCFE_INPUT_FIELDS));
      setFetchedInputs(mergeFields(saved.fetchedInputs, FCFE_FETCHED_INPUT_FIELDS));
      setStockInfo(saved.stockInfo);
      setCountryOptions(saved.countryOptions);
      setIndustryOptions(saved.industryOptions);
      setOptions({ ...DEFAULT_FCFE_OPTIONS, ...saved.options });
      setDataNotes({ ...EMPTY_FCFE_DATA_NOTES, ...saved.dataNotes });
      setManualEdits({ ...NO_MANUAL_EDITS, ...saved.manualEdits });
      setHasData(true);
      loadedSymbolRef.current = sym;
      return;
    }
    setSymbol(sym);
    setSearchedSymbol(sym);
    loadedSymbolRef.current = sym;
    loadSymbol(sym);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [urlSymbol, urlEditId]);

  // Edit a saved FCFE valuation
  const { data: editValuation, isError: editIsError } = useQuery({
    queryKey: ["editFcfeValuation", urlEditId],
    queryFn: () => queryFn.fetchValuationById(urlEditId),
    enabled: !!urlEditId,
    retry: 2,
  });
  useEffect(() => {
    if (!editValuation || editAppliedRef.current) return;
    editAppliedRef.current = true;
    const flags = (editValuation.override_flags ?? {}) as any;
    const sameModel = flags.fcfeModelVersion === FCFE_MODEL_VERSION;
    setSymbol(editValuation.symbol);
    setSearchedSymbol(editValuation.symbol);
    loadedSymbolRef.current = editValuation.symbol;
    // A valuation saved by an earlier version of this page has other inputs: keep its
    // company data, start the assumptions from the defaults, and say so.
    setInputs(sameModel ? mergeFields(editValuation.inputs, FCFE_INPUT_FIELDS) : FCFE_INPUT_FIELDS);
    setFetchedInputs(mergeFields(editValuation.fetched_inputs, FCFE_FETCHED_INPUT_FIELDS));
    setStockInfo(editValuation.stock_info);
    setOptions({ ...DEFAULT_FCFE_OPTIONS, ...(sameModel ? flags.fcfeOptions ?? {} : { bankMode: !!flags.fcfeOptions?.bankMode }) });
    setDataNotes({ ...EMPTY_FCFE_DATA_NOTES, ...(flags.fcfeDataNotes ?? {}) });
    // As on the FCFF page, saved inputs are kept as saved: nothing is refilled from the data
    setManualEdits(sameModel ? ALL_MANUAL_EDITS : NO_MANUAL_EDITS);
    setLegacySave(!sameModel);
    if (flags.savedCountryOptions) setCountryOptions(flags.savedCountryOptions);
    if (flags.savedIndustryOptions) setIndustryOptions(flags.savedIndustryOptions);
    setSaveDescription(editValuation.description || "");
    setSaveTags(editValuation.tags || []);
    setHasData(true);
  }, [editValuation]);

  // Country / industry changes after a company is loaded
  const firstCountryRun = useRef(true);
  useEffect(() => {
    if (firstCountryRun.current) {
      firstCountryRun.current = false;
      return;
    }
    if (hasData) loadErp(countryOptions);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [countryOptions]);
  const firstIndustryRun = useRef(true);
  useEffect(() => {
    if (firstIndustryRun.current) {
      firstIndustryRun.current = false;
      return;
    }
    if (hasData) loadIndustryBetas(industryOptions);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [industryOptions]);

  // ── Valuation ─────────────────────────────────────────────────────────────
  const inputMap: ValueMap = useMemo(() => toValueMap(inputs), [inputs]);
  const fetchedMap: ValueMap = useMemo(() => toValueMap(fetchedInputs), [fetchedInputs]);
  const marketEquity = (fetchedMap.impliedSharesOutstanding || 0) * (fetchedMap.currentSharePrice || 0);

  // Auto-fill sales to capital and the debt-funded share from the company's numbers,
  // as the FCFF page auto-fills sales to capital, until you type over them.
  const autoSalesToCap = calcAutoSalesToCap(
    fetchedMap.baseRevenue || 0,
    fetchedMap.totalEquity || 0,
    fetchedMap.totalDebt || 0,
    fetchedMap.cash || 0,
    options.bankMode,
  );
  const autoDebtRatio = calcMarketDebtRatio(fetchedMap.totalDebt || 0, marketEquity);
  useEffect(() => {
    if (!hasData) return;
    const auto: Record<FcfeAutoFilledId, number> = {
      salesToCapYr1: autoSalesToCap ?? 0,
      salesToCapYr2to5: autoSalesToCap ?? 0,
      salesToCapYr6to10: autoSalesToCap ?? 0,
      debtRatio: autoDebtRatio ?? 0,
    };
    setInputs((prev) => {
      const next = prev.map((f) => {
        const id = f.id as FcfeAutoFilledId;
        return id in auto && !manualEdits[id] && f.value !== auto[id] ? { ...f, value: auto[id] } : f;
      });
      return next.some((f, i) => f !== prev[i]) ? next : prev;
    });
  }, [hasData, autoSalesToCap, autoDebtRatio, manualEdits]);

  // Persist to sessionStorage (debounced)
  useEffect(() => {
    if (!searchedSymbol || !hasData || urlEditId) return;
    const t = setTimeout(() => {
      saveFcfeState(searchedSymbol, {
        symbol: searchedSymbol,
        inputs,
        fetchedInputs,
        stockInfo,
        countryOptions,
        industryOptions,
        options,
        dataNotes,
        manualEdits,
      });
    }, 500);
    return () => clearTimeout(t);
  }, [searchedSymbol, hasData, urlEditId, inputs, fetchedInputs, stockInfo, countryOptions, industryOptions, options, dataNotes, manualEdits]);

  const result = useMemo(() => valueFcfe(inputMap, fetchedMap, options), [inputMap, fetchedMap, options]);
  const beta = useMemo(() => resolveBeta(inputMap, fetchedMap, options), [inputMap, fetchedMap, options]);
  const terminal = useMemo(() => resolveTerminal(inputMap, fetchedMap, options), [inputMap, fetchedMap, options]);
  // What each override shows when it is off (the defaults, ignoring the override itself)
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
  const modelRows = useMemo(() => toValuationModelRows(result), [result]);
  const roeRows = useMemo(() => toRoeRows(result), [result]);
  const outputRows = useMemo(() => toValuationOutputRows(result), [result]);

  const getField = (list: FcfeField[], id: string) => list.find((f) => f.id === id);
  const currentPrice = fetchedMap.currentSharePrice || 0;
  const currency = String(stockInfo.find((s: any) => s.id === "currency")?.value || "");
  const baseRevenue = fetchedMap.baseRevenue || 0;
  const baseNetMargin = baseRevenue ? (baseNetIncome(fetchedMap, options.bankMode) / baseRevenue) * 100 : NaN;

  const saveValuationMutation = useMutation({ mutationFn: (data: any) => queryFn.postValuation(data) });
  const updateValuationMutation = useMutation({ mutationFn: (data: any) => queryFn.putValuation(urlEditId, data) });

  // Popout adapters: they vary one id at a time and need the value per share back
  const variableIds = useMemo(() => relevantFcfeVariableIds(options), [options]);
  const popoutFetchedInputs = useMemo(
    () => fetchedInputs.filter((f) => variableIds.fetchedIds.includes(f.id) || f.id === "currentSharePrice"),
    [fetchedInputs, variableIds],
  );
  const popoutInputs = useMemo(() => inputs.filter((f) => variableIds.inputIds.includes(f.id)), [inputs, variableIds]);
  const valueForPopout = useCallback(
    (varied: Record<string, number>, variedFetched: Record<string, number>) =>
      valueFcfe({ ...inputMap, ...varied }, { ...fetchedMap, ...variedFetched }, options).valuePerShare,
    [inputMap, fetchedMap, options],
  );

  if (status === "unauthenticated") {
    router.push("/");
    return null;
  }

  // ── Render helpers ────────────────────────────────────────────────────────
  const renderInput = (id: string, type: "inputs" | "fetchedInputs") => {
    const f = getField(type === "inputs" ? inputs : fetchedInputs, id);
    if (!f) return null;
    if (id === "debtRatio" && options.bankMode) {
      return <InputBox key={id} id={id} label={f.label} value={0} question={f.question} unit={f.unit} readOnly onChange={() => {}} />;
    }
    return (
      <InputBox
        key={id}
        id={id}
        label={options.bankMode && id.startsWith("salesToCap") ? f.label.replace("Sales to Capital", "Revenue to Equity") : f.label}
        value={f.value}
        question={f.question}
        unit={f.unit}
        onChange={(e: any) => handleInputChange(id, e.target.value, type)}
      />
    );
  };

  const setInputValue = (id: string) => (v: number | string) => handleInputChange(id, v, "inputs");
  const overrideRows: FcfeOverrideRow[] = [
    {
      id: "terminalCostOfEquity",
      label: "Override Terminal Cost of Equity",
      tooltip: TOOLTIPS.terminalCostOfEquity,
      enabled: options.overrideTerminalCostOfEquity,
      setEnabled: (v) => setOption("overrideTerminalCostOfEquity", v),
      autoValue: terminalDefaults.terminalCostOfEquity,
      customValue: getField(inputs, "terminalCostOfEquity")?.value ?? 0,
      setCustomValue: setInputValue("terminalCostOfEquity"),
    },
    {
      id: "terminalRoe",
      label: "Override ROE at Terminal Year",
      tooltip: TOOLTIPS.terminalRoe,
      enabled: options.overrideTerminalRoe,
      setEnabled: (v) => setOption("overrideTerminalRoe", v),
      autoValue: terminal.terminalCostOfEquity,
      customValue: getField(inputs, "terminalRoe")?.value ?? 0,
      setCustomValue: setInputValue("terminalRoe"),
    },
    {
      id: "revGrowthPerpetuity",
      label: "Override Perpetuity Growth Rate",
      tooltip: TOOLTIPS.perpetuityGrowth,
      enabled: options.overrideRevGrowthPerpetuity,
      setEnabled: (v) => setOption("overrideRevGrowthPerpetuity", v),
      autoValue: terminal.terminalRfr,
      customValue: getField(inputs, "revGrowthPerpetuity")?.value ?? 0,
      setCustomValue: setInputValue("revGrowthPerpetuity"),
    },
    {
      id: "terminalRfr",
      label: "Override Terminal Risk-Free Rate",
      tooltip: TOOLTIPS.terminalRfr,
      enabled: options.overrideTerminalRfr,
      setEnabled: (v) => setOption("overrideTerminalRfr", v),
      autoValue: fetchedMap.riskFreeRate || 0,
      customValue: getField(inputs, "terminalRfr")?.value ?? 0,
      setCustomValue: setInputValue("terminalRfr"),
    },
  ];

  const header = (title: string) => <div className="uppercase font-bold text-2xl text-center my-10 tracking-wider dark:text-white">{title}</div>;
  const card = (children: React.ReactNode, testId?: string) => (
    <div className="mt-10 mx-5 px-5 py-10 bg-white dark:bg-gray-800 rounded-2xl drop-shadow-md border dark:border-gray-700" data-testid={testId}>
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

  const toolButton = (label: string, icon: React.ReactNode, onClick: () => void, testId: string) => (
    <button
      type="button"
      onClick={onClick}
      data-testid={testId}
      className="flex items-center px-4 py-2 rounded-lg bg-gray-900 dark:bg-gray-700 text-white hover:bg-gray-700 dark:hover:bg-gray-600 text-sm font-medium"
    >
      {icon}
      {label}
    </button>
  );

  let body: React.ReactNode;
  if (urlEditId && !hasData && !editIsError) body = <LoadingBody />;
  else if (urlEditId && editIsError) body = <ErrorBody text="Failed to load valuation. Please try again." />;
  else if (!searchedSymbol)
    body = (
      <div className="flex flex-col justify-center items-center h-screen">
        <Image src="/growth.svg" alt="growth icon" height={500} width={500} className="object-contain mb-4" />
        <p className="font-medium text-lg text-center mt-5">Search for the stock ticker you want to value with FCFE</p>
      </div>
    );
  else if (loadError) body = <ErrorBody text="No such symbol. Please enter valid symbol" />;
  else if (isLoading || !hasData || status === "loading") body = <LoadingBody />;
  else
    body = (
      <div data-testid="fcfe-page">
        <div className="mt-10 mx-5 px-5 py-10 bg-white dark:bg-gray-800 rounded-2xl drop-shadow-md border dark:border-gray-700">
          <StockInfo stockInfo={stockInfo} setStockInfo={setStockInfo} searchedSymbol={searchedSymbol} />
        </div>

        {header("Analysis Tools")}
        <div className="flex flex-wrap justify-center gap-3">
          {toolButton("Fundamental Data", <BsClipboard2Data className="mr-2" />, () => setFundamentalPopup(true), "fcfe-tool-fundamental")}
          {toolButton("Sensitivity Analysis", <SiMarketo className="mr-2" />, () => setSensitivityPopup(true), "fcfe-tool-sensitivity")}
          {toolButton("Monte Carlo Simulation", <MdCasino className="mr-2" />, () => setMonteCarloPopup(true), "fcfe-tool-montecarlo")}
        </div>

        {/* Model notes and warnings */}
        <div className="mx-5 mt-10 space-y-3">
          {legacySave && (
            <Banner testId="fcfe-legacy-save-banner" tone="info" title="Saved with an earlier version of the FCFE page">
              The FCFE page now takes the same inputs as the FCFF page, so this valuation&apos;s assumptions have been reset to
              the defaults. Its company data is kept. Enter your assumptions again and update it.
            </Banner>
          )}
          {options.bankMode && (
            <Banner testId="fcfe-bank-mode-banner" tone="info" title="Bank mode: valued as a lender">
              {dataNotes.lenderDetected ? "Yahoo reports this company like a bank or lender. " : ""}
              Its cash is part of operations, so it isn&apos;t added to the value, and interest earned stays in net income.
              Reinvestment is the book equity it must add to grow (revenue to equity in place of sales to capital, nothing
              funded by debt). Beta is the industry&apos;s levered beta: pick a bank or financial-services industry below.
            </Banner>
          )}
          {currency && currency !== "USD" && (
            <Banner testId="fcfe-currency-banner" tone="warn" title={`Financial statements are in ${currency}`}>
              Revenue, net income and cash are in {currency} while the share price may be in another currency, so compare
              the value per share with care.
            </Banner>
          )}
          {result.warnings.map((w) => (
            <Banner key={w} testId={`fcfe-warning-${w}`} tone="warn" title="Check this input">
              {WARNING_TEXT[w]}
            </Banner>
          ))}
        </div>

        {header("Inputs")}
        {card(
          <>
            <div className="flex justify-center mb-10">
              <CopyLlmPromptButton
                buildPrompt={() =>
                  buildFcfeValuationPrompt({
                    symbol: searchedSymbol,
                    stockInfo,
                    inputs: inputMap,
                    fetched: fetchedMap,
                    options,
                    countryOptions,
                    industryOptions,
                  })
                }
              />
            </div>
            <div className="flex flex-col gap-y-10">
              <div className="grid lg:grid-cols-3 grid-cols-2 place-items-center gap-y-10">
                <Dropdown options={countries} value={countryOptions} onChange={(v: string) => setCountryOptions(v)} defaultOption="United States" label="Country" />
                <Dropdown options={industries} value={industryOptions} onChange={(v: string) => setIndustryOptions(v)} defaultOption="Software (Internet)" label="Industry" />
              </div>
              {FCFE_INPUT_ROWS.map((row) => (
                <div key={row.join("-")} className="grid lg:grid-cols-3 grid-cols-2 place-items-center gap-y-10">
                  {row.map((id) => renderInput(id, "inputs"))}
                  {row.includes("debtRatio") && (
                    <div className="w-full max-w-xs">
                      <FcfeToggle
                        id="bankMode"
                        label="Bank mode (lender)"
                        tooltip="For banks and lenders: cash and interest earned are operating, reinvestment is the book equity needed to grow (revenue to equity), nothing is funded by debt, and beta is the industry's levered beta."
                        enabled={options.bankMode}
                        onChange={(v) => setOption("bankMode", v)}
                        note={dataNotes.lenderDetected ? "auto-detected" : undefined}
                      />
                    </div>
                  )}
                </div>
              ))}
              <div className="text-sm text-gray-500 dark:text-gray-400 text-center" data-testid="fcfe-base-hint">
                Base year (TTM{dataNotes.ttmEndDate ? ` to ${dataNotes.ttmEndDate}` : ""}): revenue {fmtMoney(baseRevenue)}, net margin{" "}
                <span className="font-semibold" data-testid="fcfe-base-net-margin">
                  {fmtPct(baseNetMargin)}
                </span>
                {options.bankMode ? "" : " (without interest earned on cash)"}
                {autoSalesToCap != null && (
                  <>
                    , {options.bankMode ? "revenue to equity" : "sales to capital"} {fmtNum(autoSalesToCap)}
                  </>
                )}
                {!options.bankMode && autoDebtRatio != null && <>, debt / (debt + market cap) {fmtPct(autoDebtRatio)}</>}
              </div>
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
              <div className="grid lg:grid-cols-3 grid-cols-2 place-items-center gap-y-10 mt-10" data-testid="fcfe-fetched-inputs">
                {fetchedInputs.map((f) => renderInput(f.id, "fetchedInputs"))}
              </div>
            )}
          </>,
          "fcfe-inputs-section",
        )}
        <div className="mt-10 mx-5 text-gray-700 dark:text-gray-300 font-extralight text-sm">
          <span className="font-medium">Units —</span> Dollar inputs (Revenue, Net Income, Equity, Debt, Cash) are entered as
          full dollar amounts. Valuation output tables are displayed in millions.
        </div>

        {header("Assumptions")}
        {card(<FcfeAssumptionOverrides rows={overrideRows} />, "fcfe-assumptions-section")}

        {header("Cost of Equity")}
        {card(
          <div className="flex flex-col gap-6" data-testid="fcfe-cost-of-equity">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              {stat("Risk-Free Rate", fmtPct(fetchedMap.riskFreeRate || 0))}
              {stat("Equity Risk Premium", fmtPct(fetchedMap.equityRiskPremium || 0))}
              {options.bankMode
                ? stat("Industry Levered Beta", fmtNum(beta.bottomUpBeta), "fcfe-stat-bottomUpBeta", "Damodaran's average levered beta for the industry; a lender's debt is operating, so it isn't relevered.")
                : stat("Unlevered Beta", fmtNum(beta.unleveredBeta), "fcfe-stat-unleveredBeta")}
              {options.bankMode
                ? stat("Debt / Equity", "n/a (lender)")
                : stat("Debt / Equity (market)", fmtPct(beta.debtToEquity * 100), "fcfe-stat-de")}
              {!options.bankMode &&
                stat("Bottom-up Levered Beta", fmtNum(beta.bottomUpBeta), "fcfe-stat-bottomUpBeta", "Unlevered beta × (1 + (1 − tax rate) × debt / market equity).")}
              {stat("Beta Used", fmtNum(beta.beta), "fcfe-stat-beta")}
              {stat("Cost of Equity (Yrs 1-5)", fmtPct(result.costOfEquity[0]), "fcfe-stat-ke", "Risk-free rate + beta × equity risk premium. Moves in a straight line to the terminal cost of equity over years 6–10.")}
              {stat("Terminal Cost of Equity", fmtPct(terminal.terminalCostOfEquity), "fcfe-stat-ke-terminal")}
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-center">
              <FcfeToggle
                id="useOwnBeta"
                label="Use my own beta"
                tooltip="Replace the bottom-up beta with your own estimate."
                enabled={options.useOwnBeta}
                onChange={(v) => setOption("useOwnBeta", v)}
              />
              {options.useOwnBeta ? (
                renderInput("ownBeta", "inputs")
              ) : (
                <div className="text-sm text-gray-500 dark:text-gray-400" data-testid="fcfe-auto-ownBeta">
                  Automatic: <span className="font-semibold">{fmtNum(beta.bottomUpBeta)}</span>
                </div>
              )}
            </div>
          </div>,
        )}

        {header("Valuation")}
        {card(
          <>
            {tableTitle("Present Value of Free Cash Flow to Equity")}
            <FcfeValuationTable rows={modelRows} />
            <div className="mt-14">{tableTitle("Return on Equity")}</div>
            <FcfeValuationTable rows={roeRows} testId="fcfe-roe-table" />
            <div className="mt-14">{tableTitle("Equity Value", "mb-4")}</div>
            <FcfeEquityValue rows={outputRows} valuePerShare={result.valuePerShare} />
            <ImpliedValue title={`${searchedSymbol} FCFE`} value={result.valuePerShare} currentPrice={currentPrice} />
            <SaveValuationButton setSavePopup={setSavePopup} />
          </>,
          "fcfe-valuation-section",
        )}

        {fundamentalPopup && <FundamentalDataPopoutPage setIsPopoutOpen={setFundamentalPopup} stockInfo={stockInfo} symbol={searchedSymbol} />}
        {sensitivityPopup && (
          <SensitivityAnalysisPopoutPage
            setIsPopoutOpen={setSensitivityPopup}
            initialInputs={popoutInputs as any}
            fetchedInputs={popoutFetchedInputs as any}
            searchedSymbol={searchedSymbol}
            stockInfo={stockInfo}
            terminalOverrides={{} as any}
            fetchedVariableIds={variableIds.fetchedIds}
            calculateValue={valueForPopout}
          />
        )}
        {monteCarloPopup && (
          <MonteCarloPopoutPage
            setIsPopoutOpen={setMonteCarloPopup}
            initialInputs={popoutInputs as any}
            fetchedInputs={popoutFetchedInputs as any}
            searchedSymbol={searchedSymbol}
            stockInfo={stockInfo}
            terminalOverrides={{} as any}
            apiPath="/api/monte-carlo-fcfe"
            fetchedVariableIds={variableIds.fetchedIds}
            extraPayload={{ fcfe: { inputs: inputMap, fetchedInputs: fetchedMap, options } }}
          />
        )}
        {savePopup && (
          <FcfeSaveValuationPopoutPage
            setIsPopoutOpen={setSavePopup}
            symbol={searchedSymbol}
            email={session?.user?.email}
            inputs={inputs}
            fetchedInputs={fetchedInputs}
            stockInfo={stockInfo}
            result={result}
            valuationModel={modelRows}
            valuationOutput={outputRows}
            roeRows={roeRows}
            options={options}
            dataNotes={dataNotes}
            manualEdits={manualEdits}
            terminal={terminal}
            beta={beta.beta}
            countryOptions={countryOptions}
            industryOptions={industryOptions}
            mutation={saveValuationMutation}
            updateMutation={updateValuationMutation}
            editId={urlEditId || undefined}
            description={saveDescription}
            setDescription={setSaveDescription}
            tags={saveTags}
            setTags={setSaveTags}
            selectedGroupIds={saveGroupIds}
            setSelectedGroupIds={setSaveGroupIds}
          />
        )}
      </div>
    );

  return (
    <div>
      <Navbar />
      <SearchTicker symbol={symbol} setSymbol={setSymbol} setSymbolBtn={setSymbolBtn} incomeStatementIsFetching={isLoading} />
      {body}
    </div>
  );
}

const LoadingBody = () => (
  <div className="flex flex-col justify-center items-center h-screen">
    <Image src="/loading.svg" alt="Loading icon" height={400} width={400} className="object-contain mb-4" />
    <p className="font-semibold text-lg text-center mt-5">Loading...</p>
  </div>
);

const ErrorBody = ({ text }: { text: string }) => (
  <div className="flex flex-col justify-center items-center h-screen">
    <Image src="/error.svg" alt="Error icon" height={500} width={500} className="object-contain mb-4" />
    <p className="text-red-700 dark:text-red-400 font-medium text-lg text-center mt-5">{text}</p>
  </div>
);

const Banner = ({ testId, tone, title, children }: { testId: string; tone: "warn" | "info"; title: string; children: React.ReactNode }) => (
  <div
    role={tone === "warn" ? "alert" : "status"}
    data-testid={testId}
    className={`flex items-start gap-3 px-4 py-3 rounded-xl text-sm border ${
      tone === "warn"
        ? "bg-amber-50 dark:bg-amber-900/20 border-amber-300 dark:border-amber-700 text-amber-800 dark:text-amber-300"
        : "bg-blue-50 dark:bg-blue-900/20 border-blue-300 dark:border-blue-700 text-blue-800 dark:text-blue-300"
    }`}
  >
    <RiErrorWarningLine className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true" />
    <div>
      <p className="font-semibold">{title}</p>
      <p className="mt-1">{children}</p>
    </div>
  </div>
);
