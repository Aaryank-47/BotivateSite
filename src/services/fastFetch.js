// ============================================================================
// fastFetch.js — the fetch every Supabase call goes through (see supabaseClient.js)
//
// 1. In-flight de-duplication: the sidebar, the page and its widgets often ask for the
//    exact same rows at the same moment. Identical GET/HEAD requests share one network call.
// 2. Short-lived response cache (CACHE_TTL_MS): switching tabs / re-mounting a page serves
//    the last response instantly instead of waiting on the network again.
// 3. Safe invalidation: ANY write (POST / PATCH / PUT / DELETE, incl. RPCs and edge functions)
//    clears the whole cache, before it is sent and again after it finishes, so a page
//    always re-reads fresh rows after a save. A read that started before a write is never
//    stored (generation check), so stale rows can't sneak back in.
//
// Only Supabase REST reads (/rest/v1/) are cached; auth, storage and functions pass through.
// ============================================================================

const CACHE_TTL_MS = 20_000; // other users' edits show up within this window
const MAX_ENTRIES = 300;

const cache = new Map(); // key -> { at, status, statusText, headers, body }
const inflight = new Map(); // key -> Promise<snapshot>
let generation = 0;

const nativeFetch = (...args) => globalThis.fetch(...args);

const methodOf = (input, init) =>
  String(init?.method || (typeof input === "object" && input?.method) || "GET").toUpperCase();

const urlOf = (input) => (typeof input === "string" ? input : input?.url || String(input));

// The headers that change what PostgREST returns are part of the key.
const KEY_HEADERS = ["range", "prefer", "accept", "accept-profile", "authorization", "apikey"];
const keyOf = (method, url, init) => {
  const h = new Headers(init?.headers || {});
  return `${method} ${url} ${KEY_HEADERS.map((k) => h.get(k) || "").join("|")}`;
};

const toResponse = (snap) =>
  new Response(snap.body, {
    status: snap.status,
    statusText: snap.statusText,
    headers: snap.headers,
  });

/** Clears every cached read. Call it after changing data outside Supabase, if ever needed. */
export const invalidateQueryCache = () => {
  generation += 1;
  cache.clear();
  inflight.clear();
};

const isCacheableRead = (method, url) =>
  (method === "GET" || method === "HEAD") && url.includes("/rest/v1/");

export const fastFetch = async (input, init) => {
  const method = methodOf(input, init);
  const url = urlOf(input);

  // Writes: drop the cache before and after, then pass straight through.
  if (method !== "GET" && method !== "HEAD") {
    invalidateQueryCache();
    try {
      return await nativeFetch(input, init);
    } finally {
      invalidateQueryCache();
    }
  }

  if (!isCacheableRead(method, url) || typeof input !== "string") {
    return nativeFetch(input, init);
  }

  const key = keyOf(method, url, init);
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) return toResponse(hit);

  let pending = inflight.get(key);
  if (!pending) {
    const gen = generation;
    // The shared request is not tied to one caller's abort signal.
    const { signal: _signal, ...shared } = init || {};
    pending = (async () => {
      const res = await nativeFetch(input, shared);
      const snap = {
        at: Date.now(),
        status: res.status,
        statusText: res.statusText,
        headers: [...res.headers.entries()],
        body: method === "HEAD" ? null : await res.text(),
      };
      if (res.ok && gen === generation) {
        if (cache.size >= MAX_ENTRIES) cache.delete(cache.keys().next().value);
        cache.set(key, snap);
      }
      return snap;
    })().finally(() => {
      if (inflight.get(key) === pending) inflight.delete(key);
    });
    inflight.set(key, pending);
  }
  return toResponse(await pending);
};

export default fastFetch;
