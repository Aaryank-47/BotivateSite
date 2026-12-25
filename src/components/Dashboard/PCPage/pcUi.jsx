import { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, Building2, ClipboardList, BellRing, MessageSquarePlus, CheckCircle2 } from "lucide-react";
import DataTable from "../shared/DataTable";
import { SOURCE_LABEL, formatDate, formatDateTime, todayStr, canAdminComplete } from "./pcData";
import { supportsFollowups } from "./followupsApi";

export const SOURCE_STYLE = {
  party: { chip: "bg-sky-100 text-sky-700", icon: "bg-sky-100 text-sky-600", text: "text-sky-600" },
  delegation: { chip: "bg-violet-100 text-violet-700", icon: "bg-violet-100 text-violet-600", text: "text-violet-500" },
  checklist: { chip: "bg-emerald-100 text-emerald-700", icon: "bg-emerald-100 text-emerald-600", text: "text-emerald-600" },
  weekly: { chip: "bg-purple-100 text-purple-700", icon: "bg-purple-100 text-purple-600", text: "text-purple-500" },
  mis: { chip: "bg-amber-100 text-amber-700", icon: "bg-amber-100 text-amber-600", text: "text-amber-600" },
};

export function SourceChip({ source, n }) {
  return (
    <span className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-semibold ${SOURCE_STYLE[source]?.chip || "bg-slate-100 text-slate-600"}`}>
      {SOURCE_LABEL[source] || source}
      {n != null && <span className="opacity-80">{n}</span>}
    </span>
  );
}

export function DelayBadge({ d }) {
  if (d == null) return <span className="text-slate-400">—</span>;
  if (d > 0)
    return (
      <span className="inline-flex items-center gap-1 font-semibold text-red-600">
        <AlertTriangle className="h-3.5 w-3.5" />+{d}d
      </span>
    );
  if (d === 0) return <span className="font-medium text-amber-600">Due today</span>;
  return <span className="font-medium text-emerald-600">{d}d</span>;
}

export function StatCard({ label, value, sub, tone = "slate", onClick, active }) {
  const tones = {
    slate: "text-slate-800",
    red: "text-red-600",
    amber: "text-amber-600",
    sky: "text-sky-600",
    emerald: "text-emerald-600",
    violet: "text-violet-600",
  };
  const Comp = onClick ? "button" : "div";
  return (
    <Comp
      type={onClick ? "button" : undefined}
      onClick={onClick}
      className={`min-w-0 rounded-xl border bg-white px-3.5 py-2.5 text-left shadow-sm transition ${
        active ? "border-sky-400 ring-2 ring-sky-500/20" : "border-slate-200"
      } ${onClick ? "hover:border-sky-300" : ""}`}
    >
      <p className="truncate text-[11px] font-semibold uppercase tracking-wide text-slate-400">{label}</p>
      <p className={`mt-0.5 text-xl font-bold ${tones[tone]}`}>{value}</p>
      {sub && <p className="truncate text-[11px] text-slate-500">{sub}</p>}
    </Comp>
  );
}

export function PctBar({ pct }) {
  if (pct == null) return <span className="text-xs text-slate-400">—</span>;
  const color = pct >= 80 ? "bg-emerald-500" : pct >= 50 ? "bg-amber-500" : "bg-red-500";
  return (
    <div className="flex items-center justify-center gap-2">
      <div className="h-1.5 w-14 overflow-hidden rounded-full bg-slate-100">
        <div className={`h-full ${color}`} style={{ width: `${pct}%` }} />
      </div>
      <span className="w-9 text-right text-xs font-semibold text-slate-700">{pct}%</span>
    </div>
  );
}

const autoGrow = (el) => {
  el.style.height = "auto";
  el.style.height = `${Math.max(el.scrollHeight, 36)}px`;
};

/** Inline remarks box: saves 700ms after the last keystroke. onSave(row, text) must return a promise. */
export function RemarksCell({ row, onSave }) {
  const [draft, setDraft] = useState(row.remarks || "");
  const [state, setState] = useState("idle"); // idle | saving | saved | error
  const timer = useRef(null);
  const latest = useRef(row.remarks || "");

  useEffect(() => {
    if (state === "idle") setDraft(row.remarks || "");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [row.remarks]);

  useEffect(() => () => clearTimeout(timer.current), []);

  const onChange = (e) => {
    const v = e.target.value;
    setDraft(v);
    autoGrow(e.target);
    latest.current = v;
    clearTimeout(timer.current);
    timer.current = setTimeout(async () => {
      setState("saving");
      try {
        await onSave(row, latest.current);
        setState("saved");
      } catch (err) {
        console.error("remark save:", err);
        setState("error");
      }
    }, 700);
  };

  return (
    <div>
      <textarea
        value={draft}
        onChange={onChange}
        onFocus={(e) => autoGrow(e.target)}
        rows={1}
        placeholder="Write remarks…"
        className={`w-full resize-none overflow-hidden rounded-lg border bg-white px-2.5 py-2 text-xs leading-5 text-slate-700 outline-none focus:border-indigo-300 focus:ring-2 focus:ring-indigo-500/20 ${
          state === "error" ? "border-red-300" : "border-slate-200"
        }`}
        style={{ minHeight: "36px" }}
      />
      {state === "saving" && <p className="mt-0.5 text-[10px] text-slate-400">Saving…</p>}
      {state === "saved" && <p className="mt-0.5 text-[10px] text-emerald-600">Saved</p>}
      {state === "error" && <p className="mt-0.5 text-[10px] text-red-500">Could not save — try again</p>}
    </div>
  );
}

export function CompleteButton({ row, onComplete, completing = false }) {
  if (!onComplete || !canAdminComplete(row)) return null;
  return (
    <button
      type="button"
      onClick={() => onComplete(row)}
      disabled={completing}
      title="Mark task as completed"
      className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2 py-1 text-[11px] font-semibold text-emerald-700 ring-1 ring-emerald-200 transition hover:bg-emerald-100 disabled:opacity-50"
    >
      <CheckCircle2 className="h-3.5 w-3.5" />
      {completing ? "Completing…" : "Done"}
    </button>
  );
}

/** Latest follow-up of a row (row.fu = summary from task_followup_summary) + button to open the panel. */
export function FollowupCell({ row, onOpen, onComplete, completing = false }) {
  const fu = row.fu;
  const due = !!fu?.next_followup_date && !row.is_done && fu.next_followup_date <= todayStr();
  return (
    <div className="flex flex-col gap-1">
      {fu ? (
        <button type="button" onClick={() => onOpen(row)} className="text-left" title="Open follow-up history">
          <p className="line-clamp-2 whitespace-pre-wrap break-words text-xs leading-5 text-slate-700">{fu.last_remarks}</p>
          <p className="text-[10px] text-slate-400">
            #{fu.last_followup_no} · {formatDateTime(fu.last_followup_at)}
            {fu.last_followup_by_name ? ` · ${fu.last_followup_by_name}` : ""}
            {fu.followup_count > 1 ? ` · ${fu.followup_count} total` : ""}
          </p>
        </button>
      ) : (
        <p className="text-[11px] text-slate-400">No follow-up yet</p>
      )}
      <div className="flex flex-wrap items-center gap-1.5">
        {fu?.next_followup_date && !row.is_done && (
          <span
            className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold ${
              due ? "bg-red-50 text-red-600" : "bg-slate-100 text-slate-600"
            }`}
          >
            <BellRing className="h-3 w-3" />
            Next: {formatDate(fu.next_followup_date)}
          </span>
        )}
        <button
          type="button"
          onClick={() => onOpen(row)}
          className="inline-flex items-center gap-1 rounded-md bg-sky-50 px-2 py-1 text-[11px] font-semibold text-sky-700 ring-1 ring-sky-100 transition hover:bg-sky-100"
        >
          <MessageSquarePlus className="h-3.5 w-3.5" />
          Follow-up
        </button>
        <CompleteButton row={row} onComplete={onComplete} completing={completing} />
      </div>
    </div>
  );
}

