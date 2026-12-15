import { useCallback, useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, Search, Camera, Crown, Users, Target, CheckCircle2, Clock, AlertTriangle, BarChart3, Loader2 } from "lucide-react";
import toast from "react-hot-toast";
import { fetchSnapshotPeriods, fetchSnapshotRows } from "./misApi";
import { formatRange, previousMonthRange, previousWeekRange, percentages, rankRows, totalsOf } from "./misCalc";
import { Avatar, KpiCard, Modal, ModalHeader, pctText, SegToggle } from "./ui";

/** Snapshot DB row → the same shape the live dashboard rows use. */
const fromSnapshot = (s) => {
  const c = {
    target: s.target,
    done: s.actual_done,
    late: s.late,
    pending: s.pending,
    allPending: s.all_pending,
    revised: s.revised,
    issuesRaised: s.issues,
  };
  return { id: Number(s.employee_id), name: s.employee_name || `User ${s.employee_id}`, department: s.department || "General", ...c, ...percentages(c) };
};

const Bar = ({ value, tone }) => (
  <div className="flex items-center gap-2 justify-end">
    <div className="w-16 h-1.5 bg-slate-100 rounded-full">
      <div className={`h-1.5 rounded-full ${tone}`} style={{ width: `${value ?? 0}%` }} />
    </div>
    <span className="w-10 text-right tabular-nums">{pctText(value)}</span>
  </div>
);

