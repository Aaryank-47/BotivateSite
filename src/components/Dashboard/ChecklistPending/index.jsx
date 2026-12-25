"use client";

import { publishCount } from "../../../utils/sidebarCounts";
import { useState, useEffect, useCallback, useMemo } from "react";
import { createPortal } from "react-dom";
import { motion, AnimatePresence } from "framer-motion";
import {
  Search,
  RefreshCw,
  CheckCircle2,
  X,
  ListChecks,
  Phone,
  Calendar,
  Clock,
  AlertTriangle,
  Paperclip,
  Upload,
  ClipboardList,
} from "lucide-react";
import {
  fetchChecklistTasks,
  updateChecklistTask,
  fetchWeeklyCalls,
  updateWeeklyCall,
  fetchMISOccurrences,
  updateMISTaskStatus,
} from "../../../services/schemaApi";
import DataTable from "../shared/DataTable";
import { getMisTaskCycleInfo } from "../../../utils/misTaskSchedule";
import { friendlyError } from "../../../utils/friendlyError";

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

function getTaskDateTime(r) {
  let date = r?.task_date || r?.date || null;
  let time = r?.task_time || r?.time || null;

  if ((!date || !time) && r?.description) {
    const match = r.description.match(
      /\[Scheduled:\s*(?:Date:\s*([^\s|]+))?(?:\s*\|\s*)?(?:Time:\s*([^\s\]]+))?\]/i
    );
    if (match) {
      if (!date && match[1]) date = match[1];
      if (!time && match[2]) time = match[2];
    }
  }

  return { date, time };
}

function getWeeklyCallTime(r) {
  let time = r?.calling_time || r?.time || null;
  if (!time && r?.task_description) {
    const match = r.task_description.match(/\[Calling Time:\s*([^\s\]]+)\]/i);
    if (match && match[1]) time = match[1];
  }
  return time;
}

function formatTaskTime(timeStr) {
  if (!timeStr) return "";
  try {
    const parts = String(timeStr).split(":");
    if (parts.length >= 2) {
      const hour = parseInt(parts[0], 10);
      const m = parts[1];
      const ampm = hour >= 12 ? "PM" : "AM";
      const formattedHour = hour % 12 || 12;
      return `${formattedHour}:${m.padStart(2, "0")} ${ampm}`;
    }
    return timeStr;
  } catch {
    return timeStr;
  }
}

function cleanDescription(desc) {
  if (!desc) return "";
  return desc.replace(/\n?\[Scheduled:.*?\]/g, "").trim();
}

function statusStyle(status) {
  const s = String(status || "").toLowerCase();
  if (s === "completed")
    return "bg-emerald-50 text-emerald-700 ring-emerald-200/70";
  if (s === "issue") return "bg-rose-50 text-rose-700 ring-rose-200/70";
  if (s === "in progress")
    return "bg-sky-50 text-sky-700 ring-sky-200/70";
  return "bg-indigo-50 text-indigo-700 ring-indigo-200/70";
}

async function fileToDataUrl(file) {
  if (!file) return null;
  try {
    const reader = new FileReader();
    return await new Promise((resolve) => {
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => resolve(file.name || "attachment");
      reader.readAsDataURL(file);
    });
  } catch {
    return file.name || "attachment";
  }
}