const TASK_HEADERS =["Person", "Task name", "System / Party", "Planned date", "Delay", "Updated remarks"];
const DELEGATION_HEADERS = ["Person", "Task name", "Assigned by", "Target date", "Delay", "Updated remarks"];

/** Paginated table of PC rows (used by the Tasks view and the drill-downs). */
/** variant "delegation": shows Assigned by + category instead of System / Party. */
/** Completed row: done date + on time / late, in place of the delay badge. */
function DoneBadge({ row }) {
  return (
    <div className="flex flex-col items-center">
      {row.on_time == null ? (
        <span className="font-medium text-emerald-600">Done</span>
      ) : row.on_time ? (
        <span className="font-medium text-emerald-600">On time</span>
      ) : (
        <span className="font-medium text-red-600">Late</span>
      )}
      {row.done_date && <span className="text-xs text-slate-400">{formatDate(row.done_date)}</span>}
      {row.completed_by_name && (
        <span className="text-[11px] font-medium text-slate-500">By {row.completed_by_name}</span>
      )}
    </div>
  );
}

/** Rows that can be picked for a bulk follow-up: pending Delegation / Checklist / Weekly. */
export const canSelectForFollowup = (row) => supportsFollowups(row) && !row.is_done;

/**
 * Paginated table of PC rows (used by the Tasks view and the drill-downs).
 * onOpenFollowup(row): when given, Delegation / Checklist / Weekly rows show follow-ups instead of the remarks box.
 * selectedKeys + onSelectionChange(nextSet): when given, pending follow-up rows get a checkbox (bulk follow-up).
 */
