"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import supabase from "../../supabaseClient";
import {
  fetchAllTasksWithSubtasks,
  fetchDelegatedTasks,
  fetchChecklistTasks,
  fetchWeeklyCalls,
  fetchMISOccurrences,
  fetchPipelineStats,
  fetchHolidays,
} from "../../services/schemaApi";
import {
  fetchMyLeaves,
  cancelMyLeave,
  formatLeaveDate,
} from "../../services/leaveApi";
import LeaveApplyModal from "./LeaveApplication/LeaveApplyModal";

/* ------------------------------------------------------------------ *
 * ProfilePage — employee "Profile Page" that replaces the dashboard
 * landing for employee / user logins. Same Botivate staff-profile
 * theme as the design mock, wired to the logged-in employee's real
 * data (checklist, delegation and personal tasks).
 * ------------------------------------------------------------------ */

/* Resolve the logged-in employee's numeric user id (same pattern used
   across the dashboard components). */
function resolveCurrentUserId(user, userFilterData) {
  const fromProps =
    userFilterData?.userId ||
    userFilterData?.id ||
    user?.id ||
    user?.userId ||
    null;
  if (fromProps != null && fromProps !== "") return Number(fromProps);
  try {
    const raw =
      sessionStorage.getItem("userSession") || localStorage.getItem("userData");
    if (raw) {
      const parsed = JSON.parse(raw);
      const id =
        parsed?.filterData?.userId ||
        parsed?.filterData?.id ||
        parsed?.userId ||
        parsed?.id ||
        null;
      if (id != null && id !== "") return Number(id);
    }
  } catch {
    /* ignore */
  }
  return null;
}

/* Page-access check, mirrors the sidebar / AdminDashboard rules: admins and
   superadmins see everything, otherwise the `permission` JSON on the user row
   decides. A member with no explicit permissions keeps the default view. */
function buildHasPage(role, rawPerm) {
  const r = String(role || "").toLowerCase();
  if (r === "admin" || r === "superadmin") return () => true;
  let perm = rawPerm;
  if (typeof perm === "string") {
    try {
      perm = JSON.parse(perm);
    } catch {
      perm = null;
    }
  }
  if (!perm || typeof perm !== "object") return () => true;
  if (perm.all === true) return () => true;
  const keys = Object.keys(perm).filter((k) => perm[k] === true);
  if (keys.length === 0) return () => true;
  const norm = (v) => String(v).toLowerCase().replace(/[-_\s]/g, "");
  const set = new Set(keys.map(norm));
  return (page) => {
    const n = norm(page);
    if (set.has(n)) return true;
    if (n === "pendingtasks" && (set.has("pendingtask") || set.has("checklistpending"))) return true;
    if (n === "delegationtasks" && (set.has("delegation") || set.has("checklistpending"))) return true;
    if (n === "checklistpending" && (set.has("checklist") || set.has("checklistdelegation") || set.has("pendingtask"))) return true;
    return false;
  };
}

/* Next occurrence of a holiday (recurring ones roll over to this/next year). */
function holidayDate(h) {
  const base = dayOf(h.holiday_date);
  if (!base) return "";
  if (!h.is_recurring) return base;
  const y = new Date().getFullYear();
  const md = base.slice(5);
  const thisYear = `${y}-${md}`;
  return thisYear >= todayStr ? thisYear : `${y + 1}-${md}`;
}

/* ---- small date helpers (local, no TZ surprises) ---- */
const pad = (n) => String(n).padStart(2, "0");
const todayStr = (() => {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
})();
const dayOf = (v) => (v ? String(v).slice(0, 10) : "");
const isDone = (s) => String(s || "").toLowerCase() === "completed";
const isPartyDone = (s) => {
  const v = String(s || "").toLowerCase();
  return v === "completed" || v === "in testing";
};

const tomorrowStr = (() => {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
})();
const dueLabel = (due) => {
  if (!due) return "No date";
  if (due === todayStr) return "Today";
  if (due === tomorrowStr) return "Tomorrow";
  return new Date(due).toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
  });
};
const statusClass = (s) => {
  const v = String(s || "").toLowerCase();
  if (v.includes("progress")) return "prog";
  if (v.includes("issue")) return "issue";
  return "pend";
};

const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);
const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"]/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])
  );

/* Sample avatar illustration, shown until a real photo is uploaded. */
const SAMPLE_PHOTO =
  "data:image/svg+xml;utf8," +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200"><rect width="200" height="200" fill="#e3ecff"/><path d="M30 200c3-40 32-54 70-54s67 14 70 54z" fill="#3552d6"/><path d="M80 146l20 30 20-30z" fill="#fff"/><path d="M85 118h30v30q-15 16-30 0z" fill="#d99c74"/><ellipse cx="62" cy="92" rx="7" ry="11" fill="#e5aa82"/><ellipse cx="138" cy="92" rx="7" ry="11" fill="#e5aa82"/><ellipse cx="100" cy="88" rx="38" ry="46" fill="#eeb68e"/><path d="M61 88C52 45 78 30 104 32c28 0 44 20 35 56-3-18-8-26-14-31-17 11-39 12-57 7-4 6-6 13-7 24z" fill="#241c1a"/><g fill="#241c1a"><circle cx="84" cy="91" r="3.5"/><circle cx="116" cy="91" r="3.5"/></g><g fill="none" stroke="#241c1a" stroke-width="3" stroke-linecap="round"><path d="M76 81q8-4 16 0M108 81q8-4 16 0"/></g><path d="M100 94l-4 14h7" fill="none" stroke="#c98a64" stroke-width="2.5" stroke-linecap="round"/><path d="M87 117q13 10 26 0" fill="none" stroke="#9c4f42" stroke-width="3" stroke-linecap="round"/></svg>`
  );

/* Build a {total,pending,today,overdue,done,onTime} summary for a list of rows. */
function summarize(
  rows,
  { statusOf, dueDateOf, doneDateOf, isDoneFn = isDone, tillDateOnly = false }
) {
  const s = { total: 0, pending: 0, today: 0, overdue: 0, done: 0, onTime: 0 };
  rows.forEach((r) => {
    const done = isDoneFn(statusOf(r));
    const due = dueDateOf ? dayOf(dueDateOf(r)) : "";
    if (tillDateOnly && !done && due && due > todayStr) return;
    s.total += 1;
    if (done) {
      s.done += 1;
      const completedOn = doneDateOf ? dayOf(doneDateOf(r)) : "";
      if (!due || !completedOn || completedOn <= due) s.onTime += 1;
    } else {
      s.pending += 1;
      if (due && due === todayStr) s.today += 1;
      if (due && due < todayStr) s.overdue += 1;
    }
  });
  return s;
}

/* ---------------- presentational sub-components ---------------- */

function Ring({ value, label, index }) {
  const dash = (value * 2.1363).toFixed(1);
  return (
    <div className="pp-rcard">
      <div className="pp-ringbox" data-i={index}>
        <svg viewBox="0 0 80 80" aria-hidden="true">
          <circle className="t" cx="40" cy="40" r="34" />
          <circle
            className="f"
            cx="40"
            cy="40"
            r="34"
            strokeDasharray={`${dash} 213.63`}
          />
        </svg>
        <b>{value}%</b>
      </div>
      <span>{label}</span>
    </div>
  );
}