/* ── Checklist Update Modal ─────────────────────────────────────────────── */
function ChecklistUpdateModal({ task, onClose, onDone }) {
  const isCompleted =
    String(task?.status || "").toLowerCase() === "completed";
  const [status, setStatus] = useState(isCompleted ? "Completed" : "Pending");
  const [remarks, setRemarks] = useState(task?.remarks || "");
  const [proofFile, setProofFile] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  if (!task) return null;

  const handleSave = async () => {
    setSaving(true);
    setError("");
    try {
      const proof_url = await fileToDataUrl(proofFile);
      await updateChecklistTask(task.occurrence_id || task.id || task.checklist_task_id, {
        status,
        remarks,
        ...(proof_url ? { proof_url } : {}),
      });
      onDone?.();
      onClose();
    } catch (e) {
      setError(friendlyError(e, "Could not save the update. Please try again."));
    } finally {
      setSaving(false);
    }
  };

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-sm">
      <motion.div
        initial={{ opacity: 0, scale: 0.95 }}
        animate={{ opacity: 1, scale: 1 }}
        className="w-full max-w-md overflow-hidden rounded-2xl bg-white shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-slate-100 bg-gradient-to-r from-emerald-50 to-white px-5 py-4">
          <div>
            <h3 className="text-lg font-semibold text-slate-900">
              {isCompleted ? "Edit Completed Checklist" : "Update Checklist"}
            </h3>
            {isCompleted && (
              <p className="mt-0.5 text-xs text-slate-500">
                Update remarks or attach files — status can still be changed
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="space-y-4 p-5">
          <p className="text-sm text-slate-600">
            <span className="font-medium text-slate-800">
              {task.task_name || "Task"}
            </span>
            {task.name ? ` · ${task.name}` : ""}
            {getTaskDateTime(task).time && (
              <span className="block mt-0.5 text-xs text-slate-500">
                Scheduled at {formatTaskTime(getTaskDateTime(task).time)}
              </span>
            )}
          </p>
          <div>
            <label className="mb-1.5 block text-sm font-medium text-slate-700">
              Status
            </label>
            <div className="grid grid-cols-2 gap-2">
              {["Pending", "Completed"].map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setStatus(s)}
                  className={`rounded-xl border px-3 py-2.5 text-sm font-medium transition ${
                    status === s
                      ? s === "Completed"
                        ? "border-emerald-400 bg-emerald-50 text-emerald-700"
                        : "border-indigo-400 bg-indigo-50 text-indigo-700"
                      : "border-slate-200 text-slate-600 hover:bg-slate-50"
                  }`}
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
          <div>
            <label className="mb-1.5 block text-sm font-medium text-slate-700">
              Remarks
            </label>
            <textarea
              rows={3}
              value={remarks}
              onChange={(e) => setRemarks(e.target.value)}
              placeholder={
                isCompleted
                  ? "Add or update notes…"
                  : "Optional notes…"
              }
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm outline-none focus:ring-2 focus:ring-emerald-500/40"
            />
          </div>
          <div>
            <label className="mb-1.5 flex items-center gap-1.5 text-sm font-medium text-slate-700">
              <Paperclip className="h-3.5 w-3.5 text-slate-400" />
              Attachment (audio / file) — optional
            </label>
            <label className="flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-6 transition hover:border-emerald-300 hover:bg-emerald-50/40">
              <Upload className="mb-2 h-6 w-6 text-slate-400" />
              <span className="text-xs text-slate-500">
                {proofFile
                  ? proofFile.name
                  : isCompleted
                    ? "Attach late audio / file (optional)"
                    : "Click to attach audio or file (optional)"}
              </span>
              <input
                type="file"
                accept="audio/*,image/*,.mp3,.wav,.m4a,.ogg,.pdf,.png,.jpg,.jpeg"
                className="hidden"
                onChange={(e) => setProofFile(e.target.files?.[0] || null)}
              />
            </label>
          </div>
          {error && <p className="text-sm text-red-600">{error}</p>}
        </div>
        <div className="flex justify-end gap-2 border-t border-slate-100 bg-slate-50/60 px-5 py-4">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-600 hover:bg-white"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={handleSave}
            className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-600 px-4 py-2 text-sm font-semibold text-white shadow-sm disabled:opacity-60"
          >
            <CheckCircle2 className="h-4 w-4" />
            {saving ? "Saving…" : isCompleted ? "Save changes" : "Save"}
          </button>
        </div>
      </motion.div>
    </div>,
    document.body
  );
}

/* ── Weekly Call Update Modal ───────────────────────────────────────────── */
function WeeklyUpdateModal({ task, onClose, onDone, onEscalate }) {
  const isCompleted =
    String(task?.status || "").toLowerCase() === "completed";
  const [hasIssue, setHasIssue] = useState(
    isCompleted ? false : task?.has_issue === true ? true : null
  );
  const [customerSaid, setCustomerSaid] = useState(
    task?.customer_said || ""
  );
  const [remarks, setRemarks] = useState(task?.remarks || "");
  const [proofFile, setProofFile] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  if (!task) return null;

  const handleSave = async () => {
    // Completed edit mode: allow saving notes/audio without forcing issue choice
    if (!isCompleted && hasIssue === null) {
      setError("Please select whether there is an issue");
      return;
    }

    setSaving(true);
    setError("");
    try {
      const proof_url = await fileToDataUrl(proofFile);

      if (hasIssue === true) {
        await updateWeeklyCall(task.id, {
          has_issue: true,
          remarks: remarks || customerSaid,
          customer_said: customerSaid || remarks,
          proof_url: proof_url || null,
          status: "Issue",
        });
        onDone?.();
        onClose();
        onEscalate?.(task);
        return;
      }

      await updateWeeklyCall(task.id, {
        has_issue: false,
        customer_said: customerSaid,
        remarks: remarks || customerSaid,
        proof_url: proof_url || null,
        status: isCompleted || hasIssue === false ? "Completed" : "Pending",
      });
      onDone?.();
      onClose();
    } catch (e) {
      setError(friendlyError(e, "Could not save the update. Please try again."));
    } finally {
      setSaving(false);
    }
  };

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-sm">
      <motion.div
        initial={{ opacity: 0, scale: 0.95 }}
        animate={{ opacity: 1, scale: 1 }}
        className="w-full max-w-md overflow-hidden rounded-2xl bg-white shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-slate-100 bg-gradient-to-r from-violet-50 to-white px-5 py-4">
          <div>
            <h3 className="text-lg font-semibold text-slate-900">
              {isCompleted ? "Edit Completed Weekly Call" : "Update Weekly Call"}
            </h3>
            {isCompleted && (
              <p className="mt-0.5 text-xs text-slate-500">
                Update notes or attach proof — you can reopen if needed
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="space-y-4 p-5">
          <p className="text-sm text-slate-600">
            <span className="font-medium text-slate-800">
              {task.party_name || "Party"}
            </span>
            {task.calling_person_name
              ? ` · ${task.calling_person_name}`
              : ""}
          </p>

          {/* Pending: force issue choice. Completed: secondary "reopen / escalate" */}
          {!isCompleted ? (
            <div>
              <label className="mb-1.5 block text-sm font-medium text-slate-700">
                Have any issue? <span className="text-red-500">*</span>
              </label>
              <div className="grid grid-cols-2 gap-2">
                {[
                  { v: false, label: "No" },
                  { v: true, label: "Yes" },
                ].map((opt) => (
                  <button
                    key={String(opt.v)}
                    type="button"
                    onClick={() => {
                      setHasIssue(opt.v);
                      setError("");
                    }}
                    className={`rounded-xl border px-3 py-2.5 text-sm font-medium transition ${
                      hasIssue === opt.v
                        ? opt.v
                          ? "border-rose-400 bg-rose-50 text-rose-700"
                          : "border-emerald-400 bg-emerald-50 text-emerald-700"
                        : "border-slate-200 text-slate-600 hover:bg-slate-50"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              {hasIssue === true && (
                <p className="mt-2 flex items-start gap-1.5 text-xs text-amber-700">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  After saving you will be taken to Assign Task to create a follow-up.
                </p>
              )}
            </div>
          ) : (
            <div>
              <label className="mb-1.5 block text-sm font-medium text-slate-700">
                Reopen / escalate?
              </label>
              <div className="grid grid-cols-2 gap-2">
                {[
                  { v: false, label: "Keep completed" },
                  { v: true, label: "Yes — escalate" },
                ].map((opt) => (
                  <button
                    key={String(opt.v)}
                    type="button"
                    onClick={() => {
                      setHasIssue(opt.v);
                      setError("");
                    }}
                    className={`rounded-xl border px-3 py-2.5 text-sm font-medium transition ${
                      hasIssue === opt.v
                        ? opt.v
                          ? "border-rose-400 bg-rose-50 text-rose-700"
                          : "border-emerald-400 bg-emerald-50 text-emerald-700"
                        : "border-slate-200 text-slate-600 hover:bg-slate-50"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              {hasIssue === true && (
                <p className="mt-2 flex items-start gap-1.5 text-xs text-amber-700">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  Will mark as Issue and open Assign Task for follow-up.
                </p>
              )}
            </div>
          )}

          {(hasIssue === true || (isCompleted && hasIssue !== true)) && (
            <>
              {hasIssue === true ? (
                <div>
                  <label className="mb-1.5 block text-sm font-medium text-slate-700">
                    Remarks
                  </label>
                  <textarea
                    rows={3}
                    value={remarks}
                    onChange={(e) => setRemarks(e.target.value)}
                    placeholder="Describe the issue…"
                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm outline-none focus:ring-2 focus:ring-violet-500/40"
                  />
                </div>
              ) : (
                <div>
                  <label className="mb-1.5 block text-sm font-medium text-slate-700">
                    What did customer say?
                  </label>
                  <textarea
                    rows={3}
                    value={customerSaid}
                    onChange={(e) => setCustomerSaid(e.target.value)}
                    placeholder="Summary of the conversation…"
                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm outline-none focus:ring-2 focus:ring-violet-500/40"
                  />
                </div>
              )}
              <div>
                <label className="mb-1.5 flex items-center gap-1.5 text-sm font-medium text-slate-700">
                  <Paperclip className="h-3.5 w-3.5 text-slate-400" />
                  Proof of call (audio)
                </label>
                <label className="flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-6 transition hover:border-violet-300 hover:bg-violet-50/40">
                  <Upload className="mb-2 h-6 w-6 text-slate-400" />
                  <span className="text-xs text-slate-500">
                    {proofFile
                      ? proofFile.name
                      : isCompleted
                        ? "Attach late audio (optional)"
                        : "Click to attach voice call audio"}
                  </span>
                  <input
                    type="file"
                    accept="audio/*,.mp3,.wav,.m4a,.ogg"
                    className="hidden"
                    onChange={(e) =>
                      setProofFile(e.target.files?.[0] || null)
                    }
                  />
                </label>
                <p className="mt-1 text-[11px] text-slate-400">
                  Optional — you can save without attaching audio
                </p>
              </div>
            </>
          )}

          {/* Pending + No: customer said + audio (same as before) */}
          {!isCompleted && hasIssue === false && (
            <>
              <div>
                <label className="mb-1.5 block text-sm font-medium text-slate-700">
                  What did customer say?
                </label>
                <textarea
                  rows={3}
                  value={customerSaid}
                  onChange={(e) => setCustomerSaid(e.target.value)}
                  placeholder="Summary of the conversation…"
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm outline-none focus:ring-2 focus:ring-violet-500/40"
                />
              </div>
              <div>
                <label className="mb-1.5 flex items-center gap-1.5 text-sm font-medium text-slate-700">
                  <Paperclip className="h-3.5 w-3.5 text-slate-400" />
                  Proof of call (audio)
                </label>
                <label className="flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-6 transition hover:border-violet-300 hover:bg-violet-50/40">
                  <Upload className="mb-2 h-6 w-6 text-slate-400" />
                  <span className="text-xs text-slate-500">
                    {proofFile
                      ? proofFile.name
                      : "Click to attach voice call audio"}
                  </span>
                  <input
                    type="file"
                    accept="audio/*,.mp3,.wav,.m4a,.ogg"
                    className="hidden"
                    onChange={(e) =>
                      setProofFile(e.target.files?.[0] || null)
                    }
                  />
                </label>
                <p className="mt-1 text-[11px] text-slate-400">
                  Optional — you can save without attaching audio
                </p>
              </div>
            </>
          )}

          {error && <p className="text-sm text-red-600">{error}</p>}
        </div>
        <div className="flex justify-end gap-2 border-t border-slate-100 bg-slate-50/60 px-5 py-4">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-600 hover:bg-white"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={handleSave}
            className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-violet-500 to-purple-600 px-4 py-2 text-sm font-semibold text-white shadow-sm disabled:opacity-60"
          >
            <CheckCircle2 className="h-4 w-4" />
            {saving
              ? "Saving…"
              : hasIssue
                ? "Save & Open Assign Task"
                : isCompleted
                  ? "Save changes"
                  : "Save"}
          </button>
        </div>
      </motion.div>
    </div>,
    document.body
  );
}

/* ── Status sub-tabs (Pending / Completed) ──────────────────────────────── */
function StatusSubTabs({ tab, setTab, pendingCount, completedCount }) {
  return (
    <div className="flex flex-shrink-0 gap-2">
      <button
        type="button"
        onClick={() => setTab("pending")}
        className={`flex-shrink-0 whitespace-nowrap rounded-xl px-3 py-1.5 text-sm font-semibold transition ${
          tab === "pending"
            ? "bg-indigo-600 text-white shadow-sm"
            : "bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50"
        }`}
      >
        Pending ({pendingCount})
      </button>
      <button
        type="button"
        onClick={() => setTab("completed")}
        className={`flex-shrink-0 whitespace-nowrap rounded-xl px-3 py-1.5 text-sm font-semibold transition ${
          tab === "completed"
            ? "bg-emerald-600 text-white shadow-sm"
            : "bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50"
        }`}
      >
        Completed ({completedCount})
      </button>
    </div>
  );
}

const DAY_INDEX = {
  sunday: 0,
  monday: 1,
  tuesday: 2,
  wednesday: 3,
  thursday: 4,
  friday: 5,
  saturday: 6,
};

function getChecklistDelay(task) {
  if (!task) return null;
  const isDone = String(task.status || "").toLowerCase() === "completed";
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  if (task.occurrence_date || task.due_date) {
    try {
      const scheduled = new Date(String(task.occurrence_date || task.due_date).slice(0, 10) + "T00:00:00");
      scheduled.setHours(0, 0, 0, 0);
      if (isDone) {
        const rawDone = task.actual_date || task.completed_at || task.updated_at;
        const doneDate = rawDone ? new Date(rawDone) : today;
        doneDate.setHours(0, 0, 0, 0);
        const diff = Math.round((doneDate - scheduled) / (1000 * 60 * 60 * 24));
        return diff > 0 ? diff : 0;
      }
      const diff = Math.round((today - scheduled) / (1000 * 60 * 60 * 24));
      return diff > 0 ? diff : 0;
    } catch {
      /* ignore */
    }
  }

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
    } catch {
      /* ignore */
    }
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
          if (minDaysPassed == null || daysPassed < minDaysPassed) {
            minDaysPassed = daysPassed;
          }
        });
        if (isDone) return 0;
        return minDaysPassed != null && minDaysPassed > 0 ? minDaysPassed : 0;
      }
    } catch {
      /* ignore */
    }
  }

  if (!isDone && task.created_at) {
    try {
      const created = new Date(task.created_at);
      created.setHours(0, 0, 0, 0);
      const diff = Math.round((today - created) / (1000 * 60 * 60 * 24));
      return diff > 0 ? diff : 0;
    } catch {
      return 0;
    }
  }

  return 0;
}

function getWeeklyCallDelay(task) {
  if (!task) return null;
  const isDone = String(task.status || "").toLowerCase() === "completed";
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  if (task.occurrence_date || task.due_date) {
    try {
      const scheduled = new Date(String(task.occurrence_date || task.due_date).slice(0, 10) + "T00:00:00");
      scheduled.setHours(0, 0, 0, 0);
      if (isDone) {
        const rawDone = task.actual_date || task.completed_at || task.updated_at;
        const doneDate = rawDone ? new Date(rawDone) : today;
        doneDate.setHours(0, 0, 0, 0);
        const diff = Math.round((doneDate - scheduled) / (1000 * 60 * 60 * 24));
        return diff > 0 ? diff : 0;
      }
      const diff = Math.round((today - scheduled) / (1000 * 60 * 60 * 24));
      return diff > 0 ? diff : 0;
    } catch {
      /* ignore */
    }
  }

  if (isDone) return 0;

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
          if (minDaysPassed == null || daysPassed < minDaysPassed) {
            minDaysPassed = daysPassed;
          }
        });
        return minDaysPassed != null && minDaysPassed > 0 ? minDaysPassed : 0;
      }
    } catch {
      /* ignore */
    }
  }

  if (task.created_at) {
    try {
      const created = new Date(task.created_at);
      created.setHours(0, 0, 0, 0);
      const diff = Math.round((today - created) / (1000 * 60 * 60 * 24));
      return diff > 0 ? diff : 0;
    } catch {
      return 0;
    }
  }

  return 0;
}

