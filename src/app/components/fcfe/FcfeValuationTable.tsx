import React from "react";
import { fmt } from "./FcfeFormat";

export interface FcfeTableRow {
  id: string;
  label: string;
  unit: string;
  value: (number | null)[]; // [base, year 1..n, terminal]
}

/** FCFE projection: base year, years 1-10, then the terminal year. */
const FcfeValuationTable = ({ rows, testId = "fcfe-valuation-table" }: { rows: FcfeTableRow[]; testId?: string }) => {
  const columns = rows[0]?.value.length ?? 0;
  const n = Math.max(columns - 2, 0);
  const headers = ["Base Year", ...Array.from({ length: n }, (_, i) => `Year ${i + 1}`), "Terminal Year"];

  return (
    <div className="relative overflow-x-auto shadow-md sm:rounded-lg" data-testid={testId}>
      <table className="w-full text-sm text-left">
        <thead className="text-xs uppercase bg-gray-50 dark:bg-gray-700 dark:text-gray-300">
          <tr className="whitespace-nowrap">
            <th scope="col" className="px-3 py-3"></th>
            {headers.map((h) => (
              <th key={h} scope="col" className="px-3 py-3 text-right">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr
              key={row.id}
              data-testid={`fcfe-row-${row.id}`}
              className="bg-white dark:bg-gray-800 border-b dark:border-gray-700 hover:bg-gray-200 dark:hover:bg-gray-700"
            >
              <th scope="row" className="pl-3 py-3 font-medium text-gray-900 dark:text-gray-100 whitespace-nowrap">
                {row.label}
                {row.unit === "$" && <span className="ml-1 text-xs text-gray-500">($M)</span>}
              </th>
              {row.value.map((v, i) => (
                <td key={i} className="px-3 py-3 text-right whitespace-nowrap" data-testid={`fcfe-cell-${row.id}-${i}`}>
                  {fmt(v, row.unit)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
};

export default FcfeValuationTable;
