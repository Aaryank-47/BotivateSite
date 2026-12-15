import { useEffect, useRef, useState } from "react";
import { Layers, Search, X, ChevronDown } from "lucide-react";
import { searchSystems } from "../PCPage/pcData";

/**
 * Optional, searchable system selector (2800+ systems, so it searches the DB as you type).
 * value: { id, name, party } | null
 */
export default function SystemPicker({ value, onChange, accent = "indigo", label = "System", hint = "Optional — links this task to a client system for system-wise reports" }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [options, setOptions] = useState([]);
  const [loading, setLoading] = useState(false);
  const boxRef = useRef(null);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    const t = setTimeout(async () => {
      try {
        const rows = await searchSystems(query);
        if (!cancelled) setOptions(rows);
      } catch (e) {
        console.warn("system search:", e?.message);
        if (!cancelled) setOptions([]);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [open, query]);

  useEffect(() => {
    const onDoc = (e) => {
      if (boxRef.current && !boxRef.current.contains(e.target)) setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, []);

  const ring = accent === "emerald" ? "focus:ring-emerald-500/40" : "focus:ring-indigo-500/40";

  return (
    <div ref={boxRef} className="relative">
      <label className="mb-1.5 flex items-center gap-1.5 text-sm font-medium text-slate-700">
        <Layers className="h-3.5 w-3.5 text-slate-400" />
        {label} <span className="text-xs font-normal text-slate-400">(optional)</span>
      </label>
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className={`flex w-full items-center justify-between rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-left text-sm outline-none transition hover:border-slate-300 focus:ring-2 ${ring}`}
      >
        {value ? (
          <span className="truncate text-slate-800">
            {value.name}
            {value.party && <span className="text-slate-400"> · {value.party}</span>}
          </span>
        ) : (
          <span className="text-slate-400">Select system</span>
        )}
        <span className="flex items-center gap-1">
          {value && (
            <span
              role="button"
              tabIndex={0}
              aria-label="Clear system"
              onClick={(e) => {
                e.stopPropagation();
                onChange(null);
              }}
              className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
            >
              <X className="h-3.5 w-3.5" />
            </span>
          )}
          <ChevronDown className="h-4 w-4 text-slate-400" />
        </span>
      </button>
      {hint && <p className="mt-1 text-[11px] text-slate-400">{hint}</p>}

      {open && (
        <div data-kbd-menu className="absolute z-30 mt-1 w-full overflow-hidden rounded-xl border border-slate-200 bg-white shadow-lg">
          <div className="relative border-b border-slate-100 p-2">
            <Search className="absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search system name…"
              className="w-full rounded-lg border border-slate-200 py-1.5 pl-8 pr-2 text-sm outline-none focus:border-slate-300"
            />
          </div>
          <ul className="max-h-60 overflow-y-auto py-1">
            {loading && <li className="px-3 py-2 text-xs text-slate-400">Searching…</li>}
            {!loading && options.length === 0 && <li className="px-3 py-2 text-xs text-slate-400">No system found</li>}
            {!loading &&
              options.map((s) => {
                const party = s.company?.company_name || s.company?.name || "";
                return (
                  <li key={s.id}>
                    <button
                      type="button"
                      data-kbd-option
                      onClick={() => {
                        onChange({ id: s.id, name: s.name, party });
                        setOpen(false);
                        setQuery("");
                      }}
                      className={`w-full px-3 py-2 text-left text-sm hover:bg-slate-50 ${value?.id === s.id ? "bg-slate-50 font-semibold" : ""}`}
                    >
                      <span className="text-slate-800">{s.name}</span>
                      {party && <span className="block text-xs text-slate-500">{party}</span>}
                    </button>
                  </li>
                );
              })}
          </ul>
        </div>
      )}
    </div>
  );
}
