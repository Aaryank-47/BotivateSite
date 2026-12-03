// PDF / CSV reports for the PC page: user-wise, system-wise, and one user's / one system's detail.

import { jsPDF } from "jspdf";
import { autoTable } from "jspdf-autotable";
import { SOURCES, SOURCE_LABEL, formatDate, formatDateTime, todayStr, onTimePercent } from "./pcData";

const tableFn = () => {
  const t = typeof autoTable === "function" ? autoTable : autoTable?.autoTable || autoTable?.default;
  if (typeof t !== "function") throw new Error("jspdf-autotable is not loaded");
  return t;
};
const PDF = () => jsPDF?.jsPDF || jsPDF;

const BRAND = [2, 132, 199]; // sky-600
const pct = (v) => (v == null ? "-" : `${v}%`);
const clean = (s, max = 400) => {
  const t = String(s ?? "").replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t || "-";
};
const safeName = (s) => String(s || "report").replace(/[^a-z0-9]+/gi, "_").replace(/^_|_$/g, "");

function header(doc, title, subtitle) {
  const w = doc.internal.pageSize.getWidth();
  doc.setFillColor(...BRAND);
  doc.rect(0, 0, w, 22, "F");
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(15);
  doc.setFont(undefined, "bold");
  doc.text(title, 12, 14);
  doc.setFontSize(9);
  doc.setFont(undefined, "normal");
  doc.text(`Generated ${formatDateTime(new Date())}`, w - 12, 14, { align: "right" });
  doc.setTextColor(60, 60, 60);
  if (subtitle) {
    doc.setFontSize(10);
    doc.text(subtitle, 12, 30);
  }
  return subtitle ? 35 : 28;
}

function summaryBoxes(doc, y, items) {
  const w = doc.internal.pageSize.getWidth();
  const gap = 4;
  const boxW = (w - 24 - gap * (items.length - 1)) / items.length;
  items.forEach(([label, value], i) => {
    const x = 12 + i * (boxW + gap);
    doc.setDrawColor(226, 232, 240);
    doc.setFillColor(248, 250, 252);
    doc.roundedRect(x, y, boxW, 16, 2, 2, "FD");
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(String(label).toUpperCase(), x + 3, y + 5.5);
    doc.setFontSize(12);
    doc.setTextColor(15, 23, 42);
    doc.setFont(undefined, "bold");
    doc.text(String(value), x + 3, y + 12.5);
    doc.setFont(undefined, "normal");
  });
  return y + 22;
}

const sectionTitle = (doc, y, text) => {
  doc.setFontSize(11);
  doc.setFont(undefined, "bold");
  doc.setTextColor(15, 23, 42);
  doc.text(text, 12, y);
  doc.setFont(undefined, "normal");
  return y + 3;
};

const tableStyle = {
  styles: { fontSize: 8, cellPadding: 2, overflow: "linebreak", valign: "middle" },
  headStyles: { fillColor: BRAND, textColor: 255, fontStyle: "bold" },
  alternateRowStyles: { fillColor: [248, 250, 252] },
  margin: { left: 12, right: 12 },
};

const rangeText = (from) => `Completed / on-time figures: ${formatDate(from)} – ${formatDate(todayStr())}`;

function totals(buckets) {
  return buckets.reduce(
    (t, b) => ({
      pending: t.pending + b.pending,
      overdue: t.overdue + b.overdue,
      completed: t.completed + b.completed,
      onTime: t.onTime + b.onTime,
      judged: t.judged + (b.judged || 0),
    }),
    { pending: 0, overdue: 0, completed: 0, onTime: 0, judged: 0 }
  );
}

