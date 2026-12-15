"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import supabase from "../../supabaseClient";
import {
  fetchSystems,
  fetchEmplTasks,
  WORK_TYPE_OPTIONS,
} from "../../services/schemaApi";

/* ------------------------------------------------------------------ *
 * CompanyDashboardPage — the "Client Profile" landing for company
 * logins. A faithful React port of the Botivate client-profile mock:
 * a profile sidebar plus a full work dashboard (filters, KPIs,
 * per-work-type cards, trend / status / priority charts and a task
 * table with CSV export) wired to the company's real tasks & systems.
 *
 * Every selector is namespaced under .cd-* so none of the mock's
 * styling leaks into the surrounding dashboard shell.
 * ------------------------------------------------------------------ */

/* ---------------- small helpers ---------------- */
const pad = (n) => String(n).padStart(2, "0");
const TODAY = (() => {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
})();
const dayOf = (v) => (v ? String(v).slice(0, 10) : "");
const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);
const esc = (s) => String(s ?? "");
const isDone = (t) => String(t.status || "").toLowerCase() === "completed";
const isOver = (t) => !isDone(t) && t.due && t.due < TODAY;
const fmt = (d) => (d ? d.split("-").reverse().join("/") : "—");
const monthKey = (d) => (d ? d.slice(0, 7) : "");
const monthName = (key, style = "long") =>
  new Date(+key.slice(0, 4), +key.slice(5) - 1, 1).toLocaleString("en-US", {
    month: style,
    year: "numeric",
  });

/* per-work-type card accent colours (mirrors the mock) */
const COLORS = [
  ["#b8342b", "#ffeeec"],
  ["#8a5a00", "#fff6e0"],
  ["#6a3fc4", "#f3eefe"],
  ["#47607a", "#eef3f8"],
  ["#16754a", "#eaf8f1"],
  ["#2563a8", "#eaf3fd"],
];

const SIZE = 10; // table page size

/* ---------------- presentational bits ---------------- */

function Kpi({ label, value, color, note }) {
  return (
    <div className="cd-kpi" style={{ "--c": color }}>
      <span>{label}</span>
      <b>{value}</b>
      <small>{note}</small>
    </div>
  );
}

function TrendChart({ data }) {
  // data: [{ label, full, total, done }]  (fixed length)
  const W = 720;
  const H = 260;
  const L = 34;
  const R = 24;
  const T = 20;
  const B = H - 28;
  const n = data.length;
  const peak = Math.max(1, ...data.flatMap((d) => [d.total, d.done]));
  const step = Math.max(1, Math.ceil((peak * 1.15) / 4));
  const max = step * 4;
  const gap = (W - L - R) / Math.max(1, n - 1);
  const X = (i) => L + i * gap;
  const Y = (v) => B - ((B - T) * v) / max;
  const line = (key) =>
    data.map((d, i) => `${X(i)},${Y(d[key])}`).join(" ");
  const area = (key) =>
    `${X(0)},${B} ` + line(key) + ` ${X(n - 1)},${B}`;

  return (
    <div className="cd-trend">
      <div className="cd-legend" style={{ margin: "0 0 10px" }}>
        <span>
          <i style={{ background: "#3d5bd9" }} />
          Total System
        </span>
        <span>
          <i style={{ background: "#0f9d6e" }} />
          Completed System
        </span>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Month wise systems">
        <defs>
          <linearGradient id="cdNew" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#3d5bd9" stopOpacity=".18" />
            <stop offset="1" stopColor="#3d5bd9" stopOpacity="0" />
          </linearGradient>
          <linearGradient id="cdDone" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#0f9d6e" stopOpacity=".18" />
            <stop offset="1" stopColor="#0f9d6e" stopOpacity="0" />
          </linearGradient>
        </defs>
        {[0, 1, 2, 3, 4].map((i) => (
          <g key={i}>
            <line
              x1={L}
              x2={W - R}
              y1={Y(step * i)}
              y2={Y(step * i)}
              stroke="#e6ecfd"
              strokeDasharray={i ? "3 4" : ""}
            />
            <text x={L - 12} y={Y(step * i) + 4} textAnchor="end">
              {step * i}
            </text>
          </g>
        ))}
        <polygon points={area("total")} fill="url(#cdNew)" />
        <polygon points={area("done")} fill="url(#cdDone)" />
        <polyline
          points={line("total")}
          fill="none"
          stroke="#3d5bd9"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <polyline
          points={line("done")}
          fill="none"
          stroke="#0f9d6e"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {data.map((d, i) => (
          <g key={`p${i}`}>
            <circle cx={X(i)} cy={Y(d.total)} r="4" fill="#fff" stroke="#3d5bd9" strokeWidth="2">
              <title>{`${d.full}: ${d.total} total`}</title>
            </circle>
            <circle cx={X(i)} cy={Y(d.done)} r="4" fill="#fff" stroke="#0f9d6e" strokeWidth="2">
              <title>{`${d.full}: ${d.done} completed`}</title>
            </circle>
            <text x={X(i)} y={H - 8} textAnchor="middle">
              {d.label}
            </text>
          </g>
        ))}
      </svg>
    </div>
  );
}

