import { useEffect, useState } from "react";
import { Keyboard, X } from "lucide-react";
import { installKeyboardManager } from "../utils/keyboardManager";

const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform || "");
const MOD = isMac ? "⌘" : "Ctrl";

const GROUPS = [
  {
    title: "Pop-ups & forms",
    items: [
      [["Esc"], "Close the pop-up"],
      [["Enter"], "Submit the form (from any field)"],
      [[MOD, "Enter"], "Submit from anywhere, even a long text box"],
      [[MOD, "S"], "Save / submit the pop-up"],
      [["Tab"], "Next field (stays inside the pop-up)"],
      [["Shift", "Tab"], "Previous field"],
    ],
  },
  {
    title: "Dropdowns",
    items: [
      [["↑", "↓"], "Move through the options"],
      [["Enter"], "Pick the highlighted option (does not submit the form)"],
      [["Esc"], "Close only the dropdown"],
      [["Type"], "Filter the list, Enter picks the first match"],
    ],
  },
  {
    title: "Tables",
    items: [
      [["↑", "↓"], "Highlight previous / next row (or j / k)"],
      [["Enter"], "Open the highlighted row (or o)"],
      [["Space"], "Tick the row's checkbox (or x)"],
      [["Home", "End"], "First / last row"],
      [["PgUp", "PgDn"], "Jump 10 rows"],
      [["←", "→"], "Scroll the table sideways"],
      [["[", "]"], "Previous / next page"],
      [["t"], "Switch to the next table on the page"],
      [["Esc"], "Clear the row highlight"],
    ],
  },
  {
    title: "Anywhere",
    items: [
      [["/"], "Jump to the search box"],
      [["?"], "Show this list"],
      [["Esc"], "Leave the current text box"],
    ],
  },
];

const Kbd = ({ children }) => (
  <kbd className="inline-flex min-w-[1.6rem] items-center justify-center rounded-md border border-gray-300 border-b-2 bg-gray-50 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-gray-700">
    {children}
  </kbd>
);

/** Installs the app-wide keyboard manager and shows the shortcut list on "?". */
export default function KeyboardShortcuts() {
  const [open, setOpen] = useState(false);

  useEffect(() => installKeyboardManager(), []);

  useEffect(() => {
    const toggle = () => setOpen((o) => !o);
    window.addEventListener("kbd:help", toggle);
    return () => window.removeEventListener("kbd:help", toggle);
  }, []);

  if (!open) return null;

  return (
    <div
      data-modal
      className="fixed inset-0 z-[2000] flex items-center justify-center bg-black/50 p-4"
      onClick={(e) => e.target === e.currentTarget && setOpen(false)}
    >
      <div
        role="dialog"
        aria-label="Keyboard shortcuts"
        className="flex max-h-[88vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-gray-200 px-5 py-3">
          <h2 className="flex items-center gap-2 text-base font-semibold text-gray-900">
            <Keyboard className="h-5 w-5 text-indigo-600" /> Keyboard shortcuts
          </h2>
          <button
            type="button"
            data-modal-close
            aria-label="Close"
            onClick={() => setOpen(false)}
            className="rounded-lg p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-600"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="grid gap-x-8 gap-y-5 overflow-y-auto px-5 py-4 sm:grid-cols-2">
          {GROUPS.map((g) => (
            <section key={g.title}>
              <h3 className="mb-2 text-xs font-bold uppercase tracking-wider text-gray-500">{g.title}</h3>
              <ul className="space-y-1.5">
                {g.items.map(([keys, desc]) => (
                  <li key={desc} className="flex items-center justify-between gap-3 text-sm text-gray-700">
                    <span>{desc}</span>
                    <span className="flex shrink-0 items-center gap-1">
                      {keys.map((k, i) => (
                        <Kbd key={i}>{k}</Kbd>
                      ))}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
        <p className="border-t border-gray-100 bg-gray-50 px-5 py-2 text-xs text-gray-500">
          Press <Kbd>?</Kbd> any time (outside a text box) to open this list.
        </p>
      </div>
    </div>
  );
}
