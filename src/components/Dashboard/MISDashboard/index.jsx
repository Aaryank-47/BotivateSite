"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Users,
  Target,
  CheckCircle2,
  Clock,
  AlertTriangle,
  BarChart3,
  RotateCcw,
  Bug,
  Calendar,
  RefreshCw,
  Download,
  History,
  BarChart2,
  Search,
  ChevronDown,
  Bot,
  Send,
  Loader2,
  Info,
  Check,
} from "lucide-react";
import toast from "react-hot-toast";
import {
  buildWorkItems,
  countItems,
  groupByOwner,
  totalsOf,
  weekRange,
  monthRange,
  periodTypeOf,
  previousWeekRange,
  previousMonthRange,
  formatRange,
} from "./misCalc";
import {
  fetchMisPeople,
  fetchMisSources,
  fetchLatestCommitments,
  submitCommitments,
  snapshotExists,
  captureSnapshot,
  autoSubmitCommitments,
  fetchMisSettings,
  saveMisSettings,
} from "./misApi";
import { downloadMisPdf } from "./misPdf";
import { Avatar, KpiCard, PctCell, SegToggle, pctText } from "./ui";
import Insights from "./Insights";
import PersonModal from "./PersonModal";
import HistoryModal from "./HistoryModal";
import SheetHistoryModal from "./SheetHistoryModal";
import CommitmentsView from "./CommitmentsView";

const FULL_ACCESS_ROLES = ["admin", "superadmin"];

