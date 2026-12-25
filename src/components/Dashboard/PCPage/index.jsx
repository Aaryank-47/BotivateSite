"use client";

import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { motion } from "framer-motion";
import { Search, RefreshCw, ListChecks, Users, Layers, CalendarRange, Send, MessageSquarePlus, X, CheckCircle2, CheckCheck } from "lucide-react";
import supabase from "../../../supabaseClient";
import { friendlyError } from "../../../utils/friendlyError";
import {
  SOURCES,
  loadPcData,
  completePcTask,
  completePcTasksBulk,
  canAdminComplete,
  groupByUser,
  groupBySystem,
  resolveCurrentUserId,
  resolveCurrentUsername,
  resolveRole,
  resolveCurrentName,
  daysAgoStr,
  toDay,
  onTimePercent,
  todayStr,
} from "./pcData";
import { saveRemark } from "./remarksApi";
import { StatCard, TaskTable, canSelectForFollowup } from "./pcUi";
import GroupView from "./GroupView";
import FollowupPanel from "./FollowupPanel";
import BulkFollowupModal from "./BulkFollowupModal";
import { fetchFollowupSummary, isMissingTable, rowFollowupKey, supportsFollowups } from "./followupsApi";

// Follow-up filter chips (Delegation / Checklist / Weekly rows only)
const FU_FILTERS = [
  { key: "all", label: "All" },
  { key: "due", label: "Follow-up due today" },
  { key: "never", label: "Overdue, never followed up" },
  { key: "many", label: "3+ follow-ups" },
];

const FILTER_CHIPS = [{ key: "all", label: "All" }, ...SOURCES];

// Delegation is the most important list, so it is the first tab and the page opens on it.
const VIEWS = [
  { key: "delegation", label: "Delegation", icon: Send },
  { key: "tasks", label: "All tasks", icon: ListChecks },
  { key: "users", label: "User-wise", icon: Users },
  { key: "systems", label: "System-wise", icon: Layers },
];

const monthStart = () => {
  const d = new Date();
  return toDay(new Date(d.getFullYear(), d.getMonth(), 1));
};

const RANGES = [
  { key: "month", label: "This month", from: monthStart },
  { key: "7", label: "Last 7 days", from: () => daysAgoStr(7) },
  { key: "30", label: "Last 30 days", from: () => daysAgoStr(30) },
  { key: "90", label: "Last 90 days", from: () => daysAgoStr(90) },
];

