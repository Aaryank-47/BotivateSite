import { Fragment, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { FileText, Download, User, Layers, Info, X, Maximize2 } from "lucide-react";
import { SOURCES } from "./pcData";
import { SourceChip, PctBar, TaskTable } from "./pcUi";
import { exportDetailPDF, exportUsersPDF, exportUsersCSV, exportSystemsPDF, exportSystemsCSV } from "./pcReports";
import { NO_SYSTEM_KEY } from "./pcData";

/**
 * User-wise or System-wise summary with drill-down.
 * kind: "user" | "system"
 */
export default function GroupView({ kind, buckets, reportBuckets, from, onSaveRemark, onOpenFollowup, onCompleteTask, completingKeys }) {
  const [openKey, setOpenKey] = useState(null);
  const isUser = kind === "user";

  // The detail PDF uses the unfiltered bucket so it always lists every task type.
  const downloadDetail = (b, k = kind) =>
    exportDetailPDF(reportBuckets?.find((x) => x.key === b.key) || b, { kind: k, from });

  const exportAllPDF = () => (isUser ? exportUsersPDF(buckets, { from }) : exportSystemsPDF(buckets, { from }));
  const exportAllCSV = () => (isUser ? exportUsersCSV(buckets) : exportSystemsCSV(buckets));

  // Both User-wise and System-wise open a popup with the tasks.
  const popupBucket = openKey ? buckets.find((b) => b.key === openKey) : null;

  const noSystem = !isUser ? buckets.find((b) => b.key === NO_SYSTEM_KEY) : null;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
        <p className="text-sm font-semibold text-slate-700">
          {isUser ? `${buckets.length} people` : `${buckets.filter((b) => b.key !== NO_SYSTEM_KEY).length} systems`}
          <span className="ml-2 font-normal text-slate-400">· click a row to open its tasks</span>
        </p>
        <div className="flex gap-2">
          <button type="button" onClick={exportAllCSV} className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100">
            <Download className="h-3.5 w-3.5" /> CSV
          </button>
          <button type="button" onClick={exportAllPDF} className="inline-flex items-center gap-1.5 rounded-lg bg-red-500 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-600">
            <FileText className="h-3.5 w-3.5" /> {isUser ? "User-wise report" : "System-wise report"}
          </button>
        </div>
      </div>

      {noSystem && noSystem.pending > 0 && (
        <div className="mx-4 mt-3 flex items-start gap-2 rounded-lg border border-amber-100 bg-amber-50 px-3 py-2 text-xs text-amber-800">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>
            <b>{noSystem.pending}</b> pending tasks are not linked to any system (Weekly, MIS, and older Delegation / Checklist tasks).
            New Delegation and Checklist tasks can pick a system in their form.
          </span>
        </div>
      )}

      <div className="min-h-0 flex-1 overflow-auto">
        <table className="w-full min-w-[900px] border-collapse">
          <thead className="sticky top-0 z-10 border-b border-gray-200 bg-gray-50 shadow-sm">
            <tr className="text-xs font-semibold uppercase tracking-wider text-gray-700">
              <th className="w-8 px-3 py-2.5" />
              <th className="px-3 py-2.5 text-left">{isUser ? "Person" : "System"}</th>
              <th className="px-3 py-2.5">Pending</th>
              <th className="px-3 py-2.5">Overdue</th>
              <th className="px-3 py-2.5">{isUser ? "Avg delay" : "Max delay"}</th>
              <th className="px-3 py-2.5">Completed</th>
              <th className="px-3 py-2.5">On-time</th>
              <th className="px-3 py-2.5 text-left">Pending by source</th>
              <th className="px-3 py-2.5">Report</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-200 bg-white">
            {buckets.length === 0 && (
              <tr>
                <td colSpan={9} className="px-4 py-10 text-center text-sm text-slate-400">No records found.</td>
              </tr>
            )}
            {buckets.map((b) => {
              const open = openKey === b.key;
              return (
                <Fragment key={b.key}>
                  <tr
                    onClick={() => setOpenKey(open ? null : b.key)}
                    className={`cursor-pointer text-center text-sm transition ${open ? "bg-sky-50/60" : "hover:bg-slate-50"}`}
                  >
                    <td className="px-3 py-3 text-slate-400">
                      <Maximize2 className="h-3.5 w-3.5" />
                    </td>
                    <td className="px-3 py-3 text-left">
                      <div className="flex items-center gap-2">
                        <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${isUser ? "bg-indigo-100 text-indigo-600" : b.key === NO_SYSTEM_KEY ? "bg-slate-100 text-slate-400" : "bg-sky-100 text-sky-600"}`}>
                          {isUser ? <User className="h-3.5 w-3.5" /> : <Layers className="h-3.5 w-3.5" />}
                        </span>
                        <div className="min-w-0">
                          <p className={`font-semibold ${b.key === NO_SYSTEM_KEY ? "italic text-slate-500" : "text-slate-800"}`}>{b.name}</p>
                          {!isUser && b.key !== NO_SYSTEM_KEY && (
                            <p className="text-xs text-slate-500">
                              {b.party}
                              {b.people.length > 0 && <span className="text-slate-400"> · {b.people.slice(0, 3).join(", ")}{b.people.length > 3 ? ` +${b.people.length - 3}` : ""}</span>}
                            </p>
                          )}
                        </div>
                      </div>
                    </td>
                    <td className="px-3 py-3 font-semibold text-slate-800">{b.pending}</td>
                    <td className="px-3 py-3">
                      <span className={b.overdue ? "font-semibold text-red-600" : "text-slate-400"}>{b.overdue}</span>
                    </td>
                    <td className="px-3 py-3 text-slate-600">
                      {(isUser ? b.avgDelay : b.maxDelay) ? `${isUser ? b.avgDelay : b.maxDelay}d` : "—"}
                    </td>
                    <td className="px-3 py-3 text-slate-700">{b.completed}</td>
                    <td className="px-3 py-3"><PctBar pct={b.onTimePct} /></td>
                    <td className="px-3 py-3 text-left">
                      <div className="flex flex-wrap gap-1">
                        {SOURCES.filter((s) => b.bySource[s.key]).map((s) => (
                          <SourceChip key={s.key} source={s.key} n={b.bySource[s.key]} />
                        ))}
                      </div>
                    </td>
                    <td className="px-3 py-3">
                      <button
                        type="button"
                        title="Download this report as PDF"
                        onClick={(e) => {
                          e.stopPropagation();
                          downloadDetail(b);
                        }}
                        className="rounded-lg p-1.5 text-red-500 ring-1 ring-red-100 transition hover:bg-red-50"
                      >
                        <FileText className="h-4 w-4" />
                      </button>
                    </td>
                  </tr>
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>

      {popupBucket && (
        <UserTasksModal
          bucket={popupBucket}
          kind={kind}
          from={from}
          onDownload={() => downloadDetail(popupBucket, kind)}
          onSaveRemark={onSaveRemark}
          onOpenFollowup={onOpenFollowup}
          onCompleteTask={onCompleteTask}
          completingKeys={completingKeys}
          onClose={() => setOpenKey(null)}
        />
      )}
    </div>
  );
}

function UserTasksModal({ bucket: b, kind, onDownload, onSaveRemark, onOpenFollowup, onCompleteTask, completingKeys, onClose }) {
  // Esc is handled app-wide by utils/keyboardManager (it presses the data-modal-close button).
  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, []);

  const isUser = kind === "user";
  const stats = [
    { label: "Pending", value: b.pending, cls: "text-slate-800" },
    { label: "Overdue", value: b.overdue, cls: b.overdue ? "text-red-600" : "text-slate-400" },
    { label: isUser ? "Avg delay" : "Max delay", value: (isUser ? b.avgDelay : b.maxDelay) ? `${isUser ? b.avgDelay : b.maxDelay}d` : "—", cls: "text-slate-700" },
    { label: "Completed", value: b.completed, cls: "text-emerald-600" },
  ];

  return createPortal(
    <div
      className="fixed inset-0 z-[1000] flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
      role="dialog"
      aria-modal="true"
    >
      <div className="flex max-h-[90vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
          <div className="flex min-w-0 items-center gap-3">
            <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${isUser ? "bg-indigo-100 text-indigo-600" : "bg-sky-100 text-sky-600"}`}>
              {isUser ? <User className="h-5 w-5" /> : <Layers className="h-5 w-5" />}
            </span>
            <div className="min-w-0">
              <p className="truncate text-lg font-semibold text-slate-800">{b.name}</p>
              {!isUser && b.party && <p className="truncate text-xs text-slate-500">{b.party}</p>}
              <div className="mt-0.5 flex flex-wrap items-center gap-1">
                {SOURCES.filter((s) => b.bySource[s.key]).map((s) => (
                  <SourceChip key={s.key} source={s.key} n={b.bySource[s.key]} />
                ))}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-4">
            {stats.map((s) => (
              <div key={s.label} className="text-center">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">{s.label}</p>
                <p className={`text-base font-bold ${s.cls}`}>{s.value}</p>
              </div>
            ))}
            <div className="text-center">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">On-time</p>
              <PctBar pct={b.onTimePct} />
            </div>
            <button
              type="button"
              onClick={onDownload}
              className="inline-flex items-center gap-1.5 rounded-lg bg-red-500 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-600"
            >
              <FileText className="h-3.5 w-3.5" /> PDF
            </button>
            <button
              type="button"
              onClick={onClose}
              data-modal-close
              title="Close (Esc)"
              className="rounded-lg p-1.5 text-slate-500 transition hover:bg-slate-100 hover:text-slate-800"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>
        <div className="flex min-h-0 flex-1 flex-col">
          {b.pendingRows.length ? (
            <TaskTable
              rows={b.pendingRows}
              onSaveRemark={onSaveRemark}
              onOpenFollowup={onOpenFollowup}
              onCompleteTask={onCompleteTask}
              completingKeys={completingKeys}
              hidePerson={isUser}
            />
          ) : (
            <p className="px-4 py-10 text-center text-sm text-slate-400">No pending tasks</p>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
