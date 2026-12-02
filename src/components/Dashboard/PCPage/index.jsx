"use client";

import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { createPortal } from "react-dom";
import { motion } from "framer-motion";
import {
  Search,
  Building2,
  Layers,
  ClipboardList,
  Calendar,
  AlertTriangle,
  CheckCircle2,
  X,
  ChevronDown,
  User,
  RefreshCw,
} from "lucide-react";
import supabase from "../../../supabaseClient";
import {
  fetchDelegatedTasks,
  completeDelegatedTask,
  extendDelegatedTask,
  fetchChecklistTasks,
  fetchWeeklyCalls,
  fetchMISOccurrences,
} from "../../../services/schemaApi";
import DataTable from "../shared/DataTable";
import { getMisTaskCycleInfo } from "../../../utils/misTaskSchedule";
import { friendlyError } from "../../../utils/friendlyError";

const HEADERS = [
  "Person",
  "Task name",
  "Planned date",
  "Delay days",
  "Updated remarks",
];

function resolveCurrentUserId(user, userFilterData) {
  const fromProps =
    userFilterData?.userId ||
    userFilterData?.id ||
    user?.id ||
    user?.userId ||
    null;
  if (fromProps != null && fromProps !== "") return Number(fromProps);
  try {
    const raw =
      sessionStorage.getItem("userSession") || localStorage.getItem("userData");
    if (raw) {
      const parsed = JSON.parse(raw);
      const id =
        parsed?.filterData?.userId ||
        parsed?.filterData?.id ||
        parsed?.userId ||
        parsed?.id ||
        null;
      if (id != null && id !== "") return Number(id);
    }
  } catch {
    /* ignore */
  }
  return null;
}

function resolveCurrentUsername(user, userFilterData) {
  const fromProps =
    userFilterData?.username || user?.username || null;
  if (fromProps) return String(fromProps);
  try {
    const raw =
      sessionStorage.getItem("userSession") || localStorage.getItem("userData");
    if (raw) {
      const parsed = JSON.parse(raw);
      return parsed?.filterData?.username || parsed?.username || null;
    }
  } catch {
    /* ignore */
  }
  return null;
}

function resolveRole(userRole, user, userFilterData) {
  const r = (
    userRole ||
    user?.type ||
    user?.role ||
    userFilterData?.role ||
    ""
  ).toLowerCase();
  return r;
}

function formatDate(value) {
  if (!value) return "—";
  try {
    return new Date(value).toLocaleDateString("en-IN", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    });
  } catch {
    return "—";
  }
}

function delayDays(planned) {
  if (!planned) return null;
  const p = new Date(String(planned).slice(0, 10) + "T00:00:00");
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  if (Number.isNaN(p.getTime())) return null;
  return Math.round((today - p) / (24 * 60 * 60 * 1000));
}

function resolveTime(explicitTime, rawDateVal) {
  if (explicitTime) {
    const t = String(explicitTime).trim();
    if (/^\d{1,2}:\d{2}/.test(t)) return t.slice(0, 5);
  }
  if (!rawDateVal) return "18:00";
  const str = String(rawDateVal);
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) return "18:00";
  const d = new Date(str);
  if (isNaN(d.getTime())) return "18:00";
  if (d.getUTCHours() === 0 && d.getUTCMinutes() === 0) return "18:00";
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

function hasNoTime(explicitTime, rawDateVal) {
  if (explicitTime && /^\d{1,2}:\d{2}/.test(String(explicitTime).trim())) return false;
  if (!rawDateVal) return false;
  const str = String(rawDateVal);
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) return true;
  const d = new Date(str);
  if (isNaN(d.getTime())) return false;
  return d.getUTCHours() === 0 && d.getUTCMinutes() === 0;
}

const DAY_INDEX = {
  sunday: 0, monday: 1, tuesday: 2, wednesday: 3,
  thursday: 4, friday: 5, saturday: 6,
  sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6,
};

