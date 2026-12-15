import { useEffect } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";

export const pctText = (v) => (v == null ? "—" : `${v}%`);

const AVATAR_TONES = ["bg-blue-600", "bg-indigo-600", "bg-sky-600", "bg-teal-600", "bg-violet-600", "bg-slate-700"];

export const initials = (name) =>
  String(name || "?")
    .replace(/[^A-Za-z0-9 ]/g, " ")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0].toUpperCase())
    .join("") || "?";

export const Avatar = ({ name, size = "md" }) => {
  const tone = AVATAR_TONES[String(name || "").length % AVATAR_TONES.length];
  const cls = size === "sm" ? "w-7 h-7 text-[10px]" : size === "lg" ? "w-14 h-14 text-lg" : "w-8 h-8 text-xs";
  return <span className={`${cls} ${tone} shrink-0 rounded-full text-white font-semibold flex items-center justify-center`}>{initials(name)}</span>;
};

/**
 * One percentage cell. Positive mode shows the "good" number (green when high);
 * negative mode shows its complement as a red negative ("-30%").
 */
export const PctCell = ({ good, bad, mode }) => {
  if (good == null) return <span className="text-slate-300">—</span>;
  if (mode === "negative") {
    return <span className={bad > 0 ? "text-rose-600 font-semibold" : "text-slate-500"}>{bad > 0 ? `-${bad}%` : "0%"}</span>;
  }
  const tone = good >= 90 ? "text-emerald-600" : good >= 60 ? "text-amber-600" : "text-rose-600";
  return <span className={`${tone} font-semibold`}>{good}%</span>;
};

const KPI_TONES = {
  blue: { border: "border-l-blue-500", text: "text-blue-700", icon: "bg-blue-50 text-blue-600" },
  indigo: { border: "border-l-indigo-500", text: "text-indigo-700", icon: "bg-indigo-50 text-indigo-600" },
  green: { border: "border-l-emerald-500", text: "text-emerald-700", icon: "bg-emerald-50 text-emerald-600" },
  orange: { border: "border-l-orange-500", text: "text-orange-600", icon: "bg-orange-50 text-orange-500" },
  red: { border: "border-l-rose-500", text: "text-rose-600", icon: "bg-rose-50 text-rose-500" },
  amber: { border: "border-l-amber-500", text: "text-amber-600", icon: "bg-amber-50 text-amber-500" },
  violet: { border: "border-l-violet-500", text: "text-violet-700", icon: "bg-violet-50 text-violet-600" },
  slate: { border: "border-l-slate-400", text: "text-slate-700", icon: "bg-slate-100 text-slate-500" },
};

export const KpiCard = ({ value, label, icon: Icon, tone = "blue", hint, title }) => {
  const t = KPI_TONES[tone];
  return (
    <div className={`bg-white border border-slate-200 border-l-4 ${t.border} rounded-xl p-4 shadow-sm min-w-0`} title={title}>
      <div className="flex items-start justify-between gap-2">
        <span className={`text-2xl font-bold tabular-nums ${t.text}`}>{value}</span>
        {Icon && (
          <span className={`w-8 h-8 rounded-lg flex items-center justify-center ${t.icon}`}>
            <Icon className="w-4 h-4" />
          </span>
        )}
      </div>
      <div className="flex items-end justify-between gap-2 mt-2">
        <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">{label}</span>
        {hint && <span className="text-[10px] text-slate-400 whitespace-nowrap">{hint}</span>}
      </div>
    </div>
  );
};

/** Full-screen modal rendered in a portal; Esc closes it. */
export const Modal = ({ onClose, children, wide = false }) => {
  // Esc is handled app-wide by utils/keyboardManager (it presses the data-modal-close button).
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [onClose]);
  return createPortal(
    <div data-modal className="fixed inset-0 z-[100] bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6" onMouseDown={onClose}>
      <div
        className={`bg-white rounded-2xl shadow-2xl w-full ${wide ? "max-w-7xl" : "max-w-5xl"} max-h-[92vh] flex flex-col overflow-hidden`}
        onMouseDown={(e) => e.stopPropagation()}
      >
        {children}
      </div>
    </div>,
    document.body
  );
};

export const ModalHeader = ({ eyebrow, title, subtitle, onClose, children }) => (
  <div className="px-6 pt-5 pb-4 border-b border-slate-100 flex items-start justify-between gap-4">
    <div className="min-w-0">
      {eyebrow && <div className="text-[10px] font-semibold uppercase tracking-widest text-slate-400">{eyebrow}</div>}
      <h2 className="text-lg font-semibold text-slate-900">{title}</h2>
      {subtitle && <p className="text-xs text-slate-500 mt-0.5">{subtitle}</p>}
    </div>
    <div className="flex items-center gap-2 shrink-0">
      {children}
      <button type="button" onClick={onClose} data-modal-close className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700" aria-label="Close">
        <X className="w-5 h-5" />
      </button>
    </div>
  </div>
);

export const SegToggle = ({ value, options, onChange }) => (
  <div className="inline-flex rounded-lg bg-slate-100 p-0.5">
    {options.map((o) => (
      <button
        key={o.value}
        type="button"
        onClick={() => onChange(o.value)}
        className={`px-3 py-1.5 text-xs font-semibold rounded-md transition ${
          value === o.value ? (o.activeClass || "bg-white text-slate-900 shadow-sm") : "text-slate-500 hover:text-slate-700"
        }`}
      >
        {o.label}
      </button>
    ))}
  </div>
);