function Bar({ label, value }) {
  return (
    <div className="pp-sb">
      <p>
        <span>{label}</span>
        <b>{value}%</b>
      </p>
      <div className="pp-tr">
        <i style={{ width: `${value}%` }} />
      </div>
    </div>
  );
}

function stepCells(step) {
  return [
    ["Total", step.total, ""],
    step.today != null ? ["Today", step.today, ""] : ["Done", step.done, "ok"],
    ["Pending", step.pending, ""],
    step.overdue != null
      ? ["Overdue", step.overdue, step.overdue > 0 ? "bad" : ""]
      : [step.extra?.label || "Other", step.extra?.value ?? 0, ""],
  ];
}

function StepCard({ step }) {
  const d = pct(step.done, step.total);
  const cells = stepCells(step);
  return (
    <div className="pp-step">
      <div className="pp-step-head">
        <b title={step.title}>{step.title}</b>
        <button type="button" className="pp-open sm" onClick={step.onOpen} disabled={!step.onOpen}>
          Open
        </button>
      </div>
      <div className="pp-step-cells">
        {cells.map(([k, v, tone]) => (
          <div key={k} className={tone}>
            <span>{k}</span>
            <b>{v}</b>
          </div>
        ))}
      </div>
      <Bar label="Done %" value={d} />
      {step.onTime != null && <Bar label="Done % on time" value={pct(step.onTime, step.total)} />}
    </div>
  );
}

/* A module with a single page: no nested page card (it would only repeat the
   module numbers) — header carries the Open button, body is rings + stats. */
function CompactModule({ mod }) {
  const step = mod.steps[0];
  return (
    <article className="pp-card pp-module pp-compact">
      <div className="pp-chead">
        <div className="pp-mark">{esc(mod.name[0])}</div>
        <div className="pp-ctitle">
          <h3>{mod.name}</h3>
          <small>{mod.subtitle}</small>
        </div>
        <button
          type="button"
          className="pp-open sm"
          onClick={step.onOpen}
          disabled={!step.onOpen}
          title={`Open ${step.title}`}
        >
          Open
        </button>
      </div>
      <div className="pp-cbody pp-cmp">
        <div className="pp-rings">
          <Ring value={pct(step.done, step.total)} label="Done %" index={0} />
          {step.onTime != null && (
            <Ring value={pct(step.onTime, step.total)} label="On time %" index={1} />
          )}
        </div>
        <div className="pp-stats">
          {stepCells(step).map(([k, v, tone]) => (
            <div key={k} className={`pp-stat ${tone}`}>
              <span>{k}</span>
              <b>{v}</b>
            </div>
          ))}
        </div>
      </div>
    </article>
  );
}

function ModuleSection({ mod }) {
  const t = mod.steps.reduce(
    (a, s) => ({
      total: a.total + s.total,
      pending: a.pending + s.pending,
      done: a.done + s.done,
      overdue: a.overdue + (s.overdue || 0),
      onTime: a.onTime + (s.onTime || 0),
      timed: a.timed + (s.onTime != null ? s.total : 0),
    }),
    { total: 0, pending: 0, done: 0, overdue: 0, onTime: 0, timed: 0 }
  );
  return (
    <article className="pp-card pp-module pp-wide">
      <div className="pp-chead">
        <div className="pp-mark">{esc(mod.name[0])}</div>
        <div className="pp-ctitle">
          <h3>{mod.name}</h3>
          <small>{mod.subtitle}</small>
        </div>
      </div>
      <div className="pp-cbody pp-mbody">
       <div className="pp-msum">
        <div className="pp-stats">
          <div className="pp-stat"><span>Total</span><b>{t.total}</b></div>
          <div className="pp-stat"><span>Done</span><b>{t.done}</b></div>
          <div className="pp-stat"><span>Pending</span><b>{t.pending}</b></div>
          <div className={`pp-stat ${t.overdue > 0 ? "bad" : ""}`}>
            <span>Overdue</span><b>{t.overdue}</b>
          </div>
        </div>
        <div className="pp-rings">
          <Ring value={pct(t.done, t.total)} label="Total done %" index={0} />
          {t.timed > 0 && <Ring value={pct(t.onTime, t.timed)} label="Done % on time" index={1} />}
        </div>
       </div>
       <div className="pp-mright">
        <h4 className="pp-steps-title">Pages in this module ({mod.steps.length})</h4>
        <div className="pp-steps">
          {mod.steps.map((s) => (
            <StepCard key={s.key} step={s} />
          ))}
        </div>
       </div>
      </div>
    </article>
  );
}

/* --------------------------- main --------------------------- */

