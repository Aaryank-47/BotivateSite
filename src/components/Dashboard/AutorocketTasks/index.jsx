"use client";
import { useState, useEffect, useMemo, useCallback } from "react";
import { createPortal } from "react-dom";
import {
  Rocket,
  RefreshCw,
  Search,
  ListChecks,
  CheckCircle2,
  Loader2,
  Clock,
  AlertTriangle,
  GitBranch,
  Users,
  X,
  Download,
  ClipboardList,
} from "lucide-react";
import { fetchAutorocketTasks } from "../../../services/schemaApi";
import { formatDate, formatDateTime } from "../../../utils/dateFormatters";
import { friendlyError } from "../../../utils/friendlyError";

const norm = (v) => (v ?? "").toString().trim().toLowerCase();
const isDone = (s) => ["completed", "complete", "done", "closed", "delivered"].includes(norm(s));
const isCancelled = (s) => norm(s) === "cancelled";
const isInProgress = (s) => ["in progress", "in-progress", "working", "testing"].includes(norm(s));

const startOfToday = () => {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d;
};

const isOverdue = (t) => {
  if (isDone(t.status) || isCancelled(t.status) || !t.expected_date_to_close) return false;
  const d = new Date(t.expected_date_to_close);
  return !isNaN(d) && d < startOfToday();
};

/** Days late: completed tasks compare completed_at, open tasks compare today. */
const delayDays = (t) => {
  if (!t.expected_date_to_close || isCancelled(t.status)) return 0;
  const due = new Date(t.expected_date_to_close);
  if (isNaN(due)) return 0;
  due.setHours(0, 0, 0, 0);
  const end = isDone(t.status) && t.completed_at ? new Date(t.completed_at) : startOfToday();
  end.setHours(0, 0, 0, 0);
  return Math.max(0, Math.round((end - due) / 86400000));
};

const statusTone = (s) => {
  if (isDone(s)) return "bg-emerald-50 text-emerald-700 ring-emerald-200";
  if (isCancelled(s)) return "bg-gray-100 text-gray-500 ring-gray-200";
  if (isInProgress(s)) return "bg-sky-50 text-sky-700 ring-sky-200";
  if (["issue", "rejected", "on hold"].includes(norm(s))) return "bg-rose-50 text-rose-700 ring-rose-200";
  return "bg-amber-50 text-amber-700 ring-amber-200";
};

const priorityTone = (p) => {
  const v = norm(p);
  if (v === "high" || v === "urgent") return "text-rose-600";
  if (v === "medium") return "text-amber-600";
  return "text-gray-500";
};

/** Open task that was created but never handed to anyone (no Member 1 / Member 2). */
const isPlanning = (t) =>
  !isDone(t.status) &&
  !isCancelled(t.status) &&
  !t.assigned_member_1 &&
  !t.assigned_member_2 &&
  !t._member1 &&
  !t._member2;

/** Status group used by the filter pills / cards (raw statuses vary: "Done", "Working", …). */
const statusGroup = (t) => {
  if (isCancelled(t.status)) return "Cancelled";
  if (isDone(t.status)) return "Completed";
  if (t._planning) return "Planning";
  if (isInProgress(t.status)) return "In Progress";
  return "Pending";
};

const DESC_LIMIT = 160;

/** Full description; very long ones collapse with a Read more / Read less toggle. */
const DescriptionCell = ({ text }) => {
  const [open, setOpen] = useState(false);
  const value = String(text || "").trim();
  if (!value) return <span className="text-gray-400">—</span>;
  const long = value.length > DESC_LIMIT;
  return (
    <div className="whitespace-pre-wrap break-words leading-relaxed">
      {long && !open ? `${value.slice(0, DESC_LIMIT).trimEnd()}…` : value}
      {long && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setOpen((o) => !o);
          }}
          className="ml-1 text-xs font-semibold text-indigo-600 hover:text-indigo-800 hover:underline"
        >
          {open ? "Read less" : "Read more"}
        </button>
      )}
    </div>
  );
};

