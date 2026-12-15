import React from "react";
import { fmt } from "./FcfeFormat";

interface Row {
  id: string;
  label: string;
  value: number;
}

/** Equity bridge for the FCFE model, in millions; value per share at the bottom. */
const FcfeEquityValue = ({ rows, valuePerShare }: { rows: Row[]; valuePerShare?: number }) => (
  <div className="overflow-x-auto mt-10">
    <table className="min-w-full bg-white dark:bg-gray-800" data-testid="fcfe-equity-value">
      <tbody>
        {rows.map((item, index) => (
          <tr
            key={item.id}
            data-testid={`fcfe-output-${item.id}`}
            className={index % 2 === 0 ? "bg-zinc-200 dark:bg-gray-700" : "bg-white dark:bg-gray-800"}
          >
            <td className="px-6 py-4 text-sm font-medium text-gray-900 dark:text-gray-100">{item.label}</td>
            <td className="px-6 py-4 text-sm text-gray-500 dark:text-gray-300 text-right">
              {Number.isFinite(item.value) ? `$${fmt(item.value, "$")}M` : "N/A"}
            </td>
          </tr>
        ))}
        {valuePerShare !== undefined && (
          <tr data-testid="fcfe-output-valuePerShare" className="bg-white dark:bg-gray-800">
            <td className="px-6 py-4 text-sm font-semibold text-gray-900 dark:text-gray-100">Value per Share</td>
            <td className="px-6 py-4 text-sm font-semibold text-gray-900 dark:text-gray-100 text-right">
              {Number.isFinite(valuePerShare) ? `$${fmt(valuePerShare, "")}` : "N/A"}
            </td>
          </tr>
        )}
      </tbody>
    </table>
  </div>
);

export default FcfeEquityValue;
