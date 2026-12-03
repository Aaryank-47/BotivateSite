import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { X, Phone, MessageCircle, MapPin, StickyNote, CalendarClock, Loader2, CheckCircle2, AlertTriangle } from "lucide-react";
import { friendlyError } from "../../../utils/friendlyError";
import { SourceChip } from "./pcUi";
import { todayStr } from "./pcData";
import { FOLLOWUP_TYPES, addFollowup } from "./followupsApi";

const TYPE_ICON = { call: Phone, whatsapp: MessageCircle, visit: MapPin, remark: StickyNote };
const CONCURRENCY = 4;

/**
 * One follow-up message saved on many tasks at once. Every task gets its own entry in its
 * history (own #number), exactly as if it had been added one by one.
 * @param {object} props
 * @param {object[]} props.rows selected PC rows (delegation / checklist / weekly, pending)
 * @param {{id: number|null, name: string}} props.by
 * @param {(saved: {row: object, followup: object}[]) => void} props.onDone called after saving (even partly)
 * @param {() => void} props.onClose
 */
export default function BulkFollowupModal({ rows, by, onDone, onClose }) {
  const [type, setType] = useState("call");
  const [text, setText] = useState("");
  const [nextDate, setNextDate] = useState("");
  const [saving, setSaving] = useState(false);
  const [progress, setProgress] = useState(0);
  const [target, setTarget] = useState(0);
  const [failed, setFailed] = useState([]); // [{row, error}]
  const [error, setError] = useState("");

  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && !saving && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, saving]);

  const people = [...new Set(rows.map((r) => r.person_name).filter(Boolean))];

  const save = async (targets = rows) => {
    if (!text.trim()) {
      setError("Likho kya follow-up message hai.");
      return;
    }
    setSaving(true);
    setError("");
    setFailed([]);
    setProgress(0);
    setTarget(targets.length);
    const saved = [];
    const bad = [];
    let i = 0;
    const worker = async () => {
      while (i < targets.length) {
        const row = targets[i++];
        try {
          const followup = await addFollowup(row, { remarks: text, type, nextDate: nextDate || null }, by);
          saved.push({ row, followup });
        } catch (e) {
          bad.push({ row, error: friendlyError(e, "Could not save") });
        } finally {
          setProgress((p) => p + 1);
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, targets.length) }, worker));
    setSaving(false);
    if (saved.length) onDone(saved);
    if (bad.length) {
      setFailed(bad);
    } else {
      onClose();
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[1100] flex items-center justify-center bg-black/40 p-4"
      onMouseDown={(e) => e.target === e.currentTarget && !saving && onClose()}
    >
      <div className="flex max-h-[90vh] w-full max-w-lg flex-col rounded-2xl bg-white shadow-2xl">
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-4">
          <div>
            <p className="text-base font-semibold text-slate-800">Follow-up on {rows.length} tasks</p>
            <p className="mt-0.5 text-xs text-slate-500">
              {people.length} {people.length === 1 ? "person" : "people"}: {people.slice(0, 4).join(", ")}
              {people.length > 4 ? ` +${people.length - 4}` : ""} · each task gets its own entry in its history
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="rounded-lg p-1.5 text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 disabled:opacity-50"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          <div className="mb-2 flex flex-wrap gap-1.5">
            {FOLLOWUP_TYPES.map((t) => {
              const Icon = TYPE_ICON[t.key] || StickyNote;
              return (
                <button
                  key={t.key}
                  type="button"
                  onClick={() => setType(t.key)}
                  disabled={saving}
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
              if (error) setError("");
            }}
            disabled={saving}
            rows={3}
            placeholder="Sab tasks ke liye ek hi message… (e.g. aaj sham tak update do)"
            className="w-full resize-y rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 outline-none focus:border-indigo-300 focus:ring-2 focus:ring-indigo-500/20"
          />
          <label className="mt-2 inline-block text-xs font-medium text-slate-500">
            <span className="mb-1 flex items-center gap-1">
              <CalendarClock className="h-3.5 w-3.5" /> Next follow-up (optional)
            </span>
            <input
              type="date"
              value={nextDate}
              min={todayStr()}
              disabled={saving}
              onChange={(e) => setNextDate(e.target.value)}
              className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs text-slate-700 outline-none focus:border-indigo-300"
            />
          </label>

          <p className="mb-1.5 mt-4 text-xs font-bold uppercase tracking-wide text-slate-500">
            {failed.length ? `Not saved (${failed.length})` : "Selected tasks"}
          </p>
          <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
            {(failed.length ? failed.map((f) => f.row) : rows).map((r) => {
              const err = failed.find((f) => f.row === r)?.error;
              return (
                <li key={r._key} className="flex items-start gap-2 px-3 py-2">
                  <SourceChip source={r.source} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-medium text-slate-800" title={r.task_name}>{r.task_name}</p>
                    <p className="text-[11px] text-slate-500">{r.person_name}</p>
                    {err && (
                      <p className="mt-0.5 flex items-center gap-1 text-[11px] text-red-500">
                        <AlertTriangle className="h-3 w-3" /> {err}
                      </p>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
          {error && <p className="mt-2 text-xs text-red-500">{error}</p>}
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-slate-200 px-5 py-3">
          <p className="text-xs text-slate-500">
            {saving ? (
              `Saving ${Math.min(progress, target)} / ${target}…`
            ) : failed.length ? (
              <span className="text-red-500">{failed.length} failed, the rest were saved</span>
            ) : (
              <span className="inline-flex items-center gap-1">
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" /> {rows.length} tasks selected
              </span>
            )}
          </p>
          <button
            type="button"
            onClick={() => save(failed.length ? failed.map((f) => f.row) : rows)}
            disabled={saving}
            className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-sky-700 disabled:opacity-60"
          >
            {saving && <Loader2 className="h-4 w-4 animate-spin" />}
            {failed.length ? "Retry failed" : `Save on ${rows.length} tasks`}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