function getChecklistDelay(task) {
  if (!task) return null;
  const isDone = String(task.status || "").toLowerCase() === "completed";
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  if (task.task_date) {
    try {
      const scheduled = new Date(task.task_date);
      scheduled.setHours(0, 0, 0, 0);
      if (isDone) {
        const doneDate = task.updated_at ? new Date(task.updated_at) : today;
        doneDate.setHours(0, 0, 0, 0);
        const diff = Math.round((doneDate - scheduled) / (1000 * 60 * 60 * 24));
        return diff > 0 ? diff : 0;
      }
      const diff = Math.round((today - scheduled) / (1000 * 60 * 60 * 24));
      return diff > 0 ? diff : 0;
    } catch { /* ignore */ }
  }

  if (Array.isArray(task.days) && task.days.length > 0) {
    try {
      const currentDayIdx = today.getDay();
      const targetIndices = task.days
        .map((d) => DAY_INDEX[String(d).toLowerCase()])
        .filter((i) => i != null);
      if (targetIndices.length > 0) {
        let minDaysPassed = null;
        targetIndices.forEach((targetIdx) => {
          let daysPassed = currentDayIdx - targetIdx;
          if (daysPassed < 0) daysPassed += 7;
          if (minDaysPassed == null || daysPassed < minDaysPassed) minDaysPassed = daysPassed;
        });
        if (isDone) return 0;
        return minDaysPassed != null && minDaysPassed > 0 ? minDaysPassed : 0;
      }
    } catch { /* ignore */ }
  }

  if (!isDone && task.created_at) {
    try {
      const created = new Date(task.created_at);
      created.setHours(0, 0, 0, 0);
      const diff = Math.round((today - created) / (1000 * 60 * 60 * 24));
      return diff > 0 ? diff : 0;
    } catch { return 0; }
  }
  return 0;
}

function getWeeklyCallDelay(task) {
  if (!task) return null;
  const isDone = String(task.status || "").toLowerCase() === "completed";
  if (isDone) return 0;
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  if (Array.isArray(task.calling_days) && task.calling_days.length > 0) {
    try {
      const currentDayIdx = today.getDay();
      const targetIndices = task.calling_days
        .map((d) => DAY_INDEX[String(d).toLowerCase()])
        .filter((i) => i != null);
      if (targetIndices.length > 0) {
        let minDaysPassed = null;
        targetIndices.forEach((targetIdx) => {
          let daysPassed = currentDayIdx - targetIdx;
          if (daysPassed < 0) daysPassed += 7;
          if (minDaysPassed == null || daysPassed < minDaysPassed) minDaysPassed = daysPassed;
        });
        return minDaysPassed != null && minDaysPassed > 0 ? minDaysPassed : 0;
      }
    } catch { /* ignore */ }
  }

  if (task.created_at) {
    try {
      const created = new Date(task.created_at);
      created.setHours(0, 0, 0, 0);
      const diff = Math.round((today - created) / (1000 * 60 * 60 * 24));
      return diff > 0 ? diff : 0;
    } catch { return 0; }
  }
  return 0;
}