function Donut({ list }) {
  const parts = [
    ["Completed", list.filter(isDone).length, "#0f9d6e"],
    ["Pending (time left)", list.filter((x) => !isDone(x) && !isOver(x)).length, "#d98a00"],
    ["Overdue", list.filter(isOver).length, "#c93b32"],
  ];
  const total = list.length;
  let used = 0;
  const arcs = parts
    .filter((p) => p[1])
    .map(([l, v, c]) => {
      const len = (v / total) * 100;
      const g = len < 100 ? 0.8 : 0;
      const el = (
        <circle
          key={l}
          cx="60"
          cy="60"
          r="46"
          fill="none"
          stroke={c}
          strokeWidth="18"
          pathLength="100"
          strokeDasharray={`${Math.max(len - g, 0.5)} 100`}
          strokeDashoffset={-used}
          transform="rotate(-90 60 60)"
        >
          <title>{`${l}: ${v}`}</title>
        </circle>
      );
      used += len;
      return el;
    });
  return (
    <>
      <svg className="cd-donut" viewBox="0 0 120 120" role="img" aria-label="Project status">
        <circle cx="60" cy="60" r="46" fill="none" stroke="#e6ecfd" strokeWidth="18" />
        {total > 0 && arcs}
        <text className="big" x="60" y="65" textAnchor="middle">
          {pct(parts[0][1], total)}%
        </text>
        <text x="60" y="80" textAnchor="middle" style={{ fontSize: 8 }}>
          Done
        </text>
      </svg>
      <div className="cd-legend">
        {parts.map(([l, v, c]) => (
          <span key={l}>
            <i style={{ background: c }} />
            {l}: <b>{v}</b> ({pct(v, total)}%)
          </span>
        ))}
      </div>
    </>
  );
}

function PriorityBars({ list }) {
  const open = list.filter((x) => !isDone(x));
  return (
    <>
      {["High", "Medium", "Low"].map((p) => {
        const n = open.filter((x) => x.priority === p).length;
        return (
          <div className="cd-hbar" key={p}>
            <p>
              <span>{p}</span>
              <b>{n}</b>
            </p>
            <div className="cd-tr">
              <i style={{ width: `${pct(n, open.length)}%` }} />
            </div>
          </div>
        );
      })}
      <small>Total pending: {open.length}</small>
    </>
  );
}

function StatusPill({ t }) {
  const label = isDone(t) ? "Completed" : isOver(t) ? "Overdue" : "Pending";
  const cls = isDone(t) ? "g" : isOver(t) ? "r" : "a";
  return <span className={`cd-pill ${cls}`}>{label}</span>;
}

/* --------------------------- main --------------------------- */