export default function ProfilePage({
  user,
  userFilterData,
  companyData,
  username,
  setActiveTab,
  userRole,
}) {
  const userId = useMemo(
    () => resolveCurrentUserId(user, userFilterData),
    [user, userFilterData]
  );
  const roleLc = String(userRole || user?.role || "").toLowerCase();
  const isAdminRole = roleLc === "admin" || roleLc === "superadmin";

  const [profile, setProfile] = useState(null);
  const [modules, setModules] = useState([]);
  const [holidays, setHolidays] = useState([]);
  const [recent, setRecent] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showPass, setShowPass] = useState(false);
  const [photo, setPhoto] = useState(SAMPLE_PHOTO);
  const [photoMsg, setPhotoMsg] = useState("");
  const fileRef = useRef(null);

  /* The profile card is sticky only when it fits inside the scroll area.
     If it is taller, sticky would keep its lower part (Employee ID, Role,
     Joined…) out of view, so it scrolls with the page instead — never an
     inner scrollbar. Re-checked on every resize of the card or the viewport. */
  const asideRef = useRef(null);
  const [asideSticky, setAsideSticky] = useState(false);
  useEffect(() => {
    const el = asideRef.current;
    if (!el || typeof window === "undefined") return undefined;
    const scrollParent = (() => {
      for (let n = el.parentElement; n && n !== document.body; n = n.parentElement) {
        if (/(auto|scroll)/.test(getComputedStyle(n).overflowY)) return n;
      }
      return null;
    })();
    const check = () => {
      const avail = scrollParent ? scrollParent.clientHeight : window.innerHeight;
      setAsideSticky(el.offsetHeight + 16 <= avail);
    };
    check();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(check) : null;
    ro?.observe(el);
    if (scrollParent) ro?.observe(scrollParent);
    window.addEventListener("resize", check);
    return () => {
      ro?.disconnect();
      window.removeEventListener("resize", check);
    };
  }, []);
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [leaves, setLeaves] = useState([]);
  const [leaveMsg, setLeaveMsg] = useState("");

  const loadLeaves = async () => {
    if (!userId) return;
    try {
      setLeaves(await fetchMyLeaves(userId));
    } catch (e) {
      setLeaves([]);
      setLeaveMsg(e?.message || "");
    }
  };
  useEffect(() => {
    loadLeaves();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId]);

  const onCancelLeave = async (id) => {
    if (!window.confirm("Cancel this leave application?")) return;
    try {
      await cancelMyLeave(id);
      loadLeaves();
    } catch (e) {
      alert(e?.message || "Could not cancel.");
    }
  };

  const displayName =
    profile?.name ||
    userFilterData?.name ||
    username ||
    user?.username ||
    "Employee";

  const photoKey = `staffPhoto:${userId || displayName}`;

  /* restore saved photo: prefer server-stored URL, fall back to the
     per-browser copy saved before the Supabase bucket existed */
  useEffect(() => {
    if (profile?.photo_url) {
      setPhoto(profile.photo_url);
      return;
    }
    try {
      const saved = localStorage.getItem(photoKey);
      if (saved) setPhoto(saved);
      else setPhoto(SAMPLE_PHOTO);
    } catch {
      setPhoto(SAMPLE_PHOTO);
    }
  }, [photoKey, profile?.photo_url]);

  /* fetch profile + task data */
  useEffect(() => {
    let cancelled = false;

    const load = async () => {
      setLoading(true);
      try {
        /* --- profile row --- */
        let prof = null;
        try {
          let q = supabase
            .from("users")
            .select("id, username, password, name, role, company_name, created_at, photo_url, permission");
          q = userId ? q.eq("id", userId) : q.eq("username", username || user?.username);
          const { data } = await q.maybeSingle();
          prof = data || null;
        } catch {
          /* ignore */
        }
        if (!cancelled) setProfile(prof);
        const has = buildHasPage(prof?.role || roleLc, prof?.permission);
        const seesAll = isAdminRole || String(prof?.role || "").toLowerCase() === "admin" || String(prof?.role || "").toLowerCase() === "superadmin";

        /* --- task systems (each isolated so one failure doesn't blank the page) --- */
        const next = [];
        const recentItems = [];

        /* 1. Party System Tasks (all user_tasks + task_subtasks assigned to this member till date) */
        if (has("pending-tasks")) try {
          const allPartyRows = userId
            ? await fetchAllTasksWithSubtasks(
                `id, task_no, status, given_date, expected_date_to_close, completed_at, description_of_work, type_of_work, assigned_member_1, assigned_member_2`,
                (q) => q.or(`assigned_member_1.eq.${userId},assigned_member_2.eq.${userId}`)
              )
            : [];
          const rows = allPartyRows.filter((r) => {
            const st = String(r.status || "").toLowerCase();
            if (st === "cancelled") return false;
            if (isPartyDone(r.status)) return true;
            return Number(r.assigned_member_1) === Number(userId);
          });
          const s = summarize(rows, {
            statusOf: (r) => r.status,
            dueDateOf: (r) => r.expected_date_to_close,
            doneDateOf: (r) => r.completed_at,
            isDoneFn: isPartyDone,
          });
          next.push({
            key: "pending-tasks:Party System Tasks", module: "party", title: "Party System Tasks",
            name: "Party System Tasks",
            subtitle: "All support & system tasks assigned to you till date",
            onOpen: setActiveTab ? () => setActiveTab("pending-tasks") : null,
            ...s,
          });
          rows.forEach((r) => {
            if (!isPartyDone(r.status))
              recentItems.push({
                system: "Party",
                title:
                  r.description_of_work ||
                  r.type_of_work ||
                  (r.task_no ? `Task ${r.task_no}` : "Task"),
                status: r.status || "Pending",
                due: dayOf(r.expected_date_to_close),
                onOpen: setActiveTab ? () => setActiveTab("pending-tasks") : null,
              });
          });
        } catch {
          /* skip */
        }

        /* 1a. Task Table: tasks nobody has been assigned to yet are the admin's pending work */
        if (seesAll) try {
          const countTasks = (assigned) => {
            let q = supabase
              .from("user_tasks")
              .select("id", { count: "exact", head: true })
              .neq("status", "Cancelled");
            q = assigned ? q.not("assigned_member_1", "is", null) : q.is("assigned_member_1", null);
            return q;
          };
          const [un, as] = await Promise.all([countTasks(false), countTasks(true)]);
          if (un.error) throw un.error;
          if (as.error) throw as.error;
          const unassigned = un.count || 0;
          const assigned = as.count || 0;
          next.push({
            key: "tasks-table:Unassigned", module: "party", title: "Task Table (Unassigned)",
            name: "Task Table (Unassigned)",
            subtitle: "Tasks waiting to be assigned to a member",
            onOpen: setActiveTab ? () => setActiveTab("tasks-table") : null,
            total: unassigned + assigned, pending: unassigned, done: assigned, today: 0, overdue: 0,
          });
        } catch {
          /* skip */
        }

        /* 1b. Weekly Calls assigned to this member (all occurrences till date) */
        if (has("checklist-pending")) try {
          const wkAll = await fetchWeeklyCalls({ includeInactiveCompleted: true });
          const nameKeys = [
            prof?.name,
            prof?.username,
            userFilterData?.name,
            userFilterData?.username,
            user?.name,
            user?.username,
            username,
          ]
            .filter(Boolean)
            .map((n) => String(n).trim().toLowerCase());
          const wkMine = wkAll.filter((r) => {
            if (
              userId != null &&
              r.calling_person_id != null &&
              String(r.calling_person_id) === String(userId)
            ) return true;
            const cName = String(r.calling_person_name || "")
              .trim()
              .toLowerCase();
            return cName !== "" && nameKeys.includes(cName);
          });
          const s = summarize(wkMine, {
            statusOf: (r) => r.status,
            dueDateOf: (r) => r.due_date || r.occurrence_date || r.scheduled_date || r.call_date,
            doneDateOf: (r) => r.completed_at || r.actual_date || r.updated_at,
            tillDateOnly: true,
          });
          next.push({
            key: "checklist-pending:Weekly Calls", module: "cd", title: "Weekly Calls",
            name: "Weekly Calls",
            subtitle: "All customer calls assigned to you till date",
            onOpen: setActiveTab ? () => setActiveTab("checklist-pending") : null,
            ...s,
          });
          wkMine.forEach((r) => {
            if (!isDone(r.status))
              recentItems.push({
                system: "Weekly Call",
                title:
                  r.party_name ||
                  r.customer_name ||
                  r.company_name ||
                  "Weekly call",
                status: r.status || "Pending",
                due: dayOf(r.due_date || r.occurrence_date || r.scheduled_date || r.call_date),
                onOpen: setActiveTab
                  ? () => setActiveTab("checklist-pending")
                  : null,
              });
          });
        } catch {
          /* skip */
        }

        /* 1c. MIS Tasks assigned to this member (all occurrences till date) */
        if (has("mis-tasks") || isAdminRole) try {
          const misRows = userId
            ? await fetchMISOccurrences({
                userId,
                username: username || user?.username || null,
                userRole: "user",
                includeInactiveCompleted: true,
              })
            : [];
          const s = summarize(misRows, {
            statusOf: (r) => r.status,
            dueDateOf: (r) => r.due_date || r.expected_date,
            doneDateOf: (r) => r.completed_at || r.last_completed_at || r.updated_at,
            tillDateOnly: true,
          });
          next.push({
            key: "mis-tasks:MIS Tasks", module: "cd", title: "MIS Tasks",
            name: "MIS Tasks",
            subtitle: "All MIS reports & tasks assigned to you till date",
            onOpen: setActiveTab ? () => setActiveTab("mis-tasks") : null,
            ...s,
          });
          misRows.forEach((r) => {
            if (!isDone(r.status))
              recentItems.push({
                system: "MIS",
                title:
                  r.task_name ||
                  r.title ||
                  r.description ||
                  (r.order?.party_name ? `MIS – ${r.order.party_name}` : "MIS task"),
                status: r.status || "Pending",
                due: dayOf(r.due_date || r.expected_date),
                onOpen: setActiveTab ? () => setActiveTab("mis-tasks") : null,
              });
          });
        } catch {
          /* skip */
        }

        /* 2. Checklist System (all occurrences till date) */
        if (has("checklist-pending")) try {
          const all = await fetchChecklistTasks({ includeInactiveCompleted: true });
          const mine = all.filter(
            (r) => String(r.assigned_to ?? "") === String(userId)
          );
          const s = summarize(mine, {
            statusOf: (r) => r.status,
            dueDateOf: (r) => r.due_date || r.occurrence_date,
            doneDateOf: (r) => r.completed_at || r.actual_date || r.updated_at,
            tillDateOnly: true,
          });
          next.push({
            key: "checklist-pending:Checklist", module: "cd", title: "Checklist",
            name: "Checklist System",
            subtitle: "All checklist tasks assigned to you till date",
            onOpen: setActiveTab ? () => setActiveTab("checklist-pending") : null,
            ...s,
          });
          mine.forEach((r) => {
            if (!isDone(r.status))
              recentItems.push({
                system: "Checklist",
                title:
                  r.task_name ||
                  r.title ||
                  r.task ||
                  r.description ||
                  "Checklist task",
                status: r.status || "Pending",
                due: dayOf(r.due_date || r.occurrence_date),
                onOpen: setActiveTab ? () => setActiveTab("checklist-pending") : null,
              });
          });
        } catch {
          /* skip */
        }

        /* 3. Delegation System (all delegated tasks till date) */
        if (has("delegation-tasks")) try {
          const all = await fetchDelegatedTasks();
          const mine = all.filter(
            (r) => Number(r.assigned_to) === Number(userId)
          );
          const s = summarize(mine, {
            statusOf: (r) => r.status,
            dueDateOf: (r) => r.new_target_date || r.target_date,
            doneDateOf: (r) => r.actual_date || r.planned_date,
          });
          next.push({
            key: "delegation-tasks:Delegation", module: "cd", title: "Delegation",
            name: "Delegation System",
            subtitle: "All tasks delegated to you till date",
            onOpen: setActiveTab ? () => setActiveTab("delegation-tasks") : null,
            ...s,
          });
          mine.forEach((r) => {
            if (!isDone(r.status))
              recentItems.push({
                system: "Delegation",
                title: r.task_details || "Delegated task",
                status: r.status || "Pending",
                due: dayOf(r.new_target_date || r.target_date),
                onOpen: setActiveTab ? () => setActiveTab("delegation-tasks") : null,
              });
          });
        } catch {
          /* skip */
        }

        /* Soonest / overdue first; undated items last. */
        recentItems.sort((a, b) => {
          if (!a.due) return 1;
          if (!b.due) return -1;
          return a.due < b.due ? -1 : a.due > b.due ? 1 : 0;
        });

        /* order pipeline pages (New System Approval → Inform to Customer, Order List) */
        const pipelinePages = [
          ["system-approvals", "New System Approval"],
          ["assign-tester", "Assign Tester"],
          ["tester", "Tester"],
          ["approval-delivery", "Approval For Delivery"],
          ["inform-customer", "Inform to Customer"],
          ["order-list", "Order List"],
        ].filter(([k]) => has(k) && (seesAll || k !== "system-approvals"));
        let pipe = {};
        if (pipelinePages.length) {
          try {
            pipe = await fetchPipelineStats({
              userId,
              seesAll,
              pages: pipelinePages.map(([k]) => k),
            });
          } catch {
            pipe = {};
          }
        }
        const orderSteps = pipelinePages
          .filter(([k]) => pipe[k])
          .map(([k, title]) => ({
            key: k,
            title,
            ...pipe[k],
            onOpen: setActiveTab ? () => setActiveTab(k) : null,
          }));
        const stepOf = (s) => ({ ...s, onOpen: s.onOpen });
        const mods = [
          {
            id: "party",
            name: "Party System & Updation",
            subtitle: "Support & system updation tasks assigned to you",
            steps: next.filter((x) => x.module === "party").map(stepOf),
          },
          {
            id: "order",
            name: "Order System",
            subtitle: "System approvals, testing, delivery & customer informing",
            steps: orderSteps,
          },
          {
            id: "cd",
            name: "Checklist & Delegation",
            subtitle: "Checklist, delegation, weekly calls & MIS tasks",
            steps: next.filter((x) => x.module === "cd").map(stepOf),
          },
        ].filter((m) => m.steps.length > 0);

        if (!cancelled) {
          setModules(mods);
          setRecent(recentItems.slice(0, 6));
        }
        try {
          const hs = await fetchHolidays();
          if (!cancelled)
            setHolidays(
              hs
                .map((h) => ({ ...h, _d: holidayDate(h) }))
                .filter((h) => h._d && h._d >= todayStr)
                .sort((a, b) => (a._d < b._d ? -1 : a._d > b._d ? 1 : 0))
            );
        } catch {
          if (!cancelled) setHolidays([]);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    load();
    return () => {
      cancelled = true;
    };
  }, [
    userId,
    username,
    user?.username,
    user?.name,
    userFilterData?.name,
    userFilterData?.username,
    setActiveTab,
  ]);

  /* photo upload → square crop → Supabase Storage → users.photo_url */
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
      URL.revokeObjectURL(url);

      c.toBlob(
        async (blob) => {
          if (!blob) {
            setPhotoMsg("Could not process this image.");
            return;
          }
          const preview = URL.createObjectURL(blob);
          setPhoto(preview);
          setPhotoMsg("Uploading…");

          if (!userId) {
            setPhotoMsg("Sign in again to save your photo.");
            return;
          }
          const path = `user-${userId}/${Date.now()}.jpg`;
          try {
            const { error: upErr } = await supabase.storage
              .from("staff-photos")
              .upload(path, blob, {
                contentType: "image/jpeg",
                upsert: true,
                cacheControl: "3600",
              });
            if (upErr) throw upErr;

            const { data: pub } = supabase.storage
              .from("staff-photos")
              .getPublicUrl(path);
            const publicUrl = pub?.publicUrl;
            if (!publicUrl) throw new Error("No public URL returned");

            const { error: updErr } = await supabase
              .from("users")
              .update({ photo_url: publicUrl })
              .eq("id", userId);
            if (updErr) throw updErr;

            setPhoto(publicUrl);
            setProfile((p) => (p ? { ...p, photo_url: publicUrl } : p));
            setPhotoMsg("");
            try {
              localStorage.removeItem(photoKey);
            } catch {
              /* ignore */
            }
          } catch (err) {
            console.error("photo upload failed:", err);
            setPhotoMsg(
              err?.message?.includes("bucket")
                ? "Photo upload is not set up yet. Please contact your admin."
                : "Could not upload the photo. It is shown only on this screen for now. Please try again later."
            );
            try {
              const reader = new FileReader();
              reader.onload = () => {
                const data = String(reader.result || "");
                if (data) {
                  localStorage.setItem(photoKey, data);
                  setPhoto(data);
                }
              };
              reader.readAsDataURL(blob);
            } catch {
              /* ignore */
            }
          } finally {
            URL.revokeObjectURL(preview);
          }
        },
        "image/jpeg",
        0.9
      );
    };
    img.onerror = () => {
      setPhotoMsg("Could not open this image. Try a JPG or PNG.");
      URL.revokeObjectURL(url);
    };
    img.src = url;
  };

  const roleLabel = (() => {
    const r = String(profile?.role || user?.role || user?.type || "employee");
    return r.charAt(0).toUpperCase() + r.slice(1);
  })();

  const idPrefix = isAdminRole ? "ADM" : "EMP";
  const idLabel = isAdminRole ? "Admin ID" : "Employee ID";
  const details = [
    [idLabel, userId ? `${idPrefix}-${userId}` : "—"],
    ["Role", roleLabel],
    ["Username", profile?.username || username || user?.username || "—"],
    [
      "Company",
      companyData?.companyName ||
        companyData?.name ||
        profile?.company_name ||
        "Botivate",
    ],
    [
      "Joined",
      profile?.created_at
        ? new Date(profile.created_at).toLocaleDateString("en-IN", {
            day: "2-digit",
            month: "short",
            year: "numeric",
          })
        : "—",
    ],
  ];

  const totals = modules
    .flatMap((m) => m.steps)
    .reduce(
      (a, s) => ({
        total: a.total + s.total,
        pending: a.pending + s.pending,
        overdue: a.overdue + (s.overdue || 0),
      }),
      { total: 0, pending: 0, overdue: 0 }
    );

  return (
    <div className="pp-root">
      <style>{PP_CSS}</style>

      <div className="pp-wrap">
        {/* ------- sidebar profile card ------- */}
        <aside ref={asideRef} className={`pp-aside${asideSticky ? " pp-sticky" : ""}`}>
          <div className="pp-cover" />
          <div className="pp-ring">
            <img
              src={photo}
              alt="Staff photo"
              onError={(e) => {
                e.currentTarget.onerror = null;
                e.currentTarget.src = SAMPLE_PHOTO;
              }}
            />
          </div>
          <label className="pp-upload">
            Upload photo
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              onChange={onPhoto}
            />
          </label>
          {photoMsg && <p className="pp-photomsg">{photoMsg}</p>}

          <h1>{displayName}</h1>
          <p className="pp-role">{roleLabel}</p>
          <span className="pp-badge">Active</span>

          <button
            type="button"
            className="pp-leave-btn"
            onClick={() => {
              setLeaveMsg("");
              setLeaveOpen(true);
            }}
          >
            Apply for Leave
          </button>
          {leaveMsg && <p className="pp-photomsg">{leaveMsg}</p>}

          <div className="pp-login">
            <h4>Login details</h4>
            <div className="pp-lrow">
              <span>User ID</span>
              <b>{profile?.username || username || user?.username || "—"}</b>
            </div>
            <div className="pp-lrow">
              <span>Password</span>
              <b>{showPass ? profile?.password || "—" : "••••••••"}</b>
              <button
                type="button"
                aria-pressed={showPass}
                onClick={() => setShowPass((v) => !v)}
              >
                {showPass ? "Hide" : "Show"}
              </button>
            </div>
          </div>

          <dl className="pp-dl">
            {details.map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
        </aside>

        {/* ------- main: systems ------- */}
        <main className="pp-main">
          <h2>Systems I work in</h2>
          <p className="pp-sub">
            {loading
              ? "Loading your tasks…"
              : `${modules.length} module${
                  modules.length === 1 ? "" : "s"
                } · ${totals.total} total till date · ${totals.pending} pending · ${
                  totals.overdue
                } overdue`}
          </p>

          <section className="pp-grid">
            {loading && modules.length === 0 ? (
              <div className="pp-empty">Fetching your modules…</div>
            ) : modules.length === 0 ? (
              <div className="pp-empty">No modules assigned to you yet.</div>
            ) : (
              (() => {
                /* single-page modules share one auto-fit row of compact cards
                   (placed where the first of them appears); multi-page modules
                   keep the full-width summary + pages layout */
                const single = modules.filter((m) => m.steps.length === 1);
                const out = [];
                modules.forEach((m) => {
                  if (m.steps.length !== 1) {
                    out.push(<ModuleSection key={m.id} mod={m} />);
                  } else if (m === single[0]) {
                    out.push(
                      <div key="pp-compact-row" className="pp-cgrid">
                        {single.map((c) => (
                          <CompactModule key={c.id} mod={c} />
                        ))}
                      </div>
                    );
                  }
                });
                return out;
              })()
            )}
          </section>

          {/* ------- lower: recent tasks + quick actions ------- */}
          <section className="pp-lower">
            <div className="pp-panel">
              <div className="pp-panel-head">
                <h3>Recent &amp; upcoming tasks</h3>
                <span>Across all your systems</span>
              </div>
              {loading ? (
                <div className="pp-empty-sm">Loading…</div>
              ) : recent.length === 0 ? (
                <div className="pp-empty-sm">🎉 All caught up — no pending tasks.</div>
              ) : (
                <ul className="pp-list">
                  {recent.map((t, i) => {
                    const overdue = t.due && t.due < todayStr;
                    return (
                      <li
                        key={i}
                        className="pp-li"
                        onClick={t.onOpen || undefined}
                        role={t.onOpen ? "button" : undefined}
                      >
                        <span className={`pp-dot ${t.system.toLowerCase()}`} />
                        <div className="pp-li-main">
                          <b title={t.title}>{t.title}</b>
                          <small>
                            <span className="pp-tag">{t.system}</span>
                            <span className={`pp-badge-st ${statusClass(t.status)}`}>
                              {t.status}
                            </span>
                          </small>
                        </div>
                        <span className={`pp-due ${overdue ? "over" : ""}`}>
                          {overdue ? "Overdue" : dueLabel(t.due)}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            <div className="pp-panel pp-quick">
              <div className="pp-panel-head">
                <h3>Quick actions</h3>
                <span>Jump straight to work</span>
              </div>
              <div className="pp-qgrid">
                <button
                  type="button"
                  className="pp-qbtn"
                  onClick={() => setActiveTab && setActiveTab("assign-task")}
                >
                  <span className="pp-qico a">＋</span>
                  <b>Create Task</b>
                  <small>Raise a new task</small>
                </button>
                <button
                  type="button"
                  className="pp-qbtn"
                  onClick={() => setActiveTab && setActiveTab("checklist-pending")}
                >
                  <span className="pp-qico b">✓</span>
                  <b>Pending Tasks</b>
                  <small>Checklist &amp; more</small>
                </button>
                <button
                  type="button"
                  className="pp-qbtn"
                  onClick={() => setActiveTab && setActiveTab("ai-helper")}
                >
                  <span className="pp-qico c">✦</span>
                  <b>AI Consultant</b>
                  <small>Ask the assistant</small>
                </button>
                <button
                  type="button"
                  className="pp-qbtn"
                  onClick={() => setActiveTab && setActiveTab("meeting")}
                >
                  <span className="pp-qico d">▦</span>
                  <b>Meeting</b>
                  <small>Training &amp; SOP</small>
                </button>
              </div>
            </div>
          </section>

          {/* ------- upcoming holidays ------- */}
          <section className="pp-panel pp-holidays">
            <div className="pp-panel-head">
              <h3>Holidays</h3>
              <span>Upcoming company holidays</span>
            </div>
            {holidays.length === 0 ? (
              <div className="pp-empty-sm">No upcoming holidays.</div>
            ) : (
              <ul className="pp-hlist">
                {holidays.slice(0, 12).map((h) => {
                  const d = new Date(h._d + "T00:00:00");
                  return (
                    <li key={`${h.id}-${h._d}`}>
                      <div className="pp-hdate">
                        <b>{d.getDate()}</b>
                        <span>{d.toLocaleDateString("en-IN", { month: "short" })}</span>
                      </div>
                      <div className="pp-hmain">
                        <b>{h.name}</b>
                        <small>
                          {d.toLocaleDateString("en-IN", { weekday: "long", year: "numeric" })}
                          {h.description ? ` · ${h.description}` : ""}
                        </small>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {/* ------- my leave applications ------- */}
          <section className="pp-panel pp-leaves">
            <div className="pp-panel-head pp-leaves-head">
              <div>
                <h3>My leave applications</h3>
                <span>Status of the leaves you applied for</span>
              </div>
              <button type="button" className="pp-leave-btn sm" onClick={() => setLeaveOpen(true)}>
                + Apply for Leave
              </button>
            </div>
            {leaves.length === 0 ? (
              <div className="pp-empty-sm">No leave applications yet.</div>
            ) : (
              <div className="pp-ltable">
                <table>
                  <thead>
                    <tr>
                      <th>Type</th>
                      <th>Dates</th>
                      <th>Days</th>
                      <th>Reason</th>
                      <th>Senior</th>
                      <th>Status</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {leaves.map((l) => (
                      <tr key={l.id}>
                        <td>{l.request_type}</td>
                        <td>
                          {formatLeaveDate(l.start_date)}
                          {l.end_date !== l.start_date && <> → {formatLeaveDate(l.end_date)}</>}
                        </td>
                        <td>{Number(l.number_of_days)}</td>
                        <td className="pp-lreason" title={l.reason}>
                          {l.reason}
                          {l.admin_remarks && <small>Remarks: {l.admin_remarks}</small>}
                        </td>
                        <td>{l.approver?.name || l.approver?.username || "—"}</td>
                        <td>
                          <span className={`pp-lst ${String(l.status).toLowerCase()}`}>{l.status}</span>
                        </td>
                        <td>
                          {l.status === "Pending" && (
                            <button type="button" className="pp-lcancel" onClick={() => onCancelLeave(l.id)}>
                              Cancel
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </main>
      </div>

      {leaveOpen && (
        <LeaveApplyModal
          userId={userId}
          employeeName={displayName}
          onClose={() => setLeaveOpen(false)}
          onSubmitted={() => loadLeaves()}
        />
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ *
 * Scoped stylesheet — faithful to the staff-profile mock theme, but
 * every selector is namespaced under .pp-* so it never leaks into the
 * surrounding dashboard (no global html/body/header overrides).
 * ------------------------------------------------------------------ */
const PP_CSS = `
.pp-root{
  --panel:#fff;--soft:#f7f9ff;--line:#e1e8fb;--ink:#17203a;--mute:#5d6783;--bar:#e6ecfd;
  --blue:#4f6df5;--sky:#389cfb;--deep:#3552d6;--warn:#c93b32;
  --grad:linear-gradient(135deg,#4f6df5,#389cfb 55%,#4fd0ee);
  font-family:Montserrat,system-ui,sans-serif;color:var(--ink);line-height:1.5;
}
.pp-root{width:100%;max-width:100%;min-width:0;overflow-x:hidden;container:pproot/inline-size}
.pp-root *{box-sizing:border-box}
.pp-root img{max-width:100%}
.pp-wrap>*,.pp-main>*,.pp-card,.pp-panel{min-width:0}
.pp-wrap{display:grid;width:100%;grid-template-columns:minmax(260px,330px) minmax(0,1fr);gap:clamp(18px,2.5vw,36px);align-items:start}

/* aside */
.pp-aside{width:100%;position:relative;border:1px solid var(--line);background:var(--panel);
  border-radius:28px;padding:0 24px 28px;text-align:center;overflow:hidden;
  box-shadow:0 8px 28px rgba(55,90,200,.09)}
.pp-aside.pp-sticky{position:sticky;top:8px}
.pp-cover{height:110px;margin:0 -24px;background:var(--grad)}
.pp-ring{width:168px;height:168px;margin:-62px auto 12px;border-radius:50%;padding:5px;
  background:var(--grad);box-shadow:0 8px 22px rgba(55,90,200,.25)}
.pp-ring img{width:100%;height:100%;border-radius:50%;object-fit:cover;display:block;
  border:4px solid #fff;background:#eaf0ff}
.pp-upload{display:inline-block;font-size:.78rem;font-weight:600;color:var(--deep);
  border:1px solid var(--blue);border-radius:99px;padding:5px 14px;cursor:pointer;margin-bottom:14px;position:relative}
.pp-upload:hover{background:var(--bar)}
.pp-upload input{position:absolute;opacity:0;width:1px;height:1px}
.pp-photomsg{font-size:.75rem;color:var(--warn);margin:-6px 0 12px}
.pp-aside h1{font-weight:700;font-size:1.5rem;line-height:1.2;margin:0 0 4px;overflow-wrap:anywhere}
.pp-role{color:var(--mute);margin:0 0 14px}
.pp-badge{display:inline-block;background:#e5f8ee;border:1px solid #bfead2;color:#16754a;
  font-weight:600;border-radius:99px;padding:3px 14px;font-size:.82rem;margin-bottom:18px}
.pp-login{text-align:left;background:var(--soft);border:1px solid var(--line);border-radius:14px;
  padding:12px 14px;margin-bottom:18px}
.pp-login h4{margin:0 0 6px;font-size:.85rem;color:var(--deep)}
.pp-lrow{display:flex;align-items:center;gap:8px;font-size:.85rem;min-height:32px}
.pp-lrow span{color:var(--mute);width:72px;flex:none}
.pp-lrow b{font-weight:600;flex:1;min-width:0;word-break:break-all}
.pp-lrow button{font:600 .74rem Montserrat,system-ui,sans-serif;color:var(--deep);background:#fff;
  border:1px solid var(--blue);border-radius:99px;padding:2px 10px;cursor:pointer}
.pp-dl{margin:0;text-align:left;border-top:1px solid var(--line)}
.pp-dl div{display:flex;justify-content:space-between;gap:12px;padding:11px 0;
  border-bottom:1px solid var(--line);font-size:.92rem}
.pp-dl dt{color:var(--mute);flex:none}
.pp-dl dd{margin:0;text-align:right;font-weight:500;min-width:0;overflow-wrap:anywhere}

/* main */
.pp-main{min-width:0;container:ppmain/inline-size}
.pp-main h2{font-weight:700;font-size:1.5rem;color:var(--deep);margin:0 0 4px}
.pp-sub{margin:0 0 12px;color:var(--mute)}
.pp-grid{display:grid;width:100%;grid-template-columns:minmax(0,1fr);gap:14px;align-items:start}
/* compact single-page modules: side by side, wrap when narrow */
.pp-cgrid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(380px,100%),1fr));gap:14px;min-width:0}
.pp-cgrid>.pp-card{min-width:0}
.pp-compact .pp-chead .pp-open{flex:none;margin-left:auto;padding:5px 14px;font-size:.75rem}
.pp-cmp{display:flex!important;flex-direction:row!important;flex-wrap:wrap;align-items:stretch;
  gap:10px!important;padding:14px 16px!important;flex:1}
.pp-cmp .pp-rings{flex:none}
.pp-cmp .pp-rcard{min-width:84px}
.pp-cmp .pp-stats{flex:1 1 260px;min-width:0;grid-template-columns:repeat(4,minmax(0,1fr));align-content:center}
.pp-cmp .pp-stat{display:flex;flex-direction:column;justify-content:center}
@container ppcard (max-width:440px){
  .pp-cmp .pp-rings{width:100%}
  .pp-cmp .pp-stats{flex-basis:100%;grid-template-columns:repeat(2,minmax(0,1fr))}
}
/* compact module layout: summary column on the left, page cards fill the rest */
.pp-module{container:ppcard/inline-size}
.pp-module .pp-chead{padding:10px 16px;gap:10px}
.pp-ctitle{flex:1;min-width:0}
.pp-module .pp-stat{min-width:0}
.pp-module .pp-mark{width:34px;height:34px;font-size:.95rem}
.pp-module .pp-chead h3{font-size:1rem}
.pp-module .pp-chead small{font-size:.75rem}
.pp-mbody{display:grid!important;grid-template-columns:230px minmax(0,1fr);gap:14px!important;padding:12px 16px!important;align-items:stretch}
.pp-msum{display:flex;flex-direction:column;gap:8px}
.pp-module .pp-stats{gap:6px}
.pp-module .pp-stat{padding:6px 10px;border-radius:10px}
.pp-module .pp-stat::before{display:none}
.pp-module .pp-stat span{min-height:0;font-size:.68rem}
.pp-module .pp-stat b{font-size:1.2rem;line-height:1.15}
.pp-module .pp-rings{display:flex;gap:6px}
.pp-module .pp-rcard{flex:1;padding:6px 4px;border-radius:10px;gap:2px}
.pp-module .pp-ringbox,.pp-module .pp-ringbox svg{width:52px;height:52px}
.pp-module .pp-ringbox b{font-size:.8rem}
.pp-module .pp-rcard>span{font-size:.65rem;text-align:center;line-height:1.2}
.pp-mright{min-width:0;display:flex;flex-direction:column}
.pp-module .pp-steps-title{margin:0 0 8px;font-size:.68rem}
.pp-module .pp-steps{grid-template-columns:repeat(auto-fit,minmax(min(190px,100%),1fr));gap:8px;flex:1;align-content:start}
.pp-module .pp-step{padding:9px 10px;border-radius:12px}
.pp-module .pp-step-head{margin-bottom:5px}
.pp-module .pp-step-cells{margin-bottom:5px}
.pp-module .pp-step-cells b{font-size:.9rem;line-height:1.2}
.pp-module .pp-sb p{margin:0 0 2px;font-size:.7rem}
.pp-module .pp-sb{margin-top:3px}
.pp-module .pp-tr{height:5px}
@container ppcard (max-width:640px){.pp-mbody{grid-template-columns:minmax(0,1fr)!important}}
@container ppcard (max-width:480px){
  .pp-mbody{padding:10px 12px!important}
  .pp-msum .pp-stats{grid-template-columns:repeat(2,minmax(0,1fr))}
  .pp-module .pp-steps{grid-template-columns:minmax(0,1fr)}
}
.pp-steps-title{margin:18px 0 10px;font-size:.78rem;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:var(--mute)}
.pp-steps{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(250px,100%),1fr));gap:12px}
.pp-step{border:1px solid var(--line);background:var(--soft);border-radius:14px;padding:12px}
.pp-step-head{display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px}
.pp-step-head b{font-size:.85rem;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.pp-open.sm{width:auto;display:inline-block;padding:3px 10px;font-size:.7rem;border-radius:8px}
.pp-step-cells{display:grid;grid-template-columns:repeat(4,1fr);gap:4px;text-align:center;margin-bottom:8px}
.pp-step-cells span{display:block;font-size:.65rem;color:var(--mute)}
.pp-step-cells b{font-size:.95rem}
.pp-step-cells .bad b{color:var(--warn)}
.pp-step-cells .ok b{color:#1a8f55}
.pp-holidays{margin-top:14px}
.pp-hlist{list-style:none;margin:0;padding:10px 14px;display:grid;grid-template-columns:repeat(auto-fill,minmax(min(260px,100%),1fr));gap:10px}
.pp-hlist li{display:flex;gap:12px;align-items:center;border:1px solid var(--line);border-radius:14px;padding:10px;background:var(--soft)}
.pp-hdate{width:48px;flex:none;text-align:center;border-radius:10px;background:var(--grad);color:#fff;padding:5px 0}
.pp-hdate b{display:block;font-size:1.1rem;line-height:1}
.pp-hdate span{font-size:.65rem;text-transform:uppercase}
.pp-hmain{min-width:0}
.pp-hmain b{display:block;font-size:.85rem;overflow-wrap:anywhere}
.pp-hmain small{color:var(--mute);font-size:.72rem}
.pp-empty{grid-column:1/-1;padding:40px;text-align:center;color:var(--mute);
  border:1px dashed var(--line);border-radius:20px;background:var(--panel)}

/* card */
.pp-card{border:1px solid var(--line);background:var(--panel);border-radius:20px;overflow:hidden;
  display:flex;flex-direction:column;box-shadow:0 8px 28px rgba(55,90,200,.09)}
.pp-chead{display:flex;align-items:center;gap:14px;padding:18px 20px;border-bottom:1px solid var(--line);
  background:linear-gradient(90deg,#eef2ff,#effbfe)}
.pp-mark{width:46px;height:46px;border-radius:50%;background:var(--grad);color:#fff;font-weight:700;
  font-size:1.2rem;display:grid;place-items:center;flex:none}
.pp-chead h3{font-weight:700;font-size:1.15rem;line-height:1.1;margin:0}
.pp-chead small{color:var(--mute);font-size:.82rem}
.pp-cbody{padding:18px 20px;display:flex;flex-direction:column;gap:16px}
.pp-stats{display:grid;grid-template-columns:1fr 1fr;gap:12px}
.pp-stat{position:relative;border:1px solid transparent;border-radius:14px;padding:12px 44px 10px 14px;background:var(--tint)}
.pp-stat span{display:block;color:#47516e;font-weight:500;font-size:.76rem;line-height:1.3;min-height:2.6em}
.pp-stat b{display:block;font-weight:700;font-size:1.75rem;line-height:1.2;color:var(--c)}
.pp-stat::before{content:"";position:absolute;top:10px;right:10px;width:28px;height:28px;border-radius:9px;background:#fff}
.pp-stat:nth-child(1){--c:#3552d6;--tint:#eef1ff}
.pp-stat:nth-child(2){--c:#8a5a00;--tint:#fff6e0}
.pp-stat:nth-child(3){--c:#0b6f8a;--tint:#e6f8fc}
.pp-stat:nth-child(4){--c:#16754a;--tint:#eaf8f1}
.pp-stat:nth-child(4).bad{--c:#b8342b;--tint:#ffeeec;border-color:#f1b8b3}
.pp-rings{display:grid;grid-template-columns:1fr 1fr;gap:12px}
.pp-rcard{border:1px solid var(--line);border-radius:14px;padding:14px 8px;background:#fff;
  display:flex;flex-direction:column;align-items:center;text-align:center;gap:8px}
.pp-ringbox{position:relative;width:80px;height:80px}
.pp-ringbox svg{width:80px;height:80px;transform:rotate(-90deg)}
.pp-ringbox .t{fill:none;stroke:var(--bar);stroke-width:6}
.pp-ringbox .f{fill:none;stroke:var(--blue);stroke-width:6;stroke-linecap:round}
.pp-ringbox[data-i="1"] .f{stroke:var(--sky)}
.pp-ringbox b{position:absolute;inset:0;display:grid;place-items:center;font-weight:700;font-size:1.1rem}
.pp-rcard>span{color:var(--mute);font-weight:500;font-size:.76rem}
.pp-sb p{display:flex;justify-content:space-between;margin:0 0 4px;font-size:.78rem;color:var(--mute)}
.pp-sb p b{color:var(--ink);font-weight:600}
.pp-tr{height:6px;background:var(--bar);border-radius:4px;overflow:hidden}
.pp-tr i{display:block;height:100%;background:var(--grad)}
.pp-cfoot{padding:0 20px 20px;margin-top:auto}
.pp-open{display:block;width:100%;text-align:center;border:0;cursor:pointer;
  background:linear-gradient(135deg,#3552d6,#1f72d8);color:#fff;border-radius:99px;
  padding:12px 18px;font-weight:600;font-size:.95rem;transition:opacity .2s}
.pp-open:hover{opacity:.88}
.pp-open:disabled{opacity:.55;cursor:default}

/* lower section: recent tasks + quick actions */
.pp-lower{align-items:start;display:grid;grid-template-columns:minmax(0,1.6fr) minmax(0,1fr);gap:14px;margin-top:14px}
.pp-panel{border:1px solid var(--line);background:var(--panel);border-radius:20px;
  box-shadow:0 8px 28px rgba(55,90,200,.09);overflow:hidden;display:flex;flex-direction:column}
.pp-panel-head{padding:10px 16px;border-bottom:1px solid var(--line);
  background:linear-gradient(90deg,#eef2ff,#effbfe)}
.pp-panel-head h3{margin:0;font-weight:700;font-size:1rem;color:var(--ink)}
.pp-panel-head span{font-size:.8rem;color:var(--mute)}
.pp-empty-sm{padding:14px 16px;text-align:center;color:var(--mute);font-size:.9rem}
.pp-list{list-style:none;margin:0;padding:6px}
.pp-li{display:flex;align-items:center;gap:12px;padding:12px 14px;border-radius:14px;cursor:pointer;transition:background .15s}
.pp-li:hover{background:var(--soft)}
.pp-dot{width:10px;height:10px;border-radius:50%;flex:none;background:var(--deep)}
.pp-dot.checklist{background:#0b6f8a}.pp-dot.delegation{background:#8a5a00}
.pp-li-main{flex:1;min-width:0}
.pp-li-main b{display:block;font-weight:600;font-size:.9rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.pp-li-main small{display:flex;align-items:center;gap:8px;margin-top:4px}
.pp-tag{font-size:.68rem;font-weight:600;color:var(--deep);background:var(--bar);border-radius:99px;padding:2px 9px}
.pp-badge-st{font-size:.68rem;font-weight:600;border-radius:99px;padding:2px 9px}
.pp-badge-st.pend{color:#8a5a00;background:#fff6e0}
.pp-badge-st.prog{color:#3552d6;background:#eef1ff}
.pp-badge-st.issue{color:#b8342b;background:#ffeeec}
.pp-due{flex:none;font-size:.78rem;font-weight:600;color:var(--mute);white-space:nowrap}
.pp-due.over{color:#b8342b}
/* quick actions */
.pp-qgrid{display:grid;grid-template-columns:1fr 1fr;gap:12px;padding:14px}
.pp-qbtn{border:1px solid var(--line);background:var(--soft);border-radius:16px;padding:14px 12px;
  text-align:left;cursor:pointer;transition:transform .12s,box-shadow .15s;display:flex;flex-direction:column;gap:2px}
.pp-qbtn:hover{transform:translateY(-2px);box-shadow:0 8px 18px rgba(55,90,200,.14)}
.pp-qbtn b{font-weight:700;font-size:.9rem;color:var(--ink)}
.pp-qbtn small{font-size:.72rem;color:var(--mute)}
.pp-qico{width:34px;height:34px;border-radius:10px;display:grid;place-items:center;color:#fff;
  font-size:1.05rem;font-weight:700;margin-bottom:6px}
.pp-qico.a{background:linear-gradient(135deg,#4f6df5,#3552d6)}
.pp-qico.b{background:linear-gradient(135deg,#16a34a,#0b7a53)}
.pp-qico.c{background:linear-gradient(135deg,#8b5cf6,#6d28d9)}
.pp-qico.d{background:linear-gradient(135deg,#389cfb,#0b6f8a)}

/* leave application */
.pp-leave-btn{display:block;width:100%;margin:0 0 18px;border:0;cursor:pointer;border-radius:99px;
  padding:10px 16px;font:600 .9rem Montserrat,system-ui,sans-serif;color:#fff;
  background:linear-gradient(135deg,#f97316,#e11d48);box-shadow:0 6px 16px rgba(225,29,72,.22);transition:opacity .2s}
.pp-leave-btn:hover{opacity:.9}
.pp-leave-btn.sm{display:inline-block;width:auto;margin:0;padding:7px 14px;font-size:.8rem}
.pp-leaves{margin-top:14px}
.pp-leaves-head{display:flex;align-items:center;justify-content:space-between;gap:12px}
.pp-ltable{overflow-x:auto}
.pp-ltable table{width:100%;border-collapse:collapse;font-size:.85rem}
.pp-ltable th{text-align:left;font-size:.72rem;text-transform:uppercase;color:var(--mute);font-weight:600;
  padding:10px 14px;border-bottom:1px solid var(--line);white-space:nowrap}
.pp-ltable td{padding:10px 14px;border-bottom:1px solid var(--line);vertical-align:top;white-space:nowrap}
.pp-ltable td.pp-lreason{white-space:normal;max-width:260px}
.pp-lreason small{display:block;color:var(--mute);font-size:.72rem;margin-top:2px}
.pp-lst{font-size:.72rem;font-weight:600;border-radius:99px;padding:2px 10px}
.pp-lst.pending{color:#8a5a00;background:#fff6e0}
.pp-lst.approved{color:#16754a;background:#e5f8ee}
.pp-lst.rejected{color:#b8342b;background:#ffeeec}
.pp-lst.cancelled{color:#5d6783;background:#eef1f6}
.pp-lcancel{font:600 .72rem Montserrat,system-ui,sans-serif;color:#b8342b;background:#fff;
  border:1px solid #f1b8b3;border-radius:99px;padding:2px 10px;cursor:pointer}

@container ppmain (max-width:820px){.pp-lower{grid-template-columns:minmax(0,1fr)}}
@container pproot (max-width:900px){
  .pp-wrap{grid-template-columns:minmax(0,1fr)}
  .pp-aside.pp-sticky{position:relative;top:auto}
}
@container pproot (max-width:600px){
  .pp-aside{border-radius:20px;padding:0 16px 20px}
  .pp-cover{margin:0 -16px;height:90px}
  .pp-ring{width:132px;height:132px;margin-top:-50px}
  .pp-aside h1{font-size:1.3rem}
  .pp-main h2{font-size:1.25rem}
  .pp-li{padding:10px 8px;gap:8px}
  .pp-qgrid{padding:10px;gap:8px}
  .pp-hlist{padding:10px}
  .pp-leaves-head{flex-wrap:wrap}
  .pp-lrow{flex-wrap:wrap}
}
`;