export default function HistoryModal({ onClose, canCapture, onCapture }) {
  const [type, setType] = useState("WEEKLY");
  const [periods, setPeriods] = useState([]);
  const [idx, setIdx] = useState(0);
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [missing, setMissing] = useState(false);
  const [search, setSearch] = useState("");
  const [capturing, setCapturing] = useState(false);

  const loadPeriods = useCallback(async (t, keepFrom = null) => {
    setLoading(true);
    try {
      const res = await fetchSnapshotPeriods(t);
      setMissing(res.missing);
      setPeriods(res.periods);
      const i = keepFrom ? Math.max(0, res.periods.findIndex((p) => p.from === keepFrom)) : 0;
      setIdx(i);
      if (!res.periods.length) setRows([]);
    } catch (e) {
      toast.error(e.message || "Could not load history");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadPeriods(type);
  }, [type, loadPeriods]);

  const period = periods[idx];
  useEffect(() => {
    if (!period) return;
    let alive = true;
    setLoading(true);
    fetchSnapshotRows(type, period.from)
      .then((data) => alive && setRows(data.map(fromSnapshot)))
      .catch((e) => toast.error(e.message || "Could not load snapshot"))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [type, period]);

  const ranked = useMemo(() => rankRows(rows), [rows]);
  const totals = useMemo(() => totalsOf(rows), [rows]);
  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = [...ranked, ...rows.filter((r) => r.target === 0)];
    return q ? list.filter((r) => r.name.toLowerCase().includes(q)) : list;
  }, [ranked, rows, search]);
  const top = ranked[0];

  const capture = async () => {
    const range = type === "WEEKLY" ? previousWeekRange() : previousMonthRange();
    setCapturing(true);
    try {
      const n = await onCapture({ type, ...range });
      toast.success(`Saved ${n} people for ${formatRange(range.from, range.to)}`);
      await loadPeriods(type, range.from);
    } catch (e) {
      toast.error(e.message || "Capture failed");
    } finally {
      setCapturing(false);
    }
  };

  return (
    <Modal onClose={onClose} wide>
      <ModalHeader
        eyebrow="MIS · Performance history"
        title="Performance History"
        subtitle={period ? `${formatRange(period.from, period.to)} · ${rows.length} people · saved when the period closed, never recalculated` : "Saved weekly / monthly snapshots"}
        onClose={onClose}
      />
      <div className="px-6 py-3 border-b border-slate-100 flex flex-wrap items-center gap-2">
        <SegToggle
          value={type}
          onChange={setType}
          options={[
            { value: "WEEKLY", label: "Weekly" },
            { value: "MONTHLY", label: "Monthly" },
          ]}
        />
        <div className="inline-flex items-center border border-slate-200 rounded-lg">
          <button type="button" disabled={idx >= periods.length - 1} onClick={() => setIdx(idx + 1)} className="p-1.5 text-slate-500 disabled:opacity-30" aria-label="Older">
            <ChevronLeft className="w-4 h-4" />
          </button>
          <select value={idx} onChange={(e) => setIdx(Number(e.target.value))} className="text-xs font-medium bg-transparent px-1 py-1.5 outline-none">
            {periods.length === 0 && <option value={0}>No saved periods</option>}
            {periods.map((p, i) => (
              <option key={p.from} value={i}>
                {formatRange(p.from, p.to)}
              </option>
            ))}
          </select>
          <button type="button" disabled={idx <= 0} onClick={() => setIdx(idx - 1)} className="p-1.5 text-slate-500 disabled:opacity-30" aria-label="Newer">
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
        <div className="relative">
          <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search by name…" className="pl-8 pr-3 py-1.5 text-xs border border-slate-200 rounded-lg outline-none focus:ring-2 focus:ring-blue-100" />
        </div>
        <div className="flex-1" />
        <span className="text-[11px] px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200">Saved snapshot · never changes</span>
        {canCapture && !missing && (
          <button
            type="button"
            onClick={capture}
            disabled={capturing}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-60"
            title={`Save last ${type === "WEEKLY" ? "week (Mon–Sat)" : "month"} now`}
          >
            {capturing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Camera className="w-3.5 h-3.5" />} Capture last {type === "WEEKLY" ? "week" : "month"}
          </button>
        )}
      </div>

      <div className="overflow-y-auto p-6 space-y-5">
        {missing ? (
          <div className="text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-xl p-4">
            History tables are not set up yet. Run <code className="font-mono">migration_mis_dashboard.sql</code> in the Supabase SQL editor.
          </div>
        ) : loading ? (
          <div className="py-16 flex justify-center">
            <Loader2 className="w-6 h-6 animate-spin text-slate-400" />
          </div>
        ) : !period ? (
          <p className="text-sm text-slate-500 text-center py-16">
            No {type === "WEEKLY" ? "weekly" : "monthly"} snapshot saved yet. Snapshots are saved automatically when an admin opens the dashboard after a period closes
            {canCapture ? ", or use Capture." : "."}
          </p>
        ) : (
          <>
            <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
              <KpiCard value={totals.employees} label="Total employees" icon={Users} tone="blue" />
              <KpiCard value={totals.target} label="Total target" icon={Target} tone="indigo" />
              <KpiCard value={totals.done} label="Completed" icon={CheckCircle2} tone="green" />
              <KpiCard value={totals.pending} label="Pending (period)" icon={Clock} tone="orange" />
              <KpiCard value={totals.allPending} label="All pending (till date)" icon={AlertTriangle} tone="red" />
              <KpiCard value={pctText(totals.pctDone)} label="Completion rate" icon={BarChart3} tone="amber" hint={`${totals.done} / ${totals.target}`} />
            </div>

            {top && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="rounded-2xl border border-amber-200 bg-gradient-to-br from-amber-50 to-white p-5">
                  <div className="flex justify-end text-[10px] font-bold uppercase tracking-widest text-amber-600 items-center gap-1">
                    <Crown className="w-3.5 h-3.5" /> Employee of the {type === "WEEKLY" ? "week" : "month"}
                  </div>
                  <div className="flex items-center gap-4 mt-1">
                    <div className="ring-4 ring-amber-300 rounded-full">
                      <Avatar name={top.name} size="lg" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-lg font-semibold text-slate-900">{top.name}</div>
                      <div className="text-xs text-slate-500">
                        {top.department} · Ranked #1 of {ranked.length}
                      </div>
                      <div className="flex flex-wrap gap-2 mt-3">
                        {[
                          ["% Done", pctText(top.pctDone)],
                          ["% On time", pctText(top.pctOnTime)],
                          ["Work done", top.done],
                          ["Pending", top.pending],
                          ["Issues", top.issuesRaised],
                        ].map(([l, v]) => (
                          <div key={l} className="bg-white/80 border border-amber-100 rounded-lg px-2.5 py-1 text-center">
                            <div className="text-[10px] text-slate-500">{l}</div>
                            <div className="text-sm font-bold text-slate-800">{v}</div>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
                <div className="space-y-2">
                  {ranked.slice(1, 4).map((r, i) => (
                    <div key={r.id} className="flex items-center gap-3 border border-slate-200 rounded-xl px-4 py-2.5">
                      <span className="w-6 h-6 rounded-full bg-slate-100 text-slate-500 text-[11px] font-semibold flex items-center justify-center">{i + 2}</span>
                      <Avatar name={r.name} />
                      <div className="min-w-0 flex-1">
                        <div className="text-sm font-medium text-slate-800 truncate">{r.name}</div>
                        <div className="text-[11px] text-slate-500 truncate">
                          {r.department} · {r.done}/{r.target} done
                        </div>
                      </div>
                      <div className="text-right">
                        <div className="text-sm font-bold text-slate-800">{pctText(r.pctDone)}</div>
                        <div className="text-[11px] text-slate-500">{pctText(r.pctOnTime)} on time</div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="border border-slate-200 rounded-2xl overflow-hidden">
              <div className="px-5 py-3">
                <h3 className="text-sm font-semibold text-slate-800">Ranking</h3>
                <p className="text-[11px] text-slate-500">Ranked by % Done, then % On time and Work done (higher is better), then Issues, Pending and All pending (lower is better).</p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="bg-slate-50 text-[10px] uppercase tracking-wide text-slate-500">
                      {["#", "Person", "Department", "Target", "Done", "% Done", "% On time", "Pending", "All pending", "Revised", "Issues"].map((h, i) => (
                        <th key={h} className={`px-3 py-2 font-semibold ${i < 3 ? "text-left" : "text-right"}`}>
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {shown.map((r) => {
                      const pos = ranked.indexOf(r);
                      return (
                        <tr key={r.id} className="border-t border-slate-100 text-slate-700">
                          <td className="px-3 py-2">{pos >= 0 ? pos + 1 : "—"}</td>
                          <td className="px-3 py-2">
                            <div className="flex items-center gap-2">
                              <Avatar name={r.name} size="sm" />
                              <span className="font-medium text-slate-800">{r.name}</span>
                            </div>
                          </td>
                          <td className="px-3 py-2">{r.department}</td>
                          <td className="px-3 py-2 text-right tabular-nums">{r.target}</td>
                          <td className="px-3 py-2 text-right tabular-nums">{r.done}</td>
                          <td className="px-3 py-2 text-right">
                            <Bar value={r.pctDone} tone="bg-blue-500" />
                          </td>
                          <td className="px-3 py-2 text-right">
                            <Bar value={r.pctOnTime} tone="bg-emerald-500" />
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums text-orange-600">{r.pending}</td>
                          <td className="px-3 py-2 text-right tabular-nums">{r.allPending}</td>
                          <td className="px-3 py-2 text-right tabular-nums text-violet-700">{r.revised}</td>
                          <td className="px-3 py-2 text-right tabular-nums text-rose-600">{r.issuesRaised}</td>
                        </tr>
                      );
                    })}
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
