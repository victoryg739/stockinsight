import React, { useState, useRef, useEffect } from "react";
import { useRouter } from "next/navigation";
import { RxCross1 } from "react-icons/rx";
import { useQuery, useQueryClient, useMutation } from "@tanstack/react-query";
import { FaCheckCircle, FaTimesCircle } from "react-icons/fa";
import { MdCheckBox, MdCheckBoxOutlineBlank, MdAdd } from "react-icons/md";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import CreateGroupPopout from "./CreateGroupPopout";
import { fmtMoney, fmtNum, fmtPct } from "../fcfe/FcfeFormat";
import { fetchIndustryEquity } from "../../utils/fcfeQueryFunctions";
import type { FcfeResult } from "../../utils/fcfeCalculations";
import { FCFE_MODEL_VERSION } from "../../constants/fcfeStates";
import type { FcfeOptions, FcfeDataNotes, FcfeManualEdits } from "../../constants/fcfeStates";

/**
 * Review & save for the FCFE page. Same checks, tags, groups, analysis text and
 * /api/valuation payload as the FCFF save popout, with net margin, equity
 * reinvestment, ROE and the cost of equity in place of their firm-level versions.
 * override_flags.modelType = "fcfe" tells My Valuations which page and view to use.
 */

const DOT_COLOR: Record<string, string> = {
  blue: "bg-blue-500", green: "bg-green-500", red: "bg-red-500", amber: "bg-amber-500",
  purple: "bg-purple-500", pink: "bg-pink-500", teal: "bg-teal-500", gray: "bg-gray-400",
};

const PRESET_TAGS = [
  { label: "Base Case", style: "bg-blue-100 text-blue-700 border-blue-300" },
  { label: "Bull Case", style: "bg-green-100 text-green-700 border-green-300" },
  { label: "Bear Case", style: "bg-red-100 text-red-700 border-red-300" },
  { label: "Conservative", style: "bg-amber-100 text-amber-700 border-amber-300" },
];

const TAG_COLORS = [
  { key: "blue", style: "bg-blue-100 text-blue-700 border-blue-300", dot: "bg-blue-500" },
  { key: "green", style: "bg-green-100 text-green-700 border-green-300", dot: "bg-green-500" },
  { key: "red", style: "bg-red-100 text-red-700 border-red-300", dot: "bg-red-500" },
  { key: "amber", style: "bg-amber-100 text-amber-700 border-amber-300", dot: "bg-amber-500" },
  { key: "purple", style: "bg-purple-100 text-purple-700 border-purple-300", dot: "bg-purple-500" },
  { key: "pink", style: "bg-pink-100 text-pink-700 border-pink-300", dot: "bg-pink-500" },
  { key: "teal", style: "bg-teal-100 text-teal-700 border-teal-300", dot: "bg-teal-500" },
  { key: "gray", style: "bg-gray-100 text-gray-600 border-gray-300", dot: "bg-gray-400" },
];

const MD_COMPONENTS = {
  h2: ({ children }: any) => <h2 className="text-xl font-semibold mb-2 mt-4">{children}</h2>,
  h3: ({ children }: any) => <h3 className="text-lg font-medium mb-2 mt-3">{children}</h3>,
  p: ({ children }: any) => <p className="mb-3">{children}</p>,
  ul: ({ children }: any) => <ul className="list-disc pl-6 mb-3 space-y-1">{children}</ul>,
  li: ({ children }: any) => <li>{children}</li>,
  strong: ({ children }: any) => <strong className="font-semibold">{children}</strong>,
};

const tagLabel = (tag: string) => tag.split("|")[0];
const tagStyle = (tag: string) => {
  const [label, colorKey] = tag.split("|");
  return PRESET_TAGS.find((p) => p.label === label)?.style ?? TAG_COLORS.find((c) => c.key === colorKey)?.style ?? "bg-gray-100 text-gray-600 border-gray-300";
};