export default function CompanyDashboardPage({ companyData }) {
  const companyId = companyData?.companyId || null;

  const [profile, setProfile] = useState(null);
  const [systems, setSystems] = useState([]);
  const [tasks, setTasks] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showPass, setShowPass] = useState(false);
  const [photo, setPhoto] = useState("");
  const [photoMsg, setPhotoMsg] = useState("");
  const fileRef = useRef(null);

  /* filters + paging */
  const [fMonth, setFMonth] = useState("");
  const [fType, setFType] = useState("");
  const [fStatus, setFStatus] = useState("");
  const [fPriority, setFPriority] = useState("");
  const [page, setPage] = useState(0);

  const companyName =
    profile?.company_name ||
    profile?.name ||
    companyData?.companyName ||
    companyData?.name ||
    "Company";

  const initials = companyName
    .split(" ")
    .map((w) => w[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();

  const samplePhoto = useMemo(
    () =>
      "data:image/svg+xml;utf8," +
      encodeURIComponent(
        `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200"><rect width="200" height="200" fill="#e3ecff"/><text x="100" y="124" font-family="Arial,sans-serif" font-weight="700" font-size="68" fill="#3552d6" text-anchor="middle">${initials}</text></svg>`
      ),
    [initials]
  );

  const photoKey = `companyPhoto:${companyId || companyName}`;

  /* restore saved logo */
  useEffect(() => {
    try {
      const saved = localStorage.getItem(photoKey);
      setPhoto(saved || "");
    } catch {
      setPhoto("");
    }
  }, [photoKey]);

  /* load profile + systems + tasks */
  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      setLoading(true);
      try {
        let prof = null;
        if (companyId) {
          try {
            const { data } = await supabase
              .from("users")
              .select(
                "id, username, password, name, company_name, is_active, created_at"
              )
              .eq("id", companyId)
              .maybeSingle();
            prof = data || null;
          } catch {
            /* ignore */
          }
        }
        if (!cancelled) setProfile(prof);

        let sys = [];
        let tk = [];
        try {
          sys = companyId ? await fetchSystems(companyId) : [];
        } catch {
          /* ignore */
        }
        try {
          tk = companyId ? await fetchEmplTasks({ companyId, limit: 1000 }) : [];
        } catch {
          /* ignore */
        }
        if (!cancelled) {
          setSystems(sys);
          /* map to the mock's task shape, drop cancelled */
          const mapped = tk
            .filter((t) => String(t.status || "").toLowerCase() !== "cancelled")
            .map((t) => ({
              type: t.type_of_work || "Other",
              system: t.systems?.name || "—",
              desc: t.description_of_work || "—",
              created: dayOf(t.given_date || t.created_at),
              due: dayOf(t.expected_date_to_close),
              closed: isDone(t) ? dayOf(t.completed_at) : "",
              priority: t.priority || "Low",
              person:
                t.assigned_member_1_user?.name ||
                t.assigned_member_2_user?.name ||
                "Unassigned",
              status: t.status || "Pending",
            }));
          setTasks(mapped);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    load();
    return () => {
      cancelled = true;
    };
  }, [companyId]);

  /* logo upload → square crop → localStorage */
  const onPhoto = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const side = Math.min(img.width, img.height);
      const c = document.createElement("canvas");
      c.width = c.height = 480;
      c.getContext("2d").drawImage(
        img,
        (img.width - side) / 2,
        (img.height - side) * 0.25,
        side,
        side,
        0,
        0,
        480,
        480
      );
      const data = c.toDataURL("image/jpeg", 0.9);
      setPhoto(data);
      setPhotoMsg("");
      try {
        localStorage.setItem(photoKey, data);
      } catch {
        setPhotoMsg("Logo saved only for this view; it may not persist.");
      }
      URL.revokeObjectURL(url);
    };
    img.onerror = () => {
      setPhotoMsg("Could not open this image. Try a JPG or PNG.");
      URL.revokeObjectURL(url);
    };
    img.src = url;
  };

  /* work-type list — standard options plus any extras present in tasks */
  const workTypes = useMemo(() => {
    const extra = tasks
      .map((t) => t.type)
      .filter((t) => t && !WORK_TYPE_OPTIONS.includes(t));
    return [...WORK_TYPE_OPTIONS, ...Array.from(new Set(extra))];
  }, [tasks]);

  const months = useMemo(
    () =>
      Array.from(new Set(tasks.map((t) => monthKey(t.created)).filter(Boolean)))
        .sort()
        .reverse(),
    [tasks]
  );

  /* filtered list (optionally ignoring the month filter — for the trend) */
  const filtered = (allMonths = false) => {
    const m = allMonths ? "" : fMonth;
    return tasks.filter(
      (x) =>
        (!m || x.created.startsWith(m)) &&
        (!fType || x.type === fType) &&
        (!fPriority || x.priority === fPriority) &&
        (!fStatus ||
          (fStatus === "Completed"
            ? isDone(x)
            : fStatus === "Pending"
            ? !isDone(x)
            : isOver(x)))
    );
  };

  const list = useMemo(
    () => filtered(false),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [tasks, fMonth, fType, fStatus, fPriority]
  );

  const sorted = (rows) =>
    [...rows].sort(
      (a, b) => isDone(a) - isDone(b) || String(a.due).localeCompare(String(b.due))
    );

  /* month-wise trend: last 8 months (or up to the selected one) */
  const trendData = useMemo(() => {
    const src = filtered(true);
    const now = new Date();
    let end = new Date(now.getFullYear(), now.getMonth(), 1);
    if (fMonth) {
      const sel = new Date(+fMonth.slice(0, 4), +fMonth.slice(5) - 1, 1);
      const sevenAgo = new Date(end.getFullYear(), end.getMonth() - 7, 1);
      if (sel < sevenAgo) end = sel;
    }
    return Array.from({ length: 8 }, (_, i) => {
      const m = new Date(end.getFullYear(), end.getMonth() - 7 + i, 1);
      const key = `${m.getFullYear()}-${pad(m.getMonth() + 1)}`;
      return {
        label: m.toLocaleString("en-US", { month: "short" }),
        full: m.toLocaleString("en-US", { month: "long", year: "numeric" }),
        total: src.filter((x) => x.created.startsWith(key)).length,
        done: src.filter((x) => x.created.startsWith(key) && isDone(x)).length,
      };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tasks, fMonth, fType, fStatus, fPriority]);

  /* KPIs */
  const done = list.filter(isDone).length;
  const over = list.filter(isOver).length;

  /* table paging */
  const rows = sorted(list);
  const pages = Math.max(1, Math.ceil(rows.length / SIZE));
  const curPage = Math.min(page, pages - 1);
  const pageRows = rows.slice(curPage * SIZE, (curPage + 1) * SIZE);

  const resetFilters = () => {
    setFMonth("");
    setFType("");
    setFStatus("");
    setFPriority("");
    setPage(0);
  };
  const onFilter = (setter) => (e) => {
    setter(e.target.value);
    setPage(0);
  };

  const exportCsv = () => {
    const q = (v) => {
      v = String(v ?? "");
      if (/^[=+\-@\t\r]/.test(v)) v = "'" + v;
      return '"' + v.replace(/"/g, '""') + '"';
    };
    const lines = [
      ["Status", "Type of work", "System name", "Description", "Expected date", "Closed date", "Priority", "Assigned to"],
    ].concat(
      sorted(list).map((x) => [
        isDone(x) ? "Completed" : isOver(x) ? "Overdue" : "Pending",
        x.type,
        x.system,
        x.desc,
        fmt(x.due),
        fmt(x.closed),
        x.priority,
        x.person,
      ])
    );
    const blob = new Blob(["﻿" + lines.map((r) => r.map(q).join(",")).join("\r\n")], {
      type: "text/csv",
    });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "company-tasks.csv";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };

  const active = profile?.is_active !== false;
  const joined = profile?.created_at
    ? new Date(profile.created_at).toLocaleDateString("en-IN", {
        day: "2-digit",
        month: "short",
        year: "numeric",
      })
    : "—";

  const details = [
    ["Account", "Company login"],
    ["Login ID", profile?.username || companyData?.username || "—"],
    ["Total systems", String(systems.length)],
    ["Customer since", joined],
  ];

  return (
    <div className="cd-root">
      <style>{CD_CSS}</style>

      <div className="cd-wrap">
        {/* ------- sidebar: company profile ------- */}
        <aside className="cd-aside">
          <div className="cd-cover" />
          <div className="cd-ring">
            <img
              src={photo || samplePhoto}
              alt="Company logo"
              onError={(e) => {
                e.currentTarget.onerror = null;
                e.currentTarget.src = samplePhoto;
              }}
            />
          </div>
          <label className="cd-upload">
            Upload logo
            <input ref={fileRef} type="file" accept="image/*" onChange={onPhoto} />
          </label>
          {photoMsg && <p className="cd-photomsg">{photoMsg}</p>}

          <h1>{companyName}</h1>
          <p className="cd-role">Company account</p>
          <span className={`cd-badge ${active ? "" : "off"}`}>
            {active ? "Active" : "Inactive"}
          </span>

          <div className="cd-login">
            <h4>Login details</h4>
            <div className="cd-lrow">
              <span>Login ID</span>
              <b>{profile?.username || companyData?.username || "—"}</b>
            </div>
            <div className="cd-lrow">
              <span>Password</span>
              <b>{showPass ? profile?.password || "—" : "••••••••"}</b>
              <button type="button" aria-pressed={showPass} onClick={() => setShowPass((v) => !v)}>
                {showPass ? "Hide" : "Show"}
              </button>
            </div>
          </div>

          <dl className="cd-dl">
            {details.map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
        </aside>

        {/* ------- main: dashboard ------- */}
        <main className="cd-main">
          <h2>System</h2>
          <p className="cd-sub">
            {loading
              ? "Loading your work…"
              : "Summary of all the work done for your company"}
          </p>

          {/* filters */}
          <div className="cd-filters">
            <select value={fMonth} onChange={onFilter(setFMonth)} aria-label="Month">
              <option value="">All Months</option>
              {months.map((m) => (
                <option key={m} value={m}>
                  {monthName(m)}
                </option>
              ))}
            </select>
            <select value={fType} onChange={onFilter(setFType)} aria-label="Type of work">
              <option value="">All Type of Work</option>
              {workTypes.map((w) => (
                <option key={w} value={w}>
                  {w}
                </option>
              ))}
            </select>
            <select value={fStatus} onChange={onFilter(setFStatus)} aria-label="Status">
              <option value="">All Status</option>
              <option>Completed</option>
              <option>Pending</option>
              <option>Overdue</option>
            </select>
            <select value={fPriority} onChange={onFilter(setFPriority)} aria-label="Priority">
              <option value="">All Priority</option>
              <option>High</option>
              <option>Medium</option>
              <option>Low</option>
            </select>
            <button type="button" className="cd-btn" onClick={resetFilters}>
              Reset
            </button>
          </div>

          {/* KPIs */}
          <section className="cd-kpis">
            <Kpi label="Total Tasks" value={list.length} color="#3552d6" note="" />
            <Kpi label="Completed" value={done} color="#16754a" note="" />
            <Kpi label="Pending" value={list.length - done} color="#8a5a00" note="overdue included" />
            <Kpi
              label="Overdue"
              value={over}
              color={over ? "#b8342b" : "#16754a"}
              note="past due date"
            />
            <Kpi
              label="Completion %"
              value={list.length ? pct(done, list.length) + "%" : "—"}
              color="#0b6f8a"
              note={`${done} of ${list.length} tasks`}
            />
          </section>

          {/* per-work-type cards */}
          <section className="cd-kgrid">
            {workTypes.map((name, i) => {
              if (fType && fType !== name) return null;
              const mine = list.filter((x) => x.type === name);
              const d = mine.filter(isDone).length;
              const p = pct(d, mine.length);
              const [c, tint] = COLORS[i % COLORS.length];
              return (
                <article className="cd-k" key={name} style={{ "--c": c, "--tint": tint }}>
                  <h3>{esc(name)}</h3>
                  <div className="cd-knum">
                    <span>Total</span>
                    <b>{mine.length}</b>
                  </div>
                  <div className="cd-ksplit">
                    <div>
                      <span>Pending</span>
                      <b>{mine.length - d}</b>
                    </div>
                    <div>
                      <span>Done</span>
                      <b>{d}</b>
                    </div>
                  </div>
                  <div className="cd-sb">
                    <p>
                      <span>Done %</span>
                      <b>{p}%</b>
                    </p>
                    <div className="cd-tr">
                      <i style={{ width: `${p}%` }} />
                    </div>
                  </div>
                  <button
                    type="button"
                    className="cd-open"
                    onClick={() => {
                      setFType(name);
                      setPage(0);
                    }}
                  >
                    View tasks
                  </button>
                </article>
              );
            })}
          </section>

          {/* charts */}
          <section className="cd-charts">
            <div className="cd-panel full">
              <h3>Task Completion (month wise)</h3>
              <TrendChart data={trendData} />
            </div>
            <div className="cd-panel">
              <h3>Project Status</h3>
              <Donut list={list} />
            </div>
            <div className="cd-panel">
              <h3>Pending by Priority</h3>
              <PriorityBars list={list} />
            </div>
          </section>

          {/* tasks table */}
          <section className="cd-panel" id="cd-tasks">
            <div className="cd-thead">
              <div>
                <h3>Tasks Overview</h3>
                <small>{rows.length} tasks found</small>
              </div>
              <button type="button" className="cd-btn" onClick={exportCsv}>
                Download CSV
              </button>
            </div>
            <div className="cd-tscroll">
              <table>
                <thead>
                  <tr>
                    <th>Status</th>
                    <th>Type of work</th>
                    <th>System name</th>
                    <th>Description of work</th>
                    <th>Expected date</th>
                    <th>Closed date</th>
                    <th>Priority</th>
                    <th>Assigned to</th>
                  </tr>
                </thead>
                <tbody>
                  {pageRows.length === 0 ? (
                    <tr>
                      <td colSpan={8}>No task found for this filter.</td>
                    </tr>
                  ) : (
                    pageRows.map((x, i) => (
                      <tr key={i}>
                        <td>
                          <StatusPill t={x} />
                        </td>
                        <td>{esc(x.type)}</td>
                        <td>{esc(x.system)}</td>
                        <td>{esc(x.desc)}</td>
                        <td>{fmt(x.due)}</td>
                        <td>{fmt(x.closed)}</td>
                        <td>
                          <span
                            className={`cd-pill ${
                              x.priority === "High" ? "r" : x.priority === "Medium" ? "a" : "n"
                            }`}
                          >
                            {esc(x.priority)}
                          </span>
                        </td>
                        <td>{esc(x.person)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
            <div className="cd-pager">
              <button
                type="button"
                className="cd-btn"
                data-kbd-prev-page onClick={() => setPage((p) => Math.max(0, p - 1))}
                disabled={curPage === 0}
              >
                Previous
              </button>
              <span>
                Page {curPage + 1} of {pages}
              </span>
              <button
                type="button"
                className="cd-btn"
                data-kbd-next-page onClick={() => setPage((p) => Math.min(pages - 1, p + 1))}
                disabled={curPage === pages - 1}
              >
                Next
              </button>
            </div>
          </section>
        </main>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ *
 * Scoped stylesheet — faithful to the client-profile mock, namespaced
 * under .cd-* so nothing leaks into the dashboard shell.
 * ------------------------------------------------------------------ */
const CD_CSS = `
.cd-root{
  --panel:#fff;--soft:#f7f9ff;--line:#e1e8fb;--ink:#17203a;--mute:#5d6783;--bar:#e6ecfd;
  --blue:#4f6df5;--sky:#389cfb;--deep:#3552d6;--warn:#c93b32;
  --grad:linear-gradient(135deg,#4f6df5,#389cfb 55%,#4fd0ee);
  font-family:Montserrat,system-ui,sans-serif;color:var(--ink);line-height:1.5;
}
.cd-root *{box-sizing:border-box}
.cd-wrap{display:grid;grid-template-columns:320px minmax(0,1fr);gap:clamp(18px,2.5vw,36px);align-items:start}

/* aside */
.cd-aside{position:sticky;top:8px;border:1px solid var(--line);background:var(--panel);
  border-radius:28px;padding:0 24px 28px;text-align:center;overflow:hidden;
  box-shadow:0 8px 28px rgba(55,90,200,.09)}
.cd-cover{height:96px;margin:0 -24px;background:var(--grad)}
.cd-ring{width:128px;height:128px;margin:-62px auto 12px;border-radius:50%;padding:5px;
  background:var(--grad);box-shadow:0 8px 22px rgba(55,90,200,.25)}
.cd-ring img{width:100%;height:100%;border-radius:50%;object-fit:cover;display:block;
  border:4px solid #fff;background:#eaf0ff}
.cd-upload{display:inline-block;font-size:.78rem;font-weight:600;color:var(--deep);
  border:1px solid var(--blue);border-radius:99px;padding:5px 14px;cursor:pointer;margin-bottom:14px;position:relative}
.cd-upload:hover{background:var(--bar)}
.cd-upload input{position:absolute;opacity:0;width:1px;height:1px}
.cd-photomsg{font-size:.75rem;color:var(--warn);margin:-6px 0 12px}
.cd-aside h1{font-weight:700;font-size:1.4rem;line-height:1.1;margin:0 0 4px;word-break:break-word}
.cd-role{color:var(--mute);margin:0 0 14px}
.cd-badge{display:inline-block;background:#e5f8ee;border:1px solid #bfead2;color:#16754a;
  font-weight:600;border-radius:99px;padding:3px 14px;font-size:.82rem;margin-bottom:18px}
.cd-badge.off{background:#eef1f8;border-color:#d7ddea;color:#47516e}
.cd-login{text-align:left;background:var(--soft);border:1px solid var(--line);border-radius:14px;
  padding:12px 14px;margin-bottom:18px}
.cd-login h4{margin:0 0 6px;font-size:.85rem;color:var(--deep)}
.cd-lrow{display:flex;align-items:center;gap:8px;font-size:.85rem;min-height:32px}
.cd-lrow span{color:var(--mute);width:72px;flex:none}
.cd-lrow b{font-weight:600;flex:1;min-width:0;word-break:break-all}
.cd-lrow button{font:600 .74rem Montserrat,system-ui,sans-serif;color:var(--deep);background:#fff;
  border:1px solid var(--blue);border-radius:99px;padding:2px 10px;cursor:pointer}
.cd-dl{margin:0;text-align:left;border-top:1px solid var(--line)}
.cd-dl div{display:flex;justify-content:space-between;gap:12px;padding:11px 0;
  border-bottom:1px solid var(--line);font-size:.92rem}
.cd-dl dt{color:var(--mute)}
.cd-dl dd{margin:0;text-align:right;font-weight:500;word-break:break-word}

/* main */
.cd-main{min-width:0}
.cd-main h2{font-weight:700;font-size:1.5rem;color:var(--deep);margin:0 0 4px}
.cd-sub{margin:0 0 18px;color:var(--mute)}

.cd-filters{display:flex;flex-wrap:wrap;gap:10px;margin-bottom:16px}
.cd-filters select{flex:1 1 150px;min-width:0;font:500 .82rem Montserrat,system-ui,sans-serif;
  color:var(--ink);background:#fff;border:1px solid var(--line);border-radius:12px;padding:10px 12px}
.cd-btn{font:600 .8rem Montserrat,system-ui,sans-serif;color:var(--deep);background:#fff;
  border:1px solid var(--blue);border-radius:99px;padding:8px 16px;cursor:pointer}
.cd-btn:disabled{opacity:.4;cursor:default}

.cd-kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(135px,1fr));gap:12px;margin-bottom:24px}
.cd-kpi{background:#fff;border:1px solid var(--line);border-radius:18px;padding:14px 16px;
  box-shadow:0 8px 28px rgba(55,90,200,.09)}
.cd-kpi span{display:block;font-size:.76rem;color:var(--mute);font-weight:500}
.cd-kpi b{font-size:1.75rem;color:var(--c);font-weight:700}
.cd-kpi small{display:block;font-size:.7rem;color:var(--mute)}

.cd-kgrid{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(250px,100%),1fr));gap:16px;margin-bottom:28px}
.cd-k{background:#fff;border:1px solid var(--line);border-radius:20px;padding:18px;
  box-shadow:0 8px 28px rgba(55,90,200,.09);display:flex;flex-direction:column;gap:14px;border-top:4px solid var(--c)}
.cd-k h3{margin:0;font-size:.92rem;font-weight:600;line-height:1.35}
.cd-knum{display:flex;align-items:center;justify-content:space-between;background:var(--tint);
  border-radius:14px;padding:10px 16px;margin-top:auto}
.cd-knum b{font-size:2.2rem;line-height:1.2;color:var(--c);font-weight:700}
.cd-knum span{font-size:.76rem;font-weight:500;color:#47516e}
.cd-ksplit{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.cd-ksplit div{border:1px solid var(--line);border-radius:12px;padding:8px 12px}
.cd-ksplit span{display:block;font-size:.72rem;color:var(--mute)}
.cd-ksplit b{font-size:1.2rem;font-weight:700}
.cd-sb p{display:flex;justify-content:space-between;margin:0 0 4px;font-size:.78rem;color:var(--mute)}
.cd-sb p b{color:var(--ink);font-weight:600}
.cd-tr{height:6px;background:var(--bar);border-radius:4px;overflow:hidden}
.cd-tr i{display:block;height:100%;background:var(--grad)}
.cd-k .cd-open{padding:9px;font-size:.85rem}
.cd-open{display:block;width:100%;text-align:center;border:0;cursor:pointer;
  background:linear-gradient(135deg,#3552d6,#1f72d8);color:#fff;border-radius:99px;
  padding:12px 18px;font-weight:600;font-size:.95rem;transition:opacity .2s}
.cd-open:hover{opacity:.88}

.cd-charts{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(300px,100%),1fr));gap:16px;margin:0 0 24px}
.cd-panel{background:#fff;border:1px solid var(--line);border-radius:18px;padding:18px;min-width:0;
  box-shadow:0 8px 28px rgba(55,90,200,.09)}
.cd-panel.full{grid-column:1/-1}
.cd-panel h3{margin:0 0 10px;font-size:.98rem;font-weight:600}
.cd-panel svg{display:block;width:100%;height:auto}
.cd-panel svg text{font:500 11px Montserrat,system-ui,sans-serif;fill:var(--mute)}
.cd-legend{display:flex;flex-wrap:wrap;gap:6px 16px;font-size:.76rem;margin-top:10px}
.cd-legend i{display:inline-block;width:10px;height:10px;border-radius:3px;margin-right:6px}
.cd-legend b{font-weight:700}
.cd-donut{max-width:190px;margin:0 auto}
.cd-donut text.big{font-size:26px;font-weight:700;fill:var(--ink)}
.cd-hbar{margin-bottom:14px}
.cd-hbar p{display:flex;justify-content:space-between;margin:0 0 5px;font-size:.8rem}
.cd-hbar b{font-weight:700}

.cd-thead{display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px}
.cd-thead h3{margin:0;font-size:.98rem;font-weight:600}
.cd-thead small{color:var(--mute);font-size:.76rem}
.cd-tscroll{overflow-x:auto;margin-top:8px}
.cd-root table{width:100%;border-collapse:collapse;font-size:.78rem;min-width:820px}
.cd-root th,.cd-root td{text-align:left;padding:10px;border-bottom:1px solid var(--line)}
.cd-root th{background:var(--soft);font-weight:600;color:var(--mute)}
.cd-pill{display:inline-block;border-radius:99px;padding:2px 10px;font-weight:600;font-size:.7rem;white-space:nowrap}
.cd-pill.g{background:#e5f8ee;color:#126b43}
.cd-pill.a{background:#fff3d6;color:#7a5000}
.cd-pill.r{background:#ffeae8;color:#a92d25}
.cd-pill.n{background:#eef1f8;color:#47516e}
.cd-pager{display:flex;justify-content:flex-end;align-items:center;gap:10px;margin-top:12px;font-size:.78rem}

@media (max-width:900px){
  .cd-wrap{grid-template-columns:1fr}
  .cd-aside{position:static}
}
`;
