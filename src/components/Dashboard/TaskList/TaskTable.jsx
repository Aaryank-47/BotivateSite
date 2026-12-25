import React from "react";
import { FileText, Send, AlertTriangle } from "lucide-react";
import { formatDateToDDMMYY, formatDateTime, calcDelay } from "../../../utils/dateFormatters";
import {
  getPriorityColor,
  getStatusBadgeClass,
  getStatusText,
} from "./SubComponents";
import ExpandableText from "../shared/ExpandableText";
import DataTable from "../shared/DataTable";
import { TaskCard } from "./MobileCards";
import { TaskAccessCell } from "./TaskAccessCell";

const thClass =
  "px-3 py-2.5 text-xs font-semibold tracking-wider text-center text-gray-600 uppercase bg-gray-50 whitespace-nowrap border-b border-gray-200 overflow-hidden";

const tdClass =
  "px-3 py-2.5 text-sm text-gray-800 text-center align-middle border-b border-gray-100 overflow-hidden";

/** Fixed widths so every row lines up cleanly */
const COL = {
  select: { width: 120 },
  forward: { width: 100 },
  assignedBy: { width: 120 },
  member1: { width: 140 },
  member2: { width: 140 },
  timeRequired: { width: 110 },
  remarks: { width: 220 },
  taskNo: { width: 125 },
  givenDate: { width: 95 },
  postedBy: { width: 120 },
  takenFrom: { width: 120 },
  typeOfWork: { width: 150 },
  partyName: { width: 150 },
  systemName: { width: 160 },
  descriptionOfWork: { width: 260 },
  notes: { width: 160 },
  linkOfSystem: { width: 70 },
  attachmentFile: { width: 90 },
  priorityInCustomer: { width: 90 },
  expectedDateToClose: { width: 110 },
  status: { width: 130 },
};

function cellStyle(key, type) {
  let w = COL[key]?.width;
  if (key === "linkOfSystem" && type !== "completed") {
    w = 210;
  }
  if (key === "linkOfSystem" && type === "completed") {
    w = 210;
  }
  if (!w) return undefined;
  return {
    width: w,
    minWidth: w,
    maxWidth:
      key === "descriptionOfWork" || key === "notes" || key === "remarks"
        ? w + 80
        : key === "linkOfSystem"
        ? 250
        : w,
  };
}

function renderCell(column, task, type, isCompanyUser = false) {
  const key = column.key;
  const value = task[key];

  if (key === "linkOfSystem") {
    const tw = String(task.typeOfWork || "");
    const isSystemWork = /new\s*system/i.test(tw) || /existing\s*system/i.test(tw);
    if (type === "completed" || isSystemWork || task.systemLoginId || task.systemPassword) {
      return (
        <TaskAccessCell
          task={task}
          hideGitLink={isCompanyUser && type === "completed"}
        />
      );
    }
    const isValNA = !value || /^(na|n\/a|null|undefined|—|-)$/i.test(String(value).trim());
    if (isValNA) return <span className="text-gray-400">—</span>;
    return (
      <a
        href={value}
        target="_blank"
        rel="noopener noreferrer"
        title={value}
        className="font-medium text-blue-600 hover:underline"
      >
        Link
      </a>
    );
  }

  if (key === "attachmentFile") {
    if (!value) return <span className="text-gray-400">—</span>;
    return (
      <a
        href={value}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex items-center gap-1 font-medium text-blue-600 hover:underline"
      >
        <FileText className="w-3.5 h-3.5 flex-shrink-0" />
        View
      </a>
    );
  }

  if (["expectedDateToClose", "givenDate", "actualDate"].includes(key)) {
    return formatDateToDDMMYY(value) || (
      <span className="text-gray-400">—</span>
    );
  }

  if (key === "descriptionOfWork" || key === "notes") {
    if (!value) return <span className="text-gray-400">—</span>;
    if (key === "descriptionOfWork" && task.isRejected) {
      const match = typeof value === "string" ? value.match(/^(\[[^\]]+\])\s*(.*)$/) : null;
      if (match) {
        return (
          <div className="max-w-full overflow-hidden text-sm text-gray-900">
            <span className="inline-block px-1.5 py-0.5 mb-1 text-[10px] font-semibold rounded bg-rose-100 text-rose-700 border border-rose-200">
              {match[1]}
            </span>
            {match[2] ? (
              <div>
                <ExpandableText text={match[2]} />
              </div>
            ) : null}
          </div>
        );
      }
    }
    return (
      <div className="max-w-full overflow-hidden text-sm text-gray-900">
        <ExpandableText text={value} />
      </div>
    );
  }

  if (key === "priorityInCustomer") {
    if (!value) return <span className="text-gray-400">—</span>;
    return (
      <span
        className={`inline-flex px-2 py-0.5 text-xs font-medium rounded-full ${getPriorityColor(
          value
        )}`}
      >
        {value}
      </span>
    );
  }

  if (key === "taskNo") {
    return (
      <div className="flex flex-col items-center justify-center gap-1">
        <span className="font-semibold text-blue-600 whitespace-nowrap">
          {value || "—"}
        </span>
        {task.isRejected && (
          <span
            className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider rounded-md bg-rose-100 text-rose-700 border border-rose-300 shadow-2xs whitespace-nowrap"
            title={
              task.rejectedReason
                ? `Rejected Reason: ${task.rejectedReason}`
                : `Rejected from ${task.rejectType || "Testing"}`
            }
          >
            <AlertTriangle className="w-2.5 h-2.5 flex-shrink-0 text-rose-600" />
            {task.rejectType ? `${task.rejectType} Rejected` : "Rejected"}
          </span>
        )}
      </div>
    );
  }

  return value ? (
    <span className="block" title={String(value)}>
      {value}
    </span>
  ) : (
    <span className="text-gray-400">—</span>
  );
}