interface Props {
  setIsPopoutOpen: (open: boolean) => void;
  symbol: string;
  email?: string | null;
  inputs: any[];
  fetchedInputs: any[];
  stockInfo: any[];
  result: FcfeResult;
  valuationModel: any[];
  valuationOutput: any[];
  roeRows: any[];
  options: FcfeOptions;
  dataNotes: FcfeDataNotes;
  manualEdits: FcfeManualEdits;
  terminal: { terminalRfr: number; terminalCostOfEquity: number; terminalGrowth: number; terminalRoe: number };
  beta: number;
  countryOptions: string;
  industryOptions: string;
  mutation: any;
  updateMutation: any;
  editId?: string;
  description: string;
  setDescription: (v: string) => void;
  tags: string[];
  setTags: React.Dispatch<React.SetStateAction<string[]>>;
  selectedGroupIds: Set<number>;
  setSelectedGroupIds: React.Dispatch<React.SetStateAction<Set<number>>>;
}

/** The /api/valuation body for an FCFE valuation (exported for tests). */
export function buildFcfePayload(p: Omit<Props, "setIsPopoutOpen" | "mutation" | "updateMutation" | "setDescription" | "setTags" | "selectedGroupIds" | "setSelectedGroupIds" | "editId">, nowEpochSeconds: number) {
  return {
    symbol: p.symbol.toUpperCase(),
    email: p.email,
    inputs: p.inputs,
    fetchedInputs: p.fetchedInputs,
    stockInfo: p.stockInfo,
    valuationModel: p.valuationModel,
    valuationOutput: p.valuationOutput,
    impliedSharePrice: Number.isFinite(p.result.valuePerShare) ? p.result.valuePerShare : 0,
    roic_data: { fcfeRoeRows: p.roeRows },
    description: p.description,
    tags: p.tags,
    valuedDate: nowEpochSeconds,
    overrideFlags: {
      modelType: "fcfe",
      fcfeModelVersion: FCFE_MODEL_VERSION,
      fcfeOptions: p.options,
      fcfeDataNotes: p.dataNotes,
      fcfeManualEdits: p.manualEdits,
      savedCountryOptions: p.countryOptions,
      savedIndustryOptions: p.industryOptions,
    },
  };
}

