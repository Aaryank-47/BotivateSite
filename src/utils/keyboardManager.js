/**
 * App-wide keyboard control, installed once from <KeyboardShortcuts />.
 *
 * Works on the DOM instead of per-component code, so every pop-up in the app gets it:
 *
 *   Pop-ups (anything matching OVERLAY_SEL: [data-modal], role="dialog", or a `fixed inset-0` layer)
 *     Esc            close the top-most pop-up (its [data-modal-close] / X / Cancel button, else backdrop)
 *     Enter          submit it, when the cursor is in one of its fields
 *     Ctrl/⌘+Enter   submit it from anywhere inside, even a textarea
 *     Ctrl/⌘+S       same as Ctrl+Enter
 *     Tab            focus stays inside the pop-up; focus goes back where it was when it closes
 *
 *   Dropdown menus marked [data-kbd-menu] (options: [data-kbd-option], else the menu's buttons)
 *     ↑ ↓ Home End   move the highlight      Enter  pick it      Esc  close the menu only
 *
 *   Tables (the one last clicked, else the first one visible)
 *     ↑ ↓ / j k      move the row highlight  PgUp PgDn Home End  jump
 *     Enter / o      open the row             Space / x           tick the row's checkbox
 *     ← →            scroll sideways          [ ]                 previous / next page
 *     t              next table on the page   Esc                 clear the highlight
 *
 *   Anywhere: "/" focus the search box, "?" show the shortcut list.
 *
 * Dropdowns win over pop-ups: a keydown listener in the capture phase notes whether a dropdown,
 * listbox or date picker was open *before* any component handled the key, so the Enter/Esc that
 * picks or closes a dropdown option never also submits or closes the pop-up around it. Components
 * that handle a key themselves call e.preventDefault(), and everything here skips prevented keys.
 *
 * Opt-outs / hints for markup:
 *   data-modal           mark a pop-up root          data-kbd-ignore    never treat as a pop-up
 *   data-modal-close     the button Esc presses      data-modal-submit  the button Enter presses
 *   data-kbd-menu        a dropdown panel            data-kbd-option    an option inside it
 *   data-kbd-row-open    the button Enter presses on a table row
 *   data-kbd-prev-page / data-kbd-next-page  pagination buttons for [ and ]
 */

const OVERLAY_SEL = '[data-modal], [role="dialog"][aria-modal="true"], .fixed.inset-0';
const MENU_SEL = "[data-kbd-menu]";
const POPUP_SEL =
  '[role="listbox"], [data-kbd-menu], .react-datepicker-popper, .react-datepicker__portal';
const FOCUSABLE_SEL = [
  "a[href]",
  "button:not([disabled])",
  'input:not([disabled]):not([type="hidden"])',
  "select:not([disabled])",
  "textarea:not([disabled])",
  '[tabindex]:not([tabindex="-1"])',
  '[contenteditable="true"]',
].join(",");
const FIELD_SEL = 'input:not([type="hidden"]):not([disabled]), select:not([disabled]), textarea:not([disabled])';

const TEXT_INPUT_TYPES = new Set([
  "", "text", "search", "email", "tel", "url", "password", "number",
  "date", "datetime-local", "month", "week", "time",
]);
// Input types where the browser itself submits the form on Enter (if it has a submit button).
const NATIVE_SUBMIT_TYPES = new Set([...TEXT_INPUT_TYPES, "checkbox", "radio", "range", "color"]);
const NON_FIELD_INPUT_TYPES = new Set(["button", "submit", "reset", "image", "file"]);

const CLOSE_LABEL_RE = /^(close|cancel|dismiss)/;
const CLOSE_TEXT_RE = /^(close|cancel|dismiss|no|not now|×|✕|✖|x)\b/;
const PRIMARY_RE =
  /^(save|submit|create|add|update|confirm|send|apply|assign|approve|transfer|continue|next|proceed|post|upload|import|generate|log ?in|sign ?in|register|reassign|schedule|book|done|ok|okay|yes|mark|publish|verify|finish|complete|great|got it)/;
