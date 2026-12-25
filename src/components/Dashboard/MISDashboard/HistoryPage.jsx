import { useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, Search, Crown, Users, Target, CheckCircle2, Clock, AlertTriangle, BarChart3, Loader2 } from "lucide-react";
import toast from "react-hot-toast";
import { fetchSheetHistoryPeriods, fetchSheetHistoryRange } from "./misApi";
import { formatRange, monthRange, previousWeekRange, percentages, rankRows, toDate, totalsOf, weekRange } from "./misCalc";
import { Avatar, KpiCard, pctText, SegToggle } from "./ui";
import useMisData from "./useMisData";
import PersonModal from "./PersonModal";

/*
 * One history from two sources, never overlapping:
 *   - weeks present in the imported MIS score sheet come from the sheet,
 *   - every closed week after the sheet's last one is calculated from live task data.
 * Monthly / yearly periods add the two parts together.
 */
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const FALLBACK_WEEKS = 8; // used only when there is no sheet data

const addDays = (key, n) => {
  const d = toDate(key);
  return weekRange(new Date(d.getFullYear(), d.getMonth(), d.getDate() + n));
};

/** Closed app weeks (newest first) that the sheet does not cover. */
const appWeeks = (cutover) => {
  const list = [];
  let week = previousWeekRange();
  while (cutover ? week.from >= cutover : list.length < FALLBACK_WEEKS) {
    list.push(week);
    week = addDays(week.from, -7);
  }
  return list;
};

/** Calendar start / end of a "YYYY-MM" or "YYYY" key. */
const calendarRange = (key) => {
  if (key.length === 4) return { from: `${key}-01-01`, to: `${key}-12-31` };
  return monthRange(new Date(Number(key.slice(0, 4)), Number(key.slice(5, 7)) - 1, 1));
};

/** Periods of one type, newest first. `app` is the part of the period read from live data (or null). */
const buildPeriods = (type, sheetWeeks) => {
  const cutover = sheetWeeks.length ? addDays(sheetWeeks[0].from, 7).from : null;
  const live = appWeeks(cutover);
  if (type === "WEEKLY") {
    return [
      ...live.map((w) => ({ ...w, key: w.from, label: formatRange(w.from, w.to), sheet: null, app: w })),
      ...sheetWeeks.map((w) => ({ ...w, key: w.from, label: formatRange(w.from, w.to), sheet: { from: w.from, to: w.from }, app: null })),
    ];
  }
  const len = type === "MONTHLY" ? 7 : 4;
  const keys = new Set([...live.flatMap((w) => [w.from, w.to]), ...sheetWeeks.map((w) => w.from)].map((d) => d.slice(0, len)));
  const lastClosed = previousWeekRange().to;
  const today = weekRange().from;
  return [...keys]
    .sort((a, b) => b.localeCompare(a))
    .map((key) => {
      const cal = calendarRange(key);
      const appFrom = cutover && cutover > cal.from ? cutover : cal.from;
      const appTo = cal.to < today ? cal.to : lastClosed;
      const app = live.length && appFrom <= appTo ? { from: appFrom, to: appTo } : null;
      const inSheet = sheetWeeks.some((w) => w.from.startsWith(key));
      const label = type === "MONTHLY" ? `${MONTHS[Number(key.slice(5, 7)) - 1]} ${key.slice(0, 4)}` : key;
      return { key, label, from: cal.from, to: cal.to, sheet: inSheet ? cal : null, app };
    });
};

/** Weekly sheet rows (oldest first) → one set of counts per person. */
const fromSheet = (data) => {
  const map = new Map();
  for (const s of data) {
    const id = s.employee_id ? Number(s.employee_id) : s.person_name;
    const done = Number(s.actual_done) || 0;
    // The sheet stores "% not done on time" as 0 (all on time) .. -1 (all late).
    const late = s.pct_not_done_on_time == null ? 0 : Math.max(0, Math.round(-Number(s.pct_not_done_on_time) * done));
    const a = map.get(id) || { id, target: 0, done: 0, late: 0, totalDone: 0, revised: 0, issuesRaised: 0, upcoming: 0 };
    a.name = s.person_name;
    a.department = s.designation || "—";
    a.target += Number(s.target) || 0;
    a.done += done;
    a.late += late;
    a.totalDone += Number(s.total_work_done) || 0;
    a.pending = Number(s.week_pending) || 0; // latest week's figures
    a.allPending = Number(s.all_pending) || 0;
    map.set(id, a);
  }
  return map;
};