const StatusPill = ({ status }) => (
  <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold ring-1 whitespace-nowrap ${statusTone(status)}`}>
    {status || "Pending"}
  </span>
);

export default function AutorocketTasks() {
  const [data, setData] = useState({ companies: [], tasks: [], users: {} });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("All");
  const [userFilter, setUserFilter] = useState("All");
  const [typeFilter, setTypeFilter] = useState("All");
  const [selected, setSelected] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setData(await fetchAutorocketTasks());
    } catch (e) {
      console.error("Error loading Autorocket tasks:", e);
      setError(friendlyError(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  // posted_by / approved_by can be a user id or a plain name
  const nameOf = useCallback(
    (v) => {
      if (v == null || v === "") return "";
      const u = data.users[String(v).trim()];
      return u ? u.name || u.username : String(v);
    },
    [data.users]
  );

  const tasks = useMemo(
    () =>
      data.tasks.map((t) => {
        const row = {
        ...t,
        _member1: t.assigned_member_1_user?.name || t.assigned_member_1_user?.username || nameOf(t.assigned_member_1),
        _member2: t.assigned_member_2_user?.name || t.assigned_member_2_user?.username || nameOf(t.assigned_member_2),
        _postedBy: t.posted_by_user?.name || nameOf(t.posted_by),
        _assignedBy: t.assigned_by_user?.name || nameOf(t.assigned_by),
        _approvedBy: nameOf(t.approved_by),
        _madeBy: t.is_subtask ? t.taken_from : "",
        _overdue: isOverdue(t),
        _delay: delayDays(t),
        };
        row._planning = isPlanning(row);
        return row;
      }),
    [data.tasks, nameOf]
  );

  const planningTasks = useMemo(() => tasks.filter((t) => t._planning), [tasks]);

  const stats = useMemo(() => {
    const live = tasks.filter((t) => !isCancelled(t.status));
    return {
      total: tasks.length,
      completed: live.filter((t) => isDone(t.status)).length,
      inProgress: live.filter((t) => !t._planning && isInProgress(t.status)).length,
      pending: live.filter((t) => !t._planning && !isDone(t.status) && !isInProgress(t.status)).length,
      planning: live.filter((t) => t._planning).length,
      overdue: live.filter((t) => t._overdue).length,
      subtasks: tasks.filter((t) => t.is_subtask).length,
    };
  }, [tasks]);

  // Planning / Pending / In Progress / Completed always show (even at 0); Cancelled only if any exist.
  const statusCounts = useMemo(() => {
    const m = { Planning: 0, Pending: 0, "In Progress": 0, Completed: 0, Cancelled: 0 };
    for (const t of tasks) m[statusGroup(t)]++;
    return Object.entries(m).filter(([k, n]) => k !== "Cancelled" || n > 0);
  }, [tasks]);

  const typeOptions = useMemo(
    () => [...new Set(tasks.map((t) => t.type_of_work).filter(Boolean))].sort(),
    [tasks]
  );

  // Per-user work summary: who owns / worked on / approved / raised which tasks
  const userWork = useMemo(() => {
    const m = new Map();
    const get = (name) => {
      if (!m.has(name)) {
        m.set(name, { name, owner: 0, completed: 0, inProgress: 0, pending: 0, overdue: 0, member2: 0, approved: 0, posted: 0, last: null });
      }
      return m.get(name);
    };
    const touch = (r, d) => {
      if (d && (!r.last || new Date(d) > new Date(r.last))) r.last = d;
    };
    for (const t of tasks) {
      if (isCancelled(t.status)) continue;
      if (t._member1) {
        const r = get(t._member1);
        r.owner++;
        if (isDone(t.status)) r.completed++;
        else if (isInProgress(t.status)) r.inProgress++;
        else r.pending++;
        if (t._overdue) r.overdue++;
        touch(r, t.completed_at || t.updated_at || t.assigned_at);
      }
      if (t._member2 && t._member2 !== t._member1) {
        const r = get(t._member2);
        r.member2++;
        touch(r, t.updated_at);
      }
      if (t._approvedBy) {
        const r = get(t._approvedBy);
        r.approved++;
        touch(r, t.approved_at);
      }
      const poster = t._madeBy || t._postedBy;
      if (poster) {
        const r = get(poster);
        r.posted++;
        touch(r, t.created_at);
      }
    }
    return [...m.values()]
      .filter((r) => r.owner || r.member2 || r.approved)
      .sort((a, b) => b.owner - a.owner || b.completed - a.completed);
  }, [tasks]);

  const userOptions = useMemo(() => userWork.map((u) => u.name), [userWork]);

  const visible = useMemo(() => {
    const q = norm(search);
    return tasks.filter((t) => {
      if (statusFilter === "Overdue" ? !t._overdue : statusFilter !== "All" && statusGroup(t) !== statusFilter) return false;
      if (typeFilter !== "All" && t.type_of_work !== typeFilter) return false;
      if (
        userFilter !== "All" &&
        ![t._member1, t._member2, t._approvedBy, t._postedBy, t._madeBy].includes(userFilter)
      )
        return false;
      if (!q) return true;
      return [t.task_no, t.description_of_work, t.systems?.name, t.type_of_work, t._member1, t._member2, t._postedBy, t.remarks, t.notes]
        .some((v) => norm(v).includes(q));
    });
  }, [tasks, search, statusFilter, userFilter, typeFilter]);

  const exportCsv = () => {
    const cols = [
      ["Task No", (t) => t.task_no],
      ["Sub-task", (t) => (t.is_subtask ? "Yes" : "No")],
      ["Description", (t) => t.description_of_work],
      ["System", (t) => t.systems?.name],
      ["Type of Work", (t) => t.type_of_work],
      ["Priority", (t) => t.priority],
      ["Status", (t) => t.status],
      ["Member 1", (t) => t._member1],
      ["Member 2", (t) => t._member2],
      ["Posted By", (t) => t._madeBy || t._postedBy],
      ["Assigned By", (t) => t._assignedBy],
      ["Approved By", (t) => t._approvedBy],
      ["Given Date", (t) => formatDate(t.given_date)],
      ["Expected Close", (t) => formatDate(t.expected_date_to_close)],
      ["Completed At", (t) => formatDateTime(t.completed_at)],
      ["Delay (days)", (t) => t._delay || ""],
      ["Time Required", (t) => t.time_required],
      ["Remarks", (t) => t.remarks],
    ];
    const esc = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const csv = [cols.map((c) => esc(c[0])).join(","), ...visible.map((t) => cols.map((c) => esc(c[1](t))).join(","))].join("\n");
    const url = URL.createObjectURL(new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `autorocket-tasks-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const cards = [
    { label: "Total Tasks", value: stats.total, Icon: ListChecks, text: "text-indigo-600", bg: "bg-indigo-50", bar: "from-indigo-500 to-violet-500", filter: "All" },
    { label: "Completed", value: stats.completed, Icon: CheckCircle2, text: "text-emerald-600", bg: "bg-emerald-50", bar: "from-emerald-500 to-teal-500", filter: "Completed" },
    { label: "In Progress", value: stats.inProgress, Icon: Loader2, text: "text-sky-600", bg: "bg-sky-50", bar: "from-sky-500 to-blue-500", filter: "In Progress" },
    { label: "Planning", value: stats.planning, Icon: ClipboardList, text: "text-fuchsia-600", bg: "bg-fuchsia-50", bar: "from-fuchsia-500 to-pink-500", filter: "Planning" },
    { label: "Pending", value: stats.pending, Icon: Clock, text: "text-amber-600", bg: "bg-amber-50", bar: "from-amber-500 to-orange-500", filter: "Pending" },
    { label: "Overdue", value: stats.overdue, Icon: AlertTriangle, text: "text-rose-600", bg: "bg-rose-50", bar: "from-rose-500 to-red-500", filter: "Overdue" },
    { label: "Sub-tasks", value: stats.subtasks, Icon: GitBranch, text: "text-violet-600", bg: "bg-violet-50", bar: "from-violet-500 to-purple-500" },
  ];

  const selectCls =
    "px-3 py-2 text-sm border border-gray-200 rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/25 focus:border-indigo-400";

  return (
    <div className="space-y-6 px-1">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-gray-100">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-orange-500 to-rose-500 text-white flex items-center justify-center shadow-sm">
            <Rocket className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-2xl font-bold text-gray-900 tracking-tight">Autorocket Tasks</h1>
            <p className="text-sm text-gray-500 mt-0.5">
              Every Autorocket task with its status, and who worked on what
            </p>
          </div>
        </div>
        <div className="flex gap-2">
          <button
            onClick={exportCsv}
            disabled={loading || visible.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-gray-200 bg-white text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50"
          >
            <Download className="w-4 h-4" /> Export
          </button>
          <button
            onClick={load}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-indigo-600 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} /> Refresh
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</div>
      )}

      {!loading && !error && data.companies.length === 0 && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          No company named "Autorocket" was found in the users table.
        </div>
      )}

      {/* Summary cards */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-4 xl:grid-cols-7">
        {cards.map(({ label, value, Icon, text, bg, bar, filter }) => (
          <button
            key={label}
            type="button"
            onClick={() => filter && setStatusFilter(filter)}
            className={`relative overflow-hidden rounded-2xl border border-gray-100 bg-white p-4 text-left shadow-sm ${filter ? "hover:border-gray-200 cursor-pointer" : "cursor-default"}`}
          >
            <div className={`absolute top-0 left-0 right-0 h-1 bg-gradient-to-r ${bar} opacity-80`} />
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[11px] font-bold uppercase tracking-wider text-gray-400">{label}</p>
                <p className={`mt-1 text-2xl sm:text-3xl font-extrabold ${text}`}>
                  {loading ? <span className="text-gray-300">—</span> : value}
                </p>
              </div>
              <div className={`flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-xl ${bg} ${text}`}>
                <Icon className="h-5 w-5" />
              </div>
            </div>
          </button>
        ))}
      </div>

      {/* Status breakdown */}
        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => setStatusFilter("All")}
            className={`px-3 py-1.5 rounded-full text-xs font-semibold transition-colors ${statusFilter === "All" ? "bg-indigo-600 text-white" : "bg-gray-100 text-gray-600 hover:bg-gray-200"}`}
          >
            All · {tasks.length}
          </button>
          {statusCounts.map(([s, n]) => (
            <button
              key={s}
              onClick={() => setStatusFilter(s)}
              className={`px-3 py-1.5 rounded-full text-xs font-semibold transition-colors ${
                statusFilter === s
                  ? s === "Planning"
                    ? "bg-fuchsia-600 text-white"
                    : s === "Pending"
                    ? "bg-amber-500 text-white"
                    : s === "Completed"
                      ? "bg-emerald-600 text-white"
                      : s === "In Progress"
                        ? "bg-sky-600 text-white"
                        : "bg-indigo-600 text-white"
                  : s === "Planning"
                    ? "bg-fuchsia-50 text-fuchsia-700 hover:bg-fuchsia-100"
                    : s === "Pending"
                    ? "bg-amber-50 text-amber-700 hover:bg-amber-100"
                    : "bg-gray-100 text-gray-600 hover:bg-gray-200"
              }`}
            >
              {s} · {n}
            </button>
          ))}
            <button
              onClick={() => setStatusFilter("Overdue")}
              className={`px-3 py-1.5 rounded-full text-xs font-semibold transition-colors ${statusFilter === "Overdue" ? "bg-rose-600 text-white" : "bg-rose-50 text-rose-700 hover:bg-rose-100"}`}
            >
              Overdue · {stats.overdue}
            </button>
        </div>

      {/* Planning tasks: created but not assigned to anyone yet */}
      {!loading && !error && (
        <div className="rounded-2xl border border-fuchsia-100 bg-white shadow-sm">
          <div className="flex items-center gap-2 px-4 py-3 border-b border-fuchsia-100 bg-fuchsia-50/40 rounded-t-2xl">
            <ClipboardList className="w-4 h-4 text-fuchsia-600" />
            <h2 className="text-sm font-semibold text-gray-900">Planning Tasks</h2>
            <span className="px-2 py-0.5 rounded-full bg-fuchsia-100 text-fuchsia-700 text-[11px] font-bold">{planningTasks.length}</span>
            <span className="text-xs text-gray-400">· created but not assigned to anyone yet</span>
          </div>
          {planningTasks.length === 0 ? (
            <p className="px-4 py-6 text-center text-sm text-gray-400">Every open task has been assigned. Nothing in planning.</p>
          ) : (
            <div className="overflow-x-auto max-h-[420px] overflow-y-auto">
              <table className="min-w-full text-sm">
                <thead className="bg-gray-50 text-[11px] uppercase tracking-wider text-gray-500 sticky top-0">
                  <tr>
                    {["Task No", "Description", "System", "Type", "Priority", "Status", "Posted By", "Created", "Expected"].map((h) => (
                      <th key={h} className={`px-3 py-2 text-left font-semibold whitespace-nowrap ${h === "Description" ? "min-w-[340px]" : ""}`}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-50">
                  {planningTasks.map((t) => (
                    <tr key={t.id} onClick={() => setSelected(t)} className="hover:bg-fuchsia-50/40 cursor-pointer align-top">
                      <td className="px-3 py-2 font-semibold text-indigo-600 whitespace-nowrap">
                        {t.task_no || `#${t.id}`}
                        {t.is_subtask && (
                          <span className="ml-1.5 px-1.5 py-0.5 rounded bg-violet-50 text-violet-600 text-[10px] font-semibold">
                            {t.relation_type || "Sub-task"}
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2 text-gray-800 min-w-[340px] max-w-[520px]">
                        <DescriptionCell text={t.description_of_work} />
                      </td>
                      <td className="px-3 py-2 text-gray-600 min-w-[140px] max-w-[220px] break-words">{t.systems?.name || "—"}</td>
                      <td className="px-3 py-2 text-gray-600 whitespace-nowrap">{t.type_of_work || "—"}</td>
                      <td className={`px-3 py-2 font-medium whitespace-nowrap ${priorityTone(t.priority)}`}>{t.priority || "—"}</td>
                      <td className="px-3 py-2"><StatusPill status={t.status} /></td>
                      <td className="px-3 py-2 text-gray-600 whitespace-nowrap">{t._madeBy || t._postedBy || "—"}</td>
                      <td className="px-3 py-2 text-gray-600 whitespace-nowrap">{formatDate(t.created_at) || "—"}</td>
                      <td className={`px-3 py-2 whitespace-nowrap ${t._overdue ? "text-rose-600 font-semibold" : "text-gray-600"}`}>
                        {formatDate(t.expected_date_to_close) || "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Team work summary */}
      {userWork.length > 0 && (
        <div className="rounded-2xl border border-gray-100 bg-white shadow-sm">
          <div className="flex items-center gap-2 px-4 py-3 border-b border-gray-100">
            <Users className="w-4 h-4 text-indigo-600" />
            <h2 className="text-sm font-semibold text-gray-900">Who worked on what</h2>
            <span className="text-xs text-gray-400">· click a person to filter the tasks</span>
          </div>
          <div className="overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead className="bg-gray-50 text-[11px] uppercase tracking-wider text-gray-500">
                <tr>
                  {["Member", "Owned (M1)", "Completed", "In Progress", "Pending", "Overdue", "As Member 2", "Approved", "Raised", "Completion", "Last Activity"].map((h) => (
                    <th key={h} className="px-3 py-2 text-left font-semibold whitespace-nowrap">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-50">
                {userWork.map((u) => {
                  const pct = u.owner ? Math.round((u.completed / u.owner) * 100) : 0;
                  const active = userFilter === u.name;
                  return (
                    <tr
                      key={u.name}
                      onClick={() => setUserFilter(active ? "All" : u.name)}
                      className={`cursor-pointer ${active ? "bg-indigo-50" : "hover:bg-gray-50"}`}
                    >
                      <td className="px-3 py-2 font-semibold text-gray-900 whitespace-nowrap">{u.name}</td>
                      <td className="px-3 py-2">{u.owner}</td>
                      <td className="px-3 py-2 text-emerald-600 font-semibold">{u.completed}</td>
                      <td className="px-3 py-2 text-sky-600">{u.inProgress}</td>
                      <td className="px-3 py-2 text-amber-600">{u.pending}</td>
                      <td className={`px-3 py-2 ${u.overdue ? "text-rose-600 font-semibold" : "text-gray-400"}`}>{u.overdue}</td>
                      <td className="px-3 py-2">{u.member2}</td>
                      <td className="px-3 py-2">{u.approved}</td>
                      <td className="px-3 py-2">{u.posted}</td>
                      <td className="px-3 py-2 min-w-[120px]">
                        <div className="flex items-center gap-2">
                          <div className="h-1.5 flex-1 rounded-full bg-gray-100 overflow-hidden">
                            <div className="h-full bg-emerald-500" style={{ width: `${pct}%` }} />
                          </div>
                          <span className="text-xs text-gray-500 w-9 text-right">{pct}%</span>
                        </div>
                      </td>
                      <td className="px-3 py-2 text-gray-500 whitespace-nowrap">{u.last ? formatDate(u.last) : "—"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search task no, description, system, member, remarks…"
            className="w-full pl-9 pr-3 py-2 text-sm border border-gray-200 rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/25 focus:border-indigo-400"
          />
        </div>
        <select value={userFilter} onChange={(e) => setUserFilter(e.target.value)} className={selectCls}>
          <option value="All">All members</option>
          {userOptions.map((u) => (
            <option key={u} value={u}>{u}</option>
          ))}
        </select>
        <select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)} className={selectCls}>
          <option value="All">All types</option>
          {typeOptions.map((t) => (
            <option key={t} value={t}>{t}</option>
          ))}
        </select>
        {(search || userFilter !== "All" || typeFilter !== "All" || statusFilter !== "All") && (
          <button
            onClick={() => {
              setSearch("");
              setUserFilter("All");
              setTypeFilter("All");
              setStatusFilter("All");
            }}
            className="text-sm text-indigo-600 hover:underline px-2"
          >
            Clear filters
          </button>
        )}
        <span className="text-xs text-gray-500 ml-auto">
          Showing {visible.length} of {tasks.length}
        </span>
      </div>

      {/* Tasks table */}
      <div className="rounded-2xl border border-gray-100 bg-white shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="min-w-full text-sm">
            <thead className="bg-gray-50 text-[11px] uppercase tracking-wider text-gray-500">
              <tr>
                {["Task No", "Description", "System", "Type", "Priority", "Status", "Member 1", "Member 2", "Posted By", "Given", "Expected", "Completed", "Delay"].map((h) => (
                  <th
                    key={h}
                    className={`px-3 py-2.5 text-left font-semibold whitespace-nowrap ${h === "Description" ? "min-w-[380px]" : ""}`}
                  >
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-50">
              {loading ? (
                <tr>
                  <td colSpan={13} className="px-3 py-10 text-center text-gray-400">Loading tasks…</td>
                </tr>
              ) : visible.length === 0 ? (
                <tr>
                  <td colSpan={13} className="px-3 py-10 text-center text-gray-400">No tasks match these filters.</td>
                </tr>
              ) : (
                visible.map((t) => (
                  <tr key={t.id} onClick={() => setSelected(t)} className="hover:bg-indigo-50/40 cursor-pointer align-top">
                    <td className="px-3 py-2 font-semibold text-indigo-600 whitespace-nowrap">
                      {t.task_no || `#${t.id}`}
                      {t.is_subtask && (
                        <span className="ml-1.5 px-1.5 py-0.5 rounded bg-violet-50 text-violet-600 text-[10px] font-semibold">
                          {t.relation_type || "Sub-task"}
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2 text-gray-800 min-w-[380px] max-w-[520px]">
                      <DescriptionCell text={t.description_of_work} />
                    </td>
                    <td className="px-3 py-2 text-gray-600 min-w-[140px] max-w-[220px] break-words">{t.systems?.name || "—"}</td>
                    <td className="px-3 py-2 text-gray-600 whitespace-nowrap">{t.type_of_work || "—"}</td>
                    <td className={`px-3 py-2 font-medium whitespace-nowrap ${priorityTone(t.priority)}`}>{t.priority || "—"}</td>
                    <td className="px-3 py-2"><StatusPill status={t.status} /></td>
                    <td className="px-3 py-2 text-gray-800 whitespace-nowrap">{t._member1 || "—"}</td>
                    <td className="px-3 py-2 text-gray-600 whitespace-nowrap">{t._member2 || "—"}</td>
                    <td className="px-3 py-2 text-gray-600 whitespace-nowrap">{t._madeBy || t._postedBy || "—"}</td>
                    <td className="px-3 py-2 text-gray-600 whitespace-nowrap">{formatDate(t.given_date) || "—"}</td>
                    <td className={`px-3 py-2 whitespace-nowrap ${t._overdue ? "text-rose-600 font-semibold" : "text-gray-600"}`}>
                      {formatDate(t.expected_date_to_close) || "—"}
                    </td>
                    <td className="px-3 py-2 text-gray-600 whitespace-nowrap">{formatDate(t.completed_at) || "—"}</td>
                    <td className={`px-3 py-2 whitespace-nowrap ${t._delay ? "text-rose-600 font-semibold" : "text-gray-400"}`}>
                      {t._delay ? `${t._delay}d` : "—"}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {selected && <TaskDetail task={selected} onClose={() => setSelected(null)} />}
    </div>
  );
}

function TaskDetail({ task: t, onClose }) {
  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const rows = [
    ["Task No", t.task_no || `#${t.id}`],
    ["Kind", t.is_subtask ? t.relation_type || "Sub-task" : "Main task"],
    ["Company", t.company?.company_name || t.company?.name],
    ["System", t.systems?.name],
    ["Type of Work", t.type_of_work],
    ["Priority", t.priority],
    ["Member 1 (owner)", t._member1],
    ["Member 2", t._member2],
    ["Posted By", t._madeBy || t._postedBy],
    ["Assigned By", t._assignedBy],
    ["Approved By", t._approvedBy],
    ["Time Required", t.time_required],
    ["Given Date", formatDate(t.given_date)],
    ["Expected Close", formatDate(t.expected_date_to_close)],
    ["Assigned At", formatDateTime(t.assigned_at)],
    ["Approved At", formatDateTime(t.approved_at)],
    ["Completed At", formatDateTime(t.completed_at)],
    ["Delay", t._delay ? `${t._delay} day(s)` : "On time"],
    ["Created", formatDateTime(t.created_at)],
    ["Last Updated", formatDateTime(t.updated_at)],
  ];

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={onClose}>
      <div
        className="w-full max-w-3xl max-h-[90vh] overflow-y-auto rounded-2xl bg-white shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sticky top-0 flex items-start justify-between gap-3 border-b border-gray-100 bg-white px-5 py-4">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-lg font-bold text-gray-900">{t.task_no || `#${t.id}`}</h2>
              <StatusPill status={t.status} />
            </div>
            <p className="text-sm text-gray-500 mt-0.5">{t.systems?.name || "Autorocket"}</p>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg text-gray-400 hover:bg-gray-100 hover:text-gray-600">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="space-y-5 px-5 py-4">
          <section>
            <h3 className="text-xs font-bold uppercase tracking-wider text-gray-400 mb-1.5">Description</h3>
            <p className="text-sm text-gray-800 whitespace-pre-wrap">{t.description_of_work || "—"}</p>
          </section>

          <section className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2.5">
            {rows.map(([k, v]) => (
              <div key={k} className="flex justify-between gap-3 border-b border-gray-50 pb-1.5 text-sm">
                <span className="text-gray-500">{k}</span>
                <span className="font-medium text-gray-900 text-right">{v || "—"}</span>
              </div>
            ))}
          </section>

          {t.issue_remarks && (
            <section>
              <h3 className="text-xs font-bold uppercase tracking-wider text-gray-400 mb-1.5">Issue Remarks</h3>
              <p className="text-sm text-gray-800 whitespace-pre-wrap">{t.issue_remarks}</p>
            </section>
          )}

          {t.notes && (
            <section>
              <h3 className="text-xs font-bold uppercase tracking-wider text-gray-400 mb-1.5">Notes</h3>
              <p className="text-sm text-gray-800 whitespace-pre-wrap">{t.notes}</p>
            </section>
          )}

          <section>
            <h3 className="text-xs font-bold uppercase tracking-wider text-gray-400 mb-1.5">Remarks / Activity</h3>
            {t.remarks ? (
              <ul className="space-y-1.5">
                {String(t.remarks)
                  .split("\n")
                  .filter((l) => l.trim())
                  .map((l, i) => (
                    <li key={i} className="rounded-lg bg-gray-50 px-3 py-2 text-sm text-gray-700">{l}</li>
                  ))}
              </ul>
            ) : (
              <p className="text-sm text-gray-400">No remarks yet.</p>
            )}
          </section>

          {(t.link_of_system || t.attachment_file) && (
            <section className="flex flex-wrap gap-3 text-sm">
              {t.link_of_system && (
                <a href={t.link_of_system} target="_blank" rel="noopener noreferrer" className="text-indigo-600 hover:underline">
                  Open system link
                </a>
              )}
              {t.attachment_file && (
                <a href={t.attachment_file} target="_blank" rel="noopener noreferrer" className="text-indigo-600 hover:underline">
                  View attachment
                </a>
              )}
            </section>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