const DANGER_RE = /^(delete|remove|reject|deactivate|disable|archive|discard|clear|reset)/;
const OPEN_ROW_RE = /^(view|open|details?|show|see|expand)\b/;

/* ------------------------------------------------------------------ helpers */

const isVisible = (el) => {
  if (!el || !el.isConnected) return false;
  const r = el.getBoundingClientRect();
  if (r.width === 0 && r.height === 0) return false;
  const cs = getComputedStyle(el);
  return cs.visibility !== "hidden" && cs.display !== "none";
};

const tagOf = (el) => (el && el.tagName ? el.tagName.toLowerCase() : "");

const isTextField = (el) => {
  const tag = tagOf(el);
  if (tag === "textarea") return true;
  if (tag !== "input") return false;
  return TEXT_INPUT_TYPES.has((el.getAttribute("type") || "").toLowerCase());
};

/** Anything the user types into or picks from - keys typed there belong to the field. */
const isEditable = (el) => {
  if (!el) return false;
  const tag = tagOf(el);
  if (tag === "textarea" || tag === "select") return true;
  if (tag === "input") return !NON_FIELD_INPUT_TYPES.has((el.type || "").toLowerCase());
  return !!el.isContentEditable;
};

/** Elements whose own Enter/Space behaviour must not be overridden (buttons, links, options…). */
const isActivatable = (el) => {
  if (!el || !el.closest) return false;
  if (tagOf(el) === "input") return NON_FIELD_INPUT_TYPES.has((el.type || "").toLowerCase());
  return !!el.closest(
    'button, a[href], summary, [role="button"], [role="link"], [role="option"], [role="menuitem"], [role="tab"], [role="checkbox"], [role="switch"]'
  );
};

const labelOf = (el) =>
  ((el.getAttribute("aria-label") || el.getAttribute("title") || "") + "").trim().toLowerCase();
const textOf = (el) => (el.textContent || "").replace(/\s+/g, " ").trim().toLowerCase();

const zOf = (el) => {
  let z = 0;
  for (let n = el; n && n !== document.body; n = n.parentElement) {
    const v = parseInt(getComputedStyle(n).zIndex, 10);
    if (!Number.isNaN(v) && v > z) z = v;
  }
  return z;
};

/** React keeps an element's props on the DOM node - lets us know whether a row is clickable. */
const reactProps = (el) => {
  const key = Object.keys(el).find((k) => k.startsWith("__reactProps$"));
  return key ? el[key] : null;
};

const scrollIntoViewNearest = (el) => {
  try {
    el.scrollIntoView({ block: "nearest", inline: "nearest" });
  } catch {
    el.scrollIntoView(false);
  }
};

const focusEl = (el) => {
  if (!el) return;
  try {
    el.focus({ preventScroll: true });
  } catch {
    el.focus();
  }
};

/* ------------------------------------------------------------------ pop-ups */

function getOverlays() {
  const out = [];
  document.querySelectorAll(OVERLAY_SEL).forEach((el) => {
    if (el.closest("[data-kbd-ignore]") || el.getAttribute("aria-hidden") === "true") return;
    if (!isVisible(el)) return;
    if (getComputedStyle(el).pointerEvents === "none") return;
    out.push(el);
  });
  return out;
}

const isAbove = (a, b) => {
  if (b.contains(a)) return true;
  if (a.contains(b)) return false;
  const za = zOf(a);
  const zb = zOf(b);
  if (za !== zb) return za > zb;
  return !!(b.compareDocumentPosition(a) & Node.DOCUMENT_POSITION_FOLLOWING);
};

export function getTopOverlay() {
  const list = getOverlays();
  let top = null;
  for (const el of list) if (!top || isAbove(el, top)) top = el;
  return top;
}

const insideMenu = (el) => !!el.closest(`${MENU_SEL}, [role="listbox"]`);

function buttonsIn(root) {
  return [...root.querySelectorAll('button, [role="button"]')].filter(
    (b) => !b.disabled && b.getAttribute("aria-disabled") !== "true" && !insideMenu(b) && isVisible(b)
  );
}

