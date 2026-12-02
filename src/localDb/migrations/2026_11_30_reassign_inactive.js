const FLAG = "migration_2026_11_30_reassign_inactive_done";
const DB_KEY = "botivate_localdb_v1";

export function runReassignInactiveMigration() {
  try {
    if (localStorage.getItem(FLAG) === "1") return;

    // This migration only patches the localStorage-backed demo DB. When the app
    // is connected to remote Supabase, that local copy is not the live data, so
    // there is nothing to migrate here — mark it done instead of retrying forever.
    const usingRemote = Boolean(import.meta.env.VITE_SUPABASE_URL && import.meta.env.VITE_SUPABASE_ANON_KEY);
    if (usingRemote) {
      localStorage.setItem(FLAG, "1");
      return;
    }

    const raw = localStorage.getItem(DB_KEY);
    if (!raw) return;
    const db = JSON.parse(raw);
    const users = db.tables?.users || [];
    const tasks = db.tables?.user_tasks || [];

    const findLike = (needle) => {
      const n = needle.trim().toLowerCase();
      return users.find(u =>
        String(u.name || "").trim().toLowerCase() === n ||
        String(u.username || "").trim().toLowerCase() === n
      ) || users.find(u =>
        String(u.name || "").toLowerCase().includes(n) ||
        String(u.username || "").toLowerCase().includes(n)
      );
    };

    const pratap = findLike("pratap");
    const mihir  = findLike("mihir");
    const yuvraj = findLike("yuvraj");
    const rudra  = findLike("rudra");
    const dipak  = findLike("dipak");

    if (!rudra || !dipak) {
      console.warn("[migration] Rudra/Dipak not found — skipping", { rudra, dipak });
      // Target users don't exist in this DB, so the migration can never apply;
      // record it as done so it doesn't re-run (and re-warn) on every page load.
      localStorage.setItem(FLAG, "1");
      return;
    }

    const nutech = users.find(u =>
      u.role === "company" &&
      (String(u.company_name || "").toLowerCase().includes("nutech") ||
       String(u.name || "").toLowerCase().includes("nutech"))
    );

    const isPending = (t) => {
      const s = String(t.status || "").toLowerCase();
      return s === "pending" || s === "open" || s === "in progress";
    };

    const nowIso = new Date().toISOString();
    let nNutech = 0, nPratap = 0, nYuvraj = 0;

    for (const t of tasks) {
      if (!isPending(t)) continue;

      if (nutech && String(t.company_id) === String(nutech.id)) {
        if (t.assigned_member_1) t.assigned_member_1 = rudra.id;
        if (t.assigned_member_2) t.assigned_member_2 = rudra.id;
        if (mihir && String(t.taken_from) === String(mihir.id)) t.taken_from = rudra.id;
        t.updated_at = nowIso;
        nNutech++;
        continue;
      }

      if (pratap) {
        let hit = false;
        if (String(t.assigned_member_1) === String(pratap.id)) { t.assigned_member_1 = dipak.id; hit = true; }
        if (String(t.assigned_member_2) === String(pratap.id)) { t.assigned_member_2 = dipak.id; hit = true; }
        if (String(t.taken_from)        === String(pratap.id)) { t.taken_from        = dipak.id; hit = true; }
        if (hit) { t.updated_at = nowIso; nPratap++; continue; }
      }

      if (yuvraj) {
        const owned =
          String(t.assigned_member_1) === String(yuvraj.id) ||
          String(t.assigned_member_2) === String(yuvraj.id) ||
          String(t.taken_from)        === String(yuvraj.id);
        if (owned) {
          t.status = "Completed";
          t.completed_at = nowIso;
          t.updated_at = nowIso;
          nYuvraj++;
        }
      }
    }

    localStorage.setItem(DB_KEY, JSON.stringify(db));
    localStorage.setItem(FLAG, "1");
    console.log("[migration] reassign inactive done:", { nNutech, nPratap, nYuvraj });
  } catch (e) {
    console.error("[migration] failed:", e);
  }
}