/* ── Checklist table panel ──────────────────────────────────────────────── */
const CHECKLIST_PENDING_HEADERS = [
  "Action",
  "Task",
  "Doer",
  "Category",
  "Type",
  "Time",
  "Date",
  "Delay",
];

const CHECKLIST_COMPLETED_HEADERS = [
  "Action",
  "Task",
  "Doer",
  "Category",
  "Type",
  "Time",
  "Date",
  "Actual",
  "Delay",
];

function useChecklistPanel({ userRole, user, userFilterData }) {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [statusTab, setStatusTab] = useState("pending");
  const [updateItem, setUpdateItem] = useState(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState(50);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await fetchChecklistTasks();
      setRows(Array.isArray(data) ? data : []);
    } catch (e) {
      console.error(e);
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  // Who is logged in — employees/HOD users only see checklist tasks assigned to them;
  // admin / superadmin keep the full list.
  const session = useMemo(() => {
    try {
      return JSON.parse(sessionStorage.getItem("userSession") || "{}");
    } catch {
      return {};
    }
  }, []);
  const currentUserId =
    user?.id ||
    user?.userId ||
    userFilterData?.userId ||
    userFilterData?.id ||
    session.userId ||
    session.id ||
    null;
  const role = (userRole || user?.role || user?.type || session.role || "").toLowerCase();
  const seesAllChecklist = role === "admin" || role === "superadmin";

  // Only the logged-in user's own tasks (unless they have full access)
  const scopedRows = useMemo(() => {
    if (seesAllChecklist || !currentUserId) return rows;
    return rows.filter(
      (r) => String(r.assigned_to ?? "") === String(currentUserId)
    );
  }, [rows, seesAllChecklist, currentUserId]);

  // Keep all past & current pending occurrences visible; sort oldest due first
  const pending = useMemo(
    () =>
      scopedRows
        .filter((r) => String(r.status || "").toLowerCase() !== "completed")
        .sort((a, b) => {
          const da = a.occurrence_date ? new Date(a.occurrence_date + "T00:00:00").getTime() : Number.MAX_SAFE_INTEGER;
          const db = b.occurrence_date ? new Date(b.occurrence_date + "T00:00:00").getTime() : Number.MAX_SAFE_INTEGER;
          return da - db;
        }),
    [scopedRows]
  );
  useEffect(() => {
    publishCount("checklist-pending:checklist", pending.length);
  }, [pending.length]);

  const completed = useMemo(
    () =>
      scopedRows
        .filter((r) => String(r.status || "").toLowerCase() === "completed")
        .sort((a, b) => {
          const ta = new Date(a.actual_date || a.completed_at || a.updated_at || a.created_at || 0).getTime();
          const tb = new Date(b.actual_date || b.completed_at || b.updated_at || b.created_at || 0).getTime();
          return tb - ta;
        }),
    [scopedRows]
  );

  const filtered = useMemo(() => {
    const base = statusTab === "completed" ? completed : pending;
    const q = search.trim().toLowerCase();
    if (!q) return base;
    return base.filter(
      (r) =>
        String(r.task_name || "").toLowerCase().includes(q) ||
        String(r.name || "").toLowerCase().includes(q) ||
        String(r.doer_name || "").toLowerCase().includes(q) ||
        String(r.task_type || "").toLowerCase().includes(q) ||
        String(r.status || "").toLowerCase().includes(q)
    );
  }, [statusTab, pending, completed, search]);

  useEffect(() => {
    setCurrentPage(1);
  }, [search, statusTab]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / itemsPerPage));
  const paginated = useMemo(
    () => filtered.slice((currentPage - 1) * itemsPerPage, currentPage * itemsPerPage),
    [filtered, currentPage, itemsPerPage]
  );

  const renderRow = (r) => {
    const dt = getTaskDateTime(r);
    const cleanDesc = cleanDescription(r.description);
    const delay = getChecklistDelay(r);
    return (
      <tr
        key={`${r.id || r.checklist_task_id || "cl"}_${r.occurrence_date || ""}`}
        className="hover:bg-slate-50/60 transition"
      >
        <td className="px-4 py-3 text-center align-middle">
          <button
            type="button"
            onClick={() => setUpdateItem(r)}
            className="inline-flex items-center justify-center rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white shadow-sm transition hover:bg-emerald-700 active:scale-95 focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
          >
            Update
          </button>
        </td>
        <td className="px-4 py-3 text-center align-middle">
          <div className="font-medium text-slate-800">
            {r.task_name || "—"}
          </div>
          {cleanDesc && (
            <div className="mt-0.5 line-clamp-1 text-xs text-slate-400">
              {cleanDesc}
            </div>
          )}
        </td>
        <td className="px-4 py-3 text-center text-slate-700 align-middle">{r.doer_name || r.name || "—"}</td>
        <td className="px-4 py-3 text-center capitalize text-slate-600 align-middle">
          {r.task_category || "—"}
        </td>
        <td className="px-4 py-3 text-center text-slate-600 align-middle">
          {r.task_type || "—"}
        </td>
        <td className="px-4 py-3 text-center align-middle">
          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700">
            <Clock className="h-3 w-3 text-emerald-500" />
            {dt.time ? formatTaskTime(dt.time) : "6:00 PM"}
          </span>
        </td>
        <td className="px-4 py-3 text-center align-middle">
          {r.occurrence_date ? (
            <span className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-semibold ${r.is_today ? "bg-emerald-50 text-emerald-700" : "bg-blue-50 text-blue-700"}`}>
              {new Date(r.occurrence_date + "T00:00:00").toLocaleDateString("en-GB", { day: "2-digit", month: "2-digit", year: "numeric" }).replace(/\//g, "-")}
            </span>
          ) : (
            <span className="text-xs text-slate-400">—</span>
          )}
        </td>
        {statusTab === "completed" && (
          <td className="whitespace-nowrap px-4 py-3 text-center text-slate-500 align-middle">
            {formatDate(r.actual_date || r.updated_at || r.created_at)}
          </td>
        )}
        <td className="whitespace-nowrap px-4 py-3 text-center align-middle">
          {delay == null ? (
            <span className="text-slate-400">—</span>
          ) : (
            <span
              className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold ${
                delay > 0
                  ? "bg-rose-50 text-rose-700 ring-1 ring-rose-200"
                  : r.is_today && statusTab !== "completed"
                  ? "bg-amber-50 text-amber-700 ring-1 ring-amber-200"
                  : "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200"
              }`}
            >
              {delay > 0
                ? `Overdue (+${delay}d)`
                : r.is_today && statusTab !== "completed"
                ? "Due Today"
                : "On Time"}
            </span>
          )}
        </td>
      </tr>
    );
  };

  const renderCard = (r) => {
    const dt = getTaskDateTime(r);
    const cleanDesc = cleanDescription(r.description);
    const delay = getChecklistDelay(r);
    return (
      <div key={`${r.id || r.checklist_task_id || "cl"}_${r.occurrence_date || ""}`} className="p-4 sm:p-5 flex flex-col gap-4 transition-all duration-300 rounded-2xl shadow-sm border border-gray-100 relative overflow-hidden bg-white hover:shadow-md">
        <div className="absolute top-0 left-0 right-0 h-1 bg-gradient-to-r from-blue-500 to-purple-500 opacity-80"></div>

        <div className="flex justify-between items-start mt-1">
          <div>
            <span className="font-extrabold text-transparent bg-clip-text bg-gradient-to-r from-blue-600 to-purple-600 text-lg tracking-tight">
              {r.task_name || "—"}
            </span>
            <p className="text-xs font-medium text-gray-500 mt-0.5">{r.task_type || "—"} · {r.task_category || "—"}</p>
          </div>
          <button
              type="button"
              onClick={() => setUpdateItem(r)}
              className="inline-flex items-center justify-center rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white shadow-sm transition hover:bg-emerald-700 active:scale-95"
            >
              Update
            </button>
        </div>

        <div className="grid grid-cols-2 gap-x-4 gap-y-4 text-sm bg-gray-50/50 p-4 rounded-xl border border-gray-100/50">
          <div className="col-span-2">
            <span className="block text-[11px] font-bold text-gray-400 uppercase tracking-wider mb-1">Description</span>
            <span className="font-semibold text-gray-900">{cleanDesc || "—"}</span>
          </div>
          <div>
            <span className="block text-[11px] font-bold text-gray-400 uppercase tracking-wider mb-1">Doer</span>
            <span className="font-semibold text-gray-900">{r.assigned_to_user?.name || r.assigned_to_user?.username || r.name || "—"}</span>
          </div>
          <div>
            <span className="block text-[11px] font-bold text-gray-400 uppercase tracking-wider mb-1">Time</span>
            <span className="font-semibold text-gray-900">
              {dt.time ? formatTaskTime(dt.time) : "6:00 PM"}
            </span>
          </div>
          {statusTab === "completed" && (
            <div>
              <span className="block text-[11px] font-bold text-gray-400 uppercase tracking-wider mb-1">Actual</span>
              <span className="font-semibold text-gray-900">{formatDate(r.actual_date || r.updated_at || r.created_at)}</span>
            </div>
          )}
          <div>
            <span className="block text-[11px] font-bold text-gray-400 uppercase tracking-wider mb-1">Delay</span>
            <span
              className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold ${
                delay > 0
                  ? "bg-rose-50 text-rose-700 ring-1 ring-rose-200"
                  : r.is_today && statusTab !== "completed"
                  ? "bg-amber-50 text-amber-700 ring-1 ring-amber-200"
                  : "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200"
              }`}
            >
              {delay > 0
                ? `Overdue (+${delay}d)`
                : r.is_today && statusTab !== "completed"
                ? "Due Today"
                : "On Time"}
            </span>
          </div>
          <div className="col-span-2">
            <span className="block text-[11px] font-bold text-gray-400 uppercase tracking-wider mb-1">Date</span>
            {r.occurrence_date ? (
              <span className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-semibold ${r.is_today ? "bg-emerald-50 text-emerald-700" : "bg-blue-50 text-blue-700"}`}>
                {r.is_today ? "Today · " : ""}{new Date(r.occurrence_date + "T00:00:00").toLocaleDateString("en-GB", { day: "2-digit", month: "2-digit", year: "numeric" }).replace(/\//g, "-")}
              </span>
            ) : <span className="text-xs text-slate-400">—</span>}
          </div>
        </div>
      </div>
    );
  };

  const header = (
    <>
      <StatusSubTabs
        tab={statusTab}
        setTab={setStatusTab}
        pendingCount={pending.length}
        completedCount={completed.length}
      />
      <div className="relative min-w-[120px] flex-1">
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search checklist…"
          className="w-full rounded-xl border border-slate-200 py-2 pl-9 pr-3 text-sm outline-none focus:ring-2 focus:ring-emerald-500/30"
        />
      </div>
      <button
        type="button"
        onClick={load}
        className="inline-flex flex-shrink-0 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-600 hover:bg-slate-50"
      >
        <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
        Refresh
      </button>
    </>
  );

  const body = (
    <div className="flex flex-col flex-1 min-h-0">
      <div className="flex-1 min-h-0 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        {loading ? (
          <div className="px-4 py-12 text-center text-slate-400">Loading…</div>
        ) : (
          <DataTable
            headers={statusTab === "completed" ? CHECKLIST_COMPLETED_HEADERS : CHECKLIST_PENDING_HEADERS}
            data={paginated}
            renderRow={renderRow}
            renderCard={renderCard}
            minWidth={statusTab === "completed" ? "min-w-[800px]" : "min-w-[720px]"}
            currentPage={currentPage}
            totalPages={totalPages}
            itemsPerPage={itemsPerPage}
            onPageChange={setCurrentPage}
            onItemsPerPageChange={(n) => { setItemsPerPage(n); setCurrentPage(1); }}
            totalResults={filtered.length}
          />
        )}
      </div>

      {updateItem && (
        <ChecklistUpdateModal
          task={updateItem}
          onClose={() => setUpdateItem(null)}
          onDone={load}
        />
      )}
    </div>
  );

  return { header, body };
}

