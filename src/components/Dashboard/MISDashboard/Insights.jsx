import { useMemo } from "react";
import { Trophy, Clock, TrendingDown, BarChart3 } from "lucide-react";
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer } from "recharts";
import { rankRows, totalsOf } from "./misCalc";
import { Avatar, pctText } from "./ui";

// Two categorical slots (validated: CVD ΔE 22, normal ΔE 23). Slot 2 is below 3:1 on white,
// so the department table under the chart carries every value as text.
const SERIES = { done: "#257de0", onTime: "#00b894" };

const Card = ({ icon: Icon, iconClass, title, subtitle, badge, children }) => (
  <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm flex flex-col min-w-0">
    <div className="flex items-start justify-between gap-2 border-b border-slate-100 pb-3 mb-3">
      <div className="min-w-0">
        <h3 className="flex items-center gap-2 text-base font-semibold text-slate-800">
          <Icon className={`w-4 h-4 ${iconClass}`} /> {title}
        </h3>
        <p className="text-xs text-slate-500 mt-0.5">{subtitle}</p>
      </div>
      {badge && <span className="text-[11px] px-2 py-0.5 rounded-full bg-slate-100 text-slate-500 whitespace-nowrap">{badge}</span>}
    </div>
    {children}
  </div>
);

const Empty = () => <p className="text-sm text-slate-400 py-6 text-center">No people with work in this period.</p>;

const PersonLine = ({ i, r, right, sub, tone, onOpen }) => (
  <button
    type="button"
    onClick={() => onOpen(r)}
    className="w-full flex items-center gap-3 py-2 text-left hover:bg-slate-50 rounded-lg px-1"
  >
    <span
      className={`w-6 h-6 shrink-0 rounded-full text-[11px] font-semibold flex items-center justify-center ${
        i === 0 ? tone : "bg-slate-100 text-slate-500"
      }`}
    >
      {i + 1}
    </span>
    <Avatar name={r.name} size="sm" />
    <div className="min-w-0 flex-1">
      <div className="text-sm font-medium text-slate-800 truncate">{r.name}</div>
      <div className="text-[11px] text-slate-500 truncate">{r.department}</div>
    </div>
    <div className="text-right shrink-0">
      <div className="text-sm font-semibold">{right}</div>
      <div className="text-[11px] text-slate-500">{sub}</div>
    </div>
  </button>
);

