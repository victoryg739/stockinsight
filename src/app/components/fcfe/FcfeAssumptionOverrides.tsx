import React from "react";
import CustomTooltip from "../CustomTooltip";

/**
 * The FCFF page's Assumptions panel (AssumptionOverrides) for the FCFE page: same
 * look and behaviour, rows passed in. Switching a row on seeds it with the automatic
 * value so the number doesn't jump.
 */
export interface FcfeOverrideRow {
  id: string;
  label: string;
  tooltip: string;
  enabled: boolean;
  setEnabled: (v: boolean) => void;
  autoValue: number;
  customValue: number | string;
  setCustomValue: (v: number | string) => void;
}

const ToggleSwitch = ({ id, label, enabled, onToggle }: { id: string; label: string; enabled: boolean; onToggle: () => void }) => (
  <div className="flex items-center gap-2">
    <span className={`text-xs font-medium w-5 text-right ${!enabled ? "text-gray-700 dark:text-gray-200" : "text-gray-400 dark:text-gray-500"}`}>No</span>
    <button
      type="button"
      id={`fcfe-override-${id}-button`}
      aria-label={label}
      onClick={onToggle}
      className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors duration-200 focus:outline-none ${
        enabled ? "bg-blue-600" : "bg-gray-200 dark:bg-gray-600"
      }`}
      aria-pressed={enabled}
    >
      <span
        className={`inline-block h-4 w-4 rounded-full bg-white shadow transform transition-transform duration-200 ${
          enabled ? "translate-x-6" : "translate-x-1"
        }`}
      />
    </button>
    <span className={`text-xs font-medium w-5 ${enabled ? "text-blue-600 dark:text-blue-400" : "text-gray-400 dark:text-gray-500"}`}>Yes</span>
  </div>
);

const FcfeAssumptionOverrides = ({ rows }: { rows: FcfeOverrideRow[] }) => (
  <div className="max-w-2xl mx-auto" data-testid="fcfe-assumption-overrides">
    <p className="text-xs text-gray-500 dark:text-gray-400 mb-6">
      Toggle <span className="font-semibold text-blue-600">Yes</span> to override a default assumption. When off, the
      model uses Damodaran&apos;s standard assumption (shown greyed out).
    </p>
    {rows.map((r) => (
      <div
        key={r.id}
        data-testid={`fcfe-override-${r.id}`}
        className="flex items-center justify-between gap-4 py-4 border-b border-gray-100 dark:border-gray-700 last:border-b-0"
      >
        <div className="flex items-center min-w-0 flex-1">
          <span className="text-sm font-medium text-gray-700 dark:text-gray-200 truncate">{r.label}</span>
          <CustomTooltip content={r.tooltip} placement="right" />
        </div>
        <div className="flex items-center gap-6 flex-shrink-0">
          <ToggleSwitch
            id={r.id}
            label={r.label}
            enabled={r.enabled}
            onToggle={() => {
              if (!r.enabled) r.setCustomValue(Number.isFinite(r.autoValue) ? Math.round(r.autoValue * 100) / 100 : 0);
              r.setEnabled(!r.enabled);
            }}
          />
          {r.enabled ? (
            <div className="relative w-32">
              <input
                type="text"
                id={`fcfe-override-${r.id}-input`}
                aria-label={`${r.label} value`}
                value={r.customValue}
                onChange={(e) => r.setCustomValue(e.target.value)}
                className="w-full rounded-md py-2 pl-3 pr-8 border border-gray-300 dark:border-gray-500 bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 text-sm focus:outline-none focus:ring-1 focus:ring-blue-400"
              />
              <span className="absolute right-2 top-1/2 -translate-y-1/2 text-xs text-gray-400 dark:text-gray-500">%</span>
            </div>
          ) : (
            <div
              data-testid={`fcfe-override-${r.id}-auto`}
              className="w-32 px-3 py-2 bg-gray-50 dark:bg-gray-700 border border-gray-200 dark:border-gray-600 rounded-md text-sm text-gray-400 dark:text-gray-400 text-right select-none"
            >
              {Number.isFinite(r.autoValue) ? r.autoValue.toFixed(2) : "—"}%
            </div>
          )}
        </div>
      </div>
    ))}
  </div>
);

export default FcfeAssumptionOverrides;
