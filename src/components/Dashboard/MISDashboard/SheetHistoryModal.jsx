import { useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, Search, Users, Target, CheckCircle2, Clock, AlertTriangle, BarChart3, Loader2 } from "lucide-react";
import toast from "react-hot-toast";
import { fetchSheetHistoryPeriods, fetchSheetHistoryRange, fetchSheetHistoryRows } from "./misApi";
import { formatRange } from "./misCalc";
import { Avatar, KpiCard, Modal, ModalHeader, pctText } from "./ui";

// The sheet stores "% not done" as 0 (all done) .. -1 (nothing done). Turn it into a plain "% done".
const donePct = (notDone, base) => (!base || notDone == null ? null : Math.round((1 + Number(notDone)) * 100));

const toRow = (s) => {
  const target = Number(s.target) || 0;
  const done = Number(s.actual_done) || 0;
  return {
    id: s.id,
    name: s.person_name,
    designation: s.designation || "—",
    target,
    done,
    totalDone: Number(s.total_work_done) || 0,
    pending: Number(s.week_pending) || 0,
    allPending: Number(s.all_pending) || 0,
    pctDone: donePct(s.pct_not_done, target),
    pctOnTime: donePct(s.pct_not_done_on_time, done),
  };
};

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const monthLabel = (key) => `${MONTHS[Number(key.slice(5, 7)) - 1]} ${key.slice(0, 4)}`;

/** Roll several weekly rows (already sorted oldest -> newest) up into one row per person. */
const aggregate = (data) => {
  const map = new Map();
  for (const s of data) {
    const key = s.employee_id || s.person_name;
    const r = toRow(s);
    const onTimeCount = r.pctOnTime == null ? 0 : (r.done * r.pctOnTime) / 100;
    const a = map.get(key);
    if (!a) map.set(key, { ...r, id: key, onTimeCount });
    else {
      a.target += r.target;
      a.done += r.done;
      a.totalDone += r.totalDone;
      a.onTimeCount += onTimeCount;
      a.pending = r.pending; // latest week's figures
      a.allPending = r.allPending;
      a.designation = r.designation;
    }
  }
  return [...map.values()].map((a) => ({
    ...a,
    pctDone: a.target ? Math.round((a.done / a.target) * 100) : null,
    pctOnTime: a.done ? Math.round((a.onTimeCount / a.done) * 100) : null,
  }));
};

const Bar = ({ value, tone }) => (
  <div className="flex items-center gap-2 justify-end">
    <div className="w-16 h-1.5 bg-slate-100 rounded-full">
      <div className={`h-1.5 rounded-full ${tone}`} style={{ width: `${Math.max(0, Math.min(100, value ?? 0))}%` }} />
    </div>
    <span className="w-10 text-right tabular-nums">{pctText(value)}</span>
  </div>
);

