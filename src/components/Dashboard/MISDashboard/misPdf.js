import { jsPDF } from "jspdf";
import { autoTable } from "jspdf-autotable";
import { formatRange } from "./misCalc";

const pct = (v) => (v == null ? "-" : `${v}%`);

/** Landscape A4 report of the rows currently on screen. */
export const downloadMisPdf = ({ rows, totals, from, to, mode }) => {
  const doc = new jsPDF({ orientation: "landscape", unit: "pt", format: "a4" });
  const W = doc.internal.pageSize.getWidth();

  doc.setFontSize(9);
  doc.setTextColor(120);
  doc.text("MIS · WEEKLY REVIEW", 36, 34);
  doc.setFontSize(18);
  doc.setTextColor(20);
  doc.text("MIS Dashboard", 36, 56);
  doc.setFontSize(10);
  doc.setTextColor(90);
  doc.text(`${formatRange(from, to)} · ${totals.employees} people tracked · generated ${new Date().toLocaleString("en-GB")}`, 36, 72);

  const cards = [
    ["Employees", totals.employees],
    ["Target", totals.target],
    ["Completed", totals.done],
    ["Pending (period)", totals.pending],
    ["All pending", totals.allPending],
    ["Revised dates", totals.revised],
    ["Issues raised", totals.issuesRaised],
    ["Completion", pct(totals.pctDone)],
  ];
  const cw = (W - 72 - 7 * 8) / 8;
  cards.forEach(([label, value], i) => {
    const x = 36 + i * (cw + 8);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(x, 84, cw, 42, 4, 4);
    doc.setFontSize(14);
    doc.setTextColor(30);
    doc.text(String(value), x + 8, 104);
    doc.setFontSize(7);
    doc.setTextColor(110);
    doc.text(label.toUpperCase(), x + 8, 118);
  });

  const neg = mode === "negative";
  autoTable(doc, {
    startY: 140,
    head: [
      [
        "#",
        "Name",
        "Department",
        "Target",
        "Done",
        neg ? "% Not done" : "% Done",
        neg ? "% Late" : "% On time",
        "Pending",
        "All pending",
        "Revised",
        "Issues",
        "Last plan % not done",
        "Last plan % late",
        "Last commitment",
      ],
    ],
    body: rows.map((r, i) => [
      i + 1,
      r.name,
      r.department,
      r.target,
      r.done,
      neg ? (r.pctNotDone == null ? "-" : `-${r.pctNotDone}%`) : pct(r.pctDone),
      neg ? (r.pctLate == null ? "-" : `-${r.pctLate}%`) : pct(r.pctOnTime),
      r.pending,
      r.allPending,
      r.revised,
      r.issuesRaised,
      r.lastCommitment ? `${r.lastCommitment.planned_not_done}%` : "-",
      r.lastCommitment ? `${r.lastCommitment.planned_late}%` : "-",
      r.lastCommitment?.commitment || "-",
    ]),
    styles: { fontSize: 7.5, cellPadding: 4, overflow: "linebreak" },
    headStyles: { fillColor: [37, 99, 235], textColor: 255, fontSize: 7 },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    columnStyles: { 13: { cellWidth: 150 } },
    margin: { left: 36, right: 36 },
  });

  doc.save(`mis-report-${from}_to_${to}.pdf`);
};