export default function PCPage({ userRole = "", user, userFilterData }) {
  const [view, setView] = useState("delegation");
  const [rangeKey, setRangeKey] = useState("month");
  const [data, setData] = useState({ pending: [], completed: [] });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [sourceFilter, setSourceFilter] = useState("all");
  const [fuMap, setFuMap] = useState(() => new Map());
  const [fuReady, setFuReady] = useState(false); // false until task_followups exists (migration run)
  const [fuFilter, setFuFilter] = useState("all");
  const [panelRow, setPanelRow] = useState(null);
  const [listMode, setListMode] = useState("pending"); // pending | completed (Delegation + All tasks tables)
  const [selected, setSelected] = useState(() => new Set()); // row._key of rows picked for bulk actions
  const [bulkRows, setBulkRows] = useState(null); // rows frozen when the bulk dialog opens
  const [completingKeys, setCompletingKeys] = useState(() => new Set());
  const [bulkCompleting, setBulkCompleting] = useState(false);
  const [confirmBulkComplete, setConfirmBulkComplete] = useState(false);

  const currentUserId = resolveCurrentUserId(user, userFilterData);
  const currentUsername = resolveCurrentUsername(user, userFilterData);
  const role = resolveRole(userRole, user, userFilterData);
  const isRestricted = role === "employee" || role === "user";
  const canCompleteTasks = role === "admin" || role === "superadmin" || !!userFilterData?.isAdmin;
  const currentName = resolveCurrentName(user, userFilterData);
  const followupBy = useMemo(() => ({ id: currentUserId, name: currentName }), [currentUserId, currentName]);

  const loadFollowups = useCallback(async () => {
    try {
      setFuMap(await fetchFollowupSummary());
      setFuReady(true);
    } catch (e) {
      if (!isMissingTable(e)) console.warn("follow-up summary:", e?.message || e);
      setFuReady(!isMissingTable(e));
    }
  }, []);

  const completedFrom = useMemo(() => (RANGES.find((r) => r.key === rangeKey) || RANGES[0]).from(), [rangeKey]);

  const load = useCallback(async () => {
    try {
      setLoading(true);
      setError("");
      const [res] = await Promise.all([
        loadPcData({ isRestricted, currentUserId, currentUsername, role, completedFrom }),
        loadFollowups(),
      ]);
      res.warnings.forEach((w) => console.warn("PC load:", w));
      setData({ pending: res.pending, completed: res.completed });
    } catch (e) {
      console.error(e);
      setError(friendlyError(e, "Could not load PC tasks. Please try again."));
      setData({ pending: [], completed: [] });
    } finally {
      setLoading(false);
    }
  }, [isRestricted, currentUserId, currentUsername, role, completedFrom, loadFollowups]);

  useEffect(() => {
    load();
  }, [load]);

  // Tasks saved without a time get the default 18:00 written back once (kept from the old page).
  const savedTimeRef = useRef(new Set());
  useEffect(() => {
    const toSave = data.pending.filter((r) => r._needs_time_save && !savedTimeRef.current.has(`${r.source}_${r.id}`));
    if (toSave.length === 0) return;
    const TABLE_MAP = { party: "user_tasks", delegation: "delegated_tasks", checklist: "checklist_tasks", weekly: "weekly_calls" };
    (async () => {
      for (const r of toSave) {
        const key = `${r.source}_${r.id}`;
        const table = TABLE_MAP[r.source];
        const field = r._time_save_field;
        if (!table || !field) continue;
        savedTimeRef.current.add(key);
        try {
          const taskId =
            r.source === "checklist" && r._checklist_task_id
              ? r._checklist_task_id
              : r.source === "weekly" && r._weekly_call_id
                ? r._weekly_call_id
                : r.id;
          let value = "18:00";
          if (r.source === "party" && r._time_save_date) value = new Date(r._time_save_date + "T18:00:00").toISOString();
          await supabase.from(table).update({ [field]: value }).eq("id", taskId);
        } catch (e) {
          console.warn("Failed to save default time for task", r.id, e);
        }
      }
    })();
  }, [data.pending]);

  // Save a remark and keep it on every row of the same task (one DB row can show as several occurrences).
  const onSaveRemark = useCallback(async (row, text) => {
    const value = await saveRemark(row, text);
    setData((prev) => ({
      ...prev,
      pending: prev.pending.map((r) =>
        r.source === row.source && r.id === row.id ? { ...r, remarks: value || "" } : r
      ),
    }));
  }, []);

  // After follow-ups are saved: show the text as each task's remarks and refresh the counts.
  const onFollowupsSaved = useCallback(
    (saved) => {
      const byKey = new Map(saved.map(({ row, followup }) => [`${row.source}:${row.id}`, followup.remarks]));
      setData((prev) => ({
        ...prev,
        pending: prev.pending.map((r) => {
          const text = byKey.get(`${r.source}:${r.id}`);
          return text != null ? { ...r, remarks: text } : r;
        }),
      }));
      setSelected((prev) => {
        const next = new Set(prev);
        saved.forEach(({ row }) => next.delete(row._key));
        return next;
      });
      loadFollowups();
    },
    [loadFollowups]
  );
  const onFollowupSaved = useCallback((row, followup) => onFollowupsSaved([{ row, followup }]), [onFollowupsSaved]);

  // Rows carry their follow-up summary as row.fu
  const attachFu = useCallback(
    (list) =>
      fuMap.size === 0
        ? list
        : list.map((r) => {
            if (!supportsFollowups(r)) return r;
            const fu = fuMap.get(rowFollowupKey(r));
            return fu ? { ...r, fu } : r;
          }),
    [fuMap]
  );
  const pendingAll = useMemo(() => attachFu(data.pending), [attachFu, data.pending]);
  const completedAll = useMemo(
    () => attachFu(data.completed).sort((a, b) => String(b.done_date || "").localeCompare(String(a.done_date || ""))),
    [attachFu, data.completed]
  );
  const canSelectRow = useCallback(
    (r) => {
      if (!r || r.is_done) return false;
      if (canCompleteTasks && canAdminComplete(r)) return true;
      return fuReady && canSelectForFollowup(r);
    },
    [canCompleteTasks, fuReady]
  );
  const selectedRows = useMemo(
    () => pendingAll.filter((r) => selected.has(r._key) && canSelectRow(r)),
    [pendingAll, selected, canSelectRow]
  );
  const followupSelectedRows = useMemo(
    () => selectedRows.filter(canSelectForFollowup),
    [selectedRows]
  );

  // Selection only makes sense for the list the user is looking at: drop it whenever the
  // view / filters change so "Complete Selected (N)" can never include rows that are hidden.
  useEffect(() => {
    setSelected((prev) => (prev.size ? new Set() : prev));
  }, [view, listMode, sourceFilter, fuFilter, search, rangeKey]);

  useEffect(() => {
    if (selectedRows.length === 0) setConfirmBulkComplete(false);
  }, [selectedRows.length]);

  const onCompleteTask = useCallback(
    async (row) => {
      if (!canCompleteTasks || !row || row.is_done) return;
      setCompletingKeys((prev) => new Set(prev).add(row._key));
      setError("");
      try {
        await completePcTask(row, currentUserId, currentName);
        setSelected((prev) => {
          if (!prev.has(row._key)) return prev;
          const next = new Set(prev);
          next.delete(row._key);
          return next;
        });
        await load();
      } catch (e) {
        console.error("complete task:", e);
        setError(friendlyError(e, "Could not mark task as completed. Please try again."));
      } finally {
        setCompletingKeys((prev) => {
          const next = new Set(prev);
          next.delete(row._key);
          return next;
        });
      }
    },
    [canCompleteTasks, currentUserId, currentName, load]
  );

  const onBulkComplete = useCallback(async () => {
    if (!canCompleteTasks || selectedRows.length === 0 || bulkCompleting) return;
    setBulkCompleting(true);
    setError("");
    try {
      const { succeeded, failed } = await completePcTasksBulk(selectedRows, currentUserId, currentName);
      setSelected((prev) => {
        const next = new Set(prev);
        succeeded.forEach((r) => next.delete(r._key));
        return next;
      });
      setConfirmBulkComplete(false);
      await load();
      if (failed.length > 0) {
        setError(`Completed ${succeeded.length} task(s), but ${failed.length} failed. Please retry.`);
      }
    } catch (e) {
      console.error("bulk complete:", e);
      setError(friendlyError(e, "Could not complete selected tasks. Please try again."));
    } finally {
      setBulkCompleting(false);
    }
  }, [canCompleteTasks, selectedRows, bulkCompleting, currentUserId, currentName, load]);

  const today = todayStr();
  const isFuDue = useCallback(
    (r) => supportsFollowups(r) && !!r.fu?.next_followup_date && r.fu.next_followup_date <= today,
    [today]
  );
  const fuMatch = useCallback(
    (r) => {
      if (fuFilter === "all") return true;
      if (!supportsFollowups(r)) return false;
      if (fuFilter === "due") return isFuDue(r);
      if (fuFilter === "never") return !r.fu && r.delay > 0;
      if (fuFilter === "many") return (r.fu?.followup_count || 0) >= 3;
      return true;
    },
    [fuFilter, isFuDue]
  );

  // ---- search + source filter apply to every view ----
  const matches = useCallback(
    (r) => {
      if (sourceFilter !== "all" && r.source !== sourceFilter) return false;
      const q = search.trim().toLowerCase();
      if (!q) return true;
      return [r.system_name, r.party_name, r.person_name, r.task_name, r.remarks, r.category, r.assigned_by_name]
        .map((v) => String(v || "").toLowerCase())
        .join(" ")
        .includes(q);
    },
    [search, sourceFilter]
  );

  const searchOnly = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return pendingAll;
    return pendingAll.filter((r) =>
      [r.system_name, r.party_name, r.person_name, r.task_name, r.remarks, r.category].join(" ").toLowerCase().includes(q)
    );
  }, [pendingAll, search]);

  const pending = useMemo(
    () => pendingAll.filter((r) => matches(r) && fuMatch(r)).sort((a, b) => (b.delay ?? -9999) - (a.delay ?? -9999)),
    [pendingAll, matches, fuMatch]
  );
  const completed = useMemo(() => completedAll.filter(matches), [completedAll, matches]);

  // Delegation tab: only delegation rows, search applies, source chips do not.
  const searchMatch = useCallback(
    (r) => {
      const q = search.trim().toLowerCase();
      if (!q) return true;
      return [r.person_name, r.task_name, r.remarks, r.category, r.assigned_by_name, r.system_name]
        .join(" ")
        .toLowerCase()
        .includes(q);
    },
    [search]
  );
  const delPending = useMemo(
    () =>
      pendingAll
        .filter((r) => r.source === "delegation" && searchMatch(r) && fuMatch(r))
        .sort((a, b) => (b.delay ?? -9999) - (a.delay ?? -9999)),
    [pendingAll, searchMatch, fuMatch]
  );
  const delCompleted = useMemo(
    () => completedAll.filter((r) => r.source === "delegation" && searchMatch(r)),
    [completedAll, searchMatch]
  );
  const delOverdueAll = useMemo(
    () => pendingAll.filter((r) => r.source === "delegation" && r.delay > 0).length,
    [pendingAll]
  );

  const counts = useMemo(() => {
    const c = { all: searchOnly.length };
    SOURCES.forEach((s) => (c[s.key] = searchOnly.filter((r) => r.source === s.key).length));
    return c;
  }, [searchOnly]);

  // User-wise list shows only people who have pending tasks
  const users = useMemo(() => groupByUser(pending, completed).filter((u) => u.pending > 0), [pending, completed]);
  const systems = useMemo(() => groupBySystem(pending, completed), [pending, completed]);
  // Detail PDFs always cover every task type for the person / system, whatever filter is on screen.
  const reportUsers = useMemo(() => groupByUser(pendingAll, data.completed), [pendingAll, data.completed]);
  const reportSystems = useMemo(() => groupBySystem(pendingAll, data.completed), [pendingAll, data.completed]);

  const isDelView = view === "delegation";
  // "Follow-up due" counts every due row in the current view, whatever the follow-up chip says.
  const fuDueCount = useMemo(
    () => pendingAll.filter((r) => (isDelView ? r.source === "delegation" : true) && isFuDue(r)).length,
    [pendingAll, isDelView, isFuDue]
  );
  const stats = useMemo(() => {
    const p = isDelView ? delPending : pending;
    const c = isDelView ? delCompleted : completed;
    const onTime = c.filter((r) => r.on_time).length;
    const judged = c.filter((r) => r.on_time != null).length;
    const overdue = p.filter((r) => r.delay > 0).length;
    return {
      pending: p.length,
      overdue,
      dueToday: p.filter((r) => r.delay === 0).length,
      completed: c.length,
      onTimePct: onTimePercent(onTime, judged, overdue),
    };
  }, [isDelView, delPending, delCompleted, pending, completed]);

  const rangeLabel = (RANGES.find((r) => r.key === rangeKey) || RANGES[0]).label;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35 }} className="flex min-h-0 flex-1 flex-col">
        {/* View switch + range */}
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-1 rounded-xl bg-slate-100 p-1">
            {VIEWS.map((v) => {
              const Icon = v.icon;
              const isDel = v.key === "delegation";
              return (
                <button
                  key={v.key}
                  type="button"
                  onClick={() => setView(v.key)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-semibold transition ${
                    view === v.key
                      ? isDel
                        ? "bg-violet-600 text-white shadow-sm"
                        : "bg-white text-sky-700 shadow-sm"
                      : isDel
                        ? "text-violet-700 hover:bg-violet-50"
                        : "text-slate-600 hover:text-slate-800"
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  {v.label}
                  {isDel && delOverdueAll > 0 && (
                    <span
                      title={`${delOverdueAll} delegation tasks overdue`}
                      className="rounded-full bg-red-500 px-1.5 text-[10px] font-bold leading-4 text-white"
                    >
                      {delOverdueAll}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
          <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-500">
            <CalendarRange className="h-4 w-4" />
            Completed in
            <select
              value={rangeKey}
              onChange={(e) => setRangeKey(e.target.value)}
              className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs font-semibold text-slate-700 outline-none focus:border-sky-300"
            >
              {RANGES.map((r) => (
                <option key={r.key} value={r.key}>{r.label}</option>
              ))}
            </select>
          </label>
        </div>

        {/* Stats */}
        <div className={`mb-3 grid grid-cols-2 gap-2 sm:grid-cols-3 ${fuReady ? "lg:grid-cols-6" : "lg:grid-cols-5"}`}>
          <StatCard label={isDelView ? "Delegation pending" : "Pending"} value={stats.pending} tone={isDelView ? "violet" : "slate"} />
          <StatCard label="Overdue" value={stats.overdue} tone="red" />
          <StatCard label="Due today" value={stats.dueToday} tone="amber" />
          {fuReady && (
            <StatCard
              label="Follow-up due"
              value={fuDueCount}
              sub={fuFilter === "due" ? "Showing these — click to clear" : "Click to show"}
              tone="violet"
              active={fuFilter === "due"}
              onClick={() => setFuFilter((f) => (f === "due" ? "all" : "due"))}
            />
          )}
          <StatCard label="Completed" value={stats.completed} sub={rangeLabel} tone="emerald" />
          <StatCard label="On-time" value={stats.onTimePct == null ? "—" : `${stats.onTimePct}%`} sub={rangeLabel} tone="sky" />
        </div>

        {/* Search + source filter */}
        <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={isDelView ? "Search person, task, assigned by, category…" : "Search person, system, party, task…"}
              className="w-full rounded-xl border border-slate-200 bg-white py-2 pl-9 pr-3 text-sm outline-none focus:border-indigo-300 focus:ring-2 focus:ring-indigo-500/30"
            />
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {!isDelView && FILTER_CHIPS.map((f) => (
              <button
                key={f.key}
                type="button"
                onClick={() => setSourceFilter(f.key)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  sourceFilter === f.key ? "bg-sky-600 text-white shadow-sm" : "bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50"
                }`}
              >
                {f.label}
                <span className="ml-1 opacity-70">({counts[f.key] ?? 0})</span>
              </button>
            ))}
            <button
              type="button"
              onClick={load}
              disabled={loading}
              title="Refresh data"
              className="rounded-lg bg-white p-1.5 text-slate-500 ring-1 ring-slate-200 transition hover:bg-slate-50 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            </button>
          </div>
        </div>

        {(isDelView || view === "tasks" || fuReady) && (
          <div className="mb-3 flex flex-wrap items-center gap-1.5">
            {(isDelView || view === "tasks") && (
              <div className="mr-2 flex rounded-lg bg-slate-100 p-0.5 text-xs font-semibold">
                {[
                  { key: "pending", label: "Pending", n: isDelView ? delPending.length : pending.length },
                  { key: "completed", label: "Completed", n: isDelView ? delCompleted.length : completed.length },
                ].map((m) => (
                  <button
                    key={m.key}
                    type="button"
                    onClick={() => setListMode(m.key)}
                    className={`rounded-md px-3 py-1 transition ${
                      listMode === m.key ? "bg-white text-sky-700 shadow-sm" : "text-slate-500 hover:text-slate-700"
                    }`}
                  >
                    {m.label} <span className="opacity-70">({m.n})</span>
                  </button>
                ))}
              </div>
            )}
            {fuReady && !((isDelView || view === "tasks") && listMode === "completed") && (
              <span className="mr-1 text-xs font-medium text-slate-500">Follow-ups:</span>
            )}
            {fuReady && !((isDelView || view === "tasks") && listMode === "completed") && FU_FILTERS.map((f) => (
              <button
                key={f.key}
                type="button"
                onClick={() => setFuFilter(f.key)}
                className={`rounded-lg px-3 py-1 text-xs font-semibold transition ${
                  fuFilter === f.key ? "bg-violet-600 text-white shadow-sm" : "bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50"
                }`}
              >
                {f.label}
              </button>
            ))}
            {canCompleteTasks && (isDelView || view === "tasks") && listMode !== "completed" && (() => {
              const activeRows = (isDelView ? delPending : pending).filter(canAdminComplete);
              if (activeRows.length === 0) return null;
              const allSelected = activeRows.every((r) => selected.has(r._key));
              const toggleSelectAll = () => {
                setSelected((prev) => {
                  const next = new Set(prev);
                  activeRows.forEach((r) => (allSelected ? next.delete(r._key) : next.add(r._key)));
                  return next;
                });
              };
              return (
                <button
                  type="button"
                  onClick={toggleSelectAll}
                  className={`ml-auto inline-flex items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-semibold transition ${
                    allSelected
                      ? "bg-emerald-600 text-white shadow-sm hover:bg-emerald-700"
                      : "bg-white text-emerald-700 ring-1 ring-emerald-200 hover:bg-emerald-50"
                  }`}
                >
                  <CheckCheck className="h-3.5 w-3.5" />
                  {allSelected ? `Deselect All (${activeRows.length})` : `Select All (${activeRows.length})`}
                </button>
              );
            })()}
          </div>
        )}

        {(canCompleteTasks || fuReady) && selectedRows.length > 0 && listMode !== "completed" && (
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sky-200 bg-sky-50 px-4 py-2">
            <p className="text-sm font-medium text-sky-800">
              {selectedRows.length} task{selectedRows.length === 1 ? "" : "s"} selected
              <span className="ml-1 font-normal text-sky-600">
                · {new Set(selectedRows.map((r) => r.person_name)).size} people
              </span>
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setSelected(new Set());
                  setConfirmBulkComplete(false);
                }}
                disabled={bulkCompleting}
                className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-white disabled:opacity-50"
              >
                <X className="h-3.5 w-3.5" /> Clear
              </button>
              {canCompleteTasks && (
                confirmBulkComplete ? (
                  <div className="flex items-center gap-1.5 rounded-lg bg-white px-2.5 py-1 ring-1 ring-emerald-200">
                    <span className="text-xs font-semibold text-emerald-800">
                      Mark {selectedRows.length} done?
                    </span>
                    <button
                      type="button"
                      onClick={onBulkComplete}
                      disabled={bulkCompleting}
                      className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      {bulkCompleting ? "Completing…" : "Yes, Complete"}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmBulkComplete(false)}
                      disabled={bulkCompleting}
                      className="rounded-md px-2 py-1 text-xs font-semibold text-slate-500 hover:bg-slate-100 disabled:opacity-50"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmBulkComplete(true)}
                    disabled={bulkCompleting}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white shadow-sm hover:bg-emerald-700 disabled:opacity-50"
                  >
                    <CheckCircle2 className="h-4 w-4" /> Complete Selected ({selectedRows.length})
                  </button>
                )
              )}
              {fuReady && followupSelectedRows.length > 0 && (
                <button
                  type="button"
                  onClick={() => setBulkRows(followupSelectedRows)}
                  disabled={bulkCompleting}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white shadow-sm hover:bg-sky-700 disabled:opacity-50"
                >
                  <MessageSquarePlus className="h-4 w-4" /> Follow-up on selected
                </button>
              )}
            </div>
          </div>
        )}

        {error && <div className="mb-3 rounded-xl border border-amber-100 bg-amber-50 px-4 py-3 text-sm text-amber-800">{error}</div>}

        <div className="min-h-0 flex-1 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          {loading ? (
            <div className="flex items-center justify-center py-20">
              <div className="h-8 w-8 animate-spin rounded-full border-2 border-sky-200 border-t-sky-600" />
            </div>
          ) : isDelView ? (
            <TaskTable
              rows={listMode === "completed" ? delCompleted : delPending}
              onSaveRemark={onSaveRemark}
              onOpenFollowup={fuReady ? setPanelRow : undefined}
              onCompleteTask={canCompleteTasks && listMode !== "completed" ? onCompleteTask : undefined}
              completingKeys={completingKeys}
              canSelectRow={canSelectRow}
              selectedKeys={(canCompleteTasks || fuReady) && listMode !== "completed" ? selected : undefined}
              onSelectionChange={(canCompleteTasks || fuReady) && listMode !== "completed" ? setSelected : undefined}
              variant="delegation"
            />
          ) : view === "users" ? (
            <GroupView
              kind="user"
              buckets={users}
              reportBuckets={reportUsers}
              from={completedFrom}
              onSaveRemark={onSaveRemark}
              onOpenFollowup={fuReady ? setPanelRow : undefined}
              onCompleteTask={canCompleteTasks ? onCompleteTask : undefined}
              completingKeys={completingKeys}
            />
          ) : view === "systems" ? (
            <GroupView
              kind="system"
              buckets={systems}
              reportBuckets={reportSystems}
              from={completedFrom}
              onSaveRemark={onSaveRemark}
              onOpenFollowup={fuReady ? setPanelRow : undefined}
              onCompleteTask={canCompleteTasks ? onCompleteTask : undefined}
              completingKeys={completingKeys}
            />
          ) : (
            <TaskTable
              rows={listMode === "completed" ? completed : pending}
              onSaveRemark={onSaveRemark}
              onOpenFollowup={fuReady ? setPanelRow : undefined}
              onCompleteTask={canCompleteTasks && listMode !== "completed" ? onCompleteTask : undefined}
              completingKeys={completingKeys}
              canSelectRow={canSelectRow}
              selectedKeys={(canCompleteTasks || fuReady) && listMode !== "completed" ? selected : undefined}
              onSelectionChange={(canCompleteTasks || fuReady) && listMode !== "completed" ? setSelected : undefined}
            />
          )}
        </div>
      </motion.div>

      {panelRow && (
        <FollowupPanel
          row={panelRow}
          by={followupBy}
          onSaved={(f) => onFollowupSaved(panelRow, f)}
          onClose={() => setPanelRow(null)}
        />
      )}
      {bulkRows && (
        <BulkFollowupModal
          rows={bulkRows}
          by={followupBy}
          onDone={onFollowupsSaved}
          onClose={() => setBulkRows(null)}
        />
      )}
    </div>
  );
}