/** Old weekly MIS scores imported from the Excel sheet (read only). */
export default function SheetHistoryModal({ onClose, onlyEmployeeId = null }) {
  const [periods, setPeriods] = useState([]);
  const [idx, setIdx] = useState(0);
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [missing, setMissing] = useState(false);
  const [search, setSearch] = useState("");
  const [mode, setMode] = useState("week"); // week | month | year
  const [gIdx, setGIdx] = useState(0);

  useEffect(() => {
    fetchSheetHistoryPeriods()
      .then((res) => {
        setMissing(res.missing);
        setPeriods(res.periods);
        if (!res.periods.length) setLoading(false);
      })
      .catch((e) => {
        toast.error(e.message || "Could not load history");
        setLoading(false);
      });
  }, []);

  // month / year buckets built from the weekly periods (newest first)
  const groups = useMemo(() => {
    if (mode === "week") return [];
    const len = mode === "month" ? 7 : 4;
    const m = new Map();
    for (const p of periods) {
      const k = p.from.slice(0, len);
      const g = m.get(k) || { key: k, from: p.from, to: p.from };
      if (p.from < g.from) g.from = p.from;
      if (p.from > g.to) g.to = p.from;
      m.set(k, g);
    }
    return [...m.values()].map((g) => ({ ...g, label: mode === "month" ? monthLabel(g.key) : g.key }));
  }, [periods, mode]);

  const changeMode = (m) => {
    setMode(m);
    setGIdx(0);
    setIdx(0);
  };

  const period = mode === "week" ? periods[idx] : groups[gIdx];
  const count = mode === "week" ? periods.length : groups.length;
  const cur = mode === "week" ? idx : gIdx;
  const setCur = mode === "week" ? setIdx : setGIdx;
  const periodLabel = !period ? "" : mode === "week" ? formatRange(period.from, period.to) : period.label;

  useEffect(() => {
    if (!period) return;
    let alive = true;
    setLoading(true);
    const req =
      mode === "week"
        ? fetchSheetHistoryRows(period.from, onlyEmployeeId).then((d) => d.map(toRow))
        : fetchSheetHistoryRange(period.from, period.to, onlyEmployeeId).then(aggregate);
    req
      .then((data) => alive && setRows(data))
      .catch((e) => toast.error(e.message || "Could not load history"))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [period, mode, onlyEmployeeId]);

  const totals = useMemo(() => {
    const t = rows.reduce((a, r) => ({ target: a.target + r.target, done: a.done + r.done, pending: a.pending + r.pending, allPending: a.allPending + r.allPending }), { target: 0, done: 0, pending: 0, allPending: 0 });
    return { ...t, employees: rows.length, pctDone: t.target ? Math.round((t.done / t.target) * 100) : null };
  }, [rows]);

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = [...rows].sort((a, b) => (b.pctDone ?? -1) - (a.pctDone ?? -1) || b.done - a.done || a.name.localeCompare(b.name));
    return q ? list.filter((r) => r.name.toLowerCase().includes(q) || r.designation.toLowerCase().includes(q)) : list;
  }, [rows, search]);

  return (
    <Modal onClose={onClose} wide>
      <ModalHeader
        eyebrow="MIS · Score history"
        title="Score History"
        subtitle={period ? `${periodLabel} · ${rows.length} people · imported from the old MIS score sheet` : "Scores from the old MIS sheet"}
        onClose={onClose}
      />
      <div className="px-6 py-3 border-b border-slate-100 flex flex-wrap items-center gap-2">
        <div className="inline-flex p-0.5 bg-slate-100 rounded-lg text-xs font-medium">
          {[["week", "Weekly"], ["month", "Monthly"], ["year", "Yearly"]].map(([k, l]) => (
            <button key={k} type="button" onClick={() => changeMode(k)} className={`px-3 py-1 rounded-md ${mode === k ? "bg-white shadow-sm text-slate-900" : "text-slate-500"}`}>
              {l}
            </button>
          ))}
        </div>
        <div className="inline-flex items-center border border-slate-200 rounded-lg">
          <button type="button" disabled={cur >= count - 1} onClick={() => setCur(cur + 1)} className="p-1.5 text-slate-500 disabled:opacity-30" aria-label="Older">
            <ChevronLeft className="w-4 h-4" />
          </button>
          <select value={cur} onChange={(e) => setCur(Number(e.target.value))} className="text-xs font-medium bg-transparent px-1 py-1.5 outline-none">
            {count === 0 && <option value={0}>No data</option>}
            {mode === "week"
              ? periods.map((p, i) => (
                  <option key={p.from} value={i}>
                    {formatRange(p.from, p.to)}
                  </option>
                ))
              : groups.map((g, i) => (
                  <option key={g.key} value={i}>
                    {g.label}
                  </option>
                ))}
          </select>
          <button type="button" disabled={cur <= 0} onClick={() => setCur(cur - 1)} className="p-1.5 text-slate-500 disabled:opacity-30" aria-label="Newer">
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
        <div className="relative">
          <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name or designation…" className="pl-8 pr-3 py-1.5 text-xs border border-slate-200 rounded-lg outline-none focus:ring-2 focus:ring-blue-100" />
        </div>
        <div className="flex-1" />
        <span className="text-[11px] px-2.5 py-1 rounded-full bg-slate-100 text-slate-600 ring-1 ring-slate-200">Imported · read only</span>
      </div>

      <div className="overflow-y-auto p-6 space-y-5">
        {missing ? (
          <div className="text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-xl p-4">
            Score history is not set up yet. Run <code className="font-mono">migration_mis_sheet_history.sql</code> in the Supabase SQL editor.
          </div>
        ) : loading ? (
          <div className="py-16 flex justify-center">
            <Loader2 className="w-6 h-6 animate-spin text-slate-400" />
          </div>
        ) : !period ? (
          <p className="text-sm text-slate-500 text-center py-16">No imported score history found.</p>
        ) : (
          <>
            <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
              <KpiCard value={totals.employees} label="Total employees" icon={Users} tone="blue" />
              <KpiCard value={totals.target} label="Total target" icon={Target} tone="indigo" />
              <KpiCard value={totals.done} label="Completed" icon={CheckCircle2} tone="green" />
              <KpiCard value={totals.pending} label={mode === "week" ? "Pending (week)" : "Pending (latest week)"} icon={Clock} tone="orange" />
              <KpiCard value={totals.allPending} label="All pending (till date)" icon={AlertTriangle} tone="red" />
              <KpiCard value={pctText(totals.pctDone)} label="Completion rate" icon={BarChart3} tone="amber" hint={`${totals.done} / ${totals.target}`} />
            </div>

            <div className="border border-slate-200 rounded-2xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="bg-slate-50 text-[10px] uppercase tracking-wide text-slate-500">
                      {["Person", "Designation", "Target", "Actual done", "% Done", "% On time", "Total work done", mode === "week" ? "Week pending" : "Latest pending", "All pending"].map((h, i) => (
                        <th key={h} className={`px-3 py-2 font-semibold ${i < 2 ? "text-left" : "text-right"}`}>
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {shown.map((r) => (
                      <tr key={r.id} className="border-t border-slate-100 text-slate-700">
                        <td className="px-3 py-2">
                          <div className="flex items-center gap-2">
                            <Avatar name={r.name} size="sm" />
                            <span className="font-medium text-slate-800">{r.name}</span>
                          </div>
                        </td>
                        <td className="px-3 py-2">{r.designation}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{r.target}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{r.done}</td>
                        <td className="px-3 py-2 text-right">
                          <Bar value={r.pctDone} tone="bg-blue-500" />
                        </td>
                        <td className="px-3 py-2 text-right">
                          <Bar value={r.pctOnTime} tone="bg-emerald-500" />
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums">{r.totalDone}</td>
                        <td className="px-3 py-2 text-right tabular-nums text-orange-600">{r.pending}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{r.allPending}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}
