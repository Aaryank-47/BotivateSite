"use client";

import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { X, CalendarPlus, Loader2 } from "lucide-react";
import {
  LEAVE_REQUEST_TYPES,
  countLeaveDays,
  createLeaveApplication,
  fetchLeaveApprovers,
  todayKey,
} from "../../../services/leaveApi";

const inputCls =
  "w-full px-3 py-2 text-sm border border-gray-300 rounded-lg focus:ring-2 focus:ring-indigo-500 focus:border-transparent disabled:bg-gray-100 disabled:text-gray-600";

function Row({ label, children, required, hint }) {
  return (
    <label className="block">
      <span className="block mb-1 text-sm font-medium text-gray-700">
        {label} {required && <span className="text-red-500">*</span>}
      </span>
      {children}
      {hint && <span className="block mt-1 text-xs text-gray-500">{hint}</span>}
    </label>
  );
}

/**
 * Leave Application form — same fields as the "Leave Application Form Botivate"
 * Google Form: Employee Name, Request Type, Start / End Date, Number of days,
 * Reason For Leave, Senior Name For Approval.
 */
export default function LeaveApplyModal({ userId, employeeName, onClose, onSubmitted }) {
  const [approvers, setApprovers] = useState([]);
  const [form, setForm] = useState({
    requestType: "Full Day",
    startDate: "",
    endDate: "",
    reason: "",
    approverId: "",
  });
  const [daysOverride, setDaysOverride] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    fetchLeaveApprovers()
      .then((rows) => setApprovers(rows.filter((u) => Number(u.id) !== Number(userId))))
      .catch(() => setApprovers([]));
  }, [userId]);

  const isHalf = form.requestType === "Half Day";
  const endDate = isHalf ? form.startDate : form.endDate;
  const autoDays = useMemo(
    () => countLeaveDays(form.startDate, endDate, form.requestType),
    [form.startDate, endDate, form.requestType]
  );
  const days = daysOverride ?? autoDays;

  const set = (k) => (e) => {
    setForm((f) => ({ ...f, [k]: e.target.value }));
    if (k !== "reason" && k !== "approverId") setDaysOverride(null);
  };

  const submit = async (e) => {
    e.preventDefault();
    setError("");
    if (!employeeName?.trim()) return setError("Employee name is missing.");
    if (!form.startDate) return setError("Please choose the start date.");
    if (!isHalf && !form.endDate) return setError("Please choose the end date.");
    if (!isHalf && form.endDate < form.startDate)
      return setError("End date cannot be before the start date.");
    if (!(Number(days) > 0)) return setError("Number of days must be more than 0.");
    if (!form.reason.trim()) return setError("Please write the reason for leave.");
    if (!form.approverId) return setError("Please choose the senior for approval.");

    setSaving(true);
    try {
      const row = await createLeaveApplication({
        userId,
        employeeName,
        requestType: form.requestType,
        startDate: form.startDate,
        endDate,
        numberOfDays: days,
        reason: form.reason,
        approverId: form.approverId,
      });
      onSubmitted?.(row);
      onClose?.();
    } catch (err) {
      setError(err?.message || "Could not submit the leave application.");
    } finally {
      setSaving(false);
    }
  };

  return createPortal(
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/50">
      <form
        onSubmit={submit}
        className="flex flex-col w-full max-w-lg max-h-[92vh] bg-white rounded-2xl shadow-2xl"
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-200 bg-gradient-to-r from-indigo-50 to-sky-50 rounded-t-2xl">
          <div className="flex items-center gap-2">
            <CalendarPlus className="w-5 h-5 text-indigo-600" />
            <h2 className="text-lg font-semibold text-gray-900">Leave Application</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-gray-400 rounded-lg hover:bg-white hover:text-gray-600"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 px-5 py-4 space-y-4 overflow-y-auto">
          <Row label="Employee Name" required>
            <input className={inputCls} value={employeeName || ""} disabled readOnly />
          </Row>

          <Row label="Request Type" required>
            <select className={inputCls} value={form.requestType} onChange={set("requestType")}>
              {LEAVE_REQUEST_TYPES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </Row>

          <div className="grid grid-cols-2 gap-3">
            <Row label="Start Date" required>
              <input
                type="date"
                className={inputCls}
                value={form.startDate}
                min={todayKey()}
                onChange={set("startDate")}
              />
            </Row>
            <Row label="End Date" required>
              <input
                type="date"
                className={inputCls}
                value={endDate}
                min={form.startDate || todayKey()}
                onChange={set("endDate")}
                disabled={isHalf}
              />
            </Row>
          </div>

          <Row
            label="Number Of days"
            required
            hint={isHalf ? "Half day = 0.5" : "Calculated without Sundays — change it if needed."}
          >
            <input
              type="number"
              step="0.5"
              min="0.5"
              className={inputCls}
              value={days || ""}
              onChange={(e) => setDaysOverride(e.target.value === "" ? 0 : Number(e.target.value))}
              disabled={isHalf}
            />
          </Row>

          <Row label="Reason For Leave" required>
            <textarea
              rows={3}
              className={inputCls}
              value={form.reason}
              onChange={set("reason")}
              placeholder="Your answer"
            />
          </Row>

          <Row label="Senior Name For Approval" required>
            <select className={inputCls} value={form.approverId} onChange={set("approverId")}>
              <option value="">Choose</option>
              {approvers.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name || u.username}
                </option>
              ))}
            </select>
          </Row>

          {error && (
            <p className="px-3 py-2 text-sm text-red-700 border border-red-200 rounded-lg bg-red-50">
              {error}
            </p>
          )}
        </div>

        <div className="flex justify-end gap-3 px-5 py-3 border-t border-gray-200">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-sm font-medium text-gray-700 border border-gray-300 rounded-lg hover:bg-gray-50"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-indigo-600 rounded-lg hover:bg-indigo-700 disabled:opacity-60"
          >
            {saving && <Loader2 className="w-4 h-4 animate-spin" />}
            Submit
          </button>
        </div>
      </form>
    </div>,
    document.body
  );
}
