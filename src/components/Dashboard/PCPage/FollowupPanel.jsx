import { useCallback, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { X, Phone, MessageCircle, MapPin, StickyNote, CalendarClock, History, Loader2, CalendarPlus, Archive } from "lucide-react";
import { friendlyError } from "../../../utils/friendlyError";
import { SourceChip, DelayBadge } from "./pcUi";
import { formatDate, formatDateTime, todayStr } from "./pcData";
import { FOLLOWUP_TYPES, FOLLOWUP_TYPE_LABEL, addFollowup, fetchFollowups, occurrenceId } from "./followupsApi";

const TYPE_ICON = {
  call: Phone,
  whatsapp: MessageCircle,
  visit: MapPin,
  remark: StickyNote,
  extend: CalendarPlus,
  imported: Archive,
};

const TYPE_TONE = {
  call: "bg-sky-100 text-sky-700",
  whatsapp: "bg-emerald-100 text-emerald-700",
  visit: "bg-amber-100 text-amber-700",
  remark: "bg-slate-100 text-slate-700",
  extend: "bg-violet-100 text-violet-700",
  imported: "bg-slate-100 text-slate-500",
};

/**
 * Side panel for one PC row: add a follow-up and see the task's whole follow-up history.
 * @param {object} props
 * @param {object} props.row PC row (delegation / checklist / weekly)
 * @param {{id: number|null, name: string}} props.by who is taking the follow-up
 * @param {(followup: object) => void} props.onSaved
 * @param {() => void} props.onClose
 */
export default function FollowupPanel({ row, by, onSaved, onClose }) {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [type, setType] = useState("call");
  const [text, setText] = useState("");
  const [nextDate, setNextDate] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const occ = occurrenceId(row);
  const [onlyThisDay, setOnlyThisDay] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError("");
    try {
      setItems(await fetchFollowups(row));
    } catch (e) {
      setLoadError(friendlyError(e, "Could not load follow-up history."));
    } finally {
      setLoading(false);
    }
  }, [row]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && !saving && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, saving]);

  const occCol = row.source === "checklist" ? "checklist_occurrence_id" : "weekly_call_occurrence_id";
  const shown = useMemo(
    () => (onlyThisDay && occ != null ? items.filter((f) => Number(f[occCol]) === Number(occ)) : items),
    [items, onlyThisDay, occ, occCol]
  );

  const save = async () => {
    if (!text.trim()) {
      setSaveError("Likho kya baat hui.");
      return;
    }
    setSaving(true);
    setSaveError("");
    try {
      const f = await addFollowup(row, { remarks: text, type, nextDate: nextDate || null }, by);
      setItems((prev) => [f, ...prev]);
      setText("");
      setNextDate("");
      onSaved?.(f);
    } catch (e) {
      setSaveError(friendlyError(e, "Could not save the follow-up. Please try again."));
    } finally {
      setSaving(false);
    }
  };

  const isRecurring = occ != null;

  return createPortal(
    <div className="fixed inset-0 z-[1100] flex justify-end bg-black/40" onMouseDown={(e) => e.target === e.currentTarget && !saving && onClose()}>
      <div className="flex h-full w-full max-w-md flex-col bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-4">
          <div className="min-w-0">
            <SourceChip source={row.source} />
            <p className="mt-1 line-clamp-3 whitespace-pre-wrap break-words text-sm font-semibold text-slate-800">{row.task_name}</p>
            <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
              <span>{row.person_name || "—"}</span>
              <span>·</span>
              <span>{isRecurring ? "Day" : "Target"} {formatDate(row.planned_date)}</span>
              <span>·</span>
              <DelayBadge d={row.delay} />
              {row.status && (
                <>
                  <span>·</span>
                  <span>{row.status}</span>
                </>
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            title="Close (Esc)"
            className="rounded-lg p-1.5 text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 disabled:opacity-50"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* New follow-up */}
        <div className="border-b border-slate-200 bg-slate-50/60 px-5 py-4">
          <p className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-500">New follow-up</p>
          <div className="mb-2 flex flex-wrap gap-1.5">
            {FOLLOWUP_TYPES.map((t) => {
              const Icon = TYPE_ICON[t.key];
              return (
                <button
                  key={t.key}
                  type="button"
                  onClick={() => setType(t.key)}
                  className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                    type === t.key ? "bg-sky-600 text-white shadow-sm" : "bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {t.label}
                </button>
              );
            })}
          </div>
          <textarea
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              if (saveError) setSaveError("");
            }}
            rows={3}
            placeholder="Kya baat hui… (e.g. kal tak complete karega)"
            className="w-full resize-y rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 outline-none focus:border-indigo-300 focus:ring-2 focus:ring-indigo-500/20"
          />
          <div className="mt-2 flex flex-wrap items-end justify-between gap-2">
            <label className="text-xs font-medium text-slate-500">
              <span className="mb-1 flex items-center gap-1">
                <CalendarClock className="h-3.5 w-3.5" /> Next follow-up (optional)
              </span>
              <input
                type="date"
                value={nextDate}
                min={todayStr()}
                onChange={(e) => setNextDate(e.target.value)}
                className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs text-slate-700 outline-none focus:border-indigo-300"
              />
            </label>
            <button
              type="button"
              onClick={save}
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-sky-700 disabled:opacity-60"
            >
              {saving && <Loader2 className="h-4 w-4 animate-spin" />}
              Save follow-up
            </button>
          </div>
          {saveError && <p className="mt-2 text-xs text-red-500">{saveError}</p>}
        </div>

        {/* History */}
        <div className="flex items-center justify-between gap-2 px-5 pb-2 pt-4">
          <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-slate-500">
            <History className="h-3.5 w-3.5" /> History ({shown.length})
          </p>
          {isRecurring && (
            <div className="flex rounded-lg bg-slate-100 p-0.5 text-[11px] font-semibold">
              <button
                type="button"
                onClick={() => setOnlyThisDay(false)}
                className={`rounded-md px-2 py-1 ${!onlyThisDay ? "bg-white text-sky-700 shadow-sm" : "text-slate-500"}`}
              >
                Whole task
              </button>
              <button
                type="button"
                onClick={() => setOnlyThisDay(true)}
                className={`rounded-md px-2 py-1 ${onlyThisDay ? "bg-white text-sky-700 shadow-sm" : "text-slate-500"}`}
              >
                This day only
              </button>
            </div>
          )}
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-6">
          {loading ? (
            <div className="flex justify-center py-10">
              <Loader2 className="h-6 w-6 animate-spin text-sky-500" />
            </div>
          ) : loadError ? (
            <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">{loadError}</p>
          ) : shown.length === 0 ? (
            <p className="py-10 text-center text-sm text-slate-400">Abhi tak koi follow-up nahi hua</p>
          ) : (
            <ol className="relative ml-2 border-l border-slate-200">
              {shown.map((f) => {
                const Icon = TYPE_ICON[f.followup_type] || StickyNote;
                const sameDay = occ != null && Number(f[occCol]) === Number(occ);
                return (
                  <li key={f.id} className="relative mb-4 pl-5">
                    <span className={`absolute -left-[11px] top-0.5 flex h-5 w-5 items-center justify-center rounded-full ring-4 ring-white ${TYPE_TONE[f.followup_type] || TYPE_TONE.remark}`}>
                      <Icon className="h-3 w-3" />
                    </span>
                    <p className="flex flex-wrap items-center gap-x-1.5 text-xs text-slate-500">
                      <span className="font-bold text-slate-700">#{f.followup_no}</span>
                      <span>{formatDateTime(f.followup_at)}</span>
                      <span>·</span>
                      <span className="font-medium text-slate-600">{f.followup_by_name || "—"}</span>
                      <span className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${TYPE_TONE[f.followup_type] || TYPE_TONE.remark}`}>
                        {FOLLOWUP_TYPE_LABEL[f.followup_type] || f.followup_type}
                      </span>
                      {isRecurring && f[occCol] != null && !sameDay && f.target_date_at_followup && (
                        <span className="text-[10px] text-slate-400">day {formatDate(f.target_date_at_followup)}</span>
                      )}
                    </p>
                    <p className="mt-1 whitespace-pre-wrap break-words text-sm text-slate-800">{f.remarks}</p>
                    {(f.next_followup_date || f.task_status_at_followup) && (
                      <p className="mt-0.5 text-[11px] text-slate-400">
                        {[
                          f.task_status_at_followup && `Status: ${f.task_status_at_followup}`,
                          f.next_followup_date && `Next: ${formatDate(f.next_followup_date)}`,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </p>
                    )}
                  </li>
                );
              })}
            </ol>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