const fieldsIn = (root) =>
  [...root.querySelectorAll(FIELD_SEL)].filter(
    (f) => !insideMenu(f) && !NON_FIELD_INPUT_TYPES.has((f.type || "").toLowerCase()) && isVisible(f)
  );

const isCloseButton = (b) => {
  if (b.hasAttribute("data-modal-close")) return true;
  if (CLOSE_LABEL_RE.test(labelOf(b))) return true;
  if (CLOSE_TEXT_RE.test(textOf(b))) return true;
  return (
    !textOf(b) &&
    !!b.querySelector("svg.lucide-x, svg.lucide-circle-x, svg.lucide-x-circle") &&
    !/clear|remove|delete/.test(labelOf(b))
  );
};

function findCloseButton(top) {
  const explicit = [...top.querySelectorAll("[data-modal-close]")].find(
    (b) => isVisible(b) && !b.disabled
  );
  if (explicit) return explicit;
  const btns = buttonsIn(top);
  return (
    btns.find((b) => CLOSE_LABEL_RE.test(labelOf(b))) ||
    btns.find((b) => CLOSE_TEXT_RE.test(textOf(b))) ||
    btns.find(
      (b) =>
        !textOf(b) &&
        b.querySelector("svg.lucide-x, svg.lucide-circle-x, svg.lucide-x-circle") &&
        !/clear|remove|delete/.test(labelOf(b))
    ) ||
    null
  );
}

/** True if any close button exists but is disabled (e.g. while saving) - Esc must then do nothing. */
const closeIsBlocked = (top) =>
  [...top.querySelectorAll("button")].some(
    (b) => b.disabled && !insideMenu(b) && isVisible(b) && isCloseButton(b)
  );

function closeOverlay(top) {
  const btn = findCloseButton(top);
  if (btn) {
    btn.click();
    return;
  }
  if (closeIsBlocked(top)) return;

  // Alerts with a single "OK" button: Esc dismisses them too.
  const btns = buttonsIn(top);
  if (btns.length === 1 && !fieldsIn(top).length) {
    btns[0].click();
    return;
  }

  // Last resort: click the backdrop (the layer itself, a backdrop child, or a sibling backdrop).
  // A sibling only counts when it is a bare backdrop, never another pop-up with content.
  const isBareBackdrop = (el) =>
    el &&
    el.matches?.(".absolute.inset-0, .fixed.inset-0") &&
    isVisible(el) &&
    !el.querySelector("button, input, select, textarea, a[href]");
  const candidates = [
    top,
    top.querySelector(":scope > .absolute.inset-0, :scope > .fixed.inset-0"),
    top.previousElementSibling,
  ].filter((el, i) => i === 0 || isBareBackdrop(el));

  // React re-renders after the click returns, so wait a tick before trying the next candidate.
  const tryNext = (i) => {
    if (i >= candidates.length || !top.isConnected || !isVisible(top)) return;
    const el = candidates[i];
    el.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true, view: window }));
    el.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, cancelable: true, view: window }));
    el.click();
    setTimeout(() => tryNext(i + 1), 30);
  };
  tryNext(0);
}

function findPrimaryButton(top, { hasFields }) {
  const explicit = [...top.querySelectorAll("[data-modal-submit]")].find(
    (b) => isVisible(b) && !b.disabled
  );
  if (explicit) return explicit;

  const btns = buttonsIn(top).filter((b) => !isCloseButton(b));
  const typed = btns.filter((b) => (b.getAttribute("type") || "").toLowerCase() === "submit");
  if (typed.length) return typed[typed.length - 1];

  const named = btns.filter((b) => {
    const t = textOf(b) || labelOf(b);
    return PRIMARY_RE.test(t) && !DANGER_RE.test(t);
  });

  if (hasFields) return named[named.length - 1] || null;

  // No fields: only confirm/alert-style dialogs (one or two buttons), never a busy detail view.
  const all = buttonsIn(top);
  if (all.length > 2) return null;
  if (named.length) return named[named.length - 1];
  const safe = btns.filter((b) => !DANGER_RE.test(textOf(b) || labelOf(b)));
  return safe.length === 1 ? safe[0] : null;
}

