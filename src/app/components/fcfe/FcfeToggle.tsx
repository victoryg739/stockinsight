import React from "react";
import CustomTooltip from "../CustomTooltip";

interface FcfeToggleProps {
  id: string;
  label: string;
  tooltip: string;
  enabled: boolean;
  onChange: (enabled: boolean) => void;
  note?: string;
}

/** A labelled No/Yes switch, styled like the FCFF page's assumption overrides. */
const FcfeToggle = ({ id, label, tooltip, enabled, onChange, note }: FcfeToggleProps) => (
  <div className="flex items-center justify-between gap-4 py-2" data-testid={`fcfe-toggle-${id}`}>
    <div className="flex items-center min-w-0">
      <span className="text-sm font-medium text-gray-700 dark:text-gray-200">{label}</span>
      <CustomTooltip content={tooltip} placement="right" />
      {note && <span className="ml-2 text-xs text-gray-500 dark:text-gray-400 truncate">{note}</span>}
    </div>
    <div className="flex items-center gap-2 shrink-0">
      <span className={`text-xs font-medium w-5 text-right ${!enabled ? "text-gray-700 dark:text-gray-200" : "text-gray-400 dark:text-gray-500"}`}>No</span>
      <button
        type="button"
        id={`fcfe-toggle-${id}-button`}
        aria-label={label}
        aria-pressed={enabled}
        onClick={() => onChange(!enabled)}
        className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors duration-200 focus:outline-none ${
          enabled ? "bg-blue-600" : "bg-gray-200 dark:bg-gray-600"
        }`}
      >
        <span
          className={`inline-block h-4 w-4 rounded-full bg-white shadow transform transition-transform duration-200 ${
            enabled ? "translate-x-6" : "translate-x-1"
          }`}
        />
      </button>
      <span className={`text-xs font-medium w-6 ${enabled ? "text-gray-700 dark:text-gray-200" : "text-gray-400 dark:text-gray-500"}`}>Yes</span>
    </div>
  </div>
);

export default FcfeToggle;