function downloadCSV(name, headers, rows) {
  const esc = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const csv = [headers, ...rows].map((r) => r.map(esc).join(",")).join("\n");
  const blob = new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8;" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `${name}_${todayStr()}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

const srcBreakdown = (b) =>
  SOURCES.filter((s) => b.bySource[s.key]).map((s) => `${s.label} ${b.bySource[s.key]}`).join(", ") || "-";

// ---------------------------------------------------------------------------
// User-wise
// ---------------------------------------------------------------------------
export function exportUsersPDF(users, { from }) {
  const doc = new (PDF())({ orientation: "landscape" });
  let y = header(doc, "User-wise Task Report", rangeText(from));
  const t = totals(users);
  y = summaryBoxes(doc, y, [
    ["People", users.length],
    ["Pending", t.pending],
    ["Overdue", t.overdue],
    ["Completed", t.completed],
    ["On-time", pct(onTimePercent(t.onTime, t.judged, t.overdue))],
  ]);
  tableFn()(doc, {
    ...tableStyle,
    startY: y,
    head: [["#", "Person", "Pending", "Overdue", "Due today", "Avg delay", "Max delay", "Completed", "On-time %", "Pending by source"]],
    body: users.map((u, i) => [
      i + 1,
      u.name,
      u.pending,
      u.overdue,
      u.dueToday,
      u.avgDelay ? `${u.avgDelay}d` : "-",
      u.maxDelay ? `${u.maxDelay}d` : "-",
      u.completed,
      pct(u.onTimePct),
      srcBreakdown(u),
    ]),
    columnStyles: { 0: { cellWidth: 8 }, 1: { cellWidth: 46, fontStyle: "bold" }, 9: { cellWidth: 70 } },
  });
  doc.save(`User_wise_report_${todayStr()}.pdf`);
}

export function exportUsersCSV(users) {
  downloadCSV(
    "User_wise_report",
    ["Person", "Pending", "Overdue", "Due today", "Avg delay (days)", "Max delay (days)", "Completed", "On-time", "On-time %", ...SOURCES.map((s) => `Pending ${s.label}`)],
    users.map((u) => [
      u.name, u.pending, u.overdue, u.dueToday, u.avgDelay, u.maxDelay, u.completed, u.onTime,
      u.onTimePct ?? "", ...SOURCES.map((s) => u.bySource[s.key] || 0),
    ])
  );
}

// ---------------------------------------------------------------------------
// System-wise
// ---------------------------------------------------------------------------
export function exportSystemsPDF(systems, { from }) {
  const doc = new (PDF())({ orientation: "landscape" });
  let y = header(doc, "System-wise Task Report", rangeText(from));
  const linked = systems.filter((s) => s.system_id != null);
  const t = totals(linked);
  y = summaryBoxes(doc, y, [
    ["Systems", linked.length],
    ["Pending", t.pending],
    ["Overdue", t.overdue],
    ["Completed", t.completed],
    ["On-time", pct(onTimePercent(t.onTime, t.judged, t.overdue))],
  ]);
  tableFn()(doc, {
    ...tableStyle,
    startY: y,
    head: [["#", "System", "Party", "Pending", "Overdue", "Max delay", "Completed", "On-time %", "People", "Pending by source"]],
    body: systems.map((s, i) => [
      i + 1,
      s.name,
      s.party,
      s.pending,
      s.overdue,
      s.maxDelay ? `${s.maxDelay}d` : "-",
      s.completed,
      pct(s.onTimePct),
      clean(s.people.join(", "), 120),
      srcBreakdown(s),
    ]),
    columnStyles: { 0: { cellWidth: 8 }, 1: { cellWidth: 48, fontStyle: "bold" }, 2: { cellWidth: 36 }, 8: { cellWidth: 44 } },
  });
  doc.save(`System_wise_report_${todayStr()}.pdf`);
}

export function exportSystemsCSV(systems) {
  downloadCSV(
    "System_wise_report",
    ["System", "Party", "Pending", "Overdue", "Max delay (days)", "Completed", "On-time", "On-time %", "People", ...SOURCES.map((s) => `Pending ${s.label}`)],
    systems.map((s) => [
      s.name, s.party, s.pending, s.overdue, s.maxDelay, s.completed, s.onTime, s.onTimePct ?? "",
      s.people.join(", "), ...SOURCES.map((x) => s.bySource[x.key] || 0),
    ])
  );
}

// ---------------------------------------------------------------------------
// Detail report: one user or one system. Every task type gets its own section
// (pending + completed); a type with nothing in it says so instead of vanishing.
// ---------------------------------------------------------------------------
const REPORT_LABEL = { party: "Party Tasks", delegation: "Delegation", checklist: "Checklist", weekly: "Weekly Calls", mis: "MIS Tasks" };
const REPORT_NOUN = { party: "party tasks", delegation: "delegation tasks", checklist: "checklist tasks", weekly: "weekly calls", mis: "MIS tasks" };

function ensureSpace(doc, y, needed = 30) {
  if (y > doc.internal.pageSize.getHeight() - needed) {
    doc.addPage();
    return 16;
  }
  return y;
}

function noteLine(doc, y, text) {
  doc.setFontSize(9);
  doc.setFont(undefined, "italic");
  doc.setTextColor(100, 116, 139);
  doc.text(text, 14, y + 3);
  doc.setFont(undefined, "normal");
  return y + 8;
}

function sourceStats(bucket, key) {
  const pending = bucket.pendingRows.filter((r) => r.source === key);
  const completed = bucket.completedRows
    .filter((r) => r.source === key)
    .sort((a, b) => String(b.done_date).localeCompare(String(a.done_date)));
  const overdue = pending.filter((r) => r.delay > 0).length;
  const onTime = completed.filter((r) => r.on_time).length;
  const judged = completed.filter((r) => r.on_time != null).length;
  return {
    pending,
    completed,
    overdue,
    onTimePct: onTimePercent(onTime, judged, overdue),
  };
}

export function exportDetailPDF(bucket, { kind, from }) {
  const doc = new (PDF())({ orientation: "landscape" });
  const isUser = kind === "user";
  const title = isUser ? `Task Report — ${bucket.name}` : `System Report — ${bucket.name}`;
  const sub = !isUser && bucket.party && bucket.party !== "—" ? `Party: ${bucket.party}   ·   ${rangeText(from)}` : rangeText(from);
  const who = isUser ? "to this person" : "for this system";
  const otherCol = isUser ? "System / Party" : "Person";
  const otherVal = (r) => (isUser ? [r.system_name, r.party_name].filter(Boolean).join(" · ") || "-" : r.person_name || "-");

  let y = header(doc, title, sub);
  y = summaryBoxes(doc, y, [
    ["Pending", bucket.pending],
    ["Overdue", bucket.overdue],
    ["Avg delay", bucket.avgDelay ? `${bucket.avgDelay}d` : "-"],
    ["Completed", bucket.completed],
    ["On-time", pct(bucket.onTimePct)],
  ]);

  const perSource = SOURCES.map((s) => ({ ...s, label: REPORT_LABEL[s.key] || s.label, noun: REPORT_NOUN[s.key] || `${s.label} tasks`, ...sourceStats(bucket, s.key) }));

  // Overview: one line per task type.
  y = sectionTitle(doc, y + 2, "Overview by task type");
  tableFn()(doc, {
    ...tableStyle,
    startY: y + 1,
    head: [["Task type", "Pending", "Overdue", "Completed", "On-time %", "Status"]],
    body: perSource.map((s) => [
      s.label,
      s.pending.length,
      s.overdue,
      s.completed.length,
      pct(s.onTimePct),
      !s.pending.length && !s.completed.length
        ? "No tasks assigned"
        : s.overdue
        ? `${s.overdue} overdue`
        : s.pending.length
        ? "On track"
        : "All done",
    ]),
    columnStyles: { 0: { cellWidth: 50, fontStyle: "bold" } },
    didParseCell: (d) => {
      if (d.section !== "body" || d.column.index !== 5) return;
      const v = String(d.cell.raw);
      if (v.includes("overdue")) d.cell.styles.textColor = [220, 38, 38];
      else if (v === "No tasks assigned") {
        d.cell.styles.textColor = [148, 163, 184];
        d.cell.styles.fontStyle = "italic";
      } else d.cell.styles.textColor = [5, 150, 105];
    },
  });

  y = doc.lastAutoTable.finalY;
  perSource.forEach((s) => {
    y = ensureSpace(doc, y + 10, 40);
    const counts = s.pending.length || s.completed.length ? `  (${s.pending.length} pending · ${s.completed.length} completed)` : "";
    y = sectionTitle(doc, y, `${s.label}${counts}`);
    doc.setDrawColor(...BRAND);
    doc.setLineWidth(0.4);
    doc.line(12, y - 1, doc.internal.pageSize.getWidth() - 12, y - 1);

    if (!s.pending.length && !s.completed.length) {
      y = noteLine(doc, y + 1, `No ${s.noun} were assigned ${who} in this period.`) - 6;
      return;
    }

    // Pending
    if (s.pending.length) {
      tableFn()(doc, {
        ...tableStyle,
        startY: y + 1,
        head: [[{ content: `Pending (${s.pending.length})`, colSpan: 6, styles: { fillColor: [241, 245, 249], textColor: [15, 23, 42] } }],
          ["#", otherCol, "Task", "Planned", "Delay", "Remarks"]],
        body: s.pending.map((r, i) => [
          i + 1,
          otherVal(r),
          clean(r.task_name, 300),
          formatDate(r.planned_date),
          r.delay > 0 ? `${r.delay}d late` : r.delay === 0 ? "Today" : "-",
          r.remarks ? clean(r.remarks, 200) : "-",
        ]),
        columnStyles: { 0: { cellWidth: 8 }, 1: { cellWidth: 44 }, 2: { cellWidth: 100 }, 3: { cellWidth: 24 }, 4: { cellWidth: 20 } },
        didParseCell: (d) => {
          if (d.section === "body" && d.column.index === 4 && String(d.cell.raw).includes("late")) {
            d.cell.styles.textColor = [220, 38, 38];
            d.cell.styles.fontStyle = "bold";
          }
        },
      });
      y = doc.lastAutoTable.finalY + 3;
    } else {
      y = noteLine(doc, y + 1, `No pending ${s.noun}.`);
    }

    // Completed
    if (s.completed.length) {
      y = ensureSpace(doc, y, 25);
      tableFn()(doc, {
        ...tableStyle,
        startY: y + 1,
        head: [[{ content: `Completed since ${formatDate(from)} (${s.completed.length})`, colSpan: 6, styles: { fillColor: [236, 253, 245], textColor: [6, 95, 70] } }],
          ["#", otherCol, "Task", "Planned", "Done", "On time"]],
        body: s.completed.map((r, i) => [
          i + 1,
          otherVal(r),
          clean(r.task_name, 200),
          formatDate(r.planned_date),
          formatDate(r.done_date),
          r.on_time == null ? "-" : r.on_time ? "Yes" : "Late",
        ]),
        columnStyles: { 0: { cellWidth: 8 }, 1: { cellWidth: 44 }, 3: { cellWidth: 24 }, 4: { cellWidth: 24 }, 5: { cellWidth: 20 } },
        didParseCell: (d) => {
          if (d.section === "body" && d.column.index === 5 && d.cell.raw === "Late") d.cell.styles.textColor = [220, 38, 38];
        },
      });
      y = doc.lastAutoTable.finalY;
    } else {
      y = noteLine(doc, y, `No ${s.noun} completed since ${formatDate(from)}.`) - 6;
    }
  });

  doc.save(`${safeName(title)}_${todayStr()}.pdf`);
}
