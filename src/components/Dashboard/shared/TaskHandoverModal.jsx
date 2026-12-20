import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  AlertTriangle,
  ArrowRightLeft,
  Check,
  CheckCircle2,
  ChevronDown,
  Loader2,
  RefreshCw,
  Search,
  UserCheck,
  UserX,
  X,
} from "lucide-react";
import {
  HANDOVER_SOURCE_LABELS,
  fetchAllUserTasksForHandover,
  fetchHandoverTargets,
  transferHandoverTasks,
} from "../../../services/taskHandoverApi";
import { setUserActive } from "../../../services/schemaApi";

const personName = (u) => u?.name || u?.username || "—";

const SOURCE_BADGE = {
  party: "bg-blue-50 text-blue-700 border-blue-200",
  subtask: "bg-indigo-50 text-indigo-700 border-indigo-200",
  delegation: "bg-purple-50 text-purple-700 border-purple-200",
  checklist_template: "bg-teal-50 text-teal-700 border-teal-200",
  checklist_occ: "bg-teal-50 text-teal-700 border-teal-200",
  weekly_call_template: "bg-amber-50 text-amber-700 border-amber-200",
  weekly_call_occ: "bg-amber-50 text-amber-700 border-amber-200",
  mis_template: "bg-rose-50 text-rose-700 border-rose-200",
  mis_occ: "bg-rose-50 text-rose-700 border-rose-200",
  order_mis: "bg-orange-50 text-orange-700 border-orange-200",
  company_manager: "bg-indigo-50 text-indigo-700 border-indigo-200",
};

