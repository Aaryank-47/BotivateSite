import { useCallback, useEffect, useMemo, useState } from "react";
import toast from "react-hot-toast";
import { buildWorkItems, countItems, groupByOwner, listAssigned } from "./misCalc";
import { fetchMisPeople, fetchMisSources } from "./misApi";

const FULL_ACCESS_ROLES = ["admin", "superadmin"];

/** Work data shared by the MIS Dashboard and History pages. Non-admins only get their own. */
export default function useMisData({ user, userRole, userFilterData }) {
  const role = String(userRole || user?.role || "").toLowerCase();
  const fullAccess = FULL_ACCESS_ROLES.includes(role);
  const myId = Number(userFilterData?.userId ?? user?.userId ?? user?.id) || null;

  const [people, setPeople] = useState([]);
  const [items, setItems] = useState([]);
  const [warnings, setWarnings] = useState([]);
  const [assignments, setAssignments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadedAt, setLoadedAt] = useState(null);

  // Load all work sources once (filters are applied in memory)
  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [ppl, src] = await Promise.all([fetchMisPeople(), fetchMisSources({ onlyUserId: fullAccess ? null : myId })]);
      const now = new Date();
      setPeople(fullAccess ? ppl : ppl.filter((p) => p.id === myId));
      setItems(buildWorkItems(src, now));
      setWarnings(src.warnings);
      setAssignments(src.assignments);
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

  const itemsByOwner = useMemo(() => groupByOwner(items), [items]);

  const assignedByOwner = useMemo(() => groupByOwner(assignments), [assignments]);

  /** Rows (one per person) for any window — used live, for snapshots and auto-submit. */
  const rowsFor = useCallback(
    (f, t) => {
      const now = loadedAt || new Date();
      return people.map((p) => ({
        ...p,
        ...countItems(itemsByOwner.get(p.id) || [], f, t, now),
        assigned: listAssigned(assignedByOwner.get(p.id) || [], f, t),
      }));
    },
    [people, itemsByOwner, assignedByOwner, loadedAt]
  );

  return { fullAccess, myId, people, itemsByOwner, warnings, loading, loadedAt, load, rowsFor };
}