/* ── Weekly calls table panel ───────────────────────────────────────────── */
const WEEKLY_PENDING_HEADERS = [
  "Action",
  "Party",
  "Responsible",
  "Client Number",
  "Caller",
  "Date",
  "Time",
  "Delay",
];

const WEEKLY_COMPLETED_HEADERS = [
  "Action",
  "Party",
  "Responsible",
  "Client Number",
  "Caller",
  "Date",
  "Time",
  "Actual",
  "Delay",
];

function useWeeklyPanel({ userRole, user, userFilterData, onEscalate }) {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [statusTab, setStatusTab] = useState("pending");
  const [updateItem, setUpdateItem] = useState(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState(50);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await fetchWeeklyCalls();
      setRows(Array.isArray(data) ? data : []);
    } catch (e) {
      console.error(e);
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  // Who is logged in — only admin / superadmin see every caller's weekly calls.
  // Everyone else (employees/HOD/users) sees only the calls assigned to them as
  // the calling person (matched by id when available, else by name).
  const session = useMemo(() => {
    try {
      return JSON.parse(sessionStorage.getItem("userSession") || "{}");
    } catch {
      return {};
    }
  }, []);
  const role = (userRole || user?.role || user?.type || session.role || "").toLowerCase();
  const seesAllWeekly = role === "admin" || role === "superadmin";

  const currentUserId =
    user?.id ||
    user?.userId ||
    userFilterData?.userId ||
    userFilterData?.id ||
    session.userId ||
    session.id ||
    session.filterData?.userId ||
    null;

  const currentUserNames = useMemo(() => {
    const candidates = [
      userFilterData?.name,
      userFilterData?.username,
      user?.name,
      user?.username,
      session.filterData?.name,
      session.name,
      session.username,
    ];
    return candidates
      .filter(Boolean)
      .map((n) => String(n).trim().toLowerCase());
  }, [userFilterData, user, session]);

  // Only the logged-in caller's own weekly calls (unless they have full access)
  const scopedRows = useMemo(() => {
    if (seesAllWeekly) return rows;
    if (!currentUserId && currentUserNames.length === 0) return rows;
    return rows.filter((r) => {
      if (
        currentUserId != null &&
        r.calling_person_id != null &&
        String(r.calling_person_id) === String(currentUserId)
      ) {
        return true;
      }
      const callerName = String(r.calling_person_name || "").trim().toLowerCase();
      return callerName !== "" && currentUserNames.includes(callerName);
    });
  }, [rows, seesAllWeekly, currentUserId, currentUserNames]);

  // Keep all past & current pending weekly call occurrences visible; sort oldest due first
  const pending = useMemo(
    () =>
      scopedRows
        .filter((r) => String(r.status || "").toLowerCase() !== "completed")
        .sort((a, b) => {
          const da = a.occurrence_date ? new Date(a.occurrence_date + "T00:00:00").getTime() : Number.MAX_SAFE_INTEGER;
          const db = b.occurrence_date ? new Date(b.occurrence_date + "T00:00:00").getTime() : Number.MAX_SAFE_INTEGER;
          return da - db;
        }),
    [scopedRows]
  );
  useEffect(() => {
    publishCount("checklist-pending:weekly", pending.length);
  }, [pending.length]);

  const completed = useMemo(
    () =>
      scopedRows
        .filter((r) => String(r.status || "").toLowerCase() === "completed")
        .sort((a, b) => {
          const ta = new Date(a.actual_date || a.completed_at || a.updated_at || a.created_at || 0).getTime();
          const tb = new Date(b.actual_date || b.completed_at || b.updated_at || b.created_at || 0).getTime();
          return tb - ta;
        }),
    [scopedRows]
  );

  const filtered = useMemo(() => {
    const base = statusTab === "completed" ? completed : pending;
    const q = search.trim().toLowerCase();
    if (!q) return base;
    return base.filter(
      (r) =>
        String(r.party_name || "").toLowerCase().includes(q) ||
        String(r.calling_person_name || "").toLowerCase().includes(q) ||
        String(r.responsible_person || "").toLowerCase().includes(q) ||
        String(r.status || "").toLowerCase().includes(q)
    );
  }, [statusTab, pending, completed, search]);

  useEffect(() => {
    setCurrentPage(1);
  }, [search, statusTab]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / itemsPerPage));
  const paginated = useMemo(
    () => filtered.slice((currentPage - 1) * itemsPerPage, currentPage * itemsPerPage),
    [filtered, currentPage, itemsPerPage]
  );

  const renderRow = (r) => {
    const delay = getWeeklyCallDelay(r);
    return (
      <tr
        key={r.id}
        className="hover:bg-slate-50/60 transition"
      >
        <td className="px-4 py-3 text-center align-middle">
          <button
            type="button"
            onClick={() => setUpdateItem(r)}
            className="inline-flex items-center justify-center rounded-lg bg-violet-600 px-3.5 py-1.5 text-xs font-semibold text-white shadow-sm transition hover:bg-violet-700 active:scale-95 focus:outline-none focus:ring-2 focus:ring-violet-500/40"
          >
            Update
          </button>
        </td>
        <td className="px-4 py-3 text-center align-middle">
          <div className="font-medium text-slate-800">
            {r.party_name || "—"}
          </div>
          {r.task_description && (
            <div className="mt-0.5 line-clamp-1 text-xs text-slate-400">
              {r.task_description}
            </div>
          )}
        </td>
        <td className="px-4 py-3 text-center text-slate-700 align-middle">
          {r.responsible_person || "—"}
        </td>
        <td className="px-4 py-3 text-center text-slate-600 align-middle">
          {r.responsible_phone || "—"}
        </td>
        <td className="px-4 py-3 text-center text-slate-700 align-middle">
          {r.calling_person_name || "—"}
        </td>
        <td className="px-4 py-3 text-center align-middle">
          {r.occurrence_date ? (
            <span className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-semibold ${r.is_today ? "bg-violet-50 text-violet-700" : "bg-blue-50 text-blue-700"}`}>
              {new Date(r.occurrence_date + "T00:00:00").toLocaleDateString("en-GB", { day: "2-digit", month: "2-digit", year: "numeric" }).replace(/\//g, "-")}
            </span>
          ) : <span className="text-xs text-slate-400">—</span>}
        </td>
        <td className="px-4 py-3 text-center align-middle">
          {(() => {
            const t = getWeeklyCallTime(r);
            return (
              <span className="inline-flex items-center gap-1 rounded-full bg-violet-50 px-2 py-0.5 text-xs font-semibold text-violet-700">
                <Clock className="h-3 w-3 text-violet-500" />
                {t ? formatTaskTime(t) : "6:00 PM"}
              </span>
            );
          })()}
        </td>
        {statusTab === "completed" && (
          <td className="whitespace-nowrap px-4 py-3 text-center text-slate-500 align-middle">
            {formatDate(r.actual_date || r.updated_at || r.created_at)}
          </td>
        )}
        <td className="whitespace-nowrap px-4 py-3 text-center align-middle">
          {delay == null ? (
            <span className="text-slate-400">—</span>
          ) : (
            <span
              className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold ${
                delay > 0
                  ? "bg-rose-50 text-rose-700 ring-1 ring-rose-200"
                  : r.is_today && statusTab !== "completed"
                  ? "bg-amber-50 text-amber-700 ring-1 ring-amber-200"
                  : "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200"
              }`}
            >
              {delay > 0
                ? `Overdue (+${delay}d)`
                : r.is_today && statusTab !== "completed"
                ? "Due Today"
                : "On Time"}
            </span>
          )}
        </td>
      </tr>
    );
  };

  const renderCard = (r) => {
    const delay = getWeeklyCallDelay(r);
    return (
      <div key={r.id} className="p-4 sm:p-5 flex flex-col gap-4 transition-all duration-300 rounded-2xl shadow-sm border border-gray-100 relative overflow-hidden bg-white hover:shadow-md">
        <div className="absolute top-0 left-0 right-0 h-1 bg-gradient-to-r from-blue-500 to-purple-500 opacity-80"></div>

        <div className="flex justify-between items-start mt-1">
          <div>
            <span className="font-extrabold text-transparent bg-clip-text bg-gradient-to-r from-blue-600 to-purple-600 text-lg tracking-tight">
              {r.party_name || "—"}
            </span>
            <p className="text-xs font-medium text-gray-500 mt-0.5">{r.calling_person_name || "—"}</p>
          </div>
          <button
              type="button"
              onClick={() => setUpdateItem(r)}
              className="inline-flex items-center justify-center rounded-lg bg-violet-600 px-3.5 py-1.5 text-xs font-semibold text-white shadow-sm transition hover:bg-violet-700 active:scale-95"
            >
              Update
            </button>
        </div>

        <div className="grid grid-cols-2 gap-x-4 gap-y-4 text-sm bg-gray-50/50 p-4 rounded-xl border border-gray-100/50">
          <div className="col-span-2">
            <span className="block text-[11px] font-bold text-gray-400 uppercase tracking-wider mb-1">Description</span>
            <span className="font-semibold text-gray-900">{r.task_description || "—"}</span>
          </div>
          <div>
            <span className="block text-[11px] font-bold text-gray-400 uppercase tracking-wider mb-1">Responsible</span>
            <span className="font-semibold text-gray-900">{r.responsible_person || "—"}</span>
          </div>
          <div>
            <span className="block text-[11px] font-bold text-gray-400 uppercase tracking-wider mb-1">Client Number</span>
            <span className="font-semibold text-gray-900">{r.responsible_phone || "—"}</span>
          </div>
          <div>
            <span className="block text-[11px] font-bold text-gray-400 uppercase tracking-wider mb-1">Time</span>
            <span className="font-semibold text-gray-900">
              {(() => {
                const t = getWeeklyCallTime(r);
                return t ? formatTaskTime(t) : "6:00 PM";
              })()}
            </span>
          </div>
          <div>
            <span className="block text-[11px] font-bold text-gray-400 uppercase tracking-wider mb-1">Date</span>
            <span className="font-semibold text-gray-900">
              {r.occurrence_date ? new Date(r.occurrence_date + "T00:00:00").toLocaleDateString("en-GB", { day: "2-digit", month: "2-digit", year: "numeric" }).replace(/\//g, "-") : "—"}
            </span>
          </div>
          {statusTab === "completed" && (
            <div>
              <span className="block text-[11px] font-bold text-gray-400 uppercase tracking-wider mb-1">Actual</span>
              <span className="font-semibold text-gray-900">{formatDate(r.actual_date || r.updated_at || r.created_at)}</span>
            </div>
          )}
          <div>
            <span className="block text-[11px] font-bold text-gray-400 uppercase tracking-wider mb-1">Delay</span>
            <span
              className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold ${
                delay > 0
                  ? "bg-rose-50 text-rose-700 ring-1 ring-rose-200"
                  : r.is_today && statusTab !== "completed"
                  ? "bg-amber-50 text-amber-700 ring-1 ring-amber-200"
                  : "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200"
              }`}
            >
              {delay > 0
                ? `Overdue (+${delay}d)`
                : r.is_today && statusTab !== "completed"
                ? "Due Today"
                : "On Time"}
            </span>
          </div>
        </div>
      </div>
    );
  };

  const header = (
    <>
      <StatusSubTabs
        tab={statusTab}
        setTab={setStatusTab}
        pendingCount={pending.length}
        completedCount={completed.length}
      />
      <div className="relative min-w-[120px] flex-1">
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search weekly calls…"
          className="w-full rounded-xl border border-slate-200 py-2 pl-9 pr-3 text-sm outline-none focus:ring-2 focus:ring-violet-500/30"
        />
      </div>
      <button
        type="button"
        onClick={load}
        className="inline-flex flex-shrink-0 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-600 hover:bg-slate-50"
      >
        <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
        Refresh
      </button>
    </>
  );

  const body = (
    <div className="flex flex-col flex-1 min-h-0">
      <div className="flex-1 min-h-0 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        {loading ? (
          <div className="px-4 py-12 text-center text-slate-400">Loading…</div>
        ) : (
          <DataTable
            headers={statusTab === "completed" ? WEEKLY_COMPLETED_HEADERS : WEEKLY_PENDING_HEADERS}
            data={paginated}
            renderRow={renderRow}
            renderCard={renderCard}
            minWidth={statusTab === "completed" ? "min-w-[880px]" : "min-w-[800px]"}
            currentPage={currentPage}
            totalPages={totalPages}
            itemsPerPage={itemsPerPage}
            onPageChange={setCurrentPage}
            onItemsPerPageChange={(n) => { setItemsPerPage(n); setCurrentPage(1); }}
            totalResults={filtered.length}
          />
        )}
      </div>

      {updateItem && (
        <WeeklyUpdateModal
          task={updateItem}
          onClose={() => setUpdateItem(null)}
          onDone={load}
          onEscalate={onEscalate}
        />
      )}
    </div>
  );

  return { header, body };
}

/* ── MIS Tasks Update Modal ─────────────────────────────────────────────── */
function MISUpdateModal({ task, currentUserId, onClose, onDone }) {
  const cycle = useMemo(() => task?._cycle || getMisTaskCycleInfo(task), [task]);
  const [status, setStatus] = useState(cycle?.status || task?.status || "Completed");
  const [remarks, setRemarks] = useState(task?.remarks || "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError("");
    try {
      await updateMISTaskStatus(
        task.id,
        status,
        remarks,
        cycle?.scheduledDateStr || null,
        currentUserId || null
      );
      onDone?.();
      onClose();
    } catch (err) {
      console.error("Error updating MIS task:", err);
      setError(friendlyError(err, "Could not update MIS task. Please try again."));
    } finally {
      setSaving(false);
    }
  };

  const portalContent = (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm" onClick={onClose} />
      <div className="relative w-full max-w-lg rounded-3xl bg-white p-6 shadow-2xl border border-slate-100 z-10">
        <div className="flex items-center justify-between pb-4 border-b border-slate-100">
          <div>
            <h3 className="text-lg font-bold text-slate-900">Update MIS Task</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              {task.order?.serial_number
                ? `${task.order.serial_number} — ${task.order.party_name}`
                : task.managed_companies?.length
                ? task.managed_companies.join(", ")
                : "Daily / Weekly MIS Task"}
            </p>
          </div>
          <button onClick={onClose} className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600 transition">
            <X className="h-5 w-5" />
          </button>
        </div>

        {error && (
          <div className="mt-4 rounded-xl bg-rose-50 border border-rose-200 p-3 text-xs text-rose-700">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          <div className="rounded-2xl bg-slate-50 border border-slate-200/80 p-3.5 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs font-bold text-indigo-700 uppercase tracking-wider">{task.task_name}</div>
              {cycle?.timeliness && (
                <span className={`inline-flex shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ${cycle.timeliness.badgeClass}`}>
                  {cycle.timeliness.label}
                </span>
              )}
            </div>
            {task.description && <div className="text-xs text-slate-600">{task.description}</div>}
            <div className="text-[11px] text-slate-400 font-medium">
              Assigned Date:{" "}
              <span className="text-slate-700 font-semibold">
                {cycle?.formattedDate || "—"}
              </span>
              {task.day_name ? ` (${task.day_name})` : ""}
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-700 uppercase tracking-wider">
              Mark Status
            </label>
            <div className="grid grid-cols-2 gap-2">
              {[
                { v: "Completed", label: "✓ Completed for this week" },
                { v: "Pending", label: "Pending" },
              ].map((opt) => (
                <button
                  key={opt.v}
                  type="button"
                  onClick={() => setStatus(opt.v)}
                  className={`rounded-xl border px-3 py-2.5 text-xs font-semibold transition ${
                    status === opt.v
                      ? opt.v === "Completed"
                        ? "border-emerald-400 bg-emerald-50 text-emerald-700 ring-2 ring-emerald-500/20"
                        : "border-amber-400 bg-amber-50 text-amber-700 ring-2 ring-amber-500/20"
                      : "border-slate-200 text-slate-600 hover:bg-slate-50"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700 uppercase tracking-wider">
              Remarks / Notes
            </label>
            <textarea
              rows={3}
              value={remarks}
              onChange={(e) => setRemarks(e.target.value)}
              placeholder="Add details, file links, or execution notes..."
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-800 placeholder:text-slate-400 outline-none focus:border-indigo-400 focus:ring-2 focus:ring-indigo-500/20"
            />
          </div>

          <div className="flex justify-end gap-2.5 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-xl bg-emerald-600 px-5 py-2 text-xs font-semibold text-white shadow-sm hover:bg-emerald-700 disabled:opacity-50"
            >
              {saving ? "Saving..." : "Save Status"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );

  return typeof document !== "undefined" ? createPortal(portalContent, document.body) : null;
}

/* ── MIS Tasks Headers ───────────────────────────────────────────────────── */
const MIS_PENDING_HEADERS = [
  "Action",
  "Company / Order",
  "Task Name",
  "Description",
  "Assigned Date",
  "Due Status",
];

// Completed occurrences are read-only: no Action column.
const MIS_COMPLETED_HEADERS = [
  "Company / Order",
  "Task Name",
  "Description",
  "Assigned Date",
  "Completed At",
  "Due Status",
  "Remarks",
];

/* ── MIS Tasks Panel Hook ────────────────────────────────────────────────── */
function useMISTasksPanel({ userRole, user, userFilterData }) {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [dueFilter, setDueFilter] = useState("all");
  const [statusTab, setStatusTab] = useState("pending");
  const [updateItem, setUpdateItem] = useState(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState(50);
  const [expandedCompanyRows, setExpandedCompanyRows] = useState(() => new Set());

  const toggleCompanyRow = useCallback((id) => {
    setExpandedCompanyRows((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const session = useMemo(() => {
    try {
      return JSON.parse(sessionStorage.getItem("userSession") || "{}");
    } catch {
      return {};
    }
  }, []);

  const currentUserId =
    user?.id ||
    user?.userId ||
    userFilterData?.userId ||
    userFilterData?.id ||
    session.userId ||
    session.id ||
    null;

  const currentUsername =
    user?.username ||
    userFilterData?.username ||
    session.username ||
    null;

  const role = (userRole || user?.role || session.role || "employee").toLowerCase();
  const seesEveryone = role === "admin" || role === "superadmin" || role === "hod";

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await fetchMISOccurrences({
        userId: currentUserId,
        username: currentUsername,
        userRole: role,
        selectedAssignedUserId: "all",
      });
      setRows(Array.isArray(data) ? data : []);
    } catch (e) {
      console.error(e);
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, [currentUserId, currentUsername, role]);

  useEffect(() => {
    load();
  }, [load]);

  const enrichedRows = useMemo(
    () => rows.map((r) => ({ ...r, _cycle: r._cycle || getMisTaskCycleInfo(r) })),
    [rows]
  );

  // Keep all pending tasks across weeks visible; sort oldest due/overdue first.
  const pending = useMemo(
    () =>
      enrichedRows
        .filter((r) => !r._cycle.isCompleted)
        .sort((a, b) => {
          const da = a._cycle.scheduledDate ? a._cycle.scheduledDate.getTime() : Number.MAX_SAFE_INTEGER;
          const db = b._cycle.scheduledDate ? b._cycle.scheduledDate.getTime() : Number.MAX_SAFE_INTEGER;
          if (da !== db) return da - db;
          // same date: keep one company's tasks together
          const byCompany = String(a.managed_companies?.[0] || "").localeCompare(
            String(b.managed_companies?.[0] || "")
          );
          return byCompany || Number(a.id || 0) - Number(b.id || 0);
        }),
    [enrichedRows]
  );

  useEffect(() => {
    publishCount("checklist-pending:mis-tasks", pending.length);
  }, [pending.length]);

  const completed = useMemo(
    () =>
      enrichedRows
        .filter((r) => r._cycle.isCompleted)
        .sort((a, b) => {
          const ta = new Date(a.last_completed_at || a.updated_at || a.created_at || 0).getTime();
          const tb = new Date(b.last_completed_at || b.updated_at || b.created_at || 0).getTime();
          return tb - ta;
        }),
    [enrichedRows]
  );

  const filtered = useMemo(() => {
    let base = statusTab === "completed" ? completed : pending;
    if (dueFilter !== "all") {
      base = base.filter((r) => r._cycle.timeliness.code === dueFilter);
    }
    const q = search.trim().toLowerCase();
    if (!q) return base;
    return base.filter(
      (r) =>
        String(r.task_name || "").toLowerCase().includes(q) ||
        String(r.order?.serial_number || "").toLowerCase().includes(q) ||
        String(r.order?.party_name || "").toLowerCase().includes(q) ||
        (r.managed_companies || []).join(" ").toLowerCase().includes(q) ||
        String(r.assigned_user?.name || "").toLowerCase().includes(q) ||
        String(r.day_name || "").toLowerCase().includes(q) ||
        String(r.status || "").toLowerCase().includes(q) ||
        String(r._cycle.formattedDate || "").toLowerCase().includes(q) ||
        String(r._cycle.timeliness.label || "").toLowerCase().includes(q)
    );
  }, [statusTab, pending, completed, dueFilter, search]);

  useEffect(() => {
    setCurrentPage(1);
  }, [search, statusTab, dueFilter]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / itemsPerPage));
  const paginated = useMemo(
    () => filtered.slice((currentPage - 1) * itemsPerPage, currentPage * itemsPerPage),
    [filtered, currentPage, itemsPerPage]
  );

  const renderRow = (r) => {
    const orderSerial = r.order?.serial_number;
    const partyName = r.order?.party_name;
    const companies = Array.isArray(r.managed_companies) ? r.managed_companies : [];
    const cycle = r._cycle || getMisTaskCycleInfo(r);
    const tl = cycle.timeliness;
    // General MIS tasks have one row per person: say whose row it is to admins,
    // and to anyone covering it for someone else (leave / handover).
    const ownerName = r.owner_user?.name || r.owner_user?.username || null;
    const doerName = r.assigned_user?.name || r.assigned_user?.username || null;
    const personLine = seesEveryone
      ? ownerName && doerName && ownerName !== doerName
        ? `${ownerName} → ${doerName}`
        : ownerName || doerName
      : r._occ_reassigned && ownerName
      ? `For ${ownerName}`
      : null;
    const datePillCls =
      !cycle.isCompleted && tl.code === "overdue"
        ? "bg-rose-50 text-rose-700 ring-1 ring-rose-200"
        : !cycle.isCompleted && tl.code === "due_today"
        ? "bg-amber-50 text-amber-700 ring-1 ring-amber-200"
        : "bg-indigo-50 text-indigo-700";

    return (
      <tr key={r.id} className="hover:bg-slate-50/60 transition">
        {!cycle.isCompleted && (
          <td className="px-4 py-3 text-center align-middle">
            <button
              type="button"
              onClick={() => setUpdateItem(r)}
              className="inline-flex items-center justify-center rounded-lg bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white shadow-sm transition hover:bg-indigo-700 active:scale-95 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
            >
              Update
            </button>
          </td>
        )}
        <td className="px-4 py-3 text-center align-middle">
          {orderSerial ? (
            <>
              <div className="font-mono text-xs font-bold text-indigo-700">{orderSerial}</div>
              <div className="text-xs text-slate-700">{partyName}</div>
            </>
          ) : companies.length > 0 ? (() => {
            const isExpanded = expandedCompanyRows.has(r.id);
            const visibleCompanies = isExpanded ? companies : companies.slice(0, 2);
            return (
              <div className="flex flex-wrap justify-center gap-1 max-w-[240px] mx-auto" title={companies.join(", ")}>
                {visibleCompanies.map((c) => (
                  <span key={c} className="inline-flex rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700">
                    {c}
                  </span>
                ))}
                {companies.length > 2 && (
                  <button
                    type="button"
                    onClick={() => toggleCompanyRow(r.id)}
                    className="inline-flex items-center rounded-md bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100 cursor-pointer transition"
                  >
                    {isExpanded ? "Show less" : `+${companies.length - 2} more`}
                  </button>
                )}
              </div>
            );
          })() : (
            <span className="text-xs text-slate-400">General MIS</span>
          )}
          {personLine && (
            <div className="mt-1 text-[11px] font-semibold text-indigo-600">{personLine}</div>
          )}
        </td>
        <td className="px-4 py-3 text-center align-middle font-medium text-slate-800">
          {r.task_name || "—"}
        </td>
        <td className="px-4 py-3 text-center align-middle text-xs text-slate-600 min-w-[260px] max-w-lg whitespace-normal break-words leading-relaxed">
          {r.description || "—"}
        </td>
        <td className="px-4 py-3 text-center align-middle whitespace-nowrap">
          <span
            title={r.day_name || ""}
            className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${datePillCls}`}
          >
            {cycle.formattedDate}
          </span>
        </td>
        {statusTab === "completed" ? (
          <>
            <td className="px-4 py-3 text-center text-slate-500 align-middle whitespace-nowrap">
              {formatDate(r.last_completed_at || r.updated_at || r.created_at)}
            </td>
            <td className="px-4 py-3 text-center align-middle whitespace-nowrap">
              <span className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-semibold ${tl.badgeClass}`}>
                {tl.label}
              </span>
            </td>
            <td className="px-4 py-3 text-center text-xs text-slate-500 align-middle">
              {r.remarks || "—"}
            </td>
          </>
        ) : (
          <td className="px-4 py-3 text-center align-middle whitespace-nowrap">
            <span className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-semibold ${tl.badgeClass}`}>
              {tl.label}
            </span>
          </td>
        )}
      </tr>
    );
  };

  const renderCard = (r) => {
    const cycle = r._cycle || getMisTaskCycleInfo(r);
    const tl = cycle.timeliness;
    return (
      <div key={r.id} className="p-4 sm:p-5 flex flex-col gap-4 transition-all duration-300 rounded-2xl shadow-sm border border-gray-100 relative overflow-hidden bg-white hover:shadow-md">
        <div className="absolute top-0 left-0 right-0 h-1 bg-gradient-to-r from-blue-500 to-purple-500 opacity-80"></div>
        <div className="flex justify-between items-start mt-1">
          <div>
            <span className="font-extrabold text-transparent bg-clip-text bg-gradient-to-r from-blue-600 to-purple-600 text-lg tracking-tight">
              {r.task_name || "—"}
            </span>
            {r.order?.serial_number ? (
              <p className="text-xs font-medium text-gray-500 mt-0.5">
                {r.order.serial_number} — {r.order.party_name}
              </p>
            ) : r.managed_companies?.length > 0 ? (
              <p className="text-xs font-medium text-gray-500 mt-0.5">
                {r.managed_companies.join(", ")}
              </p>
            ) : null}
          </div>
          {!cycle.isCompleted && (
            <button
              type="button"
              onClick={() => setUpdateItem(r)}
              className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white shadow-sm hover:bg-indigo-700"
            >
              Update
            </button>
          )}
        </div>
        <div className="flex flex-col gap-2 text-xs bg-slate-50 p-3 rounded-xl border border-slate-100">
          <div className="flex items-center justify-between gap-2">
            <div>
              <span className="text-gray-400 block font-semibold">Assigned Date</span>
              <span className="font-medium text-indigo-700">{cycle.formattedDate}</span>
            </div>
            <div className="text-right">
              <span className="text-gray-400 block font-semibold mb-0.5">Due Status</span>
              <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${tl.badgeClass}`}>
                {tl.label}
              </span>
            </div>
          </div>
          {statusTab === "completed" && (
            <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-200/60">
              <div>
                <span className="text-gray-400 block font-semibold">Completed At</span>
                <span className="font-medium text-slate-700">
                  {formatDate(r.last_completed_at || r.updated_at || r.created_at)}
                </span>
              </div>
              {r.remarks && (
                <div className="text-right">
                  <span className="text-gray-400 block font-semibold">Remarks</span>
                  <span className="text-slate-600">{r.remarks}</span>
                </div>
              )}
            </div>
          )}
          {r.description && (
            <div className="text-slate-600">
              {r.description}
            </div>
          )}
        </div>
      </div>
    );
  };

  const header = (
    <>
      <StatusSubTabs
        tab={statusTab}
        setTab={setStatusTab}
        pendingCount={pending.length}
        completedCount={completed.length}
      />
      <div className="relative min-w-[120px] flex-1">
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search MIS tasks…"
          className="w-full rounded-xl border border-slate-200 py-2 pl-9 pr-3 text-sm outline-none focus:ring-2 focus:ring-indigo-500/30"
        />
      </div>
      <select
        value={dueFilter}
        onChange={(e) => setDueFilter(e.target.value)}
        aria-label="Filter by due status"
        className="flex-shrink-0 rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs font-semibold text-slate-700 outline-none focus:ring-2 focus:ring-indigo-500/30"
      >
        <option value="all">All Status</option>
        <option value="overdue">Overdue</option>
        <option value="due_today">Due Today</option>
        <option value="on_time">On Time</option>
      </select>
      <button
        type="button"
        onClick={load}
        className="inline-flex flex-shrink-0 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-600 hover:bg-slate-50"
      >
        <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
        Refresh
      </button>
    </>
  );

  const body = (
    <div className="flex flex-col flex-1 min-h-0">
      <div className="flex-1 min-h-0 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        {loading ? (
          <div className="px-4 py-12 text-center text-slate-400">Loading MIS tasks…</div>
        ) : (
          <DataTable
            data={paginated}
            renderRow={renderRow}
            renderCard={renderCard}
            headers={statusTab === "completed" ? MIS_COMPLETED_HEADERS : MIS_PENDING_HEADERS}
            minWidth={statusTab === "completed" ? "min-w-[920px]" : "min-w-[820px]"}
            currentPage={currentPage}
            totalPages={totalPages}
            itemsPerPage={itemsPerPage}
            onPageChange={setCurrentPage}
            onItemsPerPageChange={(n) => { setItemsPerPage(n); setCurrentPage(1); }}
            totalResults={filtered.length}
          />
        )}
      </div>

      {updateItem && (
        <MISUpdateModal
          task={updateItem}
          currentUserId={currentUserId}
          onClose={() => setUpdateItem(null)}
          onDone={load}
        />
      )}
    </div>
  );

  return { header, body, pendingCount: pending.length };
}

/* ── Main Pending shell ─────────────────────────────────────────────────── */
const TABS = [
  { id: "checklist", label: "Checklist", icon: ListChecks },
  { id: "weekly-calls", label: "Weekly Calls", icon: Phone },
  { id: "mis-tasks", label: "MIS Tasks", icon: ClipboardList },
];

export default function ChecklistPending({
  userRole,
  user,
  userFilterData,
  companyData,
  setActiveTab,
}) {
  const [tab, setTab] = useState("checklist");

  // Escalate to Assign Task (Tasks sidebar), NOT Weekly Calls form
  const handleEscalate = () => {
    setActiveTab?.("assign-task");
  };

  // Preload panels' data in background
  const checklist = useChecklistPanel({ userRole, user, userFilterData });
  const weekly = useWeeklyPanel({
    userRole,
    user,
    userFilterData,
    companyData,
    onEscalate: handleEscalate,
  });
  const misTasks = useMISTasksPanel({ userRole, user, userFilterData });

  return (
    <div className="h-full flex flex-col min-h-0">
      {/* Tabs + the active sub-tab's status pills / search / refresh — all in one row */}
      <div className="mb-4 flex flex-nowrap items-center gap-3 overflow-x-auto overflow-y-visible rounded-2xl border border-slate-200 bg-white p-1.5 shadow-sm">
        <div className="flex flex-shrink-0 gap-2">
          {TABS.map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`inline-flex flex-shrink-0 items-center justify-center gap-1.5 rounded-xl px-3 py-1.5 text-sm font-semibold transition ${
                  active
                    ? "bg-gradient-to-r from-blue-500 to-purple-500 text-white shadow-md"
                    : "text-slate-600 hover:bg-slate-50"
                }`}
              >
                <Icon className="h-4 w-4" />
                {t.label}
                {t.id === "mis-tasks" && misTasks.pendingCount > 0 && (
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold leading-none ${
                      active ? "bg-white/25 text-white" : "bg-indigo-100 text-indigo-700"
                    }`}
                  >
                    {misTasks.pendingCount}
                  </span>
                )}
              </button>
            );
          })}
        </div>
        {tab === "checklist" && checklist.header}
        {tab === "weekly-calls" && weekly.header}
        {tab === "mis-tasks" && misTasks.header}
      </div>

      <AnimatePresence mode="wait">
        <motion.div
          key={tab}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }}
          transition={{ duration: 0.2 }}
          className="flex-1 min-h-0 flex flex-col"
        >
          {tab === "checklist" && checklist.body}
          {tab === "weekly-calls" && weekly.body}
          {tab === "mis-tasks" && misTasks.body}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}
