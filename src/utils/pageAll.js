// PostgREST returns at most 1000 rows per response, so big tables are read in pages.
// Pages used to be fetched one after another (9 round trips for ~9k tasks = ~5 s).
// Here the first page is fetched alone (most tables fit in it: 1 round trip, no waste);
// if it is full, the rest are fetched PARALLEL_PAGES at a time, so ~9k rows take 2 round trips.

export const PAGE_SIZE = 1000;
const PARALLEL_PAGES = 8;

/**
 * `buildQuery()` must return a fresh query with a deterministic `.order()` and no range/limit.
 * Resolves to `{ data, error }` like a single Supabase query (rows in page order).
 */
export const pageAllRows = async (buildQuery, pageSize = PAGE_SIZE) => {
  const pageAt = (i) => buildQuery().range(i * pageSize, i * pageSize + pageSize - 1);

  const first = await pageAt(0);
  if (first.error) return { data: null, error: first.error };
  const rows = [...(first.data || [])];
  if (!first.data || first.data.length < pageSize) return { data: rows, error: null };

  for (let next = 1; ; next += PARALLEL_PAGES) {
    const batch = await Promise.all(
      Array.from({ length: PARALLEL_PAGES }, (_, k) => pageAt(next + k))
    );
    for (const res of batch) {
      if (res.error) return { data: null, error: res.error };
      rows.push(...(res.data || []));
    }
    const last = batch[batch.length - 1];
    if (!last.data || last.data.length < pageSize) break;
  }
  return { data: rows, error: null };
};

/** Same as pageAllRows but returns the rows and throws on error. */
export const pageAllOrThrow = async (buildQuery, pageSize = PAGE_SIZE) => {
  const { data, error } = await pageAllRows(buildQuery, pageSize);
  if (error) throw error;
  return data;
};