export default function Insights({ rows, onOpenPerson, periodLabel }) {
  const ranked = useMemo(() => rankRows(rows), [rows]);
  const best = ranked.slice(0, 5);
  const worst = [...ranked].reverse().slice(0, 5);
  const backlog = useMemo(
    () =>
      rows
        .filter((r) => r.allPending > 0 || r.pending > 0)
        .sort((a, b) => b.allPending - a.allPending || b.pending - a.pending)
        .slice(0, 5),
    [rows]
  );
  const maxBacklog = Math.max(1, ...backlog.map((r) => r.allPending));

  const departments = useMemo(() => {
    const map = new Map();
    for (const r of rows) {
      if (!map.has(r.department)) map.set(r.department, []);
      map.get(r.department).push(r);
    }
    return [...map.entries()]
      .map(([name, list]) => {
        const t = totalsOf(list);
        return { name, people: list.length, ...t };
      })
      .filter((d) => d.target > 0 || d.allPending > 0)
      .sort((a, b) => b.target - a.target);
  }, [rows]);

  const chartData = departments.map((d) => ({ name: d.name, done: d.pctDone ?? 0, onTime: d.pctOnTime ?? 0, ...d }));

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <Card icon={Trophy} iconClass="text-emerald-600" title="Top 5 Best Performers" subtitle="% Done, then on time, work done, issues" badge={periodLabel}>
          {best.length ? (
            best.map((r, i) => (
              <PersonLine
                key={r.id}
                i={i}
                r={r}
                tone="bg-emerald-500 text-white"
                onOpen={onOpenPerson}
                right={<span className="text-slate-800">{pctText(r.pctDone)}</span>}
                sub={`${r.done}/${r.target} done · ${pctText(r.pctOnTime)} on time`}
              />
            ))
          ) : (
            <Empty />
          )}
        </Card>

        <Card icon={Clock} iconClass="text-orange-500" title="Pending Tasks by User" subtitle="Total backlog (all pending) and period pending" badge={periodLabel}>
          {backlog.length ? (
            backlog.map((r, i) => (
              <div key={r.id} className="py-1">
                <PersonLine
                  i={i}
                  r={r}
                  tone="bg-rose-500 text-white"
                  onOpen={onOpenPerson}
                  right={<span className="text-orange-600">{r.allPending}</span>}
                  sub={`all · ${r.pending} in period`}
                />
                <div className="h-1.5 rounded-full bg-slate-100 mx-1">
                  <div className="h-1.5 rounded-full bg-orange-500" style={{ width: `${(r.allPending / maxBacklog) * 100}%` }} />
                </div>
              </div>
            ))
          ) : (
            <p className="text-sm text-slate-400 py-6 text-center">Nobody has pending work.</p>
          )}
        </Card>

        <Card icon={TrendingDown} iconClass="text-rose-500" title="Top 5 Needs Attention" subtitle="Lowest % done first (reverse of best)" badge={periodLabel}>
          {worst.length ? (
            worst.map((r, i) => (
              <PersonLine
                key={r.id}
                i={i}
                r={r}
                tone="bg-rose-500 text-white"
                onOpen={onOpenPerson}
                right={<span className="text-rose-600">{pctText(r.pctDone)}</span>}
                sub={`${r.done}/${r.target} done · ${r.allPending} backlog${r.issuesRaised ? ` · ${r.issuesRaised} issues` : ""}`}
              />
            ))
          ) : (
            <Empty />
          )}
        </Card>
      </div>

      <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm">
        <div className="flex items-start gap-3 mb-4">
          <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
            <BarChart3 className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-base font-semibold text-slate-800">Department Scores</h3>
            <p className="text-xs text-slate-500">
              {departments.length} departments · {departments.reduce((s, d) => s + d.pending, 0)} pending works this period
            </p>
          </div>
        </div>

        {chartData.length ? (
          <>
            <div className="h-72">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData} barGap={2} barCategoryGap="28%" margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
                  <CartesianGrid vertical={false} stroke="#eef2f7" />
                  <XAxis dataKey="name" tick={{ fontSize: 11, fill: "#64748b" }} axisLine={false} tickLine={false} interval={0} />
                  <YAxis domain={[0, 100]} ticks={[0, 25, 50, 75, 100]} unit="%" tick={{ fontSize: 11, fill: "#94a3b8" }} axisLine={false} tickLine={false} />
                  <Tooltip
                    cursor={{ fill: "#f1f5f9" }}
                    content={({ active, payload }) => {
                      if (!active || !payload?.length) return null;
                      const d = payload[0].payload;
                      return (
                        <div className="bg-white border border-slate-200 rounded-lg shadow-lg px-3 py-2 text-xs text-slate-700">
                          <div className="font-semibold text-slate-900 mb-1">{d.name}</div>
                          <div>Work done: {pctText(d.pctDone)} ({d.done}/{d.target})</div>
                          <div>Done on time: {pctText(d.pctOnTime)}</div>
                          <div>Pending (period): {d.pending}</div>
                          <div>All pending: {d.allPending}</div>
                        </div>
                      );
                    }}
                  />
                  <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12, color: "#475569" }} />
                  <Bar dataKey="done" name="Work Done %" fill={SERIES.done} radius={[4, 4, 0, 0]} maxBarSize={36} />
                  <Bar dataKey="onTime" name="Done On Time %" fill={SERIES.onTime} radius={[4, 4, 0, 0]} maxBarSize={36} />
                </BarChart>
              </ResponsiveContainer>
            </div>
            <div className="overflow-x-auto mt-4">
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-slate-500 uppercase tracking-wide text-[10px] border-b border-slate-100">
                    <th className="text-left py-2 font-semibold">Department</th>
                    <th className="text-right font-semibold">People</th>
                    <th className="text-right font-semibold">Target</th>
                    <th className="text-right font-semibold">Done</th>
                    <th className="text-right font-semibold">% Done</th>
                    <th className="text-right font-semibold">% On time</th>
                    <th className="text-right font-semibold">Pending</th>
                    <th className="text-right font-semibold">All pending</th>
                  </tr>
                </thead>
                <tbody>
                  {departments.map((d) => (
                    <tr key={d.name} className="border-b border-slate-50 text-slate-700">
                      <td className="py-1.5 font-medium">{d.name}</td>
                      <td className="text-right">{d.people}</td>
                      <td className="text-right">{d.target}</td>
                      <td className="text-right">{d.done}</td>
                      <td className="text-right">{pctText(d.pctDone)}</td>
                      <td className="text-right">{pctText(d.pctOnTime)}</td>
                      <td className="text-right">{d.pending}</td>
                      <td className="text-right">{d.allPending}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        ) : (
          <p className="text-sm text-slate-400 py-10 text-center">No department has work in this period.</p>
        )}
      </div>
    </div>
  );
}