function submitOverlay(top, target, force) {
  const fields = fieldsIn(top);
  const inField = isEditable(target) && top.contains(target);
  if (fields.length && !inField && !force) return;

  const form = target?.closest?.("form");
  if (form && top.contains(form)) {
    const submits = [...form.elements].filter((el) => (el.type || "").toLowerCase() === "submit");
    if (submits.length) {
      const def = submits.find((el) => !el.disabled);
      if (!def) return; // the form's own submit button is disabled - respect that
      const tag = tagOf(target);
      const browserDidIt =
        !force && tag === "input" && NATIVE_SUBMIT_TYPES.has((target.type || "").toLowerCase());
      if (!browserDidIt) form.requestSubmit ? form.requestSubmit(def) : def.click();
      return;
    }
    // A form with a single text field and no button is submitted by the browser itself.
    const textFields = [...form.elements].filter(isTextField).filter((f) => tagOf(f) === "input");
    if (textFields.length === 1 && isTextField(target) && tagOf(target) === "input") return;
  }

  const btn = findPrimaryButton(top, { hasFields: fields.length > 0 });
  if (btn) btn.click();
}

function initialFocusTarget(top) {
  const auto = top.querySelector("[autofocus], [data-autofocus]");
  if (auto && isVisible(auto)) return auto;

  // On touch devices focusing a field pops the keyboard - only do it with a real pointer.
  // Pop-ups that show a table get the focus on themselves, so the table keys work right away.
  if (window.matchMedia?.("(pointer: fine)").matches && !top.querySelector("table")) {
    const first = [
      ...top.querySelectorAll(
        'input:not([type="hidden"]), select, textarea, button[aria-haspopup], [role="combobox"]'
      ),
    ].find((el) => !el.disabled && !el.readOnly && !insideMenu(el) && isVisible(el));
    const safe =
      first &&
      (isTextField(first) || tagOf(first) === "select") &&
      !first.hasAttribute("aria-haspopup") &&
      first.getAttribute("role") !== "combobox" &&
      !first.closest(".react-datepicker__input-container");
    if (safe) return first;
  }

  if (!top.hasAttribute("tabindex")) top.setAttribute("tabindex", "-1");
  top.setAttribute("data-kbd-focus-root", "");
  return top;
}

/* ------------------------------------------------------------------ dropdown menus */

function getActiveMenu() {
  const active = document.activeElement;
  const menus = [...document.querySelectorAll(MENU_SEL)].filter(isVisible);
  let found = null;
  for (const m of menus) {
    const scope = m.parentElement || m;
    if (m.contains(active) || (active && active !== document.body && scope.contains(active))) found = m;
  }
  return found;
}

function menuOptions(menu) {
  let opts = [...menu.querySelectorAll("[data-kbd-option]")];
  if (!opts.length) opts = [...menu.querySelectorAll('[role="option"]')];
  if (!opts.length) {
    opts = [...menu.querySelectorAll("button, label, li[onclick], [role='menuitem']")].filter(
      (b) => !/delete|remove/.test(labelOf(b))
    );
  }
  return opts.filter(
    (o) => isVisible(o) && !o.disabled && o.getAttribute("aria-disabled") !== "true"
  );
}

function menuTrigger(menu) {
  if (menu.dataset.kbdTrigger) return document.getElementById(menu.dataset.kbdTrigger);
  const wrap = menu.parentElement;
  if (!wrap) return null;
  return (
    wrap.querySelector(":scope > [data-kbd-trigger]") ||
    [...wrap.querySelectorAll(":scope > button")].find((b) => !menu.contains(b)) ||
    null
  );
}

function setMenuActive(menu, opt) {
  menu.querySelectorAll("[data-kbd-active]").forEach((o) => o.removeAttribute("data-kbd-active"));
  if (opt) {
    opt.setAttribute("data-kbd-active", "");
    scrollIntoViewNearest(opt);
  }
}