function MarkCompleteModal({ item, onClose, onDone }) {
  const [action, setAction] = useState("complete");
  const [extendDate, setExtendDate] = useState("");
  const [extendReason, setExtendReason] = useState("");
  const [remarks, setRemarks] = useState("");
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);

  if (!item) return null;

  const validate = () => {
    const next = {};
    if (action === "extend") {
      if (!extendDate) next.extendDate = "Extend date is required";
      if (!extendReason.trim()) next.extendReason = "Reason is required";
    }
    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const handleSubmit = async () => {
    if (!validate()) return;
    setSaving(true);
    try {
      if (item.source === "delegation") {
        if (action === "complete") {
          await completeDelegatedTask(item.id, remarks, item.planned_date);
        } else {
          await extendDelegatedTask(item.id, extendDate, extendReason);
        }
      } else {
        // Party / user_tasks
        if (action === "complete") {
          const actual = new Date().toISOString();
          const { error } = await supabase
            .from("user_tasks")
            .update({
              status: "Completed",
              remarks: remarks ? String(remarks).trim() : item.remarks || null,
              completed_at: actual,
            })
            .eq("id", item.id);
          if (error) throw error;
        } else {
          const { error } = await supabase
            .from("user_tasks")
            .update({
              expected_date_to_close: extendDate,
              remarks: extendReason.trim(),
              status: "In Progress",
            })
            .eq("id", item.id);
          if (error) throw error;
        }
      }
      onDone();
      onClose();
    } catch (err) {
      setErrors({ form: friendlyError(err, "Something went wrong. Please try again.") });
    } finally {
      setSaving(false);
    }
  };

  const modal = (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center p-3 sm:p-6"
      role="dialog"
      aria-modal="true"
    >
      <div
        className="absolute inset-0 bg-slate-900/45 backdrop-blur-sm"
        onClick={onClose}
      />
      <div className="relative w-full max-w-md overflow-hidden rounded-2xl bg-white shadow-2xl shadow-slate-900/15 ring-1 ring-black/5">
        <div className="border-b border-slate-100 px-5 py-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-100 text-emerald-600">
                <CheckCircle2 className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  {action === "complete" ? "Mark Task Complete" : "Extend Task"}
                </h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  {action === "complete"
                    ? "Confirm completion — remarks are optional"
                    : "Set a new target date and reason"}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="space-y-4 px-5 py-4">
          <div className="rounded-xl bg-slate-50 p-3.5 ring-1 ring-slate-100">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
              Task
            </p>
            <p className="mt-0.5 text-sm font-semibold text-slate-800">
              {item.task_name}
            </p>
            <div className="mt-3 grid grid-cols-3 gap-2 text-xs">
              <div>
                <p className="text-[10px] font-medium uppercase text-slate-400">
                  Source
                </p>
                <p className="mt-0.5 font-medium text-slate-700">
                  {item.source === "delegation" ? "Delegation" : "Party"}
                </p>
              </div>
              <div>
                <p className="text-[10px] font-medium uppercase text-slate-400">
                  Context
                </p>
                <p className="mt-0.5 truncate font-medium text-slate-700">
                  {item.context_label || "—"}
                </p>
              </div>
              <div>
                <p className="text-[10px] font-medium uppercase text-slate-400">
                  Planned
                </p>
                <p className="mt-0.5 flex items-center gap-1 font-medium text-slate-700">
                  <Calendar className="h-3 w-3 text-slate-400" />
                  {formatDate(item.planned_date)}
                </p>
              </div>
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-sm font-medium text-slate-700">
              Status
            </label>
            <div className="relative">
              <select
                value={action}
                onChange={(e) => {
                  setAction(e.target.value);
                  setErrors({});
                }}
                className="w-full appearance-none rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 pr-9 text-sm text-slate-800 outline-none focus:border-indigo-300 focus:ring-2 focus:ring-indigo-500/30"
              >
                <option value="complete">Complete</option>
                <option value="extend">Extend</option>
              </select>
              <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            </div>
          </div>

          {action === "extend" ? (
            <>
              <div>
                <label className="mb-1.5 block text-sm font-medium text-slate-700">
                  Extend Date <span className="text-red-500">*</span>
                </label>
                <input
                  type="date"
                  value={extendDate}
                  onChange={(e) => {
                    setExtendDate(e.target.value);
                    setErrors((p) => ({ ...p, extendDate: undefined }));
                  }}
                  className={`w-full rounded-xl border bg-white px-3.5 py-2.5 text-sm outline-none focus:ring-2 focus:ring-indigo-500/30 ${
                    errors.extendDate
                      ? "border-red-300"
                      : "border-slate-200 focus:border-indigo-300"
                  }`}
                />
                {errors.extendDate && (
                  <p className="mt-1 text-xs text-red-500">{errors.extendDate}</p>
                )}
              </div>
              <div>
                <label className="mb-1.5 block text-sm font-medium text-slate-700">
                  Extend Reason <span className="text-red-500">*</span>
                </label>
                <textarea
                  value={extendReason}
                  onChange={(e) => {
                    setExtendReason(e.target.value);
                    setErrors((p) => ({ ...p, extendReason: undefined }));
                  }}
                  rows={3}
                  placeholder="Why is this task being extended?…"
                  className={`w-full resize-none rounded-xl border bg-white px-3.5 py-2.5 text-sm outline-none focus:ring-2 focus:ring-indigo-500/30 ${
                    errors.extendReason
                      ? "border-red-300"
                      : "border-slate-200 focus:border-indigo-300"
                  }`}
                />
                {errors.extendReason && (
                  <p className="mt-1 text-xs text-red-500">{errors.extendReason}</p>
                )}
              </div>
            </>
          ) : (
            <div>
              <label className="mb-1.5 block text-sm font-medium text-slate-700">
                Remarks <span className="text-slate-400">(optional)</span>
              </label>
              <textarea
                value={remarks}
                onChange={(e) => setRemarks(e.target.value)}
                rows={3}
                placeholder="Any notes on completion…"
                className="w-full resize-none rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm outline-none focus:border-indigo-300 focus:ring-2 focus:ring-indigo-500/30"
              />
            </div>
          )}

          {errors.form && (
            <p className="text-sm text-red-600">{errors.form}</p>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-slate-100 bg-slate-50/70 px-5 py-3.5">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl px-4 py-2 text-sm font-medium text-slate-600 transition hover:bg-slate-100"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSubmit}
            disabled={saving}
            className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-sm font-semibold text-white shadow-sm transition disabled:opacity-60 ${
              action === "complete"
                ? "bg-emerald-600 hover:bg-emerald-700"
                : "bg-amber-500 hover:bg-amber-600"
            }`}
          >
            {saving ? (
              <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white/40 border-t-white" />
            ) : action === "complete" ? (
              <CheckCircle2 className="h-3.5 w-3.5" />
            ) : (
              <Calendar className="h-3.5 w-3.5" />
            )}
            {action === "complete" ? "Complete Task" : "Extend Task"}
          </button>
        </div>
      </div>
    </div>
  );

  return createPortal(modal, document.body);
}

export default function PCPage({ userRole = "admin", user, userFilterData }) {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [sourceFilter, setSourceFilter] = useState("all"); // all | party | delegation | checklist | weekly | mis
  const [selected, setSelected] = useState(null);
  const [error, setError] = useState("");
  const [remarkDrafts, setRemarkDrafts] = useState({});
  const [savingRemarksKey, setSavingRemarksKey] = useState(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState(50);

  const currentUserId = resolveCurrentUserId(user, userFilterData);
  const currentUsername = resolveCurrentUsername(user, userFilterData);
  const role = resolveRole(userRole, user, userFilterData);
  const isRestricted = role === "employee" || role === "user";

  const load = useCallback(async () => {
    try {
      setLoading(true);
      setError("");

      // Party system → assigned → pending (user_tasks)
      let partyQuery = supabase
        .from("user_tasks")
        .select(
          `
          id,
          task_no,
          description_of_work,
          expected_date_to_close,
          remarks,
          status,
          created_at,
          assigned_member_1,
          company:users!user_tasks_company_id_fkey ( id, name, company_name ),
          systems ( id, name ),
          assigned_member:users!user_tasks_assigned_member_1_fkey ( id, name, username )
        `
        )
        .in("status", ["Pending", "In Progress"])
        .order("expected_date_to_close", { ascending: true });

      if (isRestricted && currentUserId) {
        partyQuery = partyQuery.eq("assigned_member_1", currentUserId);
      }

      const { data: partyRows, error: partyErr } = await partyQuery;

      if (partyErr) throw partyErr;

      const partyMapped = (partyRows || []).map((t) => {
        const party =
          t.company?.company_name || t.company?.name || "Unknown party";
        const system = t.systems?.name || "—";
        const rawPlanned = t.expected_date_to_close || null;
        const planned = rawPlanned
          ? String(rawPlanned).slice(0, 10)
          : null;
        const needsSave = rawPlanned && hasNoTime(null, rawPlanned);
        return {
          id: t.id,
          source: "party",
          system_name: system,
          party_name: party,
          person_name:
            t.assigned_member?.name ||
            t.assigned_member?.username ||
            "—",
          context_label: `${party} · ${system}`,
          task_name: t.description_of_work || t.task_no || "Untitled",
          planned_date: planned,
          planned_time: resolveTime(null, rawPlanned),
          _needs_time_save: needsSave,
          _time_save_field: "expected_date_to_close",
          _time_save_date: planned,
          delay: delayDays(planned),
          remarks: t.remarks || "",
          status: t.status,
          assignee: t.assigned_member,
        };
      });

      // Delegation pending (not completed)
      let delMapped = [];
      try {
        const delRows = await fetchDelegatedTasks();
        delMapped = (delRows || [])
          .filter((t) => String(t.status || "").toLowerCase() !== "completed")
          .filter((t) => {
            if (!isRestricted || !currentUserId) return true;
            return Number(t.assigned_to) === Number(currentUserId);
          })
          .map((t) => {
            const rawPlanned = t.planned_date || t.target_date || null;
            const planned = rawPlanned
              ? String(rawPlanned).slice(0, 10)
              : null;
            const explicitTime = t.target_time || null;
            const needsSave = !explicitTime && rawPlanned && hasNoTime(null, rawPlanned);
            return {
              id: t.id,
              source: "delegation",
              system_name: "Delegation",
              party_name: "—",
              person_name:
                t.assignee?.name || t.assignee?.username || "—",
              context_label: "Delegation",
              task_name: t.task_details || "Untitled",
              planned_date: planned,
              planned_time: resolveTime(explicitTime, rawPlanned),
              _needs_time_save: needsSave,
              _time_save_field: "target_time",
              _time_save_date: planned,
              delay: delayDays(planned),
              remarks: t.remarks || "",
              status: t.status,
              assignee: t.assignee,
              serial_number: t.serial_number,
            };
          });
      } catch (e) {
        console.warn("delegated_tasks load:", e?.message);
      }

      // Checklist pending
      let checklistMapped = [];
      try {
        const clRows = await fetchChecklistTasks();
        checklistMapped = (clRows || [])
          .filter((t) => String(t.status || "").toLowerCase() !== "completed")
          .map((t) => {
            const explicitTime = t.task_time || null;
            const needsSave = !explicitTime;
            return {
            id: t.checklist_task_id || t.id,
            source: "checklist",
            system_name: "Checklist",
            party_name: t.task_type || "—",
            person_name: t.doer_name || t.name || "—",
            context_label: `Checklist · ${t.task_category || "single"}`,
            task_name: t.task_name || "Untitled",
            planned_date: t.occurrence_date || null,
            planned_time: resolveTime(explicitTime, t.occurrence_date),
            _needs_time_save: needsSave && !!t.occurrence_date,
            _time_save_field: "task_time",
            _time_save_date: t.occurrence_date,
            _checklist_task_id: t.checklist_task_id || null,
            delay: delayDays(t.occurrence_date),
            remarks: t.remarks || "",
            status: t.status,
          };
          });
      } catch (e) {
        console.warn("checklist_tasks load:", e?.message);
      }

      // Weekly calls pending (including overdue occurrences from earlier weeks)
      let weeklyMapped = [];
      try {
        const wkRows = await fetchWeeklyCalls();
        weeklyMapped = (wkRows || [])
          .filter((t) => String(t.status || "").toLowerCase() !== "completed")
          .map((t) => {
            const explicitTime = t.calling_time || null;
            const needsSave = !explicitTime;
            return {
              id: t.id,
              source: "weekly",
              system_name: "Weekly Call",
              party_name: t.party_name || "—",
              person_name: t.calling_person_name || "—",
              context_label: `Weekly · ${t.party_name || ""}`,
              task_name: t.task_description || t.party_name || "Untitled",
              planned_date: t.occurrence_date || null,
              planned_time: resolveTime(explicitTime, t.occurrence_date),
              _needs_time_save: needsSave && !!t.occurrence_date,
              _time_save_field: "calling_time",
              _time_save_date: t.occurrence_date,
              _weekly_call_id: t.weekly_call_id || null,
              delay: delayDays(t.occurrence_date),
              remarks: t.customer_said || "",
              status: t.status,
            };
          });
      } catch (e) {
        console.warn("weekly_calls load:", e?.message);
      }

      // MIS tasks pending (from mis_task_occurrences)
      let misMapped = [];
      try {
        const misRows = await fetchMISOccurrences({
          userId: currentUserId,
          username: currentUsername,
          userRole: role || "admin",
          selectedAssignedUserId: "all",
          skipSync: true,
        });
        misMapped = (misRows || [])
          .filter((t) => !(t._cycle?.isCompleted ?? (String(t.status || "").toLowerCase() === "completed")))
          .map((t) => {
            const cycle = t._cycle || getMisTaskCycleInfo(t);
            const planned = cycle.scheduledDateStr;
            const partyName =
              t.order?.party_name ||
              (Array.isArray(t.managed_companies) && t.managed_companies.length > 0
                ? t.managed_companies.join(", ")
                : "—");
            const personName =
              t.assigned_user?.name ||
              t.assigned_user?.username ||
              (Array.isArray(t._associatedManagers) && t._associatedManagers.length > 0
                ? t._associatedManagers
                    .map((m) => m?.name || m?.username)
                    .filter(Boolean)
                    .join(", ")
                : null) ||
              "—";
            const taskTitle = t.task_name || "Untitled";
            const fullTaskName = t.description
              ? `${taskTitle} — ${t.description}`
              : taskTitle;
            return {
              id: t.id,
              source: "mis",
              system_name: "MIS Tasks",
              party_name: partyName,
              person_name: personName,
              context_label:
                partyName !== "—" ? `MIS · ${partyName}` : "MIS Tasks",
              task_name: fullTaskName,
              planned_date: planned,
              planned_time: resolveTime(null, planned),
              _needs_time_save: false,
              delay: delayDays(planned),
              remarks: t.remarks || "",
              status: t.status,
              assignee: t.assigned_user,
              is_occurrence: !!t.is_occurrence,
            };
          });
      } catch (e) {
        console.warn("mis_tasks load:", e?.message);
      }

      // One DB row can expand into several occurrences (a weekly call or a
      // checklist repeated across days) and they all carry the same id, so a
      // source+id key would repeat and React would reuse the wrong rows.
      const seen = new Map();
      setRows(
        [
          ...partyMapped,
          ...delMapped,
          ...checklistMapped,
          ...weeklyMapped,
          ...misMapped,
        ].map(
          (r) => {
            const base = `${r.source}-${r.id}-${r.planned_date || "na"}`;
            const n = (seen.get(base) || 0) + 1;
            seen.set(base, n);
            return { ...r, _key: n === 1 ? base : `${base}#${n}` };
          }
        )
      );
    } catch (e) {
      console.error(e);
      setError(friendlyError(e, "Could not load PC tasks. Please try again."));
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, [currentUserId, currentUsername, role, isRestricted]);

  useEffect(() => {
    load();
  }, [load]);

  const savedTimeRef = useRef(new Set());
  useEffect(() => {
    const toSave = rows.filter(
      (r) => r._needs_time_save && !savedTimeRef.current.has(`${r.source}_${r.id}`)
    );
    if (toSave.length === 0) return;
    const TABLE_MAP = {
      party: "user_tasks",
      delegation: "delegated_tasks",
      checklist: "checklist_tasks",
      weekly: "weekly_calls",
    };
    (async () => {
      for (const r of toSave) {
        const key = `${r.source}_${r.id}`;
        const table = TABLE_MAP[r.source];
        const field = r._time_save_field;
        if (!table || !field) continue;
        try {
          const taskId =
            r.source === "checklist" && r._checklist_task_id
              ? r._checklist_task_id
              : r.source === "weekly" && r._weekly_call_id
              ? r._weekly_call_id
              : r.id;
          let value = "18:00";
          if (r.source === "party" && r._time_save_date) {
            const d = new Date(r._time_save_date + "T18:00:00");
            value = d.toISOString();
          }
          await supabase
            .from(table)
            .update({ [field]: value })
            .eq("id", taskId);
          savedTimeRef.current.add(key);
        } catch (e) {
          console.warn("Failed to save default time for task", r.id, e);
        }
      }
    })();
  }, [rows]);

  const rowKey = (row) => row._key || `${row.source}-${row.id}`;
  const saveTimersRef = useRef({});

  const persistRemarks = async (row, text) => {
    const key = rowKey(row);
    setSavingRemarksKey(key);
    try {
      const value = text ? String(text).trim() : null;
      if (row.source === "delegation") {
        const { error: upErr } = await supabase
          .from("delegated_tasks")
          .update({ remarks: value })
          .eq("id", row.id);
        if (upErr) throw upErr;
      } else if (row.source === "mis") {
        const misTable = row.is_occurrence ? "mis_task_occurrences" : "mis_tasks";
        const { error: upErr } = await supabase
          .from(misTable)
          .update({ remarks: value, updated_at: new Date().toISOString() })
          .eq("id", row.id);
        if (upErr) throw upErr;
      } else {
        const { error: upErr } = await supabase
          .from("user_tasks")
          .update({ remarks: value })
          .eq("id", row.id);
        if (upErr) throw upErr;
      }
      setRows((prev) =>
        prev.map((r) =>
          r.source === row.source && r.id === row.id
            ? { ...r, remarks: value || "" }
            : r
        )
      );
    } catch (e) {
      console.error(e);
    } finally {
      setSavingRemarksKey((cur) => (cur === key ? null : cur));
    }
  };

  const onRemarksChange = (row, value) => {
    const key = rowKey(row);
    setRemarkDrafts((prev) => ({ ...prev, [key]: value }));
    if (saveTimersRef.current[key]) {
      clearTimeout(saveTimersRef.current[key]);
    }
    saveTimersRef.current[key] = setTimeout(() => {
      persistRemarks(row, value);
    }, 700);
  };

  useEffect(() => {
    return () => {
      Object.values(saveTimersRef.current || {}).forEach((timer) => {
        try {
          clearTimeout(timer);
        } catch {
          /* ignore */
        }
      });
    };
  }, []);

  const searchFilteredRows = useMemo(() => {
    if (!search.trim()) return rows;
    const q = search.trim().toLowerCase();
    return rows.filter((r) =>
      [
        r.system_name,
        r.party_name,
        r.person_name,
        r.task_name,
        r.remarks,
        r.context_label,
        r.assignee?.name,
      ]
        .map((v) => String(v || "").toLowerCase())
        .join(" ")
        .includes(q)
    );
  }, [rows, search]);

  const filtered = useMemo(() => {
    let list = searchFilteredRows;
    if (sourceFilter === "party") list = list.filter((r) => r.source === "party");
    if (sourceFilter === "delegation")
      list = list.filter((r) => r.source === "delegation");
    if (sourceFilter === "checklist")
      list = list.filter((r) => r.source === "checklist");
    if (sourceFilter === "weekly")
      list = list.filter((r) => r.source === "weekly");
    if (sourceFilter === "mis")
      list = list.filter((r) => r.source === "mis");
    return [...list].sort((a, b) => {
      const da = a.delay ?? -9999;
      const db = b.delay ?? -9999;
      return db - da;
    });
  }, [searchFilteredRows, sourceFilter]);

  useEffect(() => {
    setCurrentPage(1);
  }, [search, sourceFilter]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / itemsPerPage));
  const paginated = useMemo(
    () => filtered.slice((currentPage - 1) * itemsPerPage, currentPage * itemsPerPage),
    [filtered, currentPage, itemsPerPage]
  );

  const counts = useMemo(
    () => ({
      all: searchFilteredRows.length,
      party: searchFilteredRows.filter((r) => r.source === "party").length,
      delegation: searchFilteredRows.filter((r) => r.source === "delegation").length,
      checklist: searchFilteredRows.filter((r) => r.source === "checklist").length,
      weekly: searchFilteredRows.filter((r) => r.source === "weekly").length,
      mis: searchFilteredRows.filter((r) => r.source === "mis").length,
    }),
    [searchFilteredRows]
  );

  const renderRow = (row) => {
    const d = row.delay;
    const key = rowKey(row);
    const draft =
      remarkDrafts[key] !== undefined ? remarkDrafts[key] : row.remarks || "";
    return (
      <tr key={key} className="transition hover:bg-slate-50/60">
        <td className="px-4 py-3 text-center align-middle">
          <div className="flex items-start gap-2">
            <span
              className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${
                row.source === "delegation"
                  ? "bg-violet-100 text-violet-600"
                  : row.source === "checklist"
                    ? "bg-emerald-100 text-emerald-600"
                    : row.source === "weekly"
                      ? "bg-purple-100 text-purple-600"
                      : row.source === "mis"
                        ? "bg-amber-100 text-amber-600"
                        : "bg-sky-100 text-sky-600"
              }`}
            >
              {row.source === "delegation" ||
              row.source === "checklist" ||
              row.source === "weekly" ||
              row.source === "mis" ? (
                <ClipboardList className="h-3.5 w-3.5" />
              ) : (
                <Building2 className="h-3.5 w-3.5" />
              )}
            </span>
            <div className="min-w-0">
              <p className="text-sm font-medium text-slate-800">
                {row.person_name || "—"}
              </p>
              {row.source === "party" && (
                <p className="text-xs text-slate-500">{row.party_name}</p>
              )}
              {row.source === "delegation" && (
                <p className="text-xs font-medium text-violet-500">Delegation</p>
              )}
              {row.source === "checklist" && (
                <p className="text-xs font-medium text-emerald-600">Checklist</p>
              )}
              {row.source === "weekly" && (
                <p className="text-xs font-medium text-purple-500">Weekly Call</p>
              )}
              {row.source === "mis" && (
                <p className="text-xs font-medium text-amber-600">
                  {row.party_name && row.party_name !== "—"
                    ? `MIS · ${row.party_name}`
                    : "MIS Task"}
                </p>
              )}
            </div>
          </div>
        </td>
        <td className="min-w-[280px] max-w-[420px] px-4 py-3 text-center align-middle">
          <p className="whitespace-pre-wrap break-words text-sm font-medium leading-relaxed text-slate-800">
            {row.task_name}
          </p>
        </td>
        <td className="whitespace-nowrap px-4 py-3 text-sm text-slate-600 text-center align-middle">
          <div className="flex flex-col items-center">
            <span>{formatDate(row.planned_date)}</span>
            {row.planned_time && (
              <span className="text-xs text-slate-400">{row.planned_time}</span>
            )}
          </div>
        </td>
        <td className="whitespace-nowrap px-4 py-3 text-sm text-center align-middle">
          {d == null ? (
            <span className="text-slate-400">—</span>
          ) : d > 0 ? (
            <span className="inline-flex items-center gap-1 font-semibold text-red-600">
              <AlertTriangle className="h-3.5 w-3.5" />
              +{d}d
            </span>
          ) : d === 0 ? (
            <span className="font-medium text-amber-600">Due today</span>
          ) : (
            <span className="font-medium text-emerald-600">{d}d</span>
          )}
        </td>
        <td className="min-w-[220px] px-4 py-3 text-center align-middle">
          <textarea
            value={draft}
            onChange={(e) => {
              onRemarksChange(row, e.target.value);
              const el = e.target;
              el.style.height = "auto";
              el.style.height = `${Math.max(el.scrollHeight, 36)}px`;
            }}
            onFocus={(e) => {
              const el = e.target;
              el.style.height = "auto";
              el.style.height = `${Math.max(el.scrollHeight, 36)}px`;
            }}
            rows={1}
            placeholder="Write remarks…"
            className="w-full resize-none overflow-hidden rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs leading-5 text-slate-700 outline-none focus:border-indigo-300 focus:ring-2 focus:ring-indigo-500/20"
            style={{ minHeight: "36px" }}
          />
          {savingRemarksKey === key && (
            <p className="mt-1 text-[10px] text-slate-400">Saving…</p>
          )}
        </td>
      </tr>
    );
  };

  const renderCard = (row) => {
    const d = row.delay;
    const key = rowKey(row);
    const draft =
      remarkDrafts[key] !== undefined ? remarkDrafts[key] : row.remarks || "";
    return (
      <div key={key} className="p-4 sm:p-5 flex flex-col gap-4 transition-all duration-300 rounded-2xl shadow-sm border border-gray-100 relative overflow-hidden bg-white hover:shadow-md">
        <div className="absolute top-0 left-0 right-0 h-1 bg-gradient-to-r from-blue-500 to-purple-500 opacity-80"></div>
        <div className="flex justify-between items-start mt-1">
          <div>
            <span className="font-extrabold text-transparent bg-clip-text bg-gradient-to-r from-blue-600 to-purple-600 text-lg tracking-tight">
              {row.task_name || "Untitled"}
            </span>
            <p className="text-xs font-medium text-gray-500 mt-0.5">
              {row.source === "delegation"
                ? "Delegation"
                : row.source === "checklist"
                  ? `Checklist · ${row.party_name}`
                  : row.source === "weekly"
                    ? `Weekly Call · ${row.party_name}`
                    : row.source === "mis"
                      ? row.party_name && row.party_name !== "—"
                        ? `MIS Task · ${row.party_name}`
                        : "MIS Task"
                      : `${row.system_name} · ${row.party_name}`}
            </p>
          </div>
          <span className="inline-flex items-center rounded-lg bg-slate-50 px-2 py-1 text-[11px] font-medium text-slate-600 ring-1 ring-slate-100">
            {row.person_name || "—"}
          </span>
        </div>
        <div className="grid grid-cols-2 gap-x-4 gap-y-4 text-sm bg-gray-50/50 p-4 rounded-xl border border-gray-100/50">
          <div>
            <span className="block text-[11px] font-bold text-gray-400 uppercase tracking-wider mb-1">Planned Date</span>
            <span className="font-semibold text-gray-900">{formatDate(row.planned_date)}</span>
            {row.planned_time && (
              <span className="block text-xs text-gray-500">{row.planned_time}</span>
            )}
          </div>
          <div>
            <span className="block text-[11px] font-bold text-gray-400 uppercase tracking-wider mb-1">Delay Days</span>
            <span className="font-semibold text-gray-900">
              {d == null ? "—" : d > 0 ? `+${d}d` : d === 0 ? "Due today" : `${d}d`}
            </span>
          </div>
          <div className="col-span-2">
            <span className="block text-[11px] font-bold text-gray-400 uppercase tracking-wider mb-1">Remarks</span>
            <textarea
              value={draft}
              onChange={(e) => {
                onRemarksChange(row, e.target.value);
                const el = e.target;
                el.style.height = "auto";
                el.style.height = `${Math.max(el.scrollHeight, 36)}px`;
              }}
              onFocus={(e) => {
                const el = e.target;
                el.style.height = "auto";
                el.style.height = `${Math.max(el.scrollHeight, 36)}px`;
              }}
              rows={1}
              placeholder="Write remarks…"
              className="w-full resize-none overflow-hidden rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs leading-5 text-slate-700 outline-none focus:border-indigo-300 focus:ring-2 focus:ring-indigo-500/20"
              style={{ minHeight: "36px" }}
            />
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="h-full flex flex-col min-h-0">
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.35 }}
        className="flex flex-col flex-1 min-h-0"
      >
        <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search system, party, task…"
              className="w-full rounded-xl border border-slate-200 bg-white py-2 pl-9 pr-3 text-sm outline-none focus:border-indigo-300 focus:ring-2 focus:ring-indigo-500/30"
            />
          </div>
          <div className="flex flex-wrap gap-1.5 items-center">
            {[
              { key: "all", label: "All", n: counts.all },
              { key: "party", label: "Party", n: counts.party },
              { key: "delegation", label: "Delegation", n: counts.delegation },
              { key: "checklist", label: "Checklist", n: counts.checklist },
              { key: "weekly", label: "Weekly", n: counts.weekly },
              { key: "mis", label: "MIS Tasks", n: counts.mis },
            ].map((f) => (
              <button
                key={f.key}
                type="button"
                onClick={() => setSourceFilter(f.key)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  sourceFilter === f.key
                    ? "bg-sky-600 text-white shadow-sm"
                    : "bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50"
                }`}
              >
                {f.label}
                <span className="ml-1 opacity-70">({f.n})</span>
              </button>
            ))}
            <button
              type="button"
              onClick={load}
              disabled={loading}
              title="Refresh data"
              className="rounded-lg p-1.5 text-slate-500 ring-1 ring-slate-200 bg-white hover:bg-slate-50 transition disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            </button>
          </div>
        </div>

        {error && (
          <div className="mb-4 rounded-xl border border-amber-100 bg-amber-50 px-4 py-3 text-sm text-amber-800">
            {error}
          </div>
        )}

        <div className="flex-1 min-h-0 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          {loading ? (
            <div className="flex items-center justify-center py-20">
              <div className="h-8 w-8 animate-spin rounded-full border-2 border-sky-200 border-t-sky-600" />
            </div>
          ) : (
            <DataTable
              headers={HEADERS}
              data={paginated}
              renderRow={renderRow}
              renderCard={renderCard}
              minWidth="min-w-[900px]"
              currentPage={currentPage}
              totalPages={totalPages}
              itemsPerPage={itemsPerPage}
              onPageChange={setCurrentPage}
              onItemsPerPageChange={(n) => { setItemsPerPage(n); setCurrentPage(1); }}
              totalResults={filtered.length}
            />
          )}
        </div>
      </motion.div>
    </div>
  );
}
