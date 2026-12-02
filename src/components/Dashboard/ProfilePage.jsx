"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import supabase from "../../supabaseClient";
import {
  fetchAllTasksWithSubtasks,
  fetchDelegatedTasks,
  fetchChecklistTasks,
  fetchWeeklyCalls,
  fetchMISOccurrences,
} from "../../services/schemaApi";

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

function SystemCard({ sys }) {
  const d = pct(sys.done, sys.total);
  const o = pct(sys.onTime, sys.total);
  return (
    <article className="pp-card">
      <div className="pp-chead">
        <div className="pp-mark">{esc(sys.name[0])}</div>
        <div>
          <h3>{sys.name}</h3>
          <small>{sys.subtitle}</small>
        </div>
      </div>
      <div className="pp-cbody">
        <div className="pp-stats">
          <div className="pp-stat">
            <span>Total task</span>
            <b>{sys.total}</b>
          </div>
          <div className="pp-stat">
            <span>Total pending</span>
            <b>{sys.pending}</b>
          </div>
          <div className="pp-stat">
            <span>Today pending</span>
            <b>{sys.today}</b>
          </div>
          <div className={`pp-stat ${sys.overdue > 0 ? "bad" : ""}`}>
            <span>Overdue pending</span>
            <b>{sys.overdue}</b>
          </div>
        </div>
        <div className="pp-rings">
          <Ring value={d} label="Total done %" index={0} />
          <Ring value={o} label="Total done % on time" index={1} />
        </div>
      </div>
      <div className="pp-cfoot">
        <button
          type="button"
          className="pp-open"
          onClick={sys.onOpen}
          disabled={!sys.onOpen}
        >
          Open module
        </button>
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
  const [systems, setSystems] = useState([]);
  const [recent, setRecent] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showPass, setShowPass] = useState(false);
  const [photo, setPhoto] = useState(SAMPLE_PHOTO);
  const [photoMsg, setPhotoMsg] = useState("");
  const fileRef = useRef(null);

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
            .select("id, username, password, name, role, company_name, created_at, photo_url");
          q = userId ? q.eq("id", userId) : q.eq("username", username || user?.username);
          const { data } = await q.maybeSingle();
          prof = data || null;
        } catch {
          /* ignore */
        }
        if (!cancelled) setProfile(prof);

        /* --- task systems (each isolated so one failure doesn't blank the page) --- */
        const next = [];
        const recentItems = [];

        /* 1. Party System Tasks (all user_tasks + task_subtasks assigned to this member till date) */
        try {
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

        /* 1b. Weekly Calls assigned to this member (all occurrences till date) */
        try {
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
        try {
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
        try {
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
        try {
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

        if (!cancelled) {
          setSystems(next);
          setRecent(recentItems.slice(0, 6));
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

  const totals = systems.reduce(
    (a, s) => ({
      total: a.total + s.total,
      pending: a.pending + s.pending,
      overdue: a.overdue + s.overdue,
    }),
    { total: 0, pending: 0, overdue: 0 }
  );

  return (
    <div className="pp-root">
      <style>{PP_CSS}</style>

      <div className="pp-wrap">
        {/* ------- sidebar profile card ------- */}
        <aside className="pp-aside">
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
              : `${systems.length} active system${
                  systems.length === 1 ? "" : "s"
                } · ${totals.total} total till date · ${totals.pending} pending · ${
                  totals.overdue
                } overdue`}
          </p>

          <section className="pp-grid">
            {loading && systems.length === 0 ? (
              <div className="pp-empty">Fetching your systems…</div>
            ) : systems.length === 0 ? (
              <div className="pp-empty">No task systems assigned to you yet.</div>
            ) : (
              systems.map((s) => <SystemCard key={s.name} sys={s} />)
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
        </main>
      </div>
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
.pp-root *{box-sizing:border-box}
.pp-wrap{display:grid;grid-template-columns:330px 1fr;gap:clamp(18px,2.5vw,36px);align-items:start}

/* aside */
.pp-aside{position:sticky;top:8px;border:1px solid var(--line);background:var(--panel);
  border-radius:28px;padding:0 24px 28px;text-align:center;overflow:hidden;
  box-shadow:0 8px 28px rgba(55,90,200,.09)}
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
.pp-aside h1{font-weight:700;font-size:1.5rem;line-height:1.1;margin:0 0 4px}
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
.pp-dl dt{color:var(--mute)}
.pp-dl dd{margin:0;text-align:right;font-weight:500;word-break:break-word}

/* main */
.pp-main h2{font-weight:700;font-size:1.5rem;color:var(--deep);margin:0 0 4px}
.pp-sub{margin:0 0 20px;color:var(--mute)}
.pp-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(340px,100%),1fr));gap:20px}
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
.pp-lower{display:grid;grid-template-columns:1.6fr 1fr;gap:20px;margin-top:20px}
.pp-panel{border:1px solid var(--line);background:var(--panel);border-radius:20px;
  box-shadow:0 8px 28px rgba(55,90,200,.09);overflow:hidden;display:flex;flex-direction:column}
.pp-panel-head{padding:16px 20px;border-bottom:1px solid var(--line);
  background:linear-gradient(90deg,#eef2ff,#effbfe)}
.pp-panel-head h3{margin:0;font-weight:700;font-size:1.1rem;color:var(--ink)}
.pp-panel-head span{font-size:.8rem;color:var(--mute)}
.pp-empty-sm{padding:28px 20px;text-align:center;color:var(--mute);font-size:.9rem}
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

@media (max-width:1100px){.pp-lower{grid-template-columns:1fr}}
@media (max-width:900px){
  .pp-wrap{grid-template-columns:1fr}
  .pp-aside{position:static}
  .pp-grid{grid-template-columns:1fr}
}
`;