function handleMenuKey(e, menu) {
  const opts = menuOptions(menu);
  const cur = opts.findIndex((o) => o.hasAttribute("data-kbd-active"));
  const key = e.key;

  if (key === "ArrowDown" || key === "ArrowUp" || ((key === "Home" || key === "End") && !isTextField(e.target))) {
    e.preventDefault();
    if (!opts.length) return true;
    let next;
    if (key === "Home") next = 0;
    else if (key === "End") next = opts.length - 1;
    else if (cur === -1) next = key === "ArrowDown" ? 0 : opts.length - 1;
    else next = (cur + (key === "ArrowDown" ? 1 : -1) + opts.length) % opts.length;
    setMenuActive(menu, opts[next]);
    return true;
  }

  if (key === "Enter") {
    // Let a focused option button activate natively.
    if (opts.includes(e.target)) return false;
    // A search box inside the menu: Enter takes the top match. A combobox input that opens the
    // menu itself: Enter only takes a highlighted option, otherwise it just closes the menu and
    // keeps what was typed (the next Enter then submits the form).
    const searchBox = isTextField(e.target) && menu.contains(e.target);
    const pick = opts[cur] || (searchBox && opts.length ? opts[0] : null);
    if (!pick) {
      if (searchBox) {
        e.preventDefault();
        return true;
      }
      if (isTextField(e.target)) {
        e.preventDefault();
        closeMenu(menu);
        return true;
      }
      return false; // the toggle button: let it toggle the menu as usual
    }
    e.preventDefault();
    const trigger = menuTrigger(menu);
    const focusWasInside = menu.contains(document.activeElement);
    const input = pick.matches("label") ? pick.querySelector("input") : null;
    (input || pick).click();
    if (focusWasInside) {
      setTimeout(() => {
        if (!menu.isConnected && (!document.activeElement || document.activeElement === document.body)) {
          focusEl(trigger);
        }
      }, 0);
    }
    return true;
  }

  if (key === "Escape") {
    e.preventDefault();
    closeMenu(menu);
    return true;
  }

  if (key === "Tab") {
    // Tabbing out of a menu closes it (like a native select). From inside the menu the focus
    // goes back to its toggle; from the toggle itself Tab moves on as usual.
    if (menu.contains(e.target)) e.preventDefault();
    closeMenu(menu);
    return true;
  }
  return false;
}

function closeMenu(menu) {
  const trigger = menuTrigger(menu);
  const outside = menu.parentElement?.parentElement || document.body;
  const refocus = () => {
    const a = document.activeElement;
    if (trigger?.isConnected && (!a || a === document.body || !a.isConnected || menu.contains(a))) focusEl(trigger);
  };
  if (trigger) trigger.click();
  // React re-renders after the click; if the menu is still there, fake an "outside click"
  // just outside the dropdown's own wrapper (what its click-outside handler listens for).
  setTimeout(() => {
    if (menu.isConnected && isVisible(menu)) {
      outside.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true, view: window }));
    }
    setTimeout(refocus, 0);
  }, 0);
}

/* ------------------------------------------------------------------ tables */

const state = {
  table: null,
  row: null,
};

function rowsOf(table) {
  return [...table.querySelectorAll(":scope > tbody > tr")].filter(
    (tr) =>
      !tr.parentElement.hasAttribute("aria-hidden") &&
      !(tr.cells.length === 1 && tr.cells[0].colSpan > 1) &&
      isVisible(tr)
  );
}

function tablesIn(scope, top) {
  return [...scope.querySelectorAll("table")].filter((t) => {
    if (t.parentElement?.closest("table")) return false;
    if (!isVisible(t)) return false;
    if (top ? !top.contains(t) : t.closest(OVERLAY_SEL)) return false;
    return rowsOf(t).length > 0;
  });
}

