"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import {
  CalendarOff,
  CheckCircle2,
  XCircle,
  ArrowRightLeft,
  RefreshCw,
  Search,
  X,
  Loader2,
  AlertTriangle,
  Building2,
  History,
} from "lucide-react";
import {
  fetchLeaveApplications,
  fetchTransferCounts,
  fetchTransfersForLeave,
  fetchTasksForLeave,
  fetchTransferTargets,
  setLeaveStatus,
  transferLeaveTasks,
  formatLeaveDate,
  resolveUserId,
  todayKey,
  TASK_SOURCE_LABELS,
} from "../../../services/leaveApi";
import { publishCount } from "../../../utils/sidebarCounts";

const STATUS_STYLE = {
  Pending: "bg-amber-50 text-amber-700 border-amber-200",
  Approved: "bg-green-50 text-green-700 border-green-200",
  Rejected: "bg-red-50 text-red-700 border-red-200",
  Cancelled: "bg-gray-100 text-gray-600 border-gray-200",
};

const SOURCE_STYLE = {
  party: "bg-indigo-50 text-indigo-700",
  subtask: "bg-violet-50 text-violet-700",
  delegation: "bg-amber-50 text-amber-800",
  checklist: "bg-cyan-50 text-cyan-800",
  weekly_call: "bg-sky-50 text-sky-700",
  mis: "bg-emerald-50 text-emerald-700",
};

function StatusPill({ status }) {
  return (
    <span
      className={`inline-block px-2.5 py-0.5 text-xs font-semibold border rounded-full ${
        STATUS_STYLE[status] || STATUS_STYLE.Cancelled
      }`}
    >
      {status}
    </span>
  );
}

const personName = (u, fallback = "—") => u?.name || u?.username || fallback;

/* =============================== page =============================== */

