import { useMemo, useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { ASSIGN_CATEGORIES, breakdownRows, listItems, formatDateTime, formatDuration, formatRange } from "./misCalc";
import { Avatar, Modal, ModalHeader, pctText, SegToggle } from "./ui";

const statusTone = (it) => {
  if (!it.pending) return it.late ? "bg-amber-50 text-amber-700 ring-amber-200" : "bg-emerald-50 text-emerald-700 ring-emerald-200";
  return it.overdue ? "bg-rose-50 text-rose-700 ring-rose-200" : "bg-sky-50 text-sky-700 ring-sky-200";
};

const statusText = (it) => {
  if (!it.pending) return it.late ? `Done · ${formatDuration(it.delayMs)} delay` : "Done on time";
  return it.overdue ? `Pending · ${formatDuration(it.delayMs)} overdue` : "Pending";
};

const Stat = ({ label, value, tone = "text-slate-800" }) => (
  <div className="bg-slate-50 rounded-lg px-3 py-2 min-w-[84px]">
    <div className="text-[10px] uppercase tracking-wide text-slate-500">{label}</div>
    <div className={`text-sm font-bold tabular-nums ${tone}`}>{value}</div>
  </div>
);

function ItemsTable({ items }) {
  if (!items.length) return <p className="text-xs text-slate-400 px-4 py-3">No records.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-xs">
        <thead>
          <tr className="text-[10px] uppercase tracking-wide text-slate-500 bg-slate-50">
            <th className="text-left px-3 py-2 font-semibold">Ref</th>
            <th className="text-left px-3 py-2 font-semibold">Work</th>
            <th className="text-left px-3 py-2 font-semibold">Company / System</th>
            <th className="text-left px-3 py-2 font-semibold whitespace-nowrap">Assigned</th>
            <th className="text-left px-3 py-2 font-semibold whitespace-nowrap">Time required</th>
            <th className="text-left px-3 py-2 font-semibold whitespace-nowrap" title="Expected date as stored on the task (else Time Required)">Deadline</th>
            <th className="text-left px-3 py-2 font-semibold whitespace-nowrap">Done</th>
            <th className="text-right px-3 py-2 font-semibold whitespace-nowrap" title="Days since it was assigned: taken (done) or running (pending)">Days from assign</th>
            <th className="text-left px-3 py-2 font-semibold">Result</th>
          </tr>
        </thead>
        <tbody>
          {items.map((it) => (
            <tr key={it.key} className="border-t border-slate-100 align-top">
              <td className="px-3 py-2 font-mono text-[11px] text-slate-700 whitespace-nowrap">
                {it.ref}
                {it.source === "main" && <div className="text-[10px] text-slate-500 font-sans">{it.category}</div>}
                {it.relation && <div className="text-[10px] text-rose-600 font-sans">{it.relation}</div>}
              </td>
              <td className="px-3 py-2 text-slate-700 max-w-[320px]">{it.label || "—"}</td>
              <td className="px-3 py-2 text-slate-500 max-w-[200px]">
                {[it.company, it.system].filter(Boolean).join(" · ") || "—"}
              </td>
              <td className="px-3 py-2 whitespace-nowrap text-slate-500">{it.assignedAt ? formatDateTime(it.assignedAt) : "—"}</td>
              <td className="px-3 py-2 whitespace-nowrap text-slate-500">{it.timeRequired ? formatDateTime(it.timeRequired) : "—"}</td>
              <td className="px-3 py-2 whitespace-nowrap text-slate-700">
                {formatDateTime(it.plannedAt, it.plannedTimeText)}
                {it.dueAt && it.dueAt - it.plannedAt > 0 && <div className="text-[10px] text-violet-700">extended to {formatDateTime(it.dueAt, it.dueTimeText)}</div>}
              </td>
              <td className="px-3 py-2 whitespace-nowrap text-slate-700">{it.doneAt ? formatDateTime(it.doneAt) : "—"}</td>
              <td className="px-3 py-2 text-right tabular-nums text-slate-700">
                {it.daysFromAssign == null ? "—" : `${it.daysFromAssign}d${it.pending ? " running" : ""}`}
              </td>
              <td className="px-3 py-2">
                <span className={`inline-flex px-2 py-0.5 rounded-full ring-1 text-[11px] font-semibold whitespace-nowrap ${statusTone(it)}`}>
                  {statusText(it)}
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function AssignedTable({ records }) {
  if (!records.length) return <p className="text-xs text-slate-400 px-4 py-3">Nothing assigned in this period.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-xs">
        <thead>
          <tr className="text-[10px] uppercase tracking-wide text-slate-500 bg-slate-50">
            <th className="text-left px-3 py-2 font-semibold">Ref</th>
            <th className="text-left px-3 py-2 font-semibold">Work</th>
            <th className="text-left px-3 py-2 font-semibold">Assigned to</th>
            <th className="text-left px-3 py-2 font-semibold whitespace-nowrap">Assigned on</th>
          </tr>
        </thead>
        <tbody>
          {records.map((a) => (
            <tr key={a.key} className="border-t border-slate-100 align-top">
              <td className="px-3 py-2 font-mono text-[11px] text-slate-700 whitespace-nowrap">{a.ref}</td>
              <td className="px-3 py-2 text-slate-700 max-w-[420px]">{a.label || "—"}</td>
              <td className="px-3 py-2 text-slate-500 max-w-[320px]">{a.to || "—"}</td>
              <td className="px-3 py-2 whitespace-nowrap text-slate-500">{formatDateTime(a.at)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function PersonModal({ row, items, from, to, onClose, onViewHistory }) {
  const [open, setOpen] = useState(null);
  const [scope, setScope] = useState("period"); // period | done | backlog
  const now = useMemo(() => new Date(), []);

  const inScope = useMemo(() => {
    if (scope === "done") {
      return listItems(items, from, to, { now }).filter((it) => !it.pending);
    }
    if (scope === "backlog") {
      return items.filter((it) => it.pending && it.plannedAt < now).sort((a, b) => a.plannedAt - b.plannedAt);
    }
    return listItems(items, from, to, { now });
  }, [items, from, to, scope, now]);

  const groups = breakdownRows(row);

  return (
    <Modal onClose={onClose} wide>
      <ModalHeader eyebrow="MIS · Person breakdown" title={row.name} subtitle={`${row.department} · ${formatRange(from, to)}`} onClose={onClose} />
      <div className="overflow-y-auto p-6 space-y-5">
        <div className="flex flex-wrap items-center gap-3">
          <Avatar name={row.name} size="lg" />
          <Stat label="Target" value={row.target} />
          <Stat label="Done" value={row.done} tone="text-emerald-700" />
          <Stat label="% Done" value={pctText(row.pctDone)} />
          <Stat label="% On time" value={pctText(row.pctOnTime)} />
          <Stat label="Pending" value={row.pending} tone="text-orange-600" />
          <Stat label="All pending" value={row.allPending} tone="text-rose-600" />
          <Stat label="Upcoming" value={row.upcoming} tone="text-orange-600" />
          {onViewHistory && (
            <button type="button" onClick={onViewHistory} className="ml-auto px-3 py-2 text-xs font-semibold rounded-lg border border-slate-200 text-blue-700 hover:bg-blue-50">
              View history →
            </button>
          )}
        </div>

        <div className="border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-4 py-2.5 bg-slate-50 text-[10px] uppercase tracking-wide font-semibold text-slate-500 grid grid-cols-[1fr_repeat(5,72px)] gap-2">
            <span>Type of work</span>
            <span className="text-right">Target</span>
            <span className="text-right">Done</span>
            <span className="text-right">Delay</span>
            <span className="text-right">Pending</span>
            <span className="text-right">All pend.</span>
          </div>
          {groups.length === 0 && <p className="text-sm text-slate-400 px-4 py-6 text-center">No work in this period.</p>}
          {groups.map(({ name, cats }) => {
            const c = cats[0];
            if (ASSIGN_CATEGORIES.includes(c)) {
              const records = row.assigned?.[c] || [];
              const expanded = open === name;
              return (
                <div key={name} className="border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => setOpen(expanded ? null : name)}
                    className="w-full px-4 py-2.5 grid grid-cols-[1fr_repeat(5,72px)] gap-2 text-sm hover:bg-slate-50 text-left"
                  >
                    <span className="flex items-center gap-1.5 font-medium text-slate-800">
                      {expanded ? <ChevronDown className="w-4 h-4 text-slate-400" /> : <ChevronRight className="w-4 h-4 text-slate-400" />}
                      {name}
                    </span>
                    <span className="text-right text-slate-300">—</span>
                    <span className="text-right tabular-nums text-emerald-700" title="Assigned in this period (not part of the score)">
                      {records.length}
                    </span>
                    {[0, 1, 2].map((i) => (
                      <span key={i} className="text-right text-slate-300">—</span>
                    ))}
                  </button>
                  {expanded && (
                    <div className="bg-white border-t border-slate-100">
                      <AssignedTable records={records} />
                    </div>
                  )}
                </div>
              );
            }
            const sum = (field) => cats.reduce((n, k) => n + (row.byCategory?.[k]?.[field] || 0), 0);
            const isOpen = open === name;
            return (
              <div key={name} className="border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setOpen(isOpen ? null : name)}
                  className="w-full px-4 py-2.5 grid grid-cols-[1fr_repeat(5,72px)] gap-2 text-sm hover:bg-slate-50 text-left"
                >
                  <span className="flex items-center gap-1.5 font-medium text-slate-800">
                    {isOpen ? <ChevronDown className="w-4 h-4 text-slate-400" /> : <ChevronRight className="w-4 h-4 text-slate-400" />}
                    {name}
                  </span>
                  <span className="text-right tabular-nums">{sum("target")}</span>
                  <span className="text-right tabular-nums text-emerald-700">{sum("done")}</span>
                  <span className="text-right tabular-nums text-amber-600">{sum("late")}</span>
                  <span className="text-right tabular-nums text-orange-600">{sum("pending")}</span>
                  <span className="text-right tabular-nums text-rose-600">{sum("allPending")}</span>
                </button>
                {isOpen && (
                  <div className="bg-white border-t border-slate-100">
                    <ItemsTable
                      items={listItems(
                        items.filter((it) => cats.includes(it.category)),
                        from,
                        to,
                        { includeBacklog: true, now }
                      )}
                    />
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <div>
          <div className="flex items-center justify-between mb-2">
            <h3 className="text-sm font-semibold text-slate-800">All records</h3>
            <SegToggle
              value={scope}
              onChange={setScope}
              options={[
                { value: "period", label: `This period (${row.target})` },
                { value: "done", label: `Done (${row.done})` },
                { value: "backlog", label: `All pending (${row.allPending})` },
              ]}
            />
          </div>
          <div className="border border-slate-200 rounded-xl overflow-hidden">
            <ItemsTable items={inScope} />
          </div>
        </div>
      </div>
    </Modal>
  );
}