function currentTable(top) {
  const scope = top || document;
  const tables = tablesIn(scope, top);
  if (!tables.length) return null;
  if (state.table && tables.includes(state.table)) return state.table;
  state.table = tables[0];
  return state.table;
}

function clearRow() {
  if (state.row) state.row.removeAttribute("data-kbd-row");
  state.row = null;
}

function setRow(tr, scroll = true) {
  if (state.row && state.row !== tr) state.row.removeAttribute("data-kbd-row");
  state.row = tr;
  if (!tr) return;
  tr.setAttribute("data-kbd-row", "");
  if (scroll) scrollIntoViewNearest(tr);
}

const rowActive = (table) => !!(state.row && state.row.isConnected && table?.contains(state.row));

function moveRow(table, delta, absolute) {
  const rows = rowsOf(table);
  if (!rows.length) return;
  const cur = rows.indexOf(state.row);
  let next;
  if (absolute === "first") next = 0;
  else if (absolute === "last") next = rows.length - 1;
  else if (cur === -1) next = delta > 0 ? 0 : rows.length - 1;
  else next = Math.max(0, Math.min(rows.length - 1, cur + delta));
  setRow(rows[next]);
}

function openRow(tr) {
  const props = reactProps(tr);
  if (props?.onClick) {
    tr.click();
    return;
  }
  if (props?.onDoubleClick) {
    tr.dispatchEvent(new MouseEvent("dblclick", { bubbles: true, cancelable: true, view: window }));
    return;
  }
  const explicit = tr.querySelector("[data-kbd-row-open]");
  if (explicit) return explicit.click();
  const btn = [...tr.querySelectorAll("button, a[href], [role='button']")].find(
    (b) =>
      !b.disabled &&
      (OPEN_ROW_RE.test(textOf(b)) ||
        OPEN_ROW_RE.test(labelOf(b)) ||
        b.querySelector("svg.lucide-eye, svg.lucide-external-link, svg.lucide-maximize-2"))
  );
  if (btn) btn.click();
}

function toggleRowCheckbox(tr) {
  const cb = tr.querySelector('input[type="checkbox"]:not([disabled])');
  if (cb) cb.click();
}

function scrollContainerOf(table) {
  for (let n = table.parentElement; n && n !== document.body; n = n.parentElement) {
    const ox = getComputedStyle(n).overflowX;
    if ((ox === "auto" || ox === "scroll") && n.scrollWidth > n.clientWidth) return n;
  }
  return null;
}

function pageButton(table, which) {
  const sel = which === "next" ? "[data-kbd-next-page]" : "[data-kbd-prev-page]";
  for (let n = table.parentElement, i = 0; n && i < 8; n = n.parentElement, i++) {
    const b = [...n.querySelectorAll(sel)].find(isVisible);
    if (b) return b;
  }
  const re = which === "next" ? /^next( page)?$/ : /^prev(ious)?( page)?$/;
  for (let n = table.parentElement, i = 0; n && i < 8; n = n.parentElement, i++) {
    const b = [...n.querySelectorAll("button")].find((x) => isVisible(x) && re.test(labelOf(x)));
    if (b) return b;
  }
  return null;
}

/* ------------------------------------------------------------------ search */

function focusSearch(top) {
  const scope = top || document;
  const inputs = [...scope.querySelectorAll('input[type="search"], input[placeholder]')].filter(
    (i) =>
      !i.disabled &&
      !insideMenu(i) &&
      isVisible(i) &&
      (top || !i.closest(OVERLAY_SEL)) &&
      (i.type === "search" || /search|filter|find|खोज/i.test(i.placeholder || ""))
  );
  const pick = inputs[0];
  if (!pick) return false;
  focusEl(pick);
  pick.select?.();
  return true;
}

/* ------------------------------------------------------------------ focus tracking */

const overlayStack = []; // [{ el, prevFocus }]
let syncTimer = 0; // setTimeout, not rAF: rAF is paused in background tabs