export function TaskTable({
  rows,
  onSaveRemark,
  onOpenFollowup,
  onCompleteTask,
  completingKeys,
  selectedKeys,
  onSelectionChange,
  canSelectRow = canSelectForFollowup,
  hidePerson = false,
  compact = false,
  variant = "all",
}) {
  const isDel = variant === "delegation";
  const [page, setPage] = useState(1);
  const [perPage, setPerPage] = useState(50);
  useEffect(() => setPage(1), [rows]);
  const totalPages = Math.max(1, Math.ceil(rows.length / perPage));
  const slice = useMemo(() => rows.slice((page - 1) * perPage, page * perPage), [rows, page, perPage]);
  const base0 = isDel ? DELEGATION_HEADERS : TASK_HEADERS;
  const base1 = onOpenFollowup ? [...base0.slice(0, -1), isDel ? "Follow-ups" : "Follow-ups / remarks"] : base0;
  const selectable = !!(selectedKeys && onSelectionChange);
  const pageSelectable = selectable ? slice.filter(canSelectRow) : [];
  const pageAllChecked = pageSelectable.length > 0 && pageSelectable.every((r) => selectedKeys.has(r._key));
  const toggleRow = (row) => {
    const next = new Set(selectedKeys);
    if (next.has(row._key)) next.delete(row._key);
    else next.add(row._key);
    onSelectionChange(next);
  };
  const togglePage = () => {
    const next = new Set(selectedKeys);
    pageSelectable.forEach((r) => (pageAllChecked ? next.delete(r._key) : next.add(r._key)));
    onSelectionChange(next);
  };
  const checkbox = (row) =>
    canSelectRow(row) ? (
      <input
        type="checkbox"
        checked={selectedKeys.has(row._key)}
        onChange={() => toggleRow(row)}
        className="h-4 w-4 cursor-pointer rounded border-slate-300 accent-sky-600"
        aria-label="Select task"
      />
    ) : null;
  const headers = selectable
    ? [
        {
          label: (
            <input
              type="checkbox"
              checked={pageAllChecked}
              disabled={pageSelectable.length === 0}
              onChange={togglePage}
              title="Select all on this page"
              className="h-4 w-4 cursor-pointer rounded border-slate-300 accent-sky-600"
            />
          ),
        },
        ...(hidePerson ? base1.slice(1) : base1),
      ]
    : hidePerson
      ? base1.slice(1)
      : base1;
  const remarkOrFollowup = (row) => {
    const completing = !!completingKeys?.has(row._key);
    if (onOpenFollowup && supportsFollowups(row)) {
      return <FollowupCell row={row} onOpen={onOpenFollowup} onComplete={onCompleteTask} completing={completing} />;
    }
    return (
      <div className="flex flex-col gap-1.5">
        <RemarksCell row={row} onSave={onSaveRemark} />
        {onCompleteTask && canAdminComplete(row) && (
          <div>
            <CompleteButton row={row} onComplete={onCompleteTask} completing={completing} />
          </div>
        )}
      </div>
    );
  };

  const renderRow = (row) => (
    <tr key={row._key} className={`transition ${selectable && selectedKeys.has(row._key) ? "bg-sky-50/70" : "hover:bg-slate-50/60"}`}>
      {selectable && <td className="w-10 px-3 py-3 text-center align-middle">{checkbox(row)}</td>}
      {!hidePerson && (
        <td className="px-4 py-3 align-middle">
          <div className="flex items-start gap-2">
            <span className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${SOURCE_STYLE[row.source]?.icon}`}>
              {row.source === "party" ? <Building2 className="h-3.5 w-3.5" /> : <ClipboardList className="h-3.5 w-3.5" />}
            </span>
            <div className="min-w-0">
              <p className="text-sm font-medium text-slate-800">{row.person_name || "—"}</p>
              <p className={`text-xs font-medium ${SOURCE_STYLE[row.source]?.text}`}>{SOURCE_LABEL[row.source]}</p>
            </div>
          </div>
        </td>
      )}
      <td className="min-w-[260px] max-w-[420px] px-4 py-3 align-middle">
        {hidePerson && <SourceChip source={row.source} />}
        <p className={`whitespace-pre-wrap break-words text-sm font-medium leading-relaxed text-slate-800 ${compact ? "line-clamp-3" : "line-clamp-6"}`} title={row.task_name}>
          {row.task_name}
        </p>
      </td>
      <td className="min-w-[150px] px-4 py-3 align-middle">
        {isDel ? (
          <>
            <p className="text-sm text-slate-700">{row.assigned_by_name || <span className="text-slate-400">—</span>}</p>
            {row.category && (
              <span className="mt-0.5 inline-block rounded bg-violet-50 px-1.5 py-0.5 text-[10px] font-semibold text-violet-700">
                {row.category}
              </span>
            )}
            {row.system_name && <p className="mt-0.5 text-xs text-slate-500">{row.system_name}</p>}
          </>
        ) : (
          <>
            <p className="text-sm text-slate-700">{row.system_name || <span className="text-slate-400">—</span>}</p>
            {row.party_name && <p className="text-xs text-slate-500">{row.party_name}</p>}
          </>
        )}
      </td>
      <td className="whitespace-nowrap px-4 py-3 text-center text-sm text-slate-600 align-middle">
        <div className="flex flex-col items-center">
          <span>{formatDate(row.planned_date)}</span>
          {row.planned_time && <span className="text-xs text-slate-400">{row.planned_time}</span>}
        </div>
      </td>
      <td className="whitespace-nowrap px-4 py-3 text-center text-sm align-middle">
        {row.is_done ? <DoneBadge row={row} /> : <DelayBadge d={row.delay} />}
      </td>
      <td className="min-w-[220px] max-w-[300px] px-4 py-3 align-middle">
        {remarkOrFollowup(row)}
      </td>
    </tr>
  );

  const renderCard = (row) => (
    <div key={row._key} className="relative flex flex-col gap-3 overflow-hidden rounded-2xl border border-gray-100 bg-white p-4 shadow-sm">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            {selectable && checkbox(row)}
            <SourceChip source={row.source} />
          </div>
          <p className="mt-1 line-clamp-4 whitespace-pre-wrap break-words text-sm font-semibold text-slate-800">{row.task_name}</p>
          <p className="mt-0.5 text-xs text-slate-500">
            {isDel
              ? [row.assigned_by_name && `By ${row.assigned_by_name}`, row.category].filter(Boolean).join(" · ") || "—"
              : [row.system_name, row.party_name].filter(Boolean).join(" · ") || "—"}
          </p>
        </div>
        {!hidePerson && (
          <span className="shrink-0 rounded-lg bg-slate-50 px-2 py-1 text-[11px] font-medium text-slate-600 ring-1 ring-slate-100">
            {row.person_name || "—"}
          </span>
        )}
      </div>
      <div className="grid grid-cols-2 gap-3 rounded-xl border border-gray-100/50 bg-gray-50/50 p-3 text-sm">
        <div>
          <span className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-gray-400">Planned</span>
          <span className="font-semibold text-gray-900">{formatDate(row.planned_date)}</span>
        </div>
        <div>
          <span className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-gray-400">{row.is_done ? "Done" : "Delay"}</span>
          {row.is_done ? <DoneBadge row={row} /> : <DelayBadge d={row.delay} />}
        </div>
        <div className="col-span-2">
          <span className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-gray-400">
            {onOpenFollowup && supportsFollowups(row) ? "Follow-ups" : "Remarks"}
          </span>
          {remarkOrFollowup(row)}
        </div>
      </div>
    </div>
  );

  return (
    <DataTable
      headers={headers}
      data={slice}
      renderRow={renderRow}
      renderCard={renderCard}
      minWidth={hidePerson ? "min-w-[820px]" : "min-w-[1000px]"}
      currentPage={page}
      totalPages={totalPages}
      itemsPerPage={perPage}
      onPageChange={setPage}
      onItemsPerPageChange={(n) => {
        setPerPage(n);
        setPage(1);
      }}
      totalResults={rows.length}
    />
  );
}
