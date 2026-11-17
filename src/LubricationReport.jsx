import { useMemo, useState } from "react";

const REPORT_SECTIONS = [
  ["replacements", "Oil replacements"], ["topups", "Top-ups / leakage"],
  ["greasing", "Greasing and lubrication"], ["oilAnalysis", "Oil analysis"],
  ["planned", "Planned / upcoming work"], ["overdue", "Current overdue work"], ["inventory", "Stock status"],
];
const localDateKey = (value) => {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
};
const today = new Date();
const monthStart = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-01`;
const todayText = localDateKey(today);
const esc = (v) => String(v ?? "—").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
function ModulePanel({ title, subtitle, children }) {
  return <section className="module-panel"><div className="module-panel-head"><div><h2>{title}</h2><p>{subtitle}</p></div></div>{children}</section>;
}

export default function LubricationReport({ activities, oils, scheduleRows, inventory, equipment, components, lubricants, labelEquipment, labelComponent, labelLubricant, fmtDate, number }) {
  const [from, setFrom] = useState(monthStart);
  const [to, setTo] = useState(todayText);
  const [preparedBy, setPreparedBy] = useState("");
  const [areas, setAreas] = useState("All production areas");
  const [selected, setSelected] = useState(Object.fromEntries(REPORT_SECTIONS.map(([key]) => [key, true])));
  const [includeTrends, setIncludeTrends] = useState(true);
  const filtered = useMemo(() => activities.filter((a) => a.activity_date >= from && a.activity_date <= to), [activities, from, to]);
  const replacements = filtered.filter((a) => /replacement|oil_change/i.test(a.activity_type || ""));
  const topups = filtered.filter((a) => /top.?up|leak/i.test(`${a.activity_type || ""} ${a.reason || ""}`));
  const greasing = filtered.filter((a) => !replacements.includes(a) && !topups.includes(a));
  const periodOils = oils.filter((o) => o.sample_date >= from && o.sample_date <= to);
  const currentOverdueRows = scheduleRows.filter((r) => r.status === "overdue");
  const plannedCalendarRows = scheduleRows.filter((r) => {
    if (r.frequency_basis === "running_hours" || !r.calendarDue) return false;
    const dueDate = localDateKey(r.calendarDue);
    return Boolean(dueDate && dueDate >= todayText && dueDate >= from && dueDate <= to);
  }).sort((a, b) => localDateKey(a.calendarDue).localeCompare(localDateKey(b.calendarDue)));
  const rangeIncludesToday = Boolean(from && to && from <= todayText && to >= todayText);
  const plannedRunningHourRows = rangeIncludesToday
    ? scheduleRows.filter((r) => r.frequency_basis === "running_hours" && r.status !== "overdue" && r.hoursDue != null).sort((a, b) => (a.hourDelta ?? Number.POSITIVE_INFINITY) - (b.hourDelta ?? Number.POSITIVE_INFINITY))
    : [];
  const plannedWorkCount = plannedCalendarRows.length + plannedRunningHourRows.length;
  const totalQty = (rows) => rows.reduce((s, r) => s + number(r.quantity), 0);
  function openPrintReport() {
    const sections = [];
    const miniTrend = (title, rows) => {
      const start = new Date(`${from}T00:00:00`), finish = new Date(`${to}T23:59:59`);
      const span = Math.max(1, finish.getTime() - start.getTime() + 1);
      const counts = [0, 0, 0, 0];
      rows.forEach((r) => { const offset = new Date(`${r.activity_date}T12:00:00`).getTime() - start.getTime(); const idx = Math.max(0, Math.min(3, Math.floor((offset / span) * 4))); counts[idx] += 1; });
      const max = Math.max(1, ...counts);
      return `<div class="mini-trend"><b>${title}</b><div class="mini-bars">${counts.map((n, i) => `<div class="mini-bar-col"><span>${n}</span><i style="height:${Math.max(3, (n / max) * 28)}px"></i><small>${i + 1}</small></div>`).join("")}</div></div>`;
    };
    const activityTable = (title, rows, isTopup = false) => {
      if (!rows.length) return `<section><h2>${title}</h2><p class="empty">No records in this reporting period.</p></section>`;
      return `<section><h2>${title} <small>${rows.length} records · ${totalQty(rows).toFixed(1)} ${esc(rows[0]?.quantity_unit || "L")}</small></h2><table><thead><tr><th>Date</th><th>Equipment</th><th>Component</th><th>${isTopup ? "Qty added" : "Qty replaced"}</th><th>Lubricant</th><th>Reason / remarks</th><th>Performed by</th></tr></thead><tbody>${rows.map((a) => `<tr><td>${esc(fmtDate(a.activity_date))}</td><td>${esc(labelEquipment(equipment, a.equipment_id))}</td><td>${esc(labelComponent(equipment, components, a.component_id))}</td><td>${esc(a.quantity)} ${esc(a.quantity_unit || "")}</td><td>${esc(labelLubricant(lubricants, a.lubricant_id))}</td><td>${esc(a.reason?.replaceAll("_", " ") || a.remarks || "—")}${a.remarks ? `<br><span class="muted">${esc(a.remarks)}</span>` : ""}</td><td>${esc(a.technician_name || "—")}</td></tr>`).join("")}</tbody></table></section>`;
    };
    const plannedRowsTable = (title, rows, runningHoursOnly = false) => {
      if (!rows.length) return `<h3 class="planned-subhead">${title}</h3><p class="empty">No matching work for this date window.</p>`;
      return `<h3 class="planned-subhead">${title} <small>${rows.length} tasks</small></h3><table><thead><tr><th>Equipment</th><th>Component</th><th>Planned work / method</th><th>Lubricant / quantity</th><th>Due target</th><th>Trigger</th><th>Schedule status</th></tr></thead><tbody>${rows.map((r) => {
        const materials = [r.lubricant_id ? labelLubricant(lubricants, r.lubricant_id) : "", r.quantity == null ? "" : `${r.quantity} ${r.quantity_unit || ""}`.trim()].filter(Boolean).join(" · ") || "—";
        const dueTarget = runningHoursOnly
          ? (r.hoursDue == null ? "Running hours unavailable" : `${Math.round(r.hoursDue).toLocaleString()} h${r.hourDelta == null ? "" : ` · ${Math.round(r.hourDelta).toLocaleString()} h remaining`}`)
          : fmtDate(r.calendarDue);
        return `<tr><td>${esc(labelEquipment(equipment, r.equipment.id))}</td><td>${esc(labelComponent(equipment, components, r.component_id))}</td><td>${esc(r.method || "Lubrication task")}</td><td>${esc(materials)}</td><td>${esc(dueTarget)}</td><td>${esc(r.dueReason || (runningHoursOnly ? "Running hours" : "Calendar"))}</td><td>${esc(String(r.status || "scheduled").replaceAll("-", " "))}</td></tr>`;
      }).join("")}</tbody></table>`;
    };
    if (selected.replacements) sections.push(activityTable("Oil replacements", replacements));
    if (selected.topups) sections.push(activityTable("Top-ups / leakage", topups, true));
    if (selected.greasing) sections.push(activityTable("Greasing and lubrication", greasing));
    if (selected.oilAnalysis) sections.push(`<section><h2>Oil analysis <small>${periodOils.length} samples · ${periodOils.filter((o) => o.status !== "normal").length} need attention</small></h2>${periodOils.length ? `<table><thead><tr><th>Sample date</th><th>Sample ID</th><th>Equipment</th><th>Component</th><th>Viscosity 40°C</th><th>Water</th><th>Iron</th><th>Status</th><th>Recommendation</th></tr></thead><tbody>${periodOils.map((o) => `<tr><td>${esc(fmtDate(o.sample_date))}</td><td>${esc(o.sample_id)}</td><td>${esc(labelEquipment(equipment, o.equipment_id))}</td><td>${esc(labelComponent(equipment, components, o.component_id))}</td><td>${esc(o.viscosity)}</td><td>${esc(o.water_pct || o.karl_fischer_water)}</td><td>${esc(o.iron)}</td><td>${esc(o.status)}</td><td>${esc(o.recommendation)}</td></tr>`).join("")}</tbody></table>` : `<p class="empty">No samples in this reporting period.</p>`}</section>`);
    if (selected.planned) sections.push(`<section><h2>Planned / upcoming work <small>${plannedWorkCount} tasks</small></h2><p class="muted">Calendar-due work is filtered to the selected dates. Running-hour-only plans are shown when the selected period includes today; a future calendar date cannot be inferred from running hours alone.</p>${plannedRowsTable("Calendar planned work in this period", plannedCalendarRows)}${plannedRowsTable("Running-hour plans for the current schedule", plannedRunningHourRows, true)}</section>`);
    if (selected.overdue) sections.push(`<section><h2>Current overdue work <small>${currentOverdueRows.length} currently overdue</small></h2>${currentOverdueRows.length ? `<table><thead><tr><th>Equipment</th><th>Component</th><th>Requirement</th><th>Due date</th><th>Due target</th><th>Trigger</th><th>Status</th></tr></thead><tbody>${currentOverdueRows.map((r) => `<tr><td>${esc(labelEquipment(equipment, r.equipment.id))}</td><td>${esc(labelComponent(equipment, components, r.component_id))}</td><td>${esc(r.method || "Lubrication")}</td><td>${esc(fmtDate(r.calendarDue || r.next_due_date || r.due_date))}</td><td>${esc(r.hoursDue == null ? "—" : `${Math.round(r.hoursDue).toLocaleString()} h`)}</td><td>${esc(r.dueReason || "—")}</td><td>${esc(r.status)}</td></tr>`).join("")}</tbody></table>` : `<p class="empty">No overdue requirements currently.</p>`}</section>`);
    if (selected.inventory) sections.push(`<section><h2>Stock status <small>${inventory.length} stock items</small></h2><table><thead><tr><th>Lubricant</th><th>Store</th><th>Current stock</th><th>Minimum</th><th>Status</th></tr></thead><tbody>${inventory.map((i) => `<tr><td>${esc(labelLubricant(lubricants, i.lubricant_id))}</td><td>${esc(i.store_location)}</td><td>${esc(i.current_stock)} ${esc(i.unit)}</td><td>${esc(i.minimum_stock)} ${esc(i.unit)}</td><td>${number(i.current_stock) <= number(i.critical_stock) ? "Critical" : number(i.current_stock) <= number(i.minimum_stock) ? "Low" : "Healthy"}</td></tr>`).join("")}</tbody></table></section>`);
    const trend = includeTrends ? `<div class="trend-strip"><div><b>${filtered.length}</b><span>Total activities</span></div><div><b>${replacements.length}</b><span>Replacements</span></div><div><b>${topups.length}</b><span>Top-ups</span></div><div><b>${totalQty(filtered).toFixed(1)}</b><span>Total recorded quantity</span></div><div><b>${periodOils.filter((o) => o.status !== "normal").length}</b><span>Oil samples needing attention</span></div></div><div class="mini-trends">${miniTrend("Replacement trend", replacements)}${miniTrend("Top-up trend", topups)}</div>` : "";
    const doc = `<!doctype html><html><head><meta charset="utf-8"><title>Lubrication Report</title><style>
      @page{size:A4 portrait;margin:14mm 12mm 16mm;@bottom-right{content:"Page " counter(page) " of " counter(pages);font:8pt Arial;color:#65758a}}
      *{box-sizing:border-box}body{margin:0;color:#172b45;font:9pt Arial,sans-serif;-webkit-print-color-adjust:exact;print-color-adjust:exact}.brand{display:flex;align-items:center;justify-content:space-between;gap:18px;padding:15px 17px;background:#064c84;color:white;border-bottom:4px solid #18ae9b}.brand strong{font-size:19pt}.brand .logo{font-size:16pt;font-weight:800;letter-spacing:1px}.meta{display:grid;grid-template-columns:1fr 1fr 1.4fr 1fr;margin:10px 0 12px;background:#eaf4fc;border:1px solid #c9e0f5;border-radius:7px}.meta div{padding:8px 9px;border-right:1px solid #b7d0e7}.meta div:last-child{border:0}.meta span{display:block;color:#60738b;font-size:7pt;margin-bottom:3px}.meta b{font-size:8.5pt}.trend-strip{display:grid;grid-template-columns:repeat(5,1fr);gap:5px;margin:9px 0 6px}.trend-strip div{border:1px solid #cfe0f0;border-radius:5px;padding:6px 8px;background:#f6faff}.trend-strip b{display:block;color:#07528c;font-size:13pt}.trend-strip span{font-size:7pt;color:#65758a}.mini-trends{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin:0 0 8px}.mini-trend{display:flex;align-items:center;justify-content:space-between;border:1px solid #dbe5ee;border-radius:5px;padding:4px 9px}.mini-trend>b{font-size:7pt;color:#53677f}.mini-bars{display:flex;align-items:flex-end;gap:5px;height:40px}.mini-bar-col{display:flex;flex-direction:column;align-items:center;justify-content:flex-end;min-width:14px;height:40px}.mini-bar-col span{font-size:6pt;color:#61758a}.mini-bar-col i{display:block;width:9px;background:#1183d5;border-radius:2px 2px 0 0}.mini-bar-col small{font-size:5.5pt;color:#8391a2}.summary-note{font-size:7pt;color:#65758a;margin:-5px 0 8px}section{margin:10px 0 13px}h3.planned-subhead{display:flex;justify-content:space-between;gap:8px;margin:8px 0 4px;padding:5px 7px;background:#eff7fc;color:#174c74;font-size:8pt;border-left:3px solid #18ae9b}h3.planned-subhead small{font-weight:400;color:#65758a}h2{margin:0 0 5px;padding:6px 8px;color:#fff;background:#07528c;font-size:10pt;border-radius:4px}h2 small{float:right;font-size:7.5pt;font-weight:400}table{width:100%;border-collapse:collapse;table-layout:fixed;font-size:7.2pt}thead{display:table-header-group}th{background:#e4f0fa;text-align:left;color:#183653}th,td{border:1px solid #c5d2df;padding:5px 5px;vertical-align:top;overflow-wrap:anywhere}tr{break-inside:avoid;page-break-inside:avoid}tbody tr:nth-child(even){background:#f8fafc}.muted,.empty{color:#718198;font-size:7pt}.empty{padding:5px}.footer{border-top:1px solid #cbd6e2;padding-top:6px;margin-top:12px;color:#718198;font-size:7pt}@media screen{body{max-width:210mm;margin:20px auto;padding:0 14px}.brand{border-radius:6px}.print-action{position:fixed;right:20px;top:20px;background:#0876c9;color:white;border:0;border-radius:6px;padding:11px 16px;font-weight:bold;cursor:pointer}}@media print{.print-action{display:none}section{break-inside:auto}}
      </style></head><body><button class="print-action" onclick="window.print()">Print / Save as PDF</button><header class="brand"><div class="logo">BESTWAY<br><small>CEMENT</small></div><strong>Monthly Lubrication Report<br><span style="font-size:13pt;font-weight:500">${esc(fmtDate(from))} – ${esc(fmtDate(to))}</span></strong></header><div class="meta"><div><span>REPORTING PERIOD</span><b>${esc(fmtDate(from))} – ${esc(fmtDate(to))}</b></div><div><span>PLANT</span><b>Cement Plant</b></div><div><span>AREAS COVERED</span><b>${esc(areas || "All production areas")}</b></div><div><span>PREPARED BY</span><b>${esc(preparedBy || "—")}</b></div></div>${trend}<div class="summary-note">Compact period summary · detailed activity records follow below.</div>${sections.join("")}<div class="footer">Generated from the Lubrication Management System · Continuation pages repeat section headings and table column labels.</div></body></html>`;
    const win = window.open("", "_blank");
    if (!win) { window.alert("Please allow the report window to open, then try again."); return; }
    win.document.open(); win.document.write(doc); win.document.close();
  }

  return <><div className="report-hero"><div><div className="card-kicker">MANAGEMENT REPORT</div><h2>Build a lubrication report</h2><p>Choose a date range, report sections, and whether to include upcoming planned work.</p></div><button className="primary-button" onClick={openPrintReport}>Preview / Print Report</button></div>
    <div className="report-builder-grid"><section className="module-panel"><div className="module-panel-head"><div><h2>Report setup</h2><p>Set the reporting details before previewing.</p></div></div><div className="report-builder-fields"><label className="field"><span>From date</span><input type="date" value={from} max={to} onChange={(e)=>setFrom(e.target.value)}/></label><label className="field"><span>To date</span><input type="date" value={to} min={from} onChange={(e)=>setTo(e.target.value)}/></label><label className="field"><span>Prepared by</span><input value={preparedBy} onChange={(e)=>setPreparedBy(e.target.value)} placeholder="Enter name"/></label><label className="field"><span>Areas covered</span><input value={areas} onChange={(e)=>setAreas(e.target.value)} placeholder="e.g. Kiln, Crusher, Packing"/></label></div></section>
    <section className="module-panel"><div className="module-panel-head"><div><h2>Include in report</h2><p>Select the data sections to include.</p><p className="planned-report-note">Planned work uses the Work Schedule: calendar items are filtered by this date range; running-hour-only items appear when the range includes today.</p></div></div><div className="report-section-options">{REPORT_SECTIONS.map(([key,label])=><label key={key}><input type="checkbox" checked={selected[key]} onChange={(e)=>setSelected({...selected,[key]:e.target.checked})}/><span>{label}</span></label>)}<label className="trend-option"><input type="checkbox" checked={includeTrends} onChange={(e)=>setIncludeTrends(e.target.checked)}/><span>Compact trends summary at top</span></label></div></section></div>
    <ModulePanel title="Period snapshot" subtitle={`${fmtDate(from)} – ${fmtDate(to)}`}><div className="report-kpis"><div><b>{filtered.length}</b><span>Activities</span></div><div><b>{replacements.length}</b><span>Replacements</span></div><div><b>{topups.length}</b><span>Top-ups</span></div><div><b>{periodOils.length}</b><span>Oil samples</span></div><div><b>{plannedWorkCount}</b><span>Planned tasks</span></div></div><div className="report-page-note">Choose Preview / Print Report when you need a printable or PDF version.</div></ModulePanel>
  </>;
}