function syncOverlays() {
  syncTimer = 0;
  // Drop closed pop-ups and hand focus back to whatever had it before they opened.
  while (overlayStack.length) {
    const last = overlayStack[overlayStack.length - 1];
    if (last.el.isConnected && isVisible(last.el)) break;
    overlayStack.pop();
    const a = document.activeElement;
    if (!a || a === document.body || !a.isConnected) {
      const back = last.prevFocus;
      if (back && back.isConnected && isVisible(back)) focusEl(back);
    }
  }

  const top = getTopOverlay();
  if (!top || overlayStack.some((s) => s.el === top)) return;
  const prev = document.activeElement;
  overlayStack.push({ el: top, prevFocus: prev && !top.contains(prev) ? prev : null });
  if (!top.contains(document.activeElement)) focusEl(initialFocusTarget(top));
}

const scheduleSync = () => {
  if (!syncTimer) syncTimer = setTimeout(syncOverlays, 16);
};

function trapTab(e, top) {
  const items = [...top.querySelectorAll(FOCUSABLE_SEL)].filter(
    (el) => isVisible(el) && !el.closest('[aria-hidden="true"]')
  );
  if (!items.length) {
    e.preventDefault();
    focusEl(top);
    return;
  }
  const first = items[0];
  const last = items[items.length - 1];
  const a = document.activeElement;
  if (!top.contains(a)) {
    e.preventDefault();
    focusEl(e.shiftKey ? last : first);
  } else if (e.shiftKey && (a === first || a === top)) {
    e.preventDefault();
    focusEl(last);
  } else if (!e.shiftKey && a === last) {
    e.preventDefault();
    focusEl(first);
  }
}

/* ------------------------------------------------------------------ key handling */

let snapshot = null; // what was open when the key went down, before any component reacted

function onKeyCapture(e) {
  if (e.key !== "Enter" && e.key !== "Escape") {
    snapshot = null;
    return;
  }
  const t = e.target;
  const popupOpen =
    !!t?.closest?.('[aria-expanded="true"]') ||
    [...document.querySelectorAll(POPUP_SEL)].some(isVisible);
  snapshot = { event: e, top: getTopOverlay(), popupOpen, menu: getActiveMenu() };
}