export default function LeaveApprovals({ user, userFilterData }) {
  const myId = useMemo(() => resolveUserId(user, userFilterData), [user, userFilterData]);
  const [rows, setRows] = useState([]);
  const [counts, setCounts] = useState({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [statusFilter, setStatusFilter] = useState("Pending");
  const [onlyMine, setOnlyMine] = useState(false);
  const [search, setSearch] = useState("");
  const [openLeave, setOpenLeave] = useState(null);
  const [busyId, setBusyId] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const data = await fetchLeaveApplications();
      setRows(data);
      setCounts(await fetchTransferCounts(data.map((r) => r.id)));
      publishCount("leave-approvals", data.filter((r) => r.status === "Pending").length);
    } catch (e) {
      setError(e?.message || "Could not load leave applications.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (statusFilter !== "All" && r.status !== statusFilter) return false;
      if (onlyMine && Number(r.approver_id) !== Number(myId)) return false;
      if (!q) return true;
      return [r.employee_name, r.reason, r.request_type, personName(r.approver, "")]
        .join(" ")
        .toLowerCase()
        .includes(q);
    });
  }, [rows, statusFilter, onlyMine, search, myId]);

  const tally = useMemo(() => {
    const t = { Pending: 0, Approved: 0, Rejected: 0, Cancelled: 0, All: rows.length };
    rows.forEach((r) => (t[r.status] = (t[r.status] || 0) + 1));
    return t;
  }, [rows]);

  const decide = async (leave, status) => {
    let remarks = null;
    if (status === "Rejected") {
      remarks = window.prompt(`Reason for rejecting ${leave.employee_name}'s leave (optional):`, "");
      if (remarks === null) return;
    }
    setBusyId(leave.id);
    try {
      const updated = await setLeaveStatus(leave.id, status, { decidedBy: myId, remarks });
      setRows((prev) => prev.map((r) => (r.id === leave.id ? { ...r, ...updated } : r)));
      setOpenLeave((o) => (o && o.id === leave.id ? { ...o, ...updated } : o));
      publishCount(
        "leave-approvals",
        rows.filter((r) => (r.id === leave.id ? status : r.status) === "Pending").length
      );
    } catch (e) {
      alert(e?.message || "Could not update the leave.");
    } finally {
      setBusyId(null);
    }
  };

  const today = todayKey();

  return (
    <div className="space-y-5">
      {/* header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex items-center justify-center w-11 h-11 rounded-xl bg-indigo-50 text-indigo-600">
            <CalendarOff className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-gray-900">Leave Approvals</h1>
            <p className="text-sm text-gray-500">
              Approve leave requests and transfer the tasks that fall in the leave period.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={load}
          className="inline-flex items-center gap-2 px-3 py-2 text-sm font-medium text-gray-700 bg-white border border-gray-200 rounded-xl hover:bg-gray-50"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} /> Refresh
        </button>
      </div>

      {/* filters */}
      <div className="flex flex-wrap items-center gap-2 p-3 bg-white border border-gray-100 shadow-sm rounded-2xl">
        {["Pending", "Approved", "Rejected", "Cancelled", "All"].map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => setStatusFilter(s)}
            className={`px-3 py-1.5 text-sm font-medium rounded-full border transition-colors ${
              statusFilter === s
                ? "bg-indigo-600 text-white border-indigo-600"
                : "bg-white text-gray-700 border-gray-200 hover:bg-gray-50"
            }`}
          >
            {s} <span className="ml-1 opacity-75">{tally[s] || 0}</span>
          </button>
        ))}
        <label className="flex items-center gap-2 ml-2 text-sm text-gray-700 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={onlyMine}
            onChange={(e) => setOnlyMine(e.target.checked)}
            className="w-4 h-4 rounded"
          />
          Sent to me for approval
        </label>
        <div className="relative ml-auto">
          <Search className="absolute w-4 h-4 text-gray-400 -translate-y-1/2 left-3 top-1/2" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name / reason"
            className="py-2 pr-3 text-sm border border-gray-200 rounded-xl pl-9 focus:ring-2 focus:ring-indigo-500 focus:outline-none"
          />
        </div>
      </div>

      {error && (
        <div className="flex items-start gap-2 p-3 text-sm text-red-700 border border-red-200 rounded-xl bg-red-50">
          <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" /> {error}
        </div>
      )}

      {/* table */}
      <div className="overflow-x-auto bg-white border border-gray-100 shadow-sm rounded-2xl">
        <table className="min-w-full text-sm">
          <thead className="text-xs font-semibold tracking-wide text-left text-gray-500 uppercase bg-gray-50">
            <tr>
              <th className="px-4 py-3">Employee</th>
              <th className="px-4 py-3">Type</th>
              <th className="px-4 py-3">Leave dates</th>
              <th className="px-4 py-3 text-center">Days</th>
              <th className="px-4 py-3">Reason</th>
              <th className="px-4 py-3">Senior</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {loading && rows.length === 0 ? (
              <tr>
                <td colSpan={8} className="px-4 py-10 text-center text-gray-500">
                  Loading leave applications…
                </td>
              </tr>
            ) : filtered.length === 0 ? (
              <tr>
                <td colSpan={8} className="px-4 py-10 text-center text-gray-500">
                  No leave applications here.
                </td>
              </tr>
            ) : (
              filtered.map((r) => {
                const onLeaveNow = r.status === "Approved" && r.start_date <= today && r.end_date >= today;
                return (
                  <tr
                    key={r.id}
                    className="cursor-pointer hover:bg-indigo-50/40"
                    onClick={() => setOpenLeave(r)}
                  >
                    <td className="px-4 py-3">
                      <p className="font-semibold text-indigo-700 hover:underline">{r.employee_name}</p>
                      <p className="text-xs text-gray-500">
                        Applied {formatLeaveDate(r.created_at)}
                        {onLeaveNow && (
                          <span className="ml-2 px-1.5 py-0.5 rounded bg-rose-50 text-rose-700 font-semibold">
                            On leave today
                          </span>
                        )}
                      </p>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">{r.request_type}</td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      {formatLeaveDate(r.start_date)}
                      {r.end_date !== r.start_date && <> → {formatLeaveDate(r.end_date)}</>}
                    </td>
                    <td className="px-4 py-3 text-center">{Number(r.number_of_days)}</td>
                    <td className="max-w-[240px] px-4 py-3">
                      <p className="truncate" title={r.reason}>
                        {r.reason}
                      </p>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">{personName(r.approver)}</td>
                    <td className="px-4 py-3">
                      <StatusPill status={r.status} />
                      {counts[r.id] > 0 && (
                        <p className="mt-1 text-xs text-gray-500">{counts[r.id]} task(s) transferred</p>
                      )}
                    </td>
                    <td className="px-4 py-3" onClick={(e) => e.stopPropagation()}>
                      <div className="flex justify-end gap-2">
                        {r.status === "Pending" && (
                          <>
                            <button
                              type="button"
                              disabled={busyId === r.id}
                              onClick={() => decide(r, "Approved")}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-white bg-green-600 rounded-lg hover:bg-green-700 disabled:opacity-60"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" /> Approve
                            </button>
                            <button
                              type="button"
                              disabled={busyId === r.id}
                              onClick={() => decide(r, "Rejected")}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-red-700 bg-red-50 border border-red-200 rounded-lg hover:bg-red-100 disabled:opacity-60"
                            >
                              <XCircle className="w-3.5 h-3.5" /> Reject
                            </button>
                          </>
                        )}
                        {(r.status === "Pending" || r.status === "Approved") && (
                          <button
                            type="button"
                            onClick={() => setOpenLeave(r)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-indigo-700 bg-indigo-50 border border-indigo-200 rounded-lg hover:bg-indigo-100"
                          >
                            <ArrowRightLeft className="w-3.5 h-3.5" /> Task Transfer
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {openLeave && (
        <LeaveTasksPanel
          leave={openLeave}
          myId={myId}
          onClose={() => setOpenLeave(null)}
          onDecide={decide}
          busy={busyId === openLeave.id}
          onTransferred={(n) =>
            setCounts((c) => ({ ...c, [openLeave.id]: (c[openLeave.id] || 0) + n }))
          }
        />
      )}
    </div>
  );
}

/* ====================== leave → tasks + transfer panel ====================== */

function LeaveTasksPanel({ leave, myId, onClose, onDecide, busy, onTransferred }) {
  const [tasks, setTasks] = useState([]);
  const [warnings, setWarnings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [targets, setTargets] = useState([]);
  const [selected, setSelected] = useState(() => new Set());
  const [toUser, setToUser] = useState("");
  const [showOverdue, setShowOverdue] = useState(true);
  const [sourceFilter, setSourceFilter] = useState("all");
  const [transferring, setTransferring] = useState(false);
  const [message, setMessage] = useState(null);
  const [history, setHistory] = useState([]);

  const canTransfer = leave.status === "Pending" || leave.status === "Approved";

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [{ tasks: list, warnings: w }, hist] = await Promise.all([
        fetchTasksForLeave({
          userId: leave.user_id,
          userNames: [leave.employee_name, leave.applicant?.name, leave.applicant?.username],
          startDate: leave.start_date,
          endDate: leave.end_date,
        }),
        fetchTransfersForLeave(leave.id),
      ]);
      setTasks(list);
      setWarnings(w);
      setHistory(hist);
      setSelected(new Set());
    } finally {
      setLoading(false);
    }
  }, [leave.id, leave.user_id, leave.start_date, leave.end_date, leave.employee_name, leave.applicant]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    fetchTransferTargets()
      .then((rows) => setTargets(rows.filter((u) => Number(u.id) !== Number(leave.user_id))))
      .catch(() => setTargets([]));
  }, [leave.user_id]);

  const visible = useMemo(
    () =>
      tasks.filter(
        (t) =>
          (showOverdue || t.bucket === "inLeave") &&
          (sourceFilter === "all" || t.source === sourceFilter)
      ),
    [tasks, showOverdue, sourceFilter]
  );

  const bySource = useMemo(() => {
    const m = {};
    tasks.forEach((t) => (m[t.source] = (m[t.source] || 0) + 1));
    return m;
  }, [tasks]);

  const byParty = useMemo(() => {
    const m = new Map();
    visible.forEach((t) => m.set(t.party || "—", (m.get(t.party || "—") || 0) + 1));
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [visible]);

  const allVisibleSelected = visible.length > 0 && visible.every((t) => selected.has(t.key));
  const toggleAll = () =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (allVisibleSelected) visible.forEach((t) => next.delete(t.key));
      else visible.forEach((t) => next.add(t.key));
      return next;
    });
  const toggle = (key) =>
    setSelected((prev) => {
      const next = new Set(prev);
      next.has(key) ? next.delete(key) : next.add(key);
      return next;
    });

  const doTransfer = async () => {
    setMessage(null);
    const picked = tasks.filter((t) => selected.has(t.key));
    if (!picked.length) return setMessage({ type: "error", text: "Select at least one task." });
    if (!toUser) return setMessage({ type: "error", text: "Choose who should get these tasks." });
    const target = targets.find((u) => String(u.id) === String(toUser));
    if (
      !window.confirm(
        `Transfer ${picked.length} task(s) from ${leave.employee_name} to ${personName(target)}?`
      )
    )
      return;
    setTransferring(true);
    try {
      const { done, failed } = await transferLeaveTasks({
        leaveId: leave.id,
        tasks: picked,
        fromUserId: leave.user_id,
        toUserId: toUser,
        byUserId: myId,
      });
      if (done.length) onTransferred?.(done.length);
      setMessage(
        failed.length
          ? {
              type: "error",
              text: `${done.length} transferred, ${failed.length} failed: ${failed
                .slice(0, 3)
                .map((f) => `${f.task.ref} (${f.error})`)
                .join("; ")}`,
            }
          : { type: "ok", text: `${done.length} task(s) transferred to ${personName(target)}.` }
      );
      await load();
    } catch (e) {
      setMessage({ type: "error", text: e?.message || "Transfer failed." });
    } finally {
      setTransferring(false);
    }
  };

  return createPortal(
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-3 bg-black/50">
      <div className="flex flex-col w-full max-w-6xl max-h-[94vh] bg-white rounded-2xl shadow-2xl">
        {/* header */}
        <div className="flex flex-wrap items-start justify-between gap-3 px-5 py-4 text-white bg-gradient-to-r from-indigo-600 to-sky-500 rounded-t-2xl">
          <div>
            <h2 className="text-lg font-bold">
              {leave.employee_name} · {leave.request_type}
            </h2>
            <p className="text-sm text-indigo-100">
              {formatLeaveDate(leave.start_date)}
              {leave.end_date !== leave.start_date && <> → {formatLeaveDate(leave.end_date)}</>} ·{" "}
              {Number(leave.number_of_days)} day(s) · Senior: {personName(leave.approver)}
            </p>
            <p className="mt-1 text-sm text-white/90">Reason: {leave.reason}</p>
            {leave.admin_remarks && (
              <p className="text-sm text-white/90">Admin remarks: {leave.admin_remarks}</p>
            )}
          </div>
          <div className="flex items-center gap-2">
            <span className="px-2.5 py-1 text-xs font-semibold bg-white/20 rounded-full">
              {leave.status}
            </span>
            {leave.status === "Pending" && (
              <>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => onDecide(leave, "Approved")}
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-green-700 bg-white rounded-lg hover:bg-green-50 disabled:opacity-60"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" /> Approve
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => onDecide(leave, "Rejected")}
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-red-700 bg-white rounded-lg hover:bg-red-50 disabled:opacity-60"
                >
                  <XCircle className="w-3.5 h-3.5" /> Reject
                </button>
              </>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg hover:bg-white/20"
              aria-label="Close"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="flex-1 p-5 space-y-4 overflow-y-auto">
          {/* summary chips */}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setSourceFilter("all")}
              className={`px-3 py-1.5 text-xs font-semibold rounded-full border ${
                sourceFilter === "all"
                  ? "bg-gray-900 text-white border-gray-900"
                  : "bg-white text-gray-700 border-gray-200"
              }`}
            >
              All tasks {tasks.length}
            </button>
            {Object.entries(TASK_SOURCE_LABELS).map(([k, label]) =>
              bySource[k] ? (
                <button
                  key={k}
                  type="button"
                  onClick={() => setSourceFilter(k)}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-full border ${
                    sourceFilter === k
                      ? "bg-gray-900 text-white border-gray-900"
                      : `${SOURCE_STYLE[k]} border-transparent`
                  }`}
                >
                  {label} {bySource[k]}
                </button>
              ) : null
            )}
            <label className="flex items-center gap-2 ml-auto text-sm text-gray-700 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={showOverdue}
                onChange={(e) => setShowOverdue(e.target.checked)}
                className="w-4 h-4 rounded"
              />
              Also show pending tasks due before the leave
            </label>
          </div>

          {byParty.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 text-xs text-gray-600">
              <Building2 className="w-4 h-4 text-gray-400" />
              <span className="font-semibold">Party / Company:</span>
              {byParty.map(([p, n]) => (
                <span key={p} className="px-2 py-0.5 bg-gray-100 rounded-full">
                  {p} · {n}
                </span>
              ))}
            </div>
          )}

          {warnings.length > 0 && (
            <div className="p-3 text-xs text-amber-800 border border-amber-200 rounded-xl bg-amber-50">
              Some lists could not load: {warnings.join(" | ")}
            </div>
          )}

          {/* tasks table */}
          <div className="overflow-x-auto border border-gray-100 rounded-xl">
            <table className="min-w-full text-sm">
              <thead className="text-xs font-semibold text-left text-gray-500 uppercase bg-gray-50">
                <tr>
                  <th className="w-10 px-3 py-2.5">
                    <input
                      type="checkbox"
                      checked={allVisibleSelected}
                      onChange={toggleAll}
                      disabled={!canTransfer || visible.length === 0}
                      className="w-4 h-4 rounded"
                    />
                  </th>
                  <th className="px-3 py-2.5">System</th>
                  <th className="px-3 py-2.5">Task</th>
                  <th className="px-3 py-2.5">Party / Company</th>
                  <th className="px-3 py-2.5">Due date</th>
                  <th className="px-3 py-2.5">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {loading ? (
                  <tr>
                    <td colSpan={6} className="px-3 py-10 text-center text-gray-500">
                      <Loader2 className="inline w-4 h-4 mr-2 animate-spin" />
                      Loading {leave.employee_name}'s tasks…
                    </td>
                  </tr>
                ) : visible.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-3 py-10 text-center text-gray-500">
                      No open tasks of {leave.employee_name} in this leave period.
                    </td>
                  </tr>
                ) : (
                  visible.map((t) => (
                    <tr
                      key={t.key}
                      className={`${selected.has(t.key) ? "bg-indigo-50/60" : "hover:bg-gray-50"} ${
                        canTransfer ? "cursor-pointer" : ""
                      }`}
                      onClick={() => canTransfer && toggle(t.key)}
                    >
                      <td className="px-3 py-2.5">
                        <input
                          type="checkbox"
                          checked={selected.has(t.key)}
                          onChange={() => toggle(t.key)}
                          onClick={(e) => e.stopPropagation()}
                          disabled={!canTransfer}
                          className="w-4 h-4 rounded"
                        />
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <span
                          className={`px-2 py-0.5 text-xs font-semibold rounded-full ${SOURCE_STYLE[t.source]}`}
                        >
                          {TASK_SOURCE_LABELS[t.source]}
                        </span>
                        {t.role === "Member 2" && (
                          <span className="block mt-1 text-[11px] text-gray-500">as Member 2</span>
                        )}
                      </td>
                      <td className="max-w-[380px] px-3 py-2.5">
                        <p className="text-xs font-semibold text-gray-500">{t.ref}</p>
                        <p className="text-gray-900 line-clamp-2" title={t.title}>
                          {t.title}
                        </p>
                        {t.system && <p className="text-xs text-gray-500">System: {t.system}</p>}
                      </td>
                      <td className="px-3 py-2.5">{t.party || "—"}</td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        {formatLeaveDate(t.dueDate)}
                        <span
                          className={`block mt-0.5 text-[11px] font-semibold ${
                            t.bucket === "overdue" ? "text-red-600" : "text-indigo-600"
                          }`}
                        >
                          {t.bucket === "overdue" ? "Due before leave" : "Due in leave"}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap">{t.status}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <p className="text-xs text-gray-500">
            Checklist, Weekly Call and MIS tasks are recurring: only the leave-period dates are moved,
            the recurring task itself stays with {leave.employee_name}. Dates that are not generated yet
            appear here once they are created — open this leave again to transfer them.
          </p>

          {/* history */}
          {history.length > 0 && (
            <div className="p-3 border border-gray-100 rounded-xl bg-gray-50">
              <p className="flex items-center gap-2 mb-2 text-sm font-semibold text-gray-700">
                <History className="w-4 h-4" /> Already transferred ({history.length})
              </p>
              <ul className="space-y-1 overflow-y-auto text-xs text-gray-600 max-h-40">
                {history.map((h) => (
                  <li key={h.id}>
                    <b>{TASK_SOURCE_LABELS[h.task_source] || h.task_source}</b> {h.task_ref}
                    {h.party_name ? ` · ${h.party_name}` : ""} → <b>{personName(h.to_user)}</b>
                    <span className="text-gray-400">
                      {" "}
                      by {personName(h.by_user)} on {formatLeaveDate(h.transferred_at)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        {/* transfer bar */}
        <div className="flex flex-wrap items-center gap-3 px-5 py-3 border-t border-gray-200">
          {message && (
            <p
              className={`text-sm ${message.type === "ok" ? "text-green-700" : "text-red-700"} basis-full`}
            >
              {message.text}
            </p>
          )}
          {canTransfer ? (
            <>
              <span className="text-sm text-gray-600">
                <b>{selected.size}</b> selected
              </span>
              <select
                value={toUser}
                onChange={(e) => setToUser(e.target.value)}
                className="px-3 py-2 ml-auto text-sm border border-gray-300 rounded-lg min-w-[220px] focus:ring-2 focus:ring-indigo-500"
              >
                <option value="">Transfer to…</option>
                {targets.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name || u.username} ({u.role})
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={doTransfer}
                disabled={transferring || selected.size === 0 || !toUser}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-indigo-600 rounded-lg hover:bg-indigo-700 disabled:opacity-50"
              >
                {transferring ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <ArrowRightLeft className="w-4 h-4" />
                )}
                Transfer selected
              </button>
            </>
          ) : (
            <span className="text-sm text-gray-500">
              Tasks can be transferred only for Pending or Approved leaves.
            </span>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