function EmptyDash() {
  return <span className="text-gray-400">—</span>;
}

export default function TaskTable({
  filteredTasks,
  filteredColumns,
  onUpdateRow,
  isTaskSelectable,
  isBulkEligible = () => false,
  selectedIds = null,
  onToggleSelect = () => {},
  onToggleSelectAll = () => {},
  allEligibleSelected = false,
  someSelected = false,
  hasEligible = false,
  bulkCompleting = false,
  isCompanyUser,
  isAdminUser,
  type,
  // eslint-disable-next-line no-unused-vars
  lastTaskRef, // legacy (infinite scroll) – no longer used, kept for signature compatibility
  canForwardRow,
  onForwardRow,
  forwardingId,
  canForward = false,
  // Pagination (forwarded to the shared DataTable)
  currentPage = 1,
  totalPages = 1,
  itemsPerPage = 50,
  onPageChange = () => {},
  onItemsPerPageChange = () => {},
  totalResults = 0,
}) {
  const showAssignmentCols = !isCompanyUser;
  const showSelect = !isCompanyUser && type === "pending";
  // Forward column only for admin/superadmin (canForward), not HOD/employees
  const showForward = !isCompanyUser && type === "pending" && canForward;

  const actionHeader = (
    <div className="flex items-center justify-center gap-2">
      <span>Action</span>
      {hasEligible && (
        <input
          type="checkbox"
          checked={allEligibleSelected}
          ref={(el) => {
            if (el) el.indeterminate = someSelected && !allEligibleSelected;
          }}
          onChange={onToggleSelectAll}
          onMouseDown={(e) => e.stopPropagation()}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.ctrlKey && !e.metaKey) {
              e.preventDefault()
              onToggleSelectAll()
            }
          }}
          disabled={bulkCompleting}
          title="Select all completable tasks on this page"
          className="w-4 h-4 text-blue-600 border-gray-300 rounded focus:ring-blue-500 cursor-pointer disabled:opacity-50"
        />
      )}
    </div>
  );

  const headers = [
    ...(showSelect ? [{ label: actionHeader, width: COL.select.width }] : []),
    ...(showForward ? [{ label: "Forward", width: COL.forward.width }] : []),
    ...(showAssignmentCols
      ? [
          { label: "Assigned By", width: COL.assignedBy.width },
          { label: "Assigned Member 1", width: COL.member1.width },
          { label: "Assigned Member 2", width: COL.member2.width },
          { label: "Time Required", width: COL.timeRequired.width },
          { label: "Remarks", width: COL.remarks.width },
        ]
      : []),
    ...filteredColumns.map((column) => ({
      label:
        column.key === "linkOfSystem"
          ? "Link / Access"
          : column.label,
      width:
        column.key === "linkOfSystem"
          ? 210
          : COL[column.key]?.width,
    })),
    ...(!isCompanyUser ? [{ label: "Status", width: COL.status.width }] : []),
    { label: "Planned Date", width: 150 },
    ...(type === "completed" ? [{ label: "Completed Date", width: 160 }] : []),
    { label: "Delay", width: 120 },
  ];

  const renderRow = (task) => {
    const isRejected = task.isRejected;
    const rowClass = isRejected
      ? "bg-rose-50/85 hover:bg-rose-100/90 border-b border-rose-200/80 transition-colors"
      : "hover:bg-gray-50/80 transition-colors";

    let isFirst = true;
    const getFirstCellClass = () => {
      if (isFirst) {
        isFirst = false;
        return isRejected ? " border-l-4 border-l-rose-500" : "";
      }
      return "";
    };

    return (
      <tr key={task.id} className={rowClass}>
        {showSelect && (
          <td
            className={`${tdClass} text-center align-middle${getFirstCellClass()}`}
            style={cellStyle("select", type)}
          >
            <div className="flex items-center justify-center gap-2">
              {isBulkEligible(task) ? (
                // Quick-completable types: select for the top bulk "Update" action (no per-row button)
                <input
                  type="checkbox"
                  checked={!!selectedIds && selectedIds.has(task.id)}
                  onChange={() => onToggleSelect(task)}
                  onMouseDown={(e) => e.stopPropagation()}
                  onKeyDown={(e) => {
                    // Enter ticks the focused checkbox (like Space)
                    if (e.key === "Enter" && !e.ctrlKey && !e.metaKey) {
                      e.preventDefault()
                      onToggleSelect(task)
                    }
                  }}
                  disabled={bulkCompleting}
                  title="Select to update (mark complete) in bulk"
                  className="w-4 h-4 text-blue-600 border-gray-300 rounded focus:ring-blue-500 cursor-pointer"
                />
              ) : (
                // System types (New System / System Actual / System Dummy): need the delivery form
                <button
                  type="button"
                  onClick={() => onUpdateRow?.(task)}
                  disabled={!isTaskSelectable(task)}
                  title={
                    isTaskSelectable(task)
                      ? "Update task"
                      : "Only the assigned owner can update this task"
                  }
                  className="px-3 py-1 text-xs font-semibold text-white bg-blue-600 rounded-md hover:bg-blue-700 disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  Update
                </button>
              )}
            </div>
          </td>
        )}

        {showForward && (
          <td
            className={`${tdClass} text-center align-middle${getFirstCellClass()}`}
            style={cellStyle("forward", type)}
          >
            <div className="flex items-center justify-center">
              {typeof canForwardRow === "function" &&
              canForwardRow(task) ? (
                <button
                  type="button"
                  onClick={() => onForwardRow?.(task)}
                  disabled={forwardingId === task.id}
                  className="inline-flex items-center justify-center gap-1 px-2.5 py-1 text-xs font-semibold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 rounded-md border border-indigo-100 transition disabled:opacity-50 whitespace-nowrap"
                  title={`Forward to ${
                    task.assignedMember2 || "Member 2"
                  }`}
                >
                  <Send className="w-3 h-3 flex-shrink-0" />
                  {forwardingId === task.id ? "…" : "Forward"}
                </button>
              ) : (
                <EmptyDash />
              )}
            </div>
          </td>
        )}

        {showAssignmentCols && (
          <>
            <td className={`${tdClass}${getFirstCellClass()}`} style={cellStyle("assignedBy", type)}>
              <span className="block">
                {task.assignedBy || <EmptyDash />}
              </span>
            </td>
            <td className={tdClass} style={cellStyle("member1", type)}>
              <span className="block">
                {task.assignedMember1 || <EmptyDash />}
              </span>
            </td>
            <td className={tdClass} style={cellStyle("member2", type)}>
              <span className="block">
                {task.assignedMember2 || <EmptyDash />}
              </span>
            </td>
            <td className={tdClass} style={cellStyle("timeRequired", type)}>
              <span className="whitespace-nowrap">
                {task.timeRequired ? (
                  formatDateToDDMMYY(task.timeRequired)
                ) : (
                  <EmptyDash />
                )}
              </span>
            </td>
            <td className={tdClass} style={cellStyle("remarks", type)}>
              {task.isRejected ? (
                <div className="flex flex-col items-center justify-center gap-1.5 py-1 px-1">
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 text-[10px] font-bold uppercase rounded-full bg-rose-100 text-rose-700 border border-rose-300 shadow-2xs whitespace-nowrap">
                    <AlertTriangle className="w-3 h-3 text-rose-500 flex-shrink-0" />
                    {task.rejectType ? `${task.rejectType} Issue` : "Testing Issue"}
                  </span>
                  {task.rejectedReason ? (
                    <div className="w-full text-xs font-semibold text-rose-950 bg-white/95 px-2.5 py-1.5 rounded-md border border-rose-200 shadow-2xs text-center">
                      <span className="text-[10px] font-bold uppercase text-rose-600 block tracking-wider mb-0.5">
                        Rejected Reason
                      </span>
                      <ExpandableText text={task.rejectedReason} />
                    </div>
                  ) : (
                    <span className="text-[11px] italic text-rose-600">
                      Reason not specified
                    </span>
                  )}
                  {task.rawRemarks && task.rawRemarks !== task.rejectedReason && (
                    <span className="text-[11px] text-gray-600 border-t border-rose-200/60 pt-0.5 max-w-full text-center">
                      <span className="font-medium text-gray-500">Note: </span>
                      <ExpandableText text={task.rawRemarks} />
                    </span>
                  )}
                </div>
              ) : task.remarks ? (
                <ExpandableText text={task.remarks} />
              ) : (
                <EmptyDash />
              )}
            </td>
          </>
        )}

        {filteredColumns.map((column) => (
          <td
            key={column.key}
            className={`${tdClass}${getFirstCellClass()}`}
            style={cellStyle(column.key, type)}
          >
            {renderCell(column, task, type, isCompanyUser)}
          </td>
        ))}

      {!isCompanyUser && (
        <td className={tdClass} style={cellStyle("status", type)}>
          <span
            className={`inline-flex px-2 py-0.5 text-xs font-medium rounded-full whitespace-nowrap ${getStatusBadgeClass(
              task
            )}`}
          >
            {getStatusText(task)}
          </span>
        </td>
      )}
        <td className={tdClass} style={{ width: 150, minWidth: 150 }}>
          <span className="whitespace-nowrap">
            {task.timeRequired ? task.timeRequired : <EmptyDash />}
          </span>
        </td>
        {type === "completed" && (
          <td className={tdClass} style={{ width: 160, minWidth: 160 }}>
            <span className="whitespace-nowrap">
              {task.completedAtRaw ? formatDateTime(task.completedAtRaw) : <EmptyDash />}
            </span>
          </td>
        )}
        <td className={tdClass} style={{ width: 120, minWidth: 120 }}>
          {(() => {
            if (!task.expectedDateRaw && !task.timeRequired) return <EmptyDash />;
            const plannedRaw = task.expectedDateRaw || task.timeRequired;
            const actual = task.completedAtRaw;
            const delay = task.uiStatus === "completed" && !actual ? null : calcDelay(plannedRaw, actual);
            if (!delay) return <EmptyDash />;
            return (
              <span className={`inline-flex px-2 py-0.5 text-xs font-medium rounded-full whitespace-nowrap ${delay.overdue ? "bg-red-100 text-red-800" : "bg-green-100 text-green-800"}`}>
                {delay.text}
              </span>
            );
          })()}
        </td>
    </tr>
  );
};

  const renderCard = (task) => (
    <TaskCard
      key={task.id}
      task={task}
      filteredColumns={filteredColumns}
      onUpdateRow={onUpdateRow}
      isTaskSelectable={isTaskSelectable}
      isBulkEligible={isBulkEligible}
      selectedIds={selectedIds}
      onToggleSelect={onToggleSelect}
      bulkCompleting={bulkCompleting}
      isCompanyUser={isCompanyUser}
      type={type}
      canForwardRow={canForwardRow}
      onForwardRow={onForwardRow}
      forwardingId={forwardingId}
    />
  );

  return (
    <DataTable
      headers={headers}
      data={filteredTasks}
      renderRow={renderRow}
      renderCard={renderCard}
      minWidth={type === "completed" ? "min-w-[2020px]" : "min-w-[1920px]"}
      currentPage={currentPage}
      totalPages={totalPages}
      itemsPerPage={itemsPerPage}
      onPageChange={onPageChange}
      onItemsPerPageChange={onItemsPerPageChange}
      totalResults={totalResults}
    />
  );
}