/** Adds the live-data rows on top of the sheet rows. */
const mergeRows = (sheetRows, liveRows) => {
  const map = fromSheet(sheetRows);
  for (const r of liveRows) {
    const a = map.get(r.id);
    if (!a) map.set(r.id, { ...r, totalDone: null, live: r });
    else
      map.set(r.id, {
        ...r,
        target: a.target + r.target,
        done: a.done + r.done,
        late: a.late + r.late,
        totalDone: null,
        live: r,
      });
  }
  return [...map.values()].map((r) => ({ ...r, ...percentages(r) }));
};

const Bar = ({ value, tone }) => (
  <div className="flex items-center gap-2 justify-end">
    <div className="w-16 h-1.5 bg-slate-100 rounded-full">
      <div className={`h-1.5 rounded-full ${tone}`} style={{ width: `${value ?? 0}%` }} />
    </div>
    <span className="w-10 text-right tabular-nums">{pctText(value)}</span>
  </div>
);

const SOURCE_GROUPS = [
  { label: "Tasks", short: "Tasks", tone: "bg-blue-50 text-blue-700", cats: ["New System", "System Actual", "System Dummy", "Existing System Edit & Update", "Error Received", "Complaint Report", "Meeting", "Other Task"] },
  { label: "Checklist", short: "Chk", tone: "bg-emerald-50 text-emerald-700", cats: ["Checklist"] },
  { label: "Delegation", short: "Dlg", tone: "bg-amber-50 text-amber-700", cats: ["Delegation"] },
  { label: "Weekly Calls", short: "Calls", tone: "bg-cyan-50 text-cyan-700", cats: ["Weekly Call"] },
  { label: "MIS Tasks", short: "MIS", tone: "bg-indigo-50 text-indigo-700", cats: ["MIS Task"] },
  { label: "Tester", short: "Test", tone: "bg-purple-50 text-purple-700", cats: ["Testing"] },
  { label: "Issues", short: "Issue", tone: "bg-rose-50 text-rose-700", cats: ["Issue / Rework"] },
  { label: "Stages", short: "Stage", tone: "bg-slate-100 text-slate-700", cats: ["Task Assigning", "Assign Tester", "Approval For Delivery", "Inform To Customer"] },
];

const rowBreakdown = (byCategory) => {
  if (!byCategory) return [];
  return SOURCE_GROUPS.map((g) => {
    let target = 0;
    let done = 0;
    for (const c of g.cats) {
      const v = byCategory[c];
      if (v) {
        target += v.target || 0;
        done += v.done || 0;
      }
    }
    return { ...g, target, done };
  }).filter((g) => g.target > 0);
};