export default function FcfeSaveValuationPopoutPage(props: Props) {
  const {
    setIsPopoutOpen, inputs, fetchedInputs, result, options, terminal, beta, industryOptions, mutation, updateMutation, editId,
    description, setDescription, tags, setTags, selectedGroupIds, setSelectedGroupIds,
  } = props;
  const queryClient = useQueryClient();
  const router = useRouter();
  const popoutRef = useRef<HTMLDivElement>(null);
  const [showPreview, setShowPreview] = useState(false);
  const [updateSuccess, setUpdateSuccess] = useState(false);
  const [customTagInput, setCustomTagInput] = useState("");
  const [customTagColor, setCustomTagColor] = useState("blue");
  const [isCreatingGroup, setIsCreatingGroup] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const groupsInitializedRef = useRef(false);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (isCreatingGroup) return;
      if (popoutRef.current && !popoutRef.current.contains(event.target as Node)) setIsPopoutOpen(false);
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [setIsPopoutOpen, isCreatingGroup]);

  const { data: groups = [] } = useQuery<any[]>({
    queryKey: ["valuationGroups"],
    queryFn: () => fetch("/api/valuation-groups").then((r) => r.json()),
  });
  const { data: industryEquity } = useQuery({
    queryKey: ["industryEquity", industryOptions],
    queryFn: () => fetchIndustryEquity(industryOptions),
  });

  useEffect(() => {
    if (!editId || groupsInitializedRef.current || !Array.isArray(groups) || groups.length === 0) return;
    groupsInitializedRef.current = true;
    setSelectedGroupIds(new Set<number>(groups.filter((g: any) => g.memberIds?.includes(Number(editId))).map((g: any) => g.id as number)));
  }, [editId, groups, setSelectedGroupIds]);

  const createGroupMutation = useMutation({
    mutationFn: async ({ name, color }: { name: string; color: string }) => {
      const res = await fetch("/api/valuation-groups", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, color }),
      });
      if (!res.ok) throw new Error("Failed to create group");
      return res.json();
    },
    onSuccess: (newGroup) => {
      queryClient.invalidateQueries({ queryKey: ["valuationGroups"] });
      setSelectedGroupIds((prev) => new Set([...prev, newGroup.id]));
      setIsCreatingGroup(false);
    },
  });

  const inputValue = (id: string) => Number(inputs.find((f: any) => f.id === id)?.value) || 0;
  const currentPrice = Number(fetchedInputs.find((f: any) => f.id === "currentSharePrice")?.value) || 0;
  const valueGap = currentPrice > 0 ? (result.valuePerShare / currentPrice - 1) * 100 : NaN;
  const roeYr10 = result.roeCheck.roe[10];
  const terminalExcessReturn = terminal.terminalRoe - terminal.terminalCostOfEquity;
  const groupList = Array.isArray(groups) ? groups : [];
  const capitalLabel = options.bankMode ? "Revenue to Equity" : "Sales to Capital";

  const generateTemplate = () => {
    setDescription(`## Growth Story (Revenue)
The company is expected to grow revenues at ${fmtPct(inputValue("revGrowthYr1"))} in year 1 and ${fmtPct(inputValue("revGrowthYr2to5"))} in years 2-5, before converging to a perpetuity growth rate of ${fmtPct(terminal.terminalGrowth)}.

[Explain what drives this growth - new products, market expansion, etc.]
[Discuss how this growth compares to ${industryOptions} peers and historical performance]

## Profitability Story (Net Margin)
Starting from a base net margin of ${fmtPct(result.netMargin[0])}, the net margin is ${fmtPct(inputValue("netMarginYr1"))} in year 1 and reaches ${fmtPct(inputValue("netMarginYr10"))} by year ${inputValue("yrsConvergence")}.

[Explain what will drive margin improvement/deterioration - economies of scale, competition, interest costs, etc.]

## Reinvestment Story
${capitalLabel} of ${fmtNum(inputValue("salesToCapYr1"))} in year 1, ${fmtNum(inputValue("salesToCapYr2to5"))} in years 2-5 and ${fmtNum(inputValue("salesToCapYr6to10"))} in years 6-10${options.bankMode ? "" : `, with ${fmtPct(inputValue("debtRatio"))} of reinvestment funded by new debt`}. Free cash flow to equity is ${fmtMoney(result.fcfe[0])} in year 1 and ${fmtMoney(result.fcfe[9])} in year 10.

[Is this reinvestment enough for the growth assumed? How does it compare with the industry?]

## Competitive Advantages
Return on equity reaches ${fmtPct(roeYr10)} in year 10, and the terminal ROE is ${fmtPct(terminal.terminalRoe)} against a terminal cost of equity of ${fmtPct(terminal.terminalCostOfEquity)}.

[What moat, if any, justifies returns above the cost of equity?]

## Risk Story
Cost of equity is ${fmtPct(result.costOfEquity[0])} (beta ${fmtNum(beta)}) in years 1-5, moving to ${fmtPct(terminal.terminalCostOfEquity)} by the terminal year.

[Which risks could push the cost of equity up?]

## Valuation Summary
The FCFE model gives ${fmtMoney(result.equityValue)} of equity value, or $${fmtNum(result.valuePerShare)} per share, against a market price of $${fmtNum(currentPrice)}: the stock looks ${valueGap > 0 ? "undervalued" : "overvalued"} by ${fmtNum(Math.abs(valueGap))}%.

[What would close the gap?]`);
    setShowPreview(true);
  };

  const handleSave = async () => {
    setSaveError(null);
    try {
      const saved = await mutation.mutateAsync(buildFcfePayload(props, Math.floor(Date.now() / 1000)));
      if (saved?.id && selectedGroupIds.size > 0) {
        await Promise.all(
          Array.from(selectedGroupIds).map((groupId) =>
            fetch(`/api/valuation-groups/${groupId}/members`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ valuationId: saved.id }),
            }),
          ),
        );
        queryClient.invalidateQueries({ queryKey: ["valuationGroups"] });
      }
      setIsPopoutOpen(false);
    } catch {
      setSaveError("Couldn't save the valuation. Please try again.");
    }
  };

  const handleUpdate = async () => {
    setSaveError(null);
    try {
      await updateMutation.mutateAsync(buildFcfePayload(props, Math.floor(Date.now() / 1000)));
      const current = new Set<number>(groupList.filter((g: any) => g.memberIds?.includes(Number(editId))).map((g: any) => g.id as number));
      const toAdd = Array.from(selectedGroupIds).filter((id) => !current.has(id));
      const toRemove = Array.from(current).filter((id) => !selectedGroupIds.has(id));
      await Promise.all([
        ...toAdd.map((groupId) =>
          fetch(`/api/valuation-groups/${groupId}/members`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ valuationId: Number(editId) }),
          }),
        ),
        ...toRemove.map((groupId) =>
          fetch(`/api/valuation-groups/${groupId}/members`, {
            method: "DELETE",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ valuationId: Number(editId) }),
          }),
        ),
      ]);
      if (toAdd.length || toRemove.length) queryClient.invalidateQueries({ queryKey: ["valuationGroups"] });
      setUpdateSuccess(true);
      setTimeout(() => router.push(`/myValuations/${editId}`), 3000);
    } catch {
      setSaveError("Couldn't update the valuation. Please try again.");
    }
  };

  const addCustomTag = () => {
    const t = customTagInput.trim();
    if (!t) return;
    if (!tags.some((x) => tagLabel(x) === t)) setTags((prev) => [...prev, `${t}|${customTagColor}`]);
    setCustomTagInput("");
  };

  if (updateSuccess) {
    return (
      <div className="fixed inset-0 bg-black bg-opacity-50 flex justify-center items-center z-50">
        <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-xl p-10 flex flex-col items-center gap-4 max-w-sm w-full mx-4">
          <FaCheckCircle className="text-green-500 text-6xl" />
          <p className="text-xl font-semibold text-gray-800 dark:text-white">Valuation Updated!</p>
          <p className="text-sm text-gray-500 dark:text-gray-400 text-center">Redirecting to your valuation in 3 seconds...</p>
        </div>
      </div>
    );
  }

  const box = (label: string, value: string, testId?: string) => (
    <div className="bg-gray-100 dark:bg-gray-700 p-3 rounded-md" data-testid={testId}>
      <div className="text-sm text-gray-600 dark:text-gray-400">{label}</div>
      <div className="text-md font-semibold dark:text-white">{value}</div>
    </div>
  );
  const questions = (items: string[]) => (
    <div className="bg-blue-50 dark:bg-blue-900/20 p-4 rounded-md mt-4">
      <h4 className="font-medium mb-2 dark:text-gray-100">Key Questions</h4>
      <ul className="list-disc pl-5 space-y-2 text-sm dark:text-gray-200">
        {items.map((q) => (
          <li key={q}>{q}</li>
        ))}
      </ul>
    </div>
  );
  const heading = (t: string) => <h3 className="text-lg font-semibold mb-3 border-b dark:border-gray-600 pb-2 dark:text-white">{t}</h3>;

  return (
    <>
      <div className="fixed inset-0 bg-black bg-opacity-50 flex justify-center items-center z-50">
        <div ref={popoutRef} className="bg-white dark:bg-gray-800 p-6 rounded-lg shadow-xl w-[880px] h-[950px] max-h-[95vh] overflow-auto relative" data-testid="fcfe-save-popout">
          <div className="flex justify-between items-center mb-6">
            <h2 className="text-2xl font-bold dark:text-white">{editId ? "Edit FCFE Valuation" : "FCFE Valuation Review & Save"}</h2>
            <button onClick={() => setIsPopoutOpen(false)} className="text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200" aria-label="Close">
              <RxCross1 size={24} />
            </button>
          </div>

          <div className="space-y-12">
            <section>
              {heading("1. Check Revenue Growth Rate")}
              <div className="grid grid-cols-3 gap-4">
                {box("Revenue Growth Year 1", fmtPct(inputValue("revGrowthYr1")))}
                {box("Revenue Growth Years 2-5", fmtPct(inputValue("revGrowthYr2to5")))}
                {box("Perpetuity Growth", fmtPct(terminal.terminalGrowth))}
              </div>
              {questions([
                "If growth exceeds the industry average, is the company smaller or in a high-growth phase?",
                "Is perpetuity growth at or below the risk-free rate?",
              ])}
            </section>

            <section>
              {heading("2. Check Dollar Revenues")}
              <div className="grid grid-cols-2 gap-4">
                {box("Base Year Revenue", fmtMoney(result.revenue[0]))}
                {box("Year 10 Revenue", fmtMoney(result.revenue[10]))}
              </div>
              {questions([
                "What is the total addressable market (TAM) today?",
                "How do projected revenues compare to current market leaders?",
                "What market share is assumed by Year 10?",
              ])}
            </section>

            <section>
              {heading("3. Check Your Net Margins")}
              <div className="grid grid-cols-3 gap-4">
                {box("Base Year Net Margin", fmtPct(result.netMargin[0]))}
                {box("Net Margin Year 1", fmtPct(inputValue("netMarginYr1")))}
                {box("Target Net Margin (Year 10)", fmtPct(inputValue("netMarginYr10")))}
              </div>
              {questions([
                "How do net margins compare to industry peers?",
                "Will interest costs change as the company borrows or repays debt?",
                "What competitive dynamics could pressure margins (e.g., pricing wars)?",
              ])}
            </section>

            <section>
              {heading("4. Check Reinvestment Efficiency")}
              <div className="grid grid-cols-4 gap-4">
                {box(`${capitalLabel} Yr 1`, fmtNum(inputValue("salesToCapYr1")))}
                {box(`${capitalLabel} Yrs 2-5`, fmtNum(inputValue("salesToCapYr2to5")))}
                {box(`${capitalLabel} Yrs 6-10`, fmtNum(inputValue("salesToCapYr6to10")))}
                {box("Funded by Debt", options.bankMode ? "n/a (bank)" : fmtPct(inputValue("debtRatio")))}
              </div>
              <div className="grid grid-cols-3 gap-4 mt-4">
                {box("ROE (Year 10)", fmtPct(roeYr10))}
                {box("ROE (Terminal)", fmtPct(terminal.terminalRoe))}
                {box("Terminal Reinvestment Rate", fmtPct(result.terminalReinvestmentRate))}
              </div>
              <div
                className={`mt-4 p-4 rounded-md flex items-start gap-3 ${
                  terminalExcessReturn > 0.005
                    ? "bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800"
                    : "bg-green-50 dark:bg-green-900/20 border border-green-200 dark:border-green-800"
                }`}
              >
                {terminalExcessReturn > 0.005 ? <FaTimesCircle className="text-amber-500 text-xl mt-0.5" /> : <FaCheckCircle className="text-green-500 text-xl mt-0.5" />}
                <p className="text-sm dark:text-gray-200">
                  {terminalExcessReturn > 0.005
                    ? `Terminal ROE is ${fmtPct(terminalExcessReturn)} above the terminal cost of equity: you assume excess returns forever. Is there a lasting moat?`
                    : "Terminal ROE is at the terminal cost of equity: no excess returns forever (Damodaran's default)."}
                </p>
              </div>
              {questions([
                `How does the ${capitalLabel.toLowerCase()} ratio compare to industry averages? Is it sustainable?`,
                "Is the year 10 ROE in line with the industry and with the terminal ROE?",
                options.bankMode
                  ? "Bank mode: will the bank need to add book equity at this pace to meet its capital requirements?"
                  : "Will the company keep funding the same share of its reinvestment with debt?",
              ])}
            </section>

            <section>
              {heading("5. Risk Metrics")}
              <div className="grid grid-cols-3 gap-4">
                {box("Cost of Equity (Yrs 1-5)", fmtPct(result.costOfEquity[0]))}
                {box("Terminal Cost of Equity", fmtPct(terminal.terminalCostOfEquity))}
                {box("Industry Cost of Equity", industryEquity?.costOfEquity != null ? fmtPct(industryEquity.costOfEquity) : "N/A", "fcfe-save-industry-ke")}
              </div>
              <div className="grid grid-cols-3 gap-4 mt-4">
                {box("Value per Share", Number.isFinite(result.valuePerShare) ? `$${fmtNum(result.valuePerShare)}` : "N/A", "fcfe-save-value")}
                {box("Market Price", `$${fmtNum(currentPrice)}`)}
                {box(valueGap > 0 ? "Undervalued by" : "Overvalued by", fmtPct(Math.abs(valueGap)))}
              </div>
              {questions([
                "How does your cost of equity compare to the industry average?",
                "Does the company's risk profile justify a discount or premium to the industry?",
              ])}
            </section>

            <section>
              {heading("6. Tag Your Valuation")}
              <div className="flex flex-wrap gap-2 mb-4">
                {PRESET_TAGS.map(({ label, style }) => (
                  <button
                    key={label}
                    onClick={() => setTags((prev) => (prev.includes(label) ? prev.filter((t) => t !== label) : [...prev, label]))}
                    className={`px-3 py-1.5 rounded-full text-sm font-medium border transition-all ${
                      tags.includes(label) ? style + " ring-2 ring-offset-1 ring-current" : "bg-gray-50 dark:bg-gray-700 text-gray-500 dark:text-gray-300 border-gray-200 dark:border-gray-600 hover:border-gray-400"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <div className="flex gap-2 mb-2">
                <input
                  type="text"
                  value={customTagInput}
                  onChange={(e) => setCustomTagInput(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && addCustomTag()}
                  placeholder="Add custom tag..."
                  className="flex-1 px-3 py-1.5 border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
                <button onClick={addCustomTag} className="px-3 py-1.5 bg-gray-800 dark:bg-gray-600 text-white rounded-lg text-sm hover:bg-gray-700">
                  Add
                </button>
              </div>
              <div className="flex items-center gap-1.5 mb-4">
                <span className="text-xs text-gray-500 dark:text-gray-400 mr-1">Color:</span>
                {TAG_COLORS.map(({ key, dot }) => (
                  <button
                    key={key}
                    type="button"
                    aria-label={`Tag colour ${key}`}
                    onClick={() => setCustomTagColor(key)}
                    className={`w-5 h-5 rounded-full ${dot} ${customTagColor === key ? "ring-2 ring-offset-1 ring-gray-500 scale-125" : "hover:scale-110"}`}
                  />
                ))}
              </div>
              {tags.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {tags.map((tag) => (
                    <span key={tag} className={`inline-flex items-center gap-1 px-3 py-1 rounded-full text-sm font-medium border ${tagStyle(tag)}`}>
                      {tagLabel(tag)}
                      <button onClick={() => setTags((prev) => prev.filter((t) => t !== tag))} className="ml-0.5 hover:opacity-70 font-bold">
                        ×
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </section>

            <section>
              {heading("7. Add to Groups")}
              <div className="flex flex-wrap gap-2">
                {groupList.map((g: any) => {
                  const selected = selectedGroupIds.has(g.id);
                  return (
                    <button
                      key={g.id}
                      onClick={() =>
                        setSelectedGroupIds((prev) => {
                          const next = new Set(prev);
                          next.has(g.id) ? next.delete(g.id) : next.add(g.id);
                          return next;
                        })
                      }
                      className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-full text-sm font-medium border ${
                        selected ? "bg-indigo-50 dark:bg-indigo-900/30 text-indigo-700 dark:text-indigo-300 border-indigo-300 ring-2 ring-indigo-400 ring-offset-1" : "bg-gray-50 dark:bg-gray-700 text-gray-600 dark:text-gray-300 border-gray-200 dark:border-gray-600"
                      }`}
                    >
                      <span className={`h-2 w-2 rounded-full ${DOT_COLOR[g.color] || "bg-gray-400"}`} />
                      {g.name}
                      {selected ? <MdCheckBox className="h-4 w-4 text-indigo-500" /> : <MdCheckBoxOutlineBlank className="h-4 w-4 text-gray-300" />}
                    </button>
                  );
                })}
                <button
                  onClick={() => setIsCreatingGroup(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-sm font-medium border border-dashed border-gray-300 dark:border-gray-600 text-gray-500 dark:text-gray-400 hover:border-indigo-400 hover:text-indigo-500"
                >
                  <MdAdd className="h-4 w-4" />
                  New Group
                </button>
              </div>
            </section>

            <section>
              {heading("8. Add Your Analysis")}
              <div className="flex justify-between items-center mb-4">
                <button onClick={generateTemplate} className="px-4 py-2 bg-blue-600 text-white rounded-md hover:bg-blue-700">
                  Generate Template
                </button>
                <div className="flex items-center space-x-3">
                  <button onClick={() => setShowPreview(false)} className={`px-3 py-1.5 rounded ${!showPreview ? "bg-gray-800 dark:bg-gray-600 text-white" : "bg-gray-200 dark:bg-gray-700 dark:text-gray-200"}`}>
                    Edit
                  </button>
                  <button onClick={() => setShowPreview(true)} className={`px-3 py-1.5 rounded ${showPreview ? "bg-gray-800 dark:bg-gray-600 text-white" : "bg-gray-200 dark:bg-gray-700 dark:text-gray-200"}`}>
                    Preview
                  </button>
                </div>
              </div>
              {showPreview ? (
                <div className="w-full min-h-64 p-4 border dark:border-gray-600 rounded-lg bg-white dark:bg-gray-900 dark:text-gray-200 text-sm">
                  <ReactMarkdown remarkPlugins={[remarkGfm]} components={MD_COMPONENTS}>
                    {description}
                  </ReactMarkdown>
                </div>
              ) : (
                <textarea
                  className="w-full h-64 p-4 border dark:border-gray-600 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 bg-white dark:bg-gray-900 text-gray-900 dark:text-gray-100"
                  placeholder="Your valuation story. Click 'Generate Template' to start, then edit as needed."
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                />
              )}
            </section>
          </div>

          {saveError && (
            <p role="alert" className="text-center text-red-600 text-sm mt-4">
              {saveError}
            </p>
          )}
          <div className="flex justify-center gap-3 p-4 bg-white dark:bg-gray-800 border-t dark:border-gray-600 mt-6">
            {editId ? (
              <>
                <button onClick={handleUpdate} disabled={updateMutation?.isPending} className="bg-indigo-600 text-white font-semibold py-2 px-6 rounded-lg hover:bg-indigo-700 disabled:opacity-60">
                  {updateMutation?.isPending ? "Updating..." : "Update Valuation"}
                </button>
                <button onClick={handleSave} disabled={mutation.isPending} className="bg-gray-600 text-white font-semibold py-2 px-6 rounded-lg hover:bg-gray-700 disabled:opacity-60">
                  {mutation.isPending ? "Saving..." : "Save as New"}
                </button>
              </>
            ) : (
              <button onClick={handleSave} disabled={mutation.isPending} className="bg-green-500 text-white font-semibold py-2 px-6 rounded-lg hover:bg-green-600 disabled:opacity-60" data-testid="fcfe-save-submit">
                {mutation.isPending ? "Saving..." : "Save Valuation"}
              </button>
            )}
          </div>
        </div>
      </div>

      {isCreatingGroup && (
        <CreateGroupPopout
          onClose={() => setIsCreatingGroup(false)}
          onSave={async (name, color) => {
            await createGroupMutation.mutateAsync({ name, color });
          }}
          isLoading={createGroupMutation.isPending}
          error={createGroupMutation.error?.message}
          mode="create"
          existingNames={groupList.map((g: any) => g.name)}
        />
      )}
    </>
  );
}