/** Multi-select of people for the "All Users" filter. */
function PeoplePicker({ people, selected, onChange }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const ref = useRef(null);
  useEffect(() => {
    const close = (e) => ref.current && !ref.current.contains(e.target) && setOpen(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);
  const list = people.filter((p) => p.name.toLowerCase().includes(q.trim().toLowerCase()));
  const toggle = (id) => {
    const next = new Set(selected);
    next.has(id) ? next.delete(id) : next.add(id);
    onChange(next);
  };
  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="inline-flex items-center gap-2 px-3 py-2 text-xs font-medium border border-slate-200 rounded-lg bg-white hover:bg-slate-50"
      >
        <Users className="w-3.5 h-3.5 text-slate-500" />
        {selected.size ? `${selected.size} selected` : "All Users"}
        <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
      </button>
      {open && (
        <div data-kbd-menu className="absolute z-30 mt-1 w-64 bg-white border border-slate-200 rounded-xl shadow-xl p-2">
          <input
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search people…"
            className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg outline-none mb-1"
          />
          <div className="flex justify-between px-1 py-1 text-[11px]">
            <button type="button" className="text-blue-600 hover:underline" onClick={() => onChange(new Set(list.map((p) => p.id)))}>
              Select shown
            </button>
            <button type="button" className="text-slate-500 hover:underline" onClick={() => onChange(new Set())}>
              Clear
            </button>
          </div>
          <div className="max-h-64 overflow-y-auto">
            {list.map((p) => (
              <label key={p.id} data-kbd-option className="flex items-center gap-2 px-2 py-1.5 text-xs rounded-md hover:bg-slate-50 cursor-pointer">
                <input type="checkbox" checked={selected.has(p.id)} onChange={() => toggle(p.id)} className="rounded border-slate-300" />
                <span className="truncate">{p.name}</span>
                <span className="ml-auto text-[10px] text-slate-400 truncate">{p.department}</span>
              </label>
            ))}
            {!list.length && <p className="text-xs text-slate-400 text-center py-3">No match</p>}
          </div>
        </div>
      )}
    </div>
  );
}

/** Auto-submit on/off + period. */
function AutoSubmitControl({ settings, onSave }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    const close = (e) => ref.current && !ref.current.contains(e.target) && setOpen(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);
  if (!settings) return null;
  const label = settings.auto_submit_enabled ? `Auto-Submit: ${settings.auto_submit_period === "MONTHLY" ? "Monthly" : "Weekly"}` : "Auto-Submit: OFF";
  const choose = (enabled, period) => {
    setOpen(false);
    onSave({ auto_submit_enabled: enabled, auto_submit_period: period || settings.auto_submit_period });
  };
  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-slate-200 rounded-lg bg-white hover:bg-slate-50"
        title="Save each person's closed-period score as an AUTO commitment (manual always wins)"
      >
        <Bot className="w-3.5 h-3.5 text-slate-500" /> {label} <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
      </button>
      {open && (
        <div data-kbd-menu className="absolute right-0 z-30 mt-1 w-48 bg-white border border-slate-200 rounded-xl shadow-xl p-1 text-xs">
          {[
            ["Off", false, null],
            ["Weekly (Mon–Sat)", true, "WEEKLY"],
            ["Monthly", true, "MONTHLY"],
          ].map(([l, en, p]) => {
            const active = settings.auto_submit_enabled === en && (!en || settings.auto_submit_period === p);
            return (
              <button key={l} type="button" onClick={() => choose(en, p)} className="w-full flex items-center justify-between px-3 py-2 rounded-lg hover:bg-slate-50">
                {l} {active && <Check className="w-3.5 h-3.5 text-blue-600" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

const Th = ({ children, className = "", title }) => (
  <th title={title} className={`px-3 py-2.5 text-[10px] font-semibold uppercase tracking-wide text-slate-500 whitespace-nowrap ${className}`}>
    {children}
  </th>
);

export default function MISDashboard({ user, userRole, userFilterData }) {
  const role = String(userRole || user?.role || "").toLowerCase();
  const fullAccess = FULL_ACCESS_ROLES.includes(role);
  const myId = Number(userFilterData?.userId ?? user?.userId ?? user?.id) || null;

  const [view, setView] = useState("dashboard");
  const [preset, setPreset] = useState("weekly");
  const [range, setRange] = useState(() => weekRange());
  const [selectedUsers, setSelectedUsers] = useState(() => new Set());
  const [department, setDepartment] = useState("ALL");
  const [search, setSearch] = useState("");
  const [mode, setMode] = useState("positive");
  const [hideIdle, setHideIdle] = useState(false);

  const [people, setPeople] = useState([]);
  const [items, setItems] = useState([]);
  const [warnings, setWarnings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadedAt, setLoadedAt] = useState(null);

  const [lastCommitments, setLastCommitments] = useState(new Map());
  const [currentCommitments, setCurrentCommitments] = useState(new Map());
  const [historyMissing, setHistoryMissing] = useState(false);
  const [drafts, setDrafts] = useState({});
  const [checked, setChecked] = useState(() => new Set());
  const [submitting, setSubmitting] = useState(false);
  const [settings, setSettings] = useState(null);

  const [personId, setPersonId] = useState(null);
  const [showHistory, setShowHistory] = useState(false);
  const [showSheetHistory, setShowSheetHistory] = useState(false);

  const { from, to } = range;
  const periodType = periodTypeOf(from, to);

  // ── Load all work sources once (filters are applied in memory) ──
  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [ppl, src] = await Promise.all([fetchMisPeople(), fetchMisSources({ onlyUserId: fullAccess ? null : myId })]);
      const now = new Date();
      setPeople(fullAccess ? ppl : ppl.filter((p) => p.id === myId));
      setItems(buildWorkItems(src, now));
      setWarnings(src.warnings);
      setLoadedAt(now);
    } catch (e) {
      toast.error(e.message || "Could not load MIS data");
    } finally {
      setLoading(false);
    }
  }, [fullAccess, myId]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (fullAccess) fetchMisSettings().then(setSettings).catch(() => {});
  }, [fullAccess]);

  const itemsByOwner = useMemo(() => groupByOwner(items), [items]);

  /** Rows (one per person) for any window — used live, for snapshots and auto-submit. */
  const rowsFor = useCallback(
    (f, t) => {
      const now = loadedAt || new Date();
      return people.map((p) => ({ ...p, ...countItems(itemsByOwner.get(p.id) || [], f, t, now) }));
    },
    [people, itemsByOwner, loadedAt]
  );

  // ── Commitments for this period type ──
  const loadCommitments = useCallback(async () => {
    try {
      const [prev, cur] = await Promise.all([fetchLatestCommitments(periodType, from), fetchLatestCommitments(periodType, null)]);
      setHistoryMissing(prev.missing);
      setLastCommitments(prev.map);
      const curMap = new Map([...cur.map].filter(([, r]) => r.date_start === from));
      setCurrentCommitments(curMap);
      setDrafts(() => {
        const d = {};
        for (const [id, r] of curMap) d[id] = { plannedNotDone: r.planned_not_done, plannedLate: r.planned_late, commitment: r.commitment || "" };
        return d;
      });
      setChecked(new Set());
    } catch (e) {
      console.warn("MIS commitments", e);
    }
  }, [periodType, from]);

  useEffect(() => {
    loadCommitments();
  }, [loadCommitments]);

  // ── Closed-period automation (runs once per period per browser session, admins only) ──
  // There is no server cron here, so the first admin to open the dashboard after a week/month
  // closes saves its snapshot and, if switched on, the AUTO commitments.
  useEffect(() => {
    if (!fullAccess || loading || !people.length || historyMissing) return;
    const run = async () => {
      for (const [type, r] of [
        ["WEEKLY", previousWeekRange()],
        ["MONTHLY", previousMonthRange()],
      ]) {
        const key = `mis-auto-${type}-${r.from}`;
        if (sessionStorage.getItem(key)) continue;
        sessionStorage.setItem(key, "1");
        try {
          const period = { type, ...r };
          const rows = rowsFor(r.from, r.to);
          const exists = await snapshotExists(type, r.from);
          if (exists === false) await captureSnapshot(rows, period, myId);
          const s = settings || (await fetchMisSettings());
          if (s?.auto_submit_enabled && s.auto_submit_period === type) await autoSubmitCommitments(rows, period);
        } catch (e) {
          console.warn("MIS auto snapshot/submit skipped", e);
        }
      }
    };
    run();
  }, [fullAccess, loading, people.length, historyMissing, rowsFor, settings, myId]);

  // ── Rows on screen ──
  const allRows = useMemo(
    () => rowsFor(from, to).map((r) => ({ ...r, lastCommitment: lastCommitments.get(r.id) || null, currentCommitment: currentCommitments.get(r.id) || null })),
    [rowsFor, from, to, lastCommitments, currentCommitments]
  );
  const departments = useMemo(() => [...new Set(people.map((p) => p.department))].sort((a, b) => a.localeCompare(b)), [people]);

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allRows.filter(
      (r) =>
        (!selectedUsers.size || selectedUsers.has(r.id)) &&
        (department === "ALL" || r.department === department) &&
        (!q || r.name.toLowerCase().includes(q)) &&
        (!hideIdle || r.target > 0 || r.allPending > 0 || r.upcoming > 0)
    );
  }, [allRows, selectedUsers, department, search, hideIdle]);

  const totals = useMemo(() => totalsOf(rows), [rows]);
  const personRow = personId != null ? allRows.find((r) => r.id === personId) : null;

  const applyPreset = (p) => {
    setPreset(p);
    setRange(p === "weekly" ? weekRange() : monthRange());
  };

  const setDraft = (id, field, value) => {
    setDrafts((d) => ({ ...d, [id]: { plannedNotDone: "", plannedLate: "", commitment: "", ...d[id], [field]: value } }));
    setChecked((c) => new Set(c).add(id));
  };

  const submit = async () => {
    const entries = rows
      .filter((r) => checked.has(r.id))
      .map((r) => ({ row: r, ...(drafts[r.id] || {}) }));
    if (!entries.length) return toast.error("Tick at least one person");
    setSubmitting(true);
    try {
      await submitCommitments(entries, { type: periodType, from, to }, myId);
      toast.success(`Commitments saved for ${entries.length} ${entries.length > 1 ? "people" : "person"}`);
      await loadCommitments();
    } catch (e) {
      toast.error(e.message || "Could not save commitments");
    } finally {
      setSubmitting(false);
    }
  };

  const captureFromHistory = async (period) => {
    const list = rowsFor(period.from, period.to);
    await captureSnapshot(list, period, myId);
    return list.length;
  };

  const saveSettings = async (patch) => {
    try {
      await saveMisSettings(patch, myId);
      setSettings((s) => ({ ...s, ...patch }));
      toast.success(patch.auto_submit_enabled ? "Auto-submit switched on" : "Auto-submit switched off");
    } catch (e) {
      toast.error(e.message || "Could not save setting");
    }
  };

  if (view === "history") {
    return <CommitmentsView onBack={() => setView("dashboard")} canDelete={fullAccess} restrictToUserId={fullAccess ? null : myId} />;
  }

  const periodWord = periodType === "MONTHLY" ? "month" : "week";
  const allChecked = rows.length > 0 && rows.every((r) => checked.has(r.id));
  const inputCls = "w-16 px-2 py-1 text-xs text-center border border-slate-200 rounded-full outline-none focus:ring-2 focus:ring-blue-100";

  return (
    <div className="p-4 sm:p-6 space-y-5 bg-slate-50/50 min-h-full">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="text-[10px] font-semibold uppercase tracking-widest text-slate-400">MIS · {periodType === "MONTHLY" ? "Monthly" : "Weekly"} review</div>
          <h1 className="text-2xl font-semibold text-slate-900">{fullAccess ? "MIS Dashboard" : "My MIS Scorecard"}</h1>
          <p className="text-xs text-slate-500">
            {formatRange(from, to)} · {rows.length} {rows.length === 1 ? "person" : "people"} tracked
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {fullAccess && <AutoSubmitControl settings={settings} onSave={saveSettings} />}
          <button
            type="button"
            onClick={() => setShowHistory(true)}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-100"
          >
            <BarChart2 className="w-3.5 h-3.5" /> Performance history
          </button>
          <button
            type="button"
            onClick={() => setShowSheetHistory(true)}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 bg-white hover:bg-slate-50"
          >
            <History className="w-3.5 h-3.5" /> Score history
          </button>
          <button
            type="button"
            onClick={() => setView("history")}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 bg-white hover:bg-slate-50"
          >
            <History className="w-3.5 h-3.5" /> Commitments
          </button>
          <button
            type="button"
            onClick={() => downloadMisPdf({ rows, totals, from, to, mode })}
            disabled={!rows.length}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" /> Download PDF Report
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white border border-slate-200 rounded-2xl p-3 flex flex-wrap items-center gap-2 shadow-sm">
        <div className="inline-flex items-center gap-1.5 px-2.5 py-1.5 border border-slate-200 rounded-lg text-xs">
          <Calendar className="w-3.5 h-3.5 text-slate-400" />
          <input
            type="date"
            value={from}
            max={to}
            onChange={(e) => {
              if (!e.target.value) return;
              setPreset("custom");
              setRange((r) => ({ ...r, from: e.target.value }));
            }}
            className="outline-none bg-transparent"
          />
          <span className="text-slate-400">→</span>
          <input
            type="date"
            value={to}
            min={from}
            onChange={(e) => {
              if (!e.target.value) return;
              setPreset("custom");
              setRange((r) => ({ ...r, to: e.target.value }));
            }}
            className="outline-none bg-transparent"
          />
        </div>
        <SegToggle
          value={preset}
          onChange={applyPreset}
          options={[
            { value: "weekly", label: "Weekly" },
            { value: "monthly", label: "Monthly" },
          ]}
        />
        {fullAccess && <PeoplePicker people={people} selected={selectedUsers} onChange={setSelectedUsers} />}
        {fullAccess && (
          <select value={department} onChange={(e) => setDepartment(e.target.value)} className="text-xs border border-slate-200 rounded-lg px-2.5 py-2 bg-white outline-none">
            <option value="ALL">All Departments</option>
            {departments.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
        )}
        <SegToggle
          value={mode}
          onChange={setMode}
          options={[
            { value: "positive", label: "Score: Positive (+)", activeClass: "bg-emerald-600 text-white shadow-sm" },
            { value: "negative", label: "Negative (−)", activeClass: "bg-rose-600 text-white shadow-sm" },
          ]}
        />
        <div className="flex-1" />
        <button type="button" onClick={load} disabled={loading} className="p-2 rounded-lg border border-slate-200 text-slate-500 hover:text-slate-800" aria-label="Refresh" title="Reload data">
          <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
        </button>
      </div>

      {warnings.length > 0 && (
        <div className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-4 py-2.5">
          Some sources could not be loaded and are left out: {warnings.join(" · ")}
        </div>
      )}

      {/* KPI cards: sums over the rows on screen */}
      <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-9 gap-3">
        <KpiCard value={totals.employees} label="Total employees" icon={Users} tone="blue" />
        <KpiCard value={totals.target} label="Total target" icon={Target} tone="indigo" title="Work whose deadline (expected date) falls inside the period, up to today. Open work of later days is counted once its day arrives" />
        <KpiCard value={totals.done} label="Completed" icon={CheckCircle2} tone="green" />
        <KpiCard value={totals.pending} label="Pending (period)" icon={Clock} tone="orange" />
        <KpiCard value={totals.allPending} label="All pending (till date)" icon={AlertTriangle} tone="red" title="Every open item planned before now, range ignored" />
        <KpiCard value={totals.upcoming} label="Due today (upcoming)" icon={Calendar} tone="orange" title="Open items due today (not yet overdue). Future days of this week are not counted until they arrive" />
        <KpiCard value={totals.revised} label="Revised dates" icon={RotateCcw} tone="violet" title="Items of this period whose due date was moved later" />
        <KpiCard value={totals.issuesRaised} label="Issues raised" icon={Bug} tone="slate" title="Rework tasks raised after testing / approval / inform in this period" />
        <KpiCard
          value={mode === "negative" ? (totals.pctNotDone == null ? "—" : `-${totals.pctNotDone}%`) : pctText(totals.pctDone)}
          label={mode === "negative" ? "Not done rate" : "Completion rate"}
          icon={BarChart3}
          tone="amber"
          hint={`${totals.done} / ${totals.target}`}
        />
      </div>

      {/* List of People */}
      <div className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden">
        <div className="px-5 py-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">List of People</h2>
            <p className="text-xs text-slate-500">Click a name to see the breakdown by type of work and every task behind the numbers</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {fullAccess && (
              <div className="relative">
                <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search by name…"
                  className="pl-8 pr-3 py-2 text-xs border border-slate-200 rounded-lg outline-none focus:ring-2 focus:ring-blue-100"
                />
              </div>
            )}
            {fullAccess && (
              <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 cursor-pointer">
                <input type="checkbox" checked={hideIdle} onChange={(e) => setHideIdle(e.target.checked)} className="rounded border-slate-300" />
                Hide people with no work
              </label>
            )}
            {fullAccess && checked.size > 0 && (
              <button
                type="button"
                onClick={submit}
                disabled={submitting || historyMissing}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                {submitting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />} Submit commitments ({checked.size})
              </button>
            )}
          </div>
        </div>

        {historyMissing && (
          <div className="mx-5 mb-3 flex items-start gap-2 text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
            <Info className="w-4 h-4 shrink-0" />
            Commitments and history need <code className="font-mono">migration_mis_dashboard.sql</code> to be run in Supabase. Live numbers below work without it.
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-xs min-w-[1500px]">
            <thead>
              <tr className="bg-slate-50 border-y border-slate-100">
                <th colSpan={fullAccess ? 12 : 11} className="px-3 py-2 text-left text-[10px] font-semibold uppercase tracking-widest text-slate-500">
                  This period
                </th>
                <th colSpan={3} className="px-3 py-2 text-left text-[10px] font-semibold uppercase tracking-widest text-rose-600 bg-amber-50/60 border-l border-slate-100">
                  Last {periodWord} · Commitment
                </th>
                {fullAccess && (
                  <th colSpan={3} className="px-3 py-2 text-left text-[10px] font-semibold uppercase tracking-widest text-blue-700 bg-blue-50/50 border-l border-slate-100">
                    Next {periodWord} · Plan
                  </th>
                )}
              </tr>
              <tr className="bg-slate-50 border-b border-slate-100">
                {fullAccess && (
                  <th className="px-3 py-2.5 w-8">
                    <input
                      type="checkbox"
                      checked={allChecked}
                      onChange={() => setChecked(allChecked ? new Set() : new Set(rows.map((r) => r.id)))}
                      className="rounded border-slate-300"
                      aria-label="Select all"
                    />
                  </th>
                )}
                <Th className="text-left">Name</Th>
                <Th className="text-left">Department</Th>
                <Th className="text-right" title="Work planned inside the period">Target</Th>
                <Th className="text-right">Actual done</Th>
                <Th className="text-right">{mode === "negative" ? "% Not done" : "% Done"}</Th>
                <Th className="text-right" title="Of the FINISHED work, share finished by its deadline (expected date)">
                  {mode === "negative" ? "% Late" : "% Done on time"}
                </Th>
                <Th className="text-right">Pending</Th>
                <Th className="text-right" title="All open work planned before now">All pending</Th>
                <Th className="text-right" title="Open items due today (not yet overdue). Future days of this week are not counted until they arrive">Upcoming</Th>
                <Th className="text-right" title="Items of this period whose due date was moved later">Revised</Th>
                <Th className="text-right" title="Issue / rework tasks raised in this period">Issues</Th>
                <Th className="text-right bg-amber-50/60 border-l border-slate-100">Planned % not done</Th>
                <Th className="text-right bg-amber-50/60">Planned % late</Th>
                <Th className="text-left bg-amber-50/60">Commitment</Th>
                {fullAccess && (
                  <>
                    <Th className="text-center bg-blue-50/50 border-l border-slate-100">Plan % not done</Th>
                    <Th className="text-center bg-blue-50/50">Plan % late</Th>
                    <Th className="text-left bg-blue-50/50">Next commitment</Th>
                  </>
                )}
              </tr>
            </thead>
            <tbody>
              {loading && (
                <tr>
                  <td colSpan={18} className="py-16 text-center text-slate-400">
                    <Loader2 className="w-6 h-6 animate-spin inline-block" />
                  </td>
                </tr>
              )}
              {!loading && rows.length === 0 && (
                <tr>
                  <td colSpan={18} className="py-12 text-center text-slate-400">
                    Nobody matches these filters.
                  </td>
                </tr>
              )}
              {!loading &&
                rows.map((r) => {
                  const d = drafts[r.id] || {};
                  const lc = r.lastCommitment;
                  return (
                    <tr key={r.id} className={`border-b border-slate-100 hover:bg-slate-50/60 ${checked.has(r.id) ? "bg-blue-50/30" : ""}`}>
                      {fullAccess && (
                        <td className="px-3 py-2.5">
                          <input
                            type="checkbox"
                            checked={checked.has(r.id)}
                            onChange={() =>
                              setChecked((c) => {
                                const n = new Set(c);
                                n.has(r.id) ? n.delete(r.id) : n.add(r.id);
                                return n;
                              })
                            }
                            className="rounded border-slate-300"
                            aria-label={`Select ${r.name}`}
                          />
                        </td>
                      )}
                      <td className="px-3 py-2.5">
                        <button type="button" onClick={() => setPersonId(r.id)} className="flex items-center gap-2.5 text-left group">
                          <Avatar name={r.name} />
                          <div>
                            <div className="font-semibold text-slate-800 group-hover:text-blue-700 group-hover:underline">{r.name}</div>
                            <div className="text-[10px] text-slate-400 capitalize">{r.role}</div>
                          </div>
                        </button>
                      </td>
                      <td className="px-3 py-2.5 text-slate-600">{r.department}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums font-medium">{r.target}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{r.done}</td>
                      <td className="px-3 py-2.5 text-right">
                        <PctCell good={r.pctDone} bad={r.pctNotDone} mode={mode} />
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        <PctCell good={r.pctOnTime} bad={r.pctLate} mode={mode} />
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        <span className={`inline-flex min-w-[22px] justify-center px-1.5 py-0.5 rounded-full text-[11px] font-semibold ${r.pending ? "bg-orange-50 text-orange-600" : "bg-emerald-50 text-emerald-600"}`}>
                          {r.pending}
                        </span>
                      </td>
                      <td className={`px-3 py-2.5 text-right tabular-nums ${r.allPending ? "text-rose-600 font-semibold" : "text-slate-500"}`}>{r.allPending}</td>
                      <td className={`px-3 py-2.5 text-right tabular-nums ${r.upcoming ? "text-orange-600 font-semibold" : "text-slate-400"}`}>{r.upcoming}</td>
                      <td className={`px-3 py-2.5 text-right tabular-nums ${r.revised ? "text-violet-700 font-semibold" : "text-slate-400"}`}>{r.revised}</td>
                      <td className={`px-3 py-2.5 text-right tabular-nums ${r.issuesRaised ? "text-rose-600 font-semibold" : "text-slate-400"}`}>{r.issuesRaised}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums bg-amber-50/30 border-l border-slate-100">{lc ? `${lc.planned_not_done}%` : "—"}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums bg-amber-50/30">{lc ? `${lc.planned_late}%` : "—"}</td>
                      <td className="px-3 py-2.5 bg-amber-50/30 max-w-[220px]">
                        {lc?.commitment ? (
                          <span className="flex items-center gap-1.5">
                            <span className="truncate" title={lc.commitment}>
                              {lc.commitment}
                            </span>
                            {lc.source === "AUTO" && <span className="shrink-0 px-1.5 py-0.5 rounded bg-blue-50 text-blue-600 text-[9px] font-bold">AUTO</span>}
                          </span>
                        ) : (
                          <span className="text-slate-300">—</span>
                        )}
                      </td>
                      {fullAccess && (
                        <>
                          <td className="px-3 py-2.5 text-center bg-blue-50/20 border-l border-slate-100">
                            <input type="number" min={0} max={100} value={d.plannedNotDone ?? ""} placeholder="0" onChange={(e) => setDraft(r.id, "plannedNotDone", e.target.value)} className={inputCls} />
                          </td>
                          <td className="px-3 py-2.5 text-center bg-blue-50/20">
                            <input type="number" min={0} max={100} value={d.plannedLate ?? ""} placeholder="0" onChange={(e) => setDraft(r.id, "plannedLate", e.target.value)} className={inputCls} />
                          </td>
                          <td className="px-3 py-2.5 bg-blue-50/20">
                            <div className="flex items-center gap-1.5">
                              <input
                                value={d.commitment ?? ""}
                                placeholder="Enter next commitment…"
                                onChange={(e) => setDraft(r.id, "commitment", e.target.value)}
                                className="w-56 px-3 py-1 text-xs border border-slate-200 rounded-full outline-none focus:ring-2 focus:ring-blue-100"
                              />
                              {r.currentCommitment && (
                                <span title={`Saved for ${formatRange(from, to)}`} className="text-emerald-600">
                                  <CheckCircle2 className="w-4 h-4" />
                                </span>
                              )}
                            </div>
                          </td>
                        </>
                      )}
                    </tr>
                  );
                })}
            </tbody>
          </table>
        </div>
      </div>

      {fullAccess && !loading && <Insights rows={rows} onOpenPerson={(r) => setPersonId(r.id)} periodLabel={formatRange(from, to)} />}

      <details className="bg-white border border-slate-200 rounded-2xl px-5 py-3 text-xs text-slate-600">
        <summary className="cursor-pointer font-semibold text-slate-700">How these numbers are calculated</summary>
        <ul className="list-disc pl-5 mt-2 space-y-1">
          <li>
            <b>Deadline</b>: read exactly as stored on the task — the Expected date (else Time Required), same as the Task Table. The MIS never changes it.
            Late = finished after that deadline's date <b>and time</b> (an Expected date saved by the task form falls at 5:30 PM IST). Delay is shown as days, hours and minutes,
            like the Task List. Each person's countdown (days taken / days running) is shown from the day the task was assigned to them.
          </li>
          <li>
            <b>Target</b>: work whose deadline falls inside the period.
          </li>
          <li>
            <b>Done</b>: New System / System Actual / System Dummy count as done when the developer hands them to testing (In Testing). Other types count when Completed.
            Testers are credited when they save a test result; delegation, checklist, weekly calls and MIS tasks when marked complete.
          </li>
          <li>
            <b>% Done on time</b>: of the finished work, the share finished by its deadline. <b>Pending</b>: still open. <b>All pending</b>: every open item planned
            before now, whatever the period.
          </li>
          <li>
            <b>Revised</b>: items of the period whose expected date was moved later (planned-date improvisation). <b>Issues</b>: rework tasks raised in the period after a failed test,
            approval or inform; each issue is also counted as its own work item with its own planned date.
          </li>
          <li>Weekly = Monday to Saturday. Work belongs to Assigned Member 1 (tasks / issues), the tester (testing) or the assignee (delegation / checklist / MIS task) or the calling person (weekly call).</li>
        </ul>
      </details>

      {personRow && <PersonModal row={personRow} items={itemsByOwner.get(personRow.id) || []} from={from} to={to} onClose={() => setPersonId(null)} />}
      {showSheetHistory && <SheetHistoryModal onClose={() => setShowSheetHistory(false)} onlyEmployeeId={fullAccess ? null : myId} />}
      {showHistory && <HistoryModal onClose={() => setShowHistory(false)} canCapture={fullAccess} onCapture={captureFromHistory} />}
    </div>
  );
}