export default function HistoryPage({ user, userRole, userFilterData }) {
  const { fullAccess, myId, people, itemsByOwner, warnings, loading: dataLoading, rowsFor } = useMisData({ user, userRole, userFilterData });
  const onlyEmployeeId = fullAccess ? null : myId;
  const [type, setType] = useState("WEEKLY");
  const [sheetWeeks, setSheetWeeks] = useState(null); // null = still loading
  const [idx, setIdx] = useState(0);
  const [sheetData, setSheetData] = useState({ key: null, rows: [] });
  // Set by "View history" in the MIS Dashboard person popup.
  const [search, setSearch] = useState(() => sessionStorage.getItem("mis-history-search") || "");
  useEffect(() => sessionStorage.removeItem("mis-history-search"), []);
  const [personId, setPersonId] = useState(null);

  useEffect(() => {
    fetchSheetHistoryPeriods()
      .then((res) => setSheetWeeks(res.periods))
      .catch((e) => {
        toast.error(e.message || "Could not load old sheet history");
        setSheetWeeks([]);
      });
  }, []);

  const periods = useMemo(() => (sheetWeeks ? buildPeriods(type, sheetWeeks) : []), [type, sheetWeeks]);
  const period = periods[idx];
  const sheetFrom = period?.sheet?.from;
  const sheetTo = period?.sheet?.to;
  const sheetKey = sheetFrom ? `${sheetFrom}_${sheetTo}` : null;

  useEffect(() => {
    if (!sheetKey) return;
    let alive = true;
    fetchSheetHistoryRange(sheetFrom, sheetTo, onlyEmployeeId)
      .then((data) => alive && setSheetData({ key: sheetKey, rows: data }))
      .catch((e) => {
        toast.error(e.message || "Could not load history");
        if (alive) setSheetData({ key: sheetKey, rows: [] });
      });
    return () => {
      alive = false;
    };
  }, [sheetKey, sheetFrom, sheetTo, onlyEmployeeId]);

  const loading = dataLoading || !sheetWeeks || (sheetKey && sheetData.key !== sheetKey);
  const activeIds = useMemo(() => new Set(people.map((p) => p.id)), [people]);
  const rows = useMemo(() => {
    if (!period || loading) return [];
    const merged = mergeRows(period.sheet ? sheetData.rows : [], period.app ? rowsFor(period.app.from, period.app.to) : []);
    return merged.filter((r) => activeIds.has(r.id));
  }, [period, loading, sheetData, rowsFor, activeIds]);

  const changeType = (t) => {
    setType(t);
    setIdx(0);
    setPersonId(null);
  };
  const changeIdx = (i) => {
    setIdx(i);
    setPersonId(null);
  };

  const source = !period ? "" : period.sheet && period.app ? "Old sheet + live task data" : period.sheet ? "Old MIS sheet" : "Live task data";
  const showTotalDone = Boolean(period?.sheet && !period.app);

  const ranked = useMemo(() => rankRows(rows), [rows]);
  const totals = useMemo(() => totalsOf(rows), [rows]);
  const periodBreakdown = useMemo(() => {
    const agg = {};
    for (const r of rows) {
      for (const [k, v] of Object.entries(r.byCategory || {})) {
        const cur = (agg[k] ||= { target: 0, done: 0 });
        cur.target += v.target || 0;
        cur.done += v.done || 0;
      }
    }
    return rowBreakdown(agg);
  }, [rows]);
  const ordered = useMemo(() => [...ranked, ...rows.filter((r) => r.target === 0)], [ranked, rows]);
  const rowIndexById = useMemo(() => new Map(ordered.map((r, i) => [r.id, i + 1])), [ordered]);
  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return q ? ordered.filter((r) => r.name.toLowerCase().includes(q)) : ordered;
  }, [ordered, search]);
  const top = ranked[0];
  const personRow = personId != null ? rows.find((r) => r.id === personId) : null;
  const canOpen = (r) => Boolean(itemsByOwner && r?.live);

  return (
    <div className="p-4 sm:p-6 space-y-5 bg-slate-50/50 min-h-full">
      <div>
        <div className="text-[10px] font-semibold uppercase tracking-widest text-slate-400">MIS · History</div>
        <h1 className="text-2xl font-semibold text-slate-900">{fullAccess ? "History" : "My History"}</h1>
        <p className="text-xs text-slate-500">
          {period ? `${period.label} · ${rows.length} ${rows.length === 1 ? "person" : "people"}${period.app ? " · click a person to view tasks" : ""}` : "Weekly / monthly / yearly performance"}
        </p>
      </div>
      {warnings.length > 0 && (
        <div className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-4 py-2">
          Some data could not be loaded: {warnings.join(", ")}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <SegToggle
          value={type}
          onChange={changeType}
          options={[
            { value: "WEEKLY", label: "Weekly" },
            { value: "MONTHLY", label: "Monthly" },
            { value: "YEARLY", label: "Yearly" },
          ]}
        />
        <div className="inline-flex items-center border border-slate-200 rounded-lg">
          <button type="button" disabled={idx >= periods.length - 1} onClick={() => changeIdx(idx + 1)} className="p-1.5 text-slate-500 disabled:opacity-30" aria-label="Older">
            <ChevronLeft className="w-4 h-4" />
          </button>
          <select value={idx} onChange={(e) => changeIdx(Number(e.target.value))} className="text-xs font-medium bg-transparent px-1 py-1.5 outline-none">
            {periods.length === 0 && <option value={0}>No data</option>}
            {periods.map((p, i) => (
              <option key={p.key} value={i}>
                {p.label}
              </option>
            ))}
          </select>
          <button type="button" disabled={idx <= 0} onClick={() => changeIdx(idx - 1)} className="p-1.5 text-slate-500 disabled:opacity-30" aria-label="Newer">
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
        <div className="relative">
          <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search by name…" className="pl-8 pr-3 py-1.5 text-xs border border-slate-200 rounded-lg outline-none focus:ring-2 focus:ring-blue-100" />
        </div>
        <div className="flex-1" />
        <span className="text-[11px] px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200">
          {source} · active users only
        </span>
      </div>

      <div className="space-y-5">
        {loading ? (
          <div className="py-16 flex justify-center">
            <Loader2 className="w-6 h-6 animate-spin text-slate-400" />
          </div>
        ) : !period ? (
          <p className="text-sm text-slate-500 text-center py-16">No history found.</p>
        ) : (
          <>
            <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
              <KpiCard value={totals.employees} label="Total employees" icon={Users} tone="blue" />
              <KpiCard value={totals.target} label="Total target" icon={Target} tone="indigo" />
              <KpiCard value={totals.done} label="Completed" icon={CheckCircle2} tone="green" />
              <KpiCard value={totals.pending} label={period.app ? "Pending (period)" : type === "WEEKLY" ? "Pending (week)" : "Pending (latest week)"} icon={Clock} tone="orange" />
              <KpiCard value={totals.allPending} label="All pending (till date)" icon={AlertTriangle} tone="red" />
              <KpiCard value={pctText(totals.pctDone)} label="Completion rate" icon={BarChart3} tone="amber" hint={`${totals.done} / ${totals.target}`} />
            </div>

            {top && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div
                  role={canOpen(top) ? "button" : undefined}
                  tabIndex={canOpen(top) ? 0 : undefined}
                  onClick={() => canOpen(top) && setPersonId(top.id)}
                  onKeyDown={(e) => canOpen(top) && (e.key === "Enter" || e.key === " ") && (e.preventDefault(), setPersonId(top.id))}
                  className={`rounded-2xl border border-amber-200 bg-gradient-to-br from-amber-50 to-white p-5 ${canOpen(top) ? "cursor-pointer hover:shadow-md hover:border-amber-300 transition" : ""}`}
                >
                  <div className="flex justify-end text-[10px] font-bold uppercase tracking-widest text-amber-600 items-center gap-1">
                    <Crown className="w-3.5 h-3.5" /> Employee of the {type === "WEEKLY" ? "week" : type === "MONTHLY" ? "month" : "year"}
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
                    <div
                      key={r.id}
                      role={canOpen(r) ? "button" : undefined}
                      tabIndex={canOpen(r) ? 0 : undefined}
                      onClick={() => canOpen(r) && setPersonId(r.id)}
                      onKeyDown={(e) => canOpen(r) && (e.key === "Enter" || e.key === " ") && (e.preventDefault(), setPersonId(r.id))}
                      className={`flex items-center gap-3 border border-slate-200 rounded-xl px-4 py-2.5 ${canOpen(r) ? "cursor-pointer hover:border-blue-300 hover:bg-blue-50/30 transition" : ""}`}
                    >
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

            <div className="border border-slate-200 rounded-2xl overflow-hidden bg-white">
              <div className="px-5 py-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-slate-800">Ranking</h3>
                  <p className="text-[11px] text-slate-500">Ranked by % Done, then % On time and Work done (higher is better), then Pending and All pending (lower is better).</p>
                </div>
                {periodBreakdown.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {periodBreakdown.map((b) => (
                      <span key={b.label} className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium ${b.tone}`}>
                        {b.label}: <span className="font-bold tabular-nums">{b.done}/{b.target}</span>
                      </span>
                    ))}
                  </div>
                )}
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="bg-slate-50 text-[10px] uppercase tracking-wide text-slate-500">
                      {["#", "Person", "Department", "Breakdown", "Target", "Done", "% Done", "% On time", "Pending", "All pending", ...(showTotalDone ? ["Total work done"] : [])].map((h, i) => (
                        <th key={h} className={`px-3 py-2 font-semibold ${i < 4 ? "text-left" : "text-right"}`}>
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {shown.map((r) => {
                      const bd = rowBreakdown(r.byCategory);
                      return (
                        <tr
                          key={r.id}
                          onClick={() => canOpen(r) && setPersonId(r.id)}
                          className={`border-t border-slate-100 text-slate-700 ${canOpen(r) ? "hover:bg-slate-50 cursor-pointer group" : ""}`}
                        >
                          <td className="px-3 py-2 tabular-nums">{rowIndexById.get(r.id)}</td>
                          <td className="px-3 py-2">
                            <div className="flex items-center gap-2">
                              <Avatar name={r.name} size="sm" />
                              <span className={`font-medium text-slate-800 ${canOpen(r) ? "group-hover:text-blue-700 group-hover:underline" : ""}`}>{r.name}</span>
                            </div>
                          </td>
                          <td className="px-3 py-2">{r.department}</td>
                          <td className="px-3 py-2">
                            {bd.length > 0 ? (
                              <div className="flex flex-wrap gap-1 max-w-[220px]">
                                {bd.map((b) => (
                                  <span key={b.label} title={`${b.label}: ${b.done}/${b.target} done`} className={`px-1.5 py-0.5 rounded text-[10px] font-medium tabular-nums ${b.tone}`}>
                                    {b.short} {b.done}/{b.target}
                                  </span>
                                ))}
                              </div>
                            ) : (
                              <span className="text-slate-300">—</span>
                            )}
                          </td>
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
                          {showTotalDone && <td className="px-3 py-2 text-right tabular-nums">{r.totalDone}</td>}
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
      {personRow?.live && period?.app && (
        <PersonModal
          row={personRow.live}
          items={itemsByOwner?.get(personRow.id) || []}
          from={period.app.from}
          to={period.app.to}
          onClose={() => setPersonId(null)}
        />
      )}
    </div>
  );
}