export default function TaskHandoverModal({ user, onClose, onUserDeactivated }) {
  const [tasks, setTasks] = useState([]);
  const [warnings, setWarnings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [targets, setTargets] = useState([]);
  const [selected, setSelected] = useState(() => new Set());
  const [toUser, setToUser] = useState("");
  const [sourceFilter, setSourceFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [alsoDeactivate, setAlsoDeactivate] = useState(false);
  const [transferring, setTransferring] = useState(false);
  const [message, setMessage] = useState(null);
  const [targetOpen, setTargetOpen] = useState(false);
  const [targetSearch, setTargetSearch] = useState("");
  const targetRef = useRef(null);
  const targetInputRef = useRef(null);

  useEffect(() => {
    if (!targetOpen) return;
    setTargetSearch("");
    const timer = setTimeout(() => targetInputRef.current?.focus(), 20);
    const onDown = (e) => {
      if (targetRef.current && !targetRef.current.contains(e.target)) {
        setTargetOpen(false);
      }
    };
    const onKey = (e) => {
      if (e.key === "Escape") {
        e.preventDefault(); // close only this dropdown, not the pop-up around it
        setTargetOpen(false);
      }
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [targetOpen]);

  const selectedTarget = useMemo(
    () => targets.find((t) => String(t.id) === String(toUser)) || null,
    [targets, toUser]
  );

  const filteredTargets = useMemo(() => {
    const q = targetSearch.trim().toLowerCase();
    if (!q) return targets;
    return targets.filter((t) =>
      `${t.name || ""} ${t.username || ""} ${t.role || ""}`.toLowerCase().includes(q)
    );
  }, [targets, targetSearch]);

  const isUserActive = user?.is_active !== false;

  const load = useCallback(async () => {
    if (!user?.id) return;
    setLoading(true);
    try {
      const { tasks: list, warnings: w } = await fetchAllUserTasksForHandover({
        userId: user.id,
        userNames: [user.name, user.username],
      });
      setTasks(list);
      setWarnings(w);
      setSelected(new Set());
    } finally {
      setLoading(false);
    }
  }, [user?.id, user?.name, user?.username]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    fetchHandoverTargets()
      .then((rows) => setTargets(rows.filter((u) => Number(u.id) !== Number(user?.id))))
      .catch(() => setTargets([]));
  }, [user?.id]);

  const bySource = useMemo(() => {
    const m = {};
    tasks.forEach((t) => {
      m[t.source] = (m[t.source] || 0) + 1;
    });
    return m;
  }, [tasks]);

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return tasks.filter((t) => {
      if (sourceFilter !== "all" && t.source !== sourceFilter) return false;
      if (q) {
        const hay = `${t.ref} ${t.title} ${t.party} ${t.system || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [tasks, sourceFilter, search]);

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
    if (!picked.length) {
      setMessage({ type: "error", text: "Select at least one task to transfer." });
      return;
    }
    if (!toUser) {
      setMessage({ type: "error", text: "Choose the active user who should receive these tasks." });
      return;
    }
    const target = targets.find((u) => String(u.id) === String(toUser));
    const confirmText = alsoDeactivate && isUserActive
      ? `Permanently transfer ${picked.length} task(s) from ${personName(user)} to ${personName(target)} AND mark ${personName(user)} as Inactive?`
      : `Permanently transfer ${picked.length} task(s) from ${personName(user)} to ${personName(target)}? (These will NOT auto-return.)`;

    if (!window.confirm(confirmText)) return;

    setTransferring(true);
    try {
      const { done, failed } = await transferHandoverTasks({
        tasks: picked,
        fromUserId: user.id,
        toUserId: toUser,
        toUserName: target?.name || target?.username || "",
      });

      let deactivatedMsg = "";
      if (alsoDeactivate && isUserActive && done.length > 0 && failed.length === 0) {
        try {
          await setUserActive(user.id, false);
          onUserDeactivated?.(user.id);
          deactivatedMsg = ` ${personName(user)} marked Inactive.`;
        } catch (deactErr) {
          deactivatedMsg = ` (Could not mark Inactive: ${deactErr?.message || "error"})`;
        }
      }

      setMessage(
        failed.length
          ? {
              type: "error",
              text: `${done.length} transferred, ${failed.length} failed: ${failed
                .slice(0, 3)
                .map((f) => `${f.task.ref} (${f.error})`)
                .join("; ")}`,
            }
          : {
              type: "ok",
              text: `${done.length} task(s) permanently transferred to ${personName(target)}.${deactivatedMsg}`,
            }
      );
      await load();
    } catch (e) {
      setMessage({ type: "error", text: e?.message || "Transfer failed." });
    } finally {
      setTransferring(false);
    }
  };

  if (!user) return null;

  return createPortal(
    <div className="fixed inset-0 z-[110] flex items-center justify-center p-3 bg-black/50 backdrop-blur-[1px]">
      <div className="flex flex-col w-full max-w-5xl max-h-[92vh] bg-white rounded-2xl shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex flex-wrap items-start justify-between gap-3 px-5 py-4 text-white bg-gradient-to-r from-slate-800 via-indigo-800 to-indigo-600">
          <div>
            <div className="flex items-center gap-2.5 flex-wrap">
              <ArrowRightLeft className="w-5 h-5 text-indigo-200" />
              <h2 className="text-lg font-bold">
                Permanent Task Handover — {personName(user)}
              </h2>
              <span
                className={`inline-flex items-center gap-1 px-2.5 py-0.5 text-xs font-semibold rounded-full ${
                  isUserActive
                    ? "bg-emerald-400/20 text-emerald-100 border border-emerald-300/30"
                    : "bg-rose-400/20 text-rose-100 border border-rose-300/30"
                }`}
              >
                {isUserActive ? <UserCheck className="w-3 h-3" /> : <UserX className="w-3 h-3" />}
                {isUserActive ? "Active" : "Inactive"}
              </span>
            </div>
            <p className="mt-1 text-xs sm:text-sm text-indigo-100/90">
              @{user.username} · {user.role} — Transfers all selected open tasks &amp; recurring
              assignments permanently to another active user (no auto-return).
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={load}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium bg-white/15 hover:bg-white/25 rounded-lg transition"
              title="Refresh tasks"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} /> Refresh
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg hover:bg-white/20 transition"
              aria-label="Close"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Filter bar */}
        <div className="flex flex-wrap items-center gap-2 px-5 py-3 bg-gray-50 border-b border-gray-200">
          <button
            type="button"
            onClick={() => setSourceFilter("all")}
            className={`px-3 py-1 text-xs font-semibold rounded-full border transition ${
              sourceFilter === "all"
                ? "bg-indigo-600 text-white border-indigo-600"
                : "bg-white text-gray-700 border-gray-200 hover:bg-gray-100"
            }`}
          >
            All ({tasks.length})
          </button>
          {Object.entries(HANDOVER_SOURCE_LABELS).map(([k, label]) =>
            bySource[k] ? (
              <button
                key={k}
                type="button"
                onClick={() => setSourceFilter(k)}
                className={`px-3 py-1 text-xs font-semibold rounded-full border transition ${
                  sourceFilter === k
                    ? "bg-indigo-600 text-white border-indigo-600"
                    : "bg-white text-gray-700 border-gray-200 hover:bg-gray-100"
                }`}
              >
                {label} ({bySource[k]})
              </button>
            ) : null
          )}
          <div className="relative ml-auto w-full sm:w-56">
            <Search className="absolute w-3.5 h-3.5 text-gray-400 -translate-y-1/2 left-3 top-1/2" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search task / party / ref..."
              className="w-full py-1.5 pr-3 text-xs bg-white border border-gray-200 rounded-lg pl-8 focus:ring-2 focus:ring-indigo-500 focus:outline-none"
            />
          </div>
        </div>

        {/* Warnings / Feedback */}
        {(warnings.length > 0 || message) && (
          <div className="px-5 pt-3 space-y-2">
            {warnings.map((w, i) => (
              <div
                key={i}
                className="flex items-center gap-2 px-3 py-2 text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg"
              >
                <AlertTriangle className="w-4 h-4 shrink-0" /> {w}
              </div>
            ))}
            {message && (
              <div
                className={`flex items-center gap-2 px-3 py-2 text-xs font-medium rounded-lg border ${
                  message.type === "ok"
                    ? "text-emerald-800 bg-emerald-50 border-emerald-200"
                    : "text-red-700 bg-red-50 border-red-200"
                }`}
              >
                {message.type === "ok" ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                ) : (
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                )}
                <span>{message.text}</span>
              </div>
            )}
          </div>
        )}

        {/* Task list */}
        <div className="flex-1 overflow-y-auto px-5 py-3">
          {loading ? (
            <div className="flex items-center justify-center gap-2 py-16 text-sm text-gray-500">
              <Loader2 className="w-5 h-5 animate-spin text-indigo-600" /> Loading all assigned tasks…
            </div>
          ) : visible.length === 0 ? (
            <div className="py-14 text-center text-sm text-gray-500">
              {tasks.length === 0
                ? `${personName(user)} has no open tasks or active recurring assignments.`
                : "No tasks match the current filter."}
            </div>
          ) : (
            <div className="border border-gray-200 rounded-xl overflow-hidden">
              <table className="min-w-full text-xs sm:text-sm">
                <thead className="bg-gray-50 text-left text-[11px] font-semibold uppercase tracking-wide text-gray-500 border-b border-gray-200">
                  <tr>
                    <th className="w-10 px-3 py-2.5 text-center">
                      <input
                        type="checkbox"
                        checked={allVisibleSelected}
                        onChange={toggleAll}
                        className="w-4 h-4 rounded text-indigo-600"
                        title="Select all visible"
                      />
                    </th>
                    <th className="px-3 py-2.5">Module / Type</th>
                    <th className="px-3 py-2.5">Ref</th>
                    <th className="px-3 py-2.5">Task / Work</th>
                    <th className="px-3 py-2.5">Party / System</th>
                    <th className="px-3 py-2.5">Due / Schedule</th>
                    <th className="px-3 py-2.5">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {visible.map((t) => {
                    const checked = selected.has(t.key);
                    return (
                      <tr
                        key={t.key}
                        onClick={() => toggle(t.key)}
                        className={`cursor-pointer transition-colors ${
                          checked ? "bg-indigo-50/60" : "hover:bg-gray-50"
                        }`}
                      >
                        <td className="px-3 py-2.5 text-center" onClick={(e) => e.stopPropagation()}>
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggle(t.key)}
                            className="w-4 h-4 rounded text-indigo-600"
                          />
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap">
                          <span
                            className={`inline-flex px-2 py-0.5 text-[11px] font-semibold rounded-full border ${
                              SOURCE_BADGE[t.source] || "bg-gray-50 text-gray-700 border-gray-200"
                            }`}
                          >
                            {HANDOVER_SOURCE_LABELS[t.source] || t.source}
                          </span>
                          {t.role && (
                            <span className="ml-1.5 text-[11px] text-gray-400">({t.role})</span>
                          )}
                        </td>
                        <td className="px-3 py-2.5 font-mono text-xs text-gray-600 whitespace-nowrap">
                          {t.ref}
                        </td>
                        <td className="px-3 py-2.5 max-w-[280px]">
                          <p className="font-medium text-gray-800 truncate" title={t.title}>
                            {t.title}
                          </p>
                        </td>
                        <td className="px-3 py-2.5 text-gray-600 max-w-[180px] truncate">
                          {t.party}
                          {t.system ? ` · ${t.system}` : ""}
                        </td>
                        <td className="px-3 py-2.5 text-gray-600 whitespace-nowrap">
                          {t.dueDate || "—"}
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap">
                          <span className="px-2 py-0.5 text-[11px] font-medium rounded-md bg-gray-100 text-gray-700">
                            {t.status}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Footer action bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 bg-gray-50 border-t border-gray-200">
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-xs font-semibold text-gray-700">
              {selected.size} selected
            </span>
            {isUserActive && (
              <label className="inline-flex items-center gap-1.5 text-xs text-gray-700 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={alsoDeactivate}
                  onChange={(e) => setAlsoDeactivate(e.target.checked)}
                  className="w-3.5 h-3.5 rounded text-rose-600"
                />
                Also mark {personName(user)} Inactive after transfer
              </label>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Searchable Target User Dropdown */}
            <div ref={targetRef} className="relative min-w-[240px]">
              <button
                type="button"
                onClick={() => setTargetOpen((o) => !o)}
                className="w-full flex items-center justify-between gap-2 px-3 py-2 text-xs sm:text-sm bg-white border border-gray-300 rounded-xl hover:border-indigo-400 focus:ring-2 focus:ring-indigo-500 focus:outline-none text-left transition"
              >
                <span className={`truncate ${selectedTarget ? "text-gray-900 font-medium" : "text-gray-500"}`}>
                  {selectedTarget
                    ? `${personName(selectedTarget)} (${selectedTarget.role})`
                    : "Transfer selected tasks to…"}
                </span>
                <span className="flex items-center gap-1 shrink-0">
                  {selectedTarget && (
                    <span
                      role="button"
                      tabIndex={-1}
                      onClick={(e) => {
                        e.stopPropagation();
                        setToUser("");
                      }}
                      title="Clear selection"
                      className="p-0.5 rounded hover:bg-gray-100 text-gray-400 hover:text-gray-600"
                    >
                      <X className="w-3.5 h-3.5" />
                    </span>
                  )}
                  <ChevronDown
                    className={`w-4 h-4 text-gray-400 transition-transform ${targetOpen ? "rotate-180" : ""}`}
                  />
                </span>
              </button>

              {targetOpen && (
                <div data-kbd-menu className="absolute bottom-full mb-1.5 right-0 w-72 bg-white border border-gray-200 rounded-xl shadow-xl z-30 overflow-hidden">
                  <div className="p-2 border-b border-gray-100 bg-gray-50">
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 text-gray-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                      <input
                        ref={targetInputRef}
                        type="text"
                        value={targetSearch}
                        onChange={(e) => setTargetSearch(e.target.value)}
                        placeholder="Search user name or role…"
                        className="w-full pl-8 pr-2.5 py-1.5 text-xs bg-white border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                    </div>
                  </div>
                  <div className="max-h-56 overflow-y-auto py-1">
                    {filteredTargets.length === 0 ? (
                      <div className="px-3 py-4 text-center text-xs text-gray-400">
                        No active user found
                      </div>
                    ) : (
                      filteredTargets.map((t) => {
                        const isSel = String(t.id) === String(toUser);
                        return (
                          <button
                            key={t.id}
                            type="button"
                            data-kbd-option
                            onClick={() => {
                              setToUser(String(t.id));
                              setTargetOpen(false);
                            }}
                            className={`w-full flex items-center justify-between gap-2 px-3 py-2 text-left text-xs transition ${
                              isSel
                                ? "bg-indigo-50 text-indigo-700 font-semibold"
                                : "text-gray-700 hover:bg-gray-50"
                            }`}
                          >
                            <div className="min-w-0">
                              <p className="truncate font-medium">{personName(t)}</p>
                              <p className="truncate text-[11px] text-gray-400">
                                @{t.username} · {t.role}
                              </p>
                            </div>
                            {isSel && <Check className="w-4 h-4 text-indigo-600 shrink-0" />}
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>
              )}
            </div>
            <button
              type="button"
              disabled={transferring || selected.size === 0 || !toUser}
              onClick={doTransfer}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs sm:text-sm font-semibold text-white bg-indigo-600 rounded-xl hover:bg-indigo-700 disabled:opacity-50 disabled:cursor-not-allowed transition shadow-sm"
            >
              {transferring ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <ArrowRightLeft className="w-4 h-4" />
              )}
              Transfer Permanently
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
