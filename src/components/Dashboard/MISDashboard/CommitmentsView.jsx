import { useCallback, useEffect, useMemo, useState } from "react";
import { Search, Trash2, Loader2, RefreshCw, Clock, CheckCircle2 } from "lucide-react";
import toast from "react-hot-toast";
import { deleteCommitment, fetchCommitmentHistory } from "./misApi";
import { dayKey, formatDateTime, formatRange } from "./misCalc";

const Th = ({ children, right }) => (
  <th className={`px-3 py-2.5 text-[10px] font-semibold uppercase tracking-wide text-slate-500 whitespace-nowrap ${right ? "text-right" : "text-left"}`}>{children}</th>
);

const isCompletedCommitment = (r, today) => {
  const pending = Number(r.pending || 0);
  const target = Number(r.target || 0);
  const done = Number(r.actual_done || 0);
  if (pending > 0) return false;
  if (target > 0) return done >= target;
  return String(r.date_end || "") < today;
};

export default function CommitmentsView({ canDelete, restrictToUserId, initialSearch = "" }) {
  const [tab, setTab] = useState("pending");
  const [commitments, setCommitments] = useState([]);
  const [missing, setMissing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState(initialSearch);
  const [periodFilter, setPeriodFilter] = useState("ALL");
  const [dateFilter, setDateFilter] = useState("ALL");
  const [nameFilter, setNameFilter] = useState("ALL");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const c = await fetchCommitmentHistory();
      setMissing(c.missing);
      setCommitments(restrictToUserId ? c.rows.filter((r) => Number(r.employee_id) === Number(restrictToUserId)) : c.rows);
    } catch (e) {
      toast.error(e.message || "Could not load commitments");
    } finally {
      setLoading(false);
    }
  }, [restrictToUserId]);

  useEffect(() => {
    load();
  }, [load]);

  const nameOf = (r) => r.employee?.name || r.employee?.username || r.employee_name || `User ${r.employee_id}`;
  const today = dayKey(new Date());
  const pendingList = useMemo(() => commitments.filter((r) => !isCompletedCommitment(r, today)), [commitments, today]);
  const completedList = useMemo(() => commitments.filter((r) => isCompletedCommitment(r, today)), [commitments, today]);
  const source = tab === "pending" ? pendingList : completedList;

  const dates = useMemo(() => [...new Set(source.map((r) => r.date_start))].sort().reverse(), [source]);
  const names = useMemo(() => [...new Set(source.map(nameOf))].sort((a, b) => a.localeCompare(b)), [source]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return source.filter((r) => {
      if (periodFilter !== "ALL" && r.period_type !== periodFilter) return false;
      if (dateFilter !== "ALL" && r.date_start !== dateFilter) return false;
      if (nameFilter !== "ALL" && nameOf(r) !== nameFilter) return false;
      if (!q) return true;
      return [nameOf(r), r.commitment, r.department].some((v) => String(v || "").toLowerCase().includes(q));
    });
  }, [source, search, periodFilter, dateFilter, nameFilter]);

  const remove = async (row) => {
    if (!window.confirm(`Delete ${nameOf(row)}'s commitment for ${formatRange(row.date_start, row.date_end)}?`)) return;
    try {
      await deleteCommitment(row.id);
      setCommitments((list) => list.filter((r) => r.id !== row.id));
      toast.success("Commitment deleted");
    } catch (e) {
      toast.error(e.message || "Delete failed");
    }
  };

  const select = "text-xs border border-slate-200 rounded-lg px-2.5 py-2 bg-white outline-none";

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2">
        {[
          { key: "pending", label: `Pending Commitments (${pendingList.length})`, icon: Clock, activeCls: "bg-orange-600 text-white border-orange-600" },
          { key: "completed", label: `Completed Commitments (${completedList.length})`, icon: CheckCircle2, activeCls: "bg-emerald-600 text-white border-emerald-600" },
        ].map(({ key, label, icon: Icon, activeCls }) => (
          <button
            key={key}
            type="button"
            onClick={() => {
              setTab(key);
              setDateFilter("ALL");
              setNameFilter("ALL");
            }}
            className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-xl border transition ${
              tab === key ? activeCls : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
            }`}
          >
            <Icon className="w-3.5 h-3.5" />
            {label}
          </button>
        ))}
        <div className="flex-1" />
        <span className="text-xs px-3 py-1.5 rounded-full border border-slate-200 bg-white text-slate-600">{filtered.length} record(s)</span>
        <button type="button" onClick={load} className="p-2 rounded-lg border border-slate-200 bg-white text-slate-500 hover:text-slate-800" aria-label="Refresh">
          <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
        </button>
      </div>

      {missing && (
        <div className="text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-xl p-4">
          History tables are not set up yet. Run <code className="font-mono">migration_mis_dashboard.sql</code> in the Supabase SQL editor.
        </div>
      )}

      <div className="bg-white border border-slate-200 rounded-2xl p-3 flex flex-wrap gap-2">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by name, department or commitment…"
            className="w-full pl-9 pr-3 py-2 text-xs border border-slate-200 rounded-lg outline-none focus:ring-2 focus:ring-blue-100"
          />
        </div>
        <select value={periodFilter} onChange={(e) => setPeriodFilter(e.target.value)} className={select}>
          <option value="ALL">All Periods</option>
          <option value="WEEKLY">Weekly</option>
          <option value="MONTHLY">Monthly</option>
        </select>
        <select value={dateFilter} onChange={(e) => setDateFilter(e.target.value)} className={select}>
          <option value="ALL">All Dates</option>
          {dates.map((d) => (
            <option key={d} value={d}>
              {formatRange(d, source.find((r) => r.date_start === d)?.date_end)}
            </option>
          ))}
        </select>
        <select value={nameFilter} onChange={(e) => setNameFilter(e.target.value)} className={select}>
          <option value="ALL">All Names</option>
          {names.map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
        </select>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-2xl p-5">
          <div className="text-[10px] font-semibold uppercase tracking-wide text-orange-600">Pending commitments</div>
          <div className="text-3xl font-bold text-slate-900 mt-1">{pendingList.length}</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl p-5">
          <div className="text-[10px] font-semibold uppercase tracking-wide text-emerald-600">Completed commitments</div>
          <div className="text-3xl font-bold text-slate-900 mt-1">{completedList.length}</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl p-5">
          <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Unique persons (shown)</div>
          <div className="text-3xl font-bold text-slate-900 mt-1">{new Set(filtered.map((r) => r.employee_id)).size}</div>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="px-5 py-3 flex items-center justify-between">
          <span className="text-sm font-semibold text-slate-800">{tab === "pending" ? "Pending Commitments" : "Completed Commitments"}</span>
          <span className="text-xs text-slate-400">{filtered.length} shown</span>
        </div>
        {loading ? (
          <div className="py-16 flex justify-center">
            <Loader2 className="w-6 h-6 animate-spin text-slate-400" />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50">
                <tr>
                  <Th>S.No</Th>
                  <Th>Period</Th>
                  <Th>Source</Th>
                  <Th>Name</Th>
                  <Th right>Target</Th>
                  <Th right>Actual done</Th>
                  <Th right>% Not done</Th>
                  <Th right>Delay %</Th>
                  <Th right>Pending</Th>
                  <Th right>All pending</Th>
                  <Th right>Plan % not done</Th>
                  <Th right>Plan % delay</Th>
                  <Th>Commitment</Th>
                  <Th>Saved at</Th>
                  {canDelete && <Th right>Action</Th>}
                </tr>
              </thead>
              <tbody>
                {filtered.length === 0 && (
                  <tr>
                    <td colSpan={15} className="text-center text-slate-400 py-10">
                      No records.
                    </td>
                  </tr>
                )}
                {filtered.map((r, i) => (
                  <tr key={r.id} className="border-t border-slate-100 text-slate-700">
                    <td className="px-3 py-2.5">{i + 1}</td>
                    <td className="px-3 py-2.5 whitespace-nowrap">
                      {formatRange(r.date_start, r.date_end)}
                      <div className="text-[10px] text-slate-400">{r.period_type}</div>
                    </td>
                    <td className="px-3 py-2.5">
                      <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${r.source === "AUTO" ? "bg-blue-50 text-blue-600" : "bg-violet-50 text-violet-700"}`}>{r.source}</span>
                    </td>
                    <td className="px-3 py-2.5 font-medium text-slate-800 whitespace-nowrap">{nameOf(r)}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{r.target}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-emerald-700">{r.actual_done}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-rose-600">{r.pct_not_done}%</td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-amber-600">{r.pct_late}%</td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-orange-600">{r.pending}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{r.all_pending}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{r.planned_not_done}%</td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{r.planned_late}%</td>
                    <td className="px-3 py-2.5 bg-rose-50/40 min-w-[260px]">{r.commitment || "—"}</td>
                    <td className="px-3 py-2.5 whitespace-nowrap text-slate-500">{formatDateTime(r.updated_at || r.created_at)}</td>
                    {canDelete && (
                      <td className="px-3 py-2.5 text-right">
                        <button type="button" onClick={() => remove(r)} className="p-1 text-slate-400 hover:text-rose-600" aria-label="Delete commitment">
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
