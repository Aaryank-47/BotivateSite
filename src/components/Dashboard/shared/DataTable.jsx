import React from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import DragScrollTable from './DragScrollTable';

/**
 * DataTable Component
 * Standardized table with Desktop Table View and Mobile Card View.
 * Includes integrated pagination footer.
 */
const DataTable = ({
  headers,
  data,
  renderRow,
  renderCard,
  minWidth = "min-w-[1000px]",
  stickyFirstColumn = false,
  stickyLastColumn = false,
  // Optional totals row(s) - one cell per header, or an array of such rows for multiple totals
  // sub-rows (e.g. one per Design/Execution/Actual). When provided, it replaces the pagination
  // footer with the bottom totals row(s) instead.
  totalRow,
  // Pagination Props
  currentPage,
  totalPages,
  itemsPerPage,
  onPageChange,
  onItemsPerPageChange,
  totalResults
}) => {
  // Normalize to a list of rows - accepts either a single flat row or an array of rows
  const totalRows = totalRow ? (Array.isArray(totalRow[0]) ? totalRow : [totalRow]) : null;

  return (
    <div className="flex flex-col h-full min-h-0 bg-white">
      {/* Mobile Card View (Hidden on Desktop) */}
      <div className="md:hidden flex flex-col gap-3 p-3 overflow-y-auto flex-1 bg-slate-50/50 scrollbar-hide">
        {data.length > 0 ? (
          data.map((item, index) => (
            <div key={index} className="flex-shrink-0">
              {renderCard(item, index)}
            </div>
          ))
        ) : (
          <div className="p-8 text-center text-gray-500 bg-white rounded-lg border border-gray-100 shadow-sm text-xs font-medium">
            No records found.
          </div>
        )}
      </div>

      {/* Desktop Table View (Hidden on Mobile) */}
      <div className="hidden md:flex flex-col flex-1 min-h-0 overflow-hidden">
        <DragScrollTable className="w-full flex-1 min-h-0">
          {/* When there's a totals row, the table is stretched to fill the scroll area's full
              height (with an invisible filler row absorbing the slack) so the totals row always
              sits pinned at the bottom of the panel instead of floating right under a short list. */}
          <table className={`w-full relative border-collapse ${minWidth}`} style={totalRow ? { height: '100%' } : undefined}>
            {headers.some(h => h.width) && (
              <colgroup>
                {headers.map((h, i) => (
                  <col key={i} style={h.width ? { width: h.width } : {}} />
                ))}
              </colgroup>
            )}
            <thead className="bg-gray-50 border-b border-gray-200 sticky top-0 z-10 shadow-sm">
              <tr>
                {headers.map((header, index) => {
                  const label = typeof header === 'string' ? header : header.label;
                  const isFirst = stickyFirstColumn && index === 0;
                  const isLast = stickyLastColumn && index === headers.length - 1;
                  return (
                    <th
                      key={index}
                      className="px-3 py-2.5 text-center text-xs font-semibold text-gray-700 whitespace-nowrap uppercase tracking-wider"
                      style={{
                        ...(isFirst ? { position: 'sticky', left: 0, zIndex: 20, background: '#f9fafb', boxShadow: '2px 0 4px rgba(0,0,0,0.08)' } : {}),
                        ...(isLast  ? { position: 'sticky', right: 0, zIndex: 20, background: '#f9fafb', boxShadow: '-2px 0 4px rgba(0,0,0,0.08)' } : {}),
                      }}
                    >
                      {label}
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200 bg-white">
              {data.length > 0 ? (
                data.map((item, index) => renderRow(item, index))
              ) : (
                <tr>
                  <td colSpan={headers.length} className="px-4 py-6 text-sm font-medium text-gray-500 text-center align-middle">
                    <div className="sticky left-4 w-fit">No records found.</div>
                  </td>
                </tr>
              )}
            </tbody>
            {totalRow && (
              <tbody aria-hidden="true" style={{ height: '100%' }}>
                <tr style={{ height: '100%' }}>
                  <td colSpan={headers.length} style={{ padding: 0, border: 'none' }} />
                </tr>
              </tbody>
            )}
            {totalRows && (
              <tfoot className="sticky bottom-0 z-10">
                {totalRows.map((row, rowIndex) => (
                  <tr key={rowIndex} className={`bg-gray-100 ${rowIndex === 0 ? 'border-t-2 border-gray-300' : 'border-t border-gray-200'}`}>
                    {row.map((cell, index) => (
                      <td key={index} className="px-3 py-2.5 text-center text-sm font-bold text-gray-900 whitespace-nowrap align-middle">
                        {cell || cell === 0 ? cell : '-'}
                      </td>
                    ))}
                  </tr>
                ))}
              </tfoot>
            )}
          </table>
        </DragScrollTable>
      </div>

      {/* Footer - Unified for both views. Replaced by the totals row above when totalRow is provided. */}
      {!totalRow && (
        <div className="px-4 py-2.5 border-t border-gray-200 bg-gray-50 flex items-center justify-between gap-4 rounded-b-lg">
          {/* Left Side: Row Dropdown */}
          <div className="flex items-center gap-2">
            <select
              value={itemsPerPage}
              onChange={(e) => onItemsPerPageChange(Number(e.target.value))}
              aria-label="Rows per page"
              className="border border-gray-300 rounded-md pl-2.5 pr-8 py-1 focus:outline-none focus:border-indigo-500 bg-white font-medium text-xs md:text-sm shadow-sm"
            >
              {[50, 100, 200, 300].map(val => (
                <option key={val} value={val}>{val}</option>
              ))}
            </select>
            <span className="text-[10px] md:text-sm text-gray-500 whitespace-nowrap font-medium hidden sm:inline">
              {totalResults > 0 ? ((currentPage - 1) * itemsPerPage) + 1 : 0}-{Math.min(currentPage * itemsPerPage, totalResults)} of {totalResults}
            </span>
          </div>

          {/* Right Side: Pagination Controls */}
          <div className="flex items-center gap-2 md:gap-4 text-gray-700">
            <button
              data-kbd-prev-page
              title="Previous page ( [ )"
              onClick={() => onPageChange(currentPage - 1)}
              disabled={currentPage === 1}
              className="p-1.5 md:px-2 md:py-1 border border-gray-300 rounded-md bg-white disabled:opacity-50 disabled:cursor-not-allowed hover:bg-gray-50 transition shadow-sm flex items-center justify-center text-indigo-600"
            >
              <ChevronLeft size={16} strokeWidth={2.5} />
            </button>
            <div className="flex items-center text-xs md:text-sm font-semibold text-gray-600">
              {currentPage} / {totalPages || 1}
            </div>
            <button
              data-kbd-next-page
              title="Next page ( ] )"
              onClick={() => onPageChange(currentPage + 1)}
              disabled={currentPage === totalPages || totalPages === 0}
              className="p-1.5 md:px-2 md:py-1 border border-gray-300 rounded-md bg-white disabled:opacity-50 disabled:cursor-not-allowed hover:bg-gray-50 transition shadow-sm flex items-center justify-center text-indigo-600"
            >
              <ChevronRight size={16} strokeWidth={2.5} />
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default DataTable;