function onKey(e) {
  const snap = snapshot && snapshot.event === e ? snapshot : null;
  if (e.defaultPrevented || e.isComposing || e.keyCode === 229) return;

  const key = e.key;
  const target = e.target;
  const mod = e.ctrlKey || e.metaKey;
  const editable = isEditable(target);

  // 1. Dropdown menus own the arrow keys, Enter and Esc while open.
  const menu = key === "Enter" || key === "Escape" ? snap?.menu?.isConnected && snap.menu : getActiveMenu();
  if (menu && !mod && !e.altKey && handleMenuKey(e, menu)) return;

  const top = key === "Enter" || key === "Escape" ? snap?.top || null : getTopOverlay();

  // 2. Pop-ups.
  if (key === "Tab" && top) {
    trapTab(e, top);
    return;
  }

  if (key === "Escape") {
    if (snap?.popupOpen) return; // the dropdown / date picker closes itself first
    setTimeout(() => {
      if (e.defaultPrevented) return;
      if (top) {
        if (top.isConnected && isVisible(top)) closeOverlay(top);
        return;
      }
      if (state.row) {
        clearRow();
      } else if (editable && document.activeElement === target) {
        target.blur();
      }
    }, 0);
    return;
  }

  const forceSubmit = top && ((mod && key === "Enter") || (mod && (key === "s" || key === "S")));
  if (forceSubmit) {
    e.preventDefault();
    if (!snap?.popupOpen) submitOverlay(top, target, true);
    return;
  }

  if (key === "Enter" && top && !e.shiftKey && !e.altKey && !mod && !e.repeat) {
    if (snap?.popupOpen || tagOf(target) === "textarea" || target?.isContentEditable || isActivatable(target)) return;
    if (target !== document.body && !top.contains(target)) return;
    setTimeout(() => {
      if (e.defaultPrevented || !top.isConnected) return;
      submitOverlay(top, target, false);
    }, 0);
    return;
  }

  // 3. Page-wide shortcuts (never while typing).
  if (editable || mod || e.altKey) return;

  if (key === "?") {
    e.preventDefault();
    window.dispatchEvent(new CustomEvent("kbd:help"));
    return;
  }
  if (key === "/") {
    if (focusSearch(top)) e.preventDefault();
    return;
  }

  // 4. Tables.
  const table = currentTable(top);
  if (!table) return;
  const active = rowActive(table);

  switch (key) {
    case "ArrowDown":
    case "j":
      e.preventDefault();
      moveRow(table, 1);
      return;
    case "ArrowUp":
    case "k":
      e.preventDefault();
      moveRow(table, -1);
      return;
    case "PageDown":
    case "PageUp":
      if (!active) return;
      e.preventDefault();
      moveRow(table, key === "PageDown" ? 10 : -10);
      return;
    case "Home":
    case "End":
      if (!active) return;
      e.preventDefault();
      moveRow(table, 0, key === "Home" ? "first" : "last");
      return;
    case "Enter":
    case "o":
      if (!active || isActivatable(target)) return;
      e.preventDefault();
      openRow(state.row);
      return;
    case " ":
    case "x":
      if (!active || isActivatable(target)) return;
      e.preventDefault();
      toggleRowCheckbox(state.row);
      return;
    case "ArrowLeft":
    case "ArrowRight": {
      const sc = scrollContainerOf(table);
      if (!sc) return;
      e.preventDefault();
      sc.scrollBy({ left: key === "ArrowRight" ? 240 : -240, behavior: "smooth" });
      return;
    }
    case "[":
    case "]": {
      const b = pageButton(table, key === "]" ? "next" : "prev");
      if (b && !b.disabled) {
        e.preventDefault();
        clearRow();
        b.click();
      }
      return;
    }
    case "t": {
      const tables = tablesIn(top || document, top);
      if (tables.length < 2) return;
      e.preventDefault();
      const i = tables.indexOf(table);
      state.table = tables[(i + 1) % tables.length];
      clearRow();
      moveRow(state.table, 1);
      return;
    }
    default:
  }
}

/** Clicking in a table makes it the active one, and a clicked row becomes the highlighted row. */
function onPointerDown(e) {
  const t = e.target;
  if (!t?.closest) return;
  const tr = t.closest("tr");
  const table = t.closest("table");
  if (!table || table.parentElement?.closest("table")) {
    if (!t.closest(MENU_SEL)) clearRow();
    return;
  }
  state.table = table;
  if (tr && tr.parentElement?.tagName === "TBODY" && rowsOf(table).includes(tr)) setRow(tr, false);
}

/** Typing in a menu's search box resets its highlight (the options just changed). */
function onInput(e) {
  const t = e.target;
  const wrap = t?.closest?.(`${MENU_SEL}`) || null;
  const menu = wrap || getActiveMenu();
  if (menu) menu.querySelectorAll("[data-kbd-active]").forEach((o) => o.removeAttribute("data-kbd-active"));
}

let installed = 0;
let observer = null;

export function installKeyboardManager() {
  installed += 1;
  if (installed > 1) return uninstallKeyboardManager;
  window.addEventListener("keydown", onKeyCapture, true);
  window.addEventListener("keydown", onKey);
  document.addEventListener("pointerdown", onPointerDown, true);
  document.addEventListener("input", onInput, true);
  observer = new MutationObserver(scheduleSync);
  observer.observe(document.body, { childList: true, subtree: true });
  scheduleSync();
  return uninstallKeyboardManager;
}

export function uninstallKeyboardManager() {
  installed = Math.max(0, installed - 1);
  if (installed) return;
  window.removeEventListener("keydown", onKeyCapture, true);
  window.removeEventListener("keydown", onKey);
  document.removeEventListener("pointerdown", onPointerDown, true);
  document.removeEventListener("input", onInput, true);
  observer?.disconnect();
  observer = null;
  if (syncTimer) clearTimeout(syncTimer);
  syncTimer = 0;
  clearRow();
}
