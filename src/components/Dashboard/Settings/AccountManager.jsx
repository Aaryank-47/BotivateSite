"use client";

import { useState, useEffect, useMemo, useCallback, useRef } from "react";
import { createPortal } from "react-dom";
import {
  Eye, EyeOff, Save, X, Plus, Search, Pencil, RefreshCw, Trash2,
  CheckCircle2, AlertCircle, ToggleLeft, ToggleRight,
  LayoutGrid, BarChart3, FileText, Clock, CheckCircle,
  Settings, Bot, Sparkles, UserPlus, ClipboardList,
  LayoutList, ClipboardCheck, FlaskConical, ShieldCheck,
  Package, CalendarCheck, CalendarDays, Send, FileCheck2,
  Building2, Lock, User, Rocket, CalendarOff, ArrowRightLeft, Gauge,
} from "lucide-react";
import TaskHandoverModal from "../shared/TaskHandoverModal";
import { fetchLinkedUserIds, deleteUnlinkedUser } from "../../../services/userDeleteApi";
import {
  fetchAccounts,
  createAccount,
  updateAccount,
  setUserActive,
  SIDEBAR_PAGE_OPTIONS,
  fetchDepartments,
  createDepartment,
  deleteDepartment,
  fetchOrders,
} from "../../../services/schemaApi";
import { friendlyError } from "../../../utils/friendlyError";

// ---- default sidebar access per role --------------------------------------
const DEFAULT_PERMISSIONS = {
  employee: {
    "my-profile": true,
    "assign-task": true,
    "pending-tasks": true,
    "completed-tasks": true,
    troubleshoot: true,
    "checklist-pending": true,
    "delegation-tasks": true,
    tester: true,
    "ai-helper": true,
    meeting: true,
  },
  hod: {
    dashboard: true,
    "assign-task": true,
    "pending-tasks": true,
    "completed-tasks": true,
    "tasks-table": true,
    "checklist-assign": true,
    "checklist-pending": true,
    "delegation-form": true,
    "delegation-tasks": true,
    "pc-page": true,
    "assign-tester": true,
    tester: true,
    "approval-delivery": true,
    "order-list": true,
    meeting: true,
    holidays: true,
  },
  admin: {
    "my-profile": true,
    dashboard: true,
    "assign-task": true,
    "tasks-table": true,
    "pending-tasks": true,
    "completed-tasks": true,
    "order-list": true,
    troubleshoot: true,
    "ai-helper": true,
    reports: true,
    "delegation-form": true,
    "delegation-tasks": true,
    "pc-page": true,
    "assign-tester": true,
    tester: true,
    "approval-delivery": true,
    "inform-customer": true,
    "checklist-assign": true,
    "checklist-pending": true,
    "autorocket-tasks": true,
    "mis-dashboard": true,
    "leave-approvals": true,
    meeting: true,
    holidays: true,
    "add-user": true,
    "add-company": true,
  },
  company: {
    dashboard: true,
    "assign-task": true,
    "company-systems": true,
    "company-tasks": true,
    troubleshoot: true,
    "ai-helper": true,
    "company-profile": true,
  },
};

const PAGE_META = {
  "my-profile": {
    icon: User,
    blurb: "Personal profile, tasks & leave requests",
    tint: "from-violet-500/15 to-indigo-500/5",
    ring: "ring-violet-200",
    iconBg: "bg-violet-100 text-violet-600",
  },
  dashboard: {
    icon: BarChart3,
    blurb: "Overview & key statistics",
    tint: "from-sky-500/15 to-blue-500/5",
    ring: "ring-sky-200",
    iconBg: "bg-sky-100 text-sky-600",
  },
  "assign-task": {
    icon: Plus,
    blurb: "Create tasks / tickets",
    tint: "from-violet-500/15 to-purple-500/5",
    ring: "ring-violet-200",
    iconBg: "bg-violet-100 text-violet-600",
  },
  "tasks-table": {
    icon: FileText,
    blurb: "Internal task desk & work logs",
    tint: "from-indigo-500/15 to-blue-500/5",
    ring: "ring-indigo-200",
    iconBg: "bg-indigo-100 text-indigo-600",
  },
  "pending-tasks": {
    icon: Clock,
    blurb: "Open work queue & pending list",
    tint: "from-amber-500/15 to-orange-500/5",
    ring: "ring-amber-200",
    iconBg: "bg-amber-100 text-amber-600",
  },
  "completed-tasks": {
    icon: CheckCircle,
    blurb: "Finished work & completion history",
    tint: "from-emerald-500/15 to-green-500/5",
    ring: "ring-emerald-200",
    iconBg: "bg-emerald-100 text-emerald-600",
  },
  troubleshoot: {
    icon: Settings,
    blurb: "Issue tracker & bug reporting",
    tint: "from-slate-500/15 to-gray-500/5",
    ring: "ring-slate-200",
    iconBg: "bg-slate-100 text-slate-600",
  },
  "ai-helper": {
    icon: Bot,
    blurb: "AI consultant & smart assistant",
    tint: "from-rose-500/15 to-red-500/5",
    ring: "ring-rose-200",
    iconBg: "bg-rose-100 text-rose-600",
  },
  reports: {
    icon: Sparkles,
    blurb: "Analytics, reports & performance",
    tint: "from-blue-500/15 to-indigo-500/5",
    ring: "ring-blue-200",
    iconBg: "bg-blue-100 text-blue-600",
  },
  "delegation-form": {
    icon: UserPlus,
    blurb: "Delegate tasks to team members",
    tint: "from-indigo-500/15 to-violet-500/5",
    ring: "ring-indigo-200",
    iconBg: "bg-indigo-100 text-indigo-600",
  },
  "delegation-tasks": {
    icon: ClipboardList,
    blurb: "Track & manage delegated work",
    tint: "from-violet-500/15 to-fuchsia-500/5",
    ring: "ring-violet-200",
    iconBg: "bg-violet-100 text-violet-600",
  },
  "pc-page": {
    icon: LayoutList,
    blurb: "Pending party & delegation desk",
    tint: "from-sky-500/15 to-cyan-500/5",
    ring: "ring-sky-200",
    iconBg: "bg-sky-100 text-sky-600",
  },
  "assign-tester": {
    icon: ClipboardCheck,
    blurb: "Assign a tester to delivered work",
    tint: "from-teal-500/15 to-teal-500/5",
    ring: "ring-teal-200",
    iconBg: "bg-teal-100 text-teal-600",
  },
  tester: {
    icon: FlaskConical,
    blurb: "Test & verify delivered systems",
    tint: "from-cyan-500/15 to-cyan-500/5",
    ring: "ring-cyan-200",
    iconBg: "bg-cyan-100 text-cyan-600",
  },
  "approval-delivery": {
    icon: ShieldCheck,
    blurb: "Final review & delivery approval",
    tint: "from-emerald-500/15 to-emerald-500/5",
    ring: "ring-emerald-200",
    iconBg: "bg-emerald-100 text-emerald-600",
  },
  "checklist-assign": {
    icon: UserPlus,
    blurb: "Assign standard checklist tasks",
    tint: "from-violet-500/15 to-violet-500/5",
    ring: "ring-violet-200",
    iconBg: "bg-violet-100 text-violet-600",
  },
  "checklist-pending": {
    icon: ClipboardList,
    blurb: "Pending checklist & routine duties",
    tint: "from-amber-500/15 to-amber-500/5",
    ring: "ring-amber-200",
    iconBg: "bg-amber-100 text-amber-600",
  },
  holidays: {
    icon: CalendarDays,
    blurb: "Company holiday calendar & leave list",
    tint: "from-rose-500/15 to-rose-500/5",
    ring: "ring-rose-200",
    iconBg: "bg-rose-100 text-rose-600",
  },
  "order-list": {
    icon: Package,
    blurb: "View orders and client systems",
    tint: "from-amber-500/15 to-orange-500/5",
    ring: "ring-amber-200",
    iconBg: "bg-amber-100 text-amber-600",
  },
  "inform-customer": {
    icon: Send,
    blurb: "Client notifications & delivery alerts",
    tint: "from-indigo-500/15 to-blue-500/5",
    ring: "ring-indigo-200",
    iconBg: "bg-indigo-100 text-indigo-600",
  },
  "system-approvals": {
    icon: FileCheck2,
    blurb: "Review & approve requested systems",
    tint: "from-emerald-500/15 to-green-500/5",
    ring: "ring-emerald-200",
    iconBg: "bg-emerald-100 text-emerald-600",
  },
  meeting: {
    icon: CalendarCheck,
    blurb: "Employee training & meeting SOP",
    tint: "from-purple-500/15 to-indigo-500/5",
    ring: "ring-purple-200",
    iconBg: "bg-purple-100 text-purple-600",
  },
  "company-tasks": {
    icon: CheckCircle,
    blurb: "All company tasks with status filter",
    tint: "from-emerald-500/15 to-green-500/5",
    ring: "ring-emerald-200",
    iconBg: "bg-emerald-100 text-emerald-600",
  },
  "company-systems": {
    icon: Building2,
    blurb: "Client system modules and task tree",
    tint: "from-blue-500/15 to-sky-500/5",
    ring: "ring-blue-200",
    iconBg: "bg-blue-100 text-blue-600",
  },
  "company-profile": {
    icon: Building2,
    blurb: "Company profile, credentials & details",
    tint: "from-slate-500/15 to-gray-500/5",
    ring: "ring-slate-200",
    iconBg: "bg-slate-100 text-slate-600",
  },
  "add-user": {
    icon: UserPlus,
    blurb: "Create & manage internal users",
    tint: "from-violet-500/15 to-purple-500/5",
    ring: "ring-violet-200",
    iconBg: "bg-violet-100 text-violet-600",
  },
  "add-company": {
    icon: Building2,
    blurb: "Create & manage client companies",
    tint: "from-amber-500/15 to-yellow-500/5",
    ring: "ring-amber-200",
    iconBg: "bg-amber-100 text-amber-600",
  },
  "autorocket-tasks": {
    icon: Rocket,
    blurb: "All Autorocket tasks & activity log",
    tint: "from-orange-500/15 to-rose-500/5",
    ring: "ring-orange-200",
    iconBg: "bg-orange-100 text-orange-600",
  },
  "mis-dashboard": {
    icon: Gauge,
    blurb: "Weekly / monthly MIS scorecard per person",
    tint: "from-blue-500/15 to-emerald-500/5",
    ring: "ring-blue-200",
    iconBg: "bg-blue-100 text-blue-600",
  },
  "leave-approvals": {
    icon: CalendarOff,
    blurb: "Approve leave requests & transfer tasks",
    tint: "from-rose-500/15 to-amber-500/5",
    ring: "ring-rose-200",
    iconBg: "bg-rose-100 text-rose-600",
  },
};

// pages that make sense to offer a company account
const COMPANY_PAGES = new Set([
  "dashboard",
  "assign-task",
  "company-systems",
  "company-tasks",
  "company-profile",
  "troubleshoot",
  "ai-helper",
]);

// pages that make sense to offer an internal user (employee / hod / admin)
const INTERNAL_USER_PAGES = new Set([
  "my-profile",
  "dashboard",
  "pc-page",
  "assign-task",
  "tasks-table",
  "pending-tasks",
  "completed-tasks",
  "order-list",
  "assign-tester",
  "tester",
  "approval-delivery",
  "inform-customer",
  "system-approvals",
  "troubleshoot",
  "ai-helper",
  "reports",
  "delegation-form",
  "delegation-tasks",
  "checklist-assign",
  "checklist-pending",
  "autorocket-tasks",
  "mis-dashboard",
  "leave-approvals",
  "meeting",
  "holidays",
  "add-user",
  "add-company",
]);

const DEPARTMENTS = ["Development", "Testing", "Sales", "Support", "Accounts", "HR", "Operations", "Management"];
const INDUSTRIES = ["Manufacturing", "Mining", "Retail", "Services", "Healthcare", "Education", "Logistics", "Other"];

// must match users_phone_check in migration_user_company_details.sql
const PHONE_RE = /^\+?[0-9][0-9 \-]{8,18}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const inputCls =
  "w-full px-3.5 py-2.5 text-sm border border-gray-200 rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/25 focus:border-indigo-400 transition placeholder:text-gray-400";

function Field({ label, required, hint, children, className = "" }) {
  return (
    <label className={`block ${className}`}>
      <span className="block text-xs font-semibold text-gray-600 mb-1.5">
        {label}
        {required && <span className="text-red-500"> *</span>}
      </span>
      {children}
      {hint && <span className="block text-[11px] text-gray-400 mt-1">{hint}</span>}
    </label>
  );
}

const permKeys = (p) => (p && typeof p === "object" ? Object.keys(p).filter((k) => p[k] === true) : []);

const blankForm = (kind) => ({
  name: "", username: "", password: "", role: kind === "company" ? "company" : "employee",
  is_active: true, phone: "", email: "", department: "", department_id: null, contact_person: "",
  account_manager_id: "",
  address: "", city: "", state: "", gst_number: "", website: "", industry: "",
});

const fromRow = (u) => ({
  name: u.name || "", username: u.username || "", password: "", role: u.role,
  is_active: u.is_active !== false, phone: u.phone || "", email: u.email || "",
  department: u.dept?.name || u.department || "",
  department_id: u.department_id || null,
  contact_person: u.contact_person || "",
  account_manager_id: u.account_manager_id ? String(u.account_manager_id) : "",
  address: u.address || "", city: u.city || "", state: u.state || "",
  gst_number: u.gst_number || "", website: u.website || "", industry: u.industry || "",
});

function AccountModal({ kind, mode, initial, editingId, existing, onClose, onSaved, departments = [], onDeptAdded, accountManagers = [] }) {
  const isCompany = kind === "company";
  const [form, setForm] = useState(initial);
  const [keys, setKeys] = useState(initial.__keys);
  const [tab, setTab] = useState("details");
  const [pageSearch, setPageSearch] = useState("");
  const [showPw, setShowPw] = useState(mode === "create");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [deptDropOpen, setDeptDropOpen] = useState(false);
  const [addingDept, setAddingDept] = useState(false);
  const [newDeptName, setNewDeptName] = useState("");
  const [savingDept, setSavingDept] = useState(false);
  const deptDropRef = useRef(null);
  useEffect(() => {
    if (!deptDropOpen) return;
    const handler = (e) => { if (deptDropRef.current && !deptDropRef.current.contains(e.target)) setDeptDropOpen(false); };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [deptDropOpen]);
  const set = (k, v) => setForm((p) => ({ ...p, [k]: v }));

  const isEmployeeRole = !isCompany && (form.role === "employee" || form.role === "user");
  const pages = useMemo(
    () =>
      SIDEBAR_PAGE_OPTIONS.filter((p) => {
        if (isCompany) return COMPANY_PAGES.has(p.key);
        if (isEmployeeRole && p.key === "dashboard") return false;
        return INTERNAL_USER_PAGES.has(p.key);
      }),
    [isCompany, isEmployeeRole]
  );

  const filteredPages = useMemo(() => {
    const q = pageSearch.trim().toLowerCase();
    if (!q) return pages;
    return pages.filter((p) => {
      const meta = PAGE_META[p.key] || {};
      const lbl = (isCompany && p.key === "dashboard" ? "Company Dashboard (Client Profile)" : p.label || "").toLowerCase();
      const blurb = (isCompany && p.key === "dashboard" ? "Client profile dashboard, KPIs, charts & task table" : meta.blurb || "").toLowerCase();
      const key = (p.key || "").toLowerCase();
      return lbl.includes(q) || blurb.includes(q) || key.includes(q);
    });
  }, [pages, pageSearch, isCompany]);

  const onRoleChange = (role) => {
    set("role", role);
    setKeys(permKeys(DEFAULT_PERMISSIONS[role]));
  };
  const toggleKey = (k) => {
    if (k === "dashboard" && !isEmployeeRole) return;
    setKeys((prev) => (prev.includes(k) ? prev.filter((x) => x !== k) : [...prev, k]));
  };

  const validate = () => {
    if (!form.name.trim()) return isCompany ? "Company name is required." : "Full name is required.";
    const username = form.username.trim();
    if (!username) return "Username is required.";
    if (mode === "create" && !form.password) return "Password is required.";
    if (form.phone.trim() && !PHONE_RE.test(form.phone.trim()))
      return "Phone must be 10–15 digits, optionally starting with + (e.g. +919876543210).";
    if (form.email.trim() && !EMAIL_RE.test(form.email.trim())) return "Email is not valid.";
    const clash = existing.find(
      (u) => u.id !== editingId && String(u.username).toLowerCase() === username.toLowerCase()
    );
    if (clash) return `Username “${username}” is already taken.`;
    if (isCompany) {
      const dup = existing.find(
        (u) =>
          u.id !== editingId &&
          String(u.company_name || u.name).trim().toLowerCase() === form.name.trim().toLowerCase()
      );
      if (dup) return `Company “${form.name.trim()}” already exists.`;
    }
    return "";
  };

  const submit = async (e) => {
    e.preventDefault();
    const msg = validate();
    if (msg) {
      setError(msg);
      setTab("details");
      return;
    }
    setError("");
    setSaving(true);
    try {
      const permission = {};
      // Store explicit false for unchecked pages so legacy-default pages can still be revoked
      pages.forEach((p) => {
        permission[p.key] = (!isEmployeeRole && p.key === "dashboard") || keys.includes(p.key);
      });
      keys.forEach((k) => {
        if (!(isEmployeeRole && k === "dashboard")) permission[k] = true;
      });
      permission.dashboard = !isEmployeeRole;
      const payload = { ...form, company_name: isCompany ? form.name : null, permission };
      const saved =
        mode === "create" ? await createAccount(payload) : await updateAccount(editingId, payload);
      onSaved(saved, mode);
    } catch (err) {
      setError(
        err?.code === "23505"
          ? "That username already exists. Please choose a different username."
          : friendlyError(err, "Could not save. Please try again.")
      );
    } finally {
      setSaving(false);
    }
  };

  const roleLabel = isCompany ? "Company" : form.role === "admin" ? "Admin" : form.role === "hod" ? "HOD" : "Employee";

  return createPortal(
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-3 sm:p-6 bg-black/40" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <form onSubmit={submit} className="bg-white w-full max-w-3xl max-h-[92vh] rounded-2xl shadow-2xl flex flex-col overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
          <h2 className="text-lg font-bold text-gray-900">
            {mode === "create" ? `Add ${roleLabel}` : `Edit ${roleLabel}`}
          </h2>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg text-gray-400 hover:bg-gray-100">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex gap-1 px-5 pt-3 border-b border-gray-100">
          {[["details", "Details"], ["access", `Page Management (${keys.length || 1})`]].map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`px-3.5 py-2 text-sm font-semibold rounded-t-lg border-b-2 -mb-px transition ${
                tab === id ? "border-indigo-500 text-indigo-700" : "border-transparent text-gray-500 hover:text-gray-800"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-5 space-y-4">
          {error && (
            <div className="flex items-start gap-2 rounded-xl bg-red-50 text-red-700 text-sm px-3.5 py-2.5">
              <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" /> <span>{error}</span>
            </div>
          )}

          {tab === "details" && (
            <>
              {!isCompany && (
                <Field label="Role" required>
                  <div className="grid grid-cols-2 gap-2">
                    {[["employee", "Employee"], ["admin", "Admin"], ...(form.role === "hod" ? [["hod", "HOD"]] : [])].map(
                      ([val, label]) => (
                        <button
                          key={val}
                          type="button"
                          onClick={() => onRoleChange(val)}
                          className={`py-2.5 rounded-xl text-sm font-semibold border transition ${
                            form.role === val
                              ? "bg-indigo-50 border-indigo-300 text-indigo-700"
                              : "bg-white border-gray-200 text-gray-600 hover:bg-gray-50"
                          }`}
                        >
                          {label}
                        </button>
                      )
                    )}
                  </div>
                </Field>
              )}

              <Field label={isCompany ? "Company Name" : "Full Name"} required>
                <input className={inputCls} value={form.name} onChange={(e) => set("name", e.target.value)}
                  placeholder={isCompany ? "e.g. Passary Minerals" : "e.g. Rahul Sharma"} />
              </Field>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Field label="Username" required hint="Used to log in. Must be unique.">
                  <input className={inputCls} value={form.username} autoComplete="off"
                    onChange={(e) => set("username", e.target.value)} />
                </Field>
                <Field label={mode === "create" ? "Password" : "New Password"} required={mode === "create"}
                  hint={mode === "edit" ? "Leave blank to keep the current password." : undefined}>
                  <div className="relative">
                    <input className={`${inputCls} pr-10`} type={showPw ? "text" : "password"} value={form.password}
                      autoComplete="new-password" onChange={(e) => set("password", e.target.value)} />
                    <button type="button" onClick={() => setShowPw((s) => !s)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-700">
                      {showPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </Field>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Field label="Phone / WhatsApp" hint="Used for WhatsApp notifications. e.g. +919876543210">
                  <input className={inputCls} value={form.phone} inputMode="tel" placeholder="+91XXXXXXXXXX"
                    onChange={(e) => set("phone", e.target.value)} />
                </Field>
                <Field label="Email">
                  <input className={inputCls} type="email" value={form.email}
                    onChange={(e) => set("email", e.target.value)} />
                </Field>
              </div>

              {!isCompany && (
                <Field label="Department">
                  <div className="relative" ref={deptDropRef}>
                    <button
                      type="button"
                      onClick={() => setDeptDropOpen((v) => !v)}
                      className={`${inputCls} flex items-center justify-between text-left`}
                    >
                      <span className={form.department ? "text-gray-900" : "text-gray-400"}>
                        {form.department || "Pick a department"}
                      </span>
                      <svg className={`w-4 h-4 text-gray-400 transition-transform ${deptDropOpen ? "rotate-180" : ""}`} fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" /></svg>
                    </button>

                    {deptDropOpen && (
                      <div data-kbd-menu className="absolute z-50 w-full mt-1 bg-white border border-gray-200 rounded-xl shadow-lg overflow-hidden">
                        {/* Clear option */}
                        {form.department && (
                          <button
                            type="button"
                            data-kbd-option
                            onClick={() => { set("department", ""); set("department_id", null); setDeptDropOpen(false); }}
                            className="w-full px-3.5 py-2 text-sm text-left text-gray-400 hover:bg-gray-50 italic"
                          >
                            — Clear selection
                          </button>
                        )}
                        {/* Only DB departments */}
                        <div className="max-h-44 overflow-y-auto">
                          {departments.length === 0 ? (
                            <p className="px-3.5 py-3 text-xs text-gray-400 italic">No departments yet. Add one below.</p>
                          ) : (
                            departments.map((d) => (
                              <button
                                key={d.id}
                                type="button"
                                data-kbd-option
                                onClick={() => { set("department", d.name); set("department_id", d.id); setDeptDropOpen(false); }}
                                className={`w-full px-3.5 py-2 text-sm text-left hover:bg-indigo-50 hover:text-indigo-700 transition ${form.department === d.name ? "bg-indigo-50 text-indigo-700 font-semibold" : "text-gray-700"}`}
                              >
                                {d.name}
                              </button>
                            ))
                          )}
                        </div>
                        {/* Divider */}
                        <div className="border-t border-gray-100" />
                        {/* Add new department */}
                        {!addingDept ? (
                          <button
                            type="button"
                            data-kbd-option
                            onClick={() => { setAddingDept(true); setNewDeptName(""); }}
                            className="w-full px-3.5 py-2.5 text-sm text-left text-indigo-600 font-semibold hover:bg-indigo-50 flex items-center gap-2 transition"
                          >
                            <Plus className="w-4 h-4" /> Add New Department
                          </button>
                        ) : (
                          <div className="p-2.5 space-y-2">
                            <input
                              autoFocus
                              className="w-full px-3 py-2 text-sm border border-indigo-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500/25"
                              placeholder="Department name…"
                              value={newDeptName}
                              onChange={(e) => setNewDeptName(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === "Escape") { e.preventDefault(); setAddingDept(false); }
                                if (e.key === "Enter") {
                                  e.preventDefault(); // save the department, don't submit the account form
                                  e.currentTarget.parentElement.querySelector("button[data-save]")?.click();
                                }
                              }}
                            />
                            <div className="flex gap-1.5">
                              <button
                                data-save
                                type="button"
                                disabled={savingDept || !newDeptName.trim()}
                                onClick={async () => {
                                  if (!newDeptName.trim()) return;
                                  setSavingDept(true);
                                  try {
                                    const saved = await createDepartment({ name: newDeptName.trim() });
                                    onDeptAdded?.(saved);
                                    set("department", saved.name);
                                    set("department_id", saved.id);
                                    setAddingDept(false);
                                    setDeptDropOpen(false);
                                  } catch (ex) {
                                    alert(friendlyError(ex, "Could not add department. Please try again."));
                                  } finally {
                                    setSavingDept(false);
                                  }
                                }}
                                className="flex-1 px-3 py-1.5 rounded-lg text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 transition"
                              >
                                {savingDept ? "Saving…" : "Save"}
                              </button>
                              <button
                                type="button"
                                onClick={() => setAddingDept(false)}
                                className="px-3 py-1.5 rounded-lg text-xs font-semibold text-gray-600 hover:bg-gray-100 transition"
                              >
                                Cancel
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </Field>
              )}

              {isCompany && (
                <>
                  <Field label="Account Manager" hint="Employee or Admin associated with this company (receives its MIS tasks).">
                    <select
                      className={inputCls}
                      value={form.account_manager_id || ""}
                      onChange={(e) => set("account_manager_id", e.target.value)}
                    >
                      <option value="">— Unassigned —</option>
                      {accountManagers.map((m) => (
                        <option key={m.id} value={String(m.id)}>
                          {m.name || m.username} ({m.role})
                        </option>
                      ))}
                    </select>
                  </Field>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <Field label="Contact Person">
                      <input className={inputCls} value={form.contact_person}
                        onChange={(e) => set("contact_person", e.target.value)} />
                    </Field>
                    <Field label="Industry">
                      <input className={inputCls} list="industry-list" value={form.industry}
                        onChange={(e) => set("industry", e.target.value)} />
                      <datalist id="industry-list">
                        {INDUSTRIES.map((d) => <option key={d} value={d} />)}
                      </datalist>
                    </Field>
                  </div>
                  <Field label="Address">
                    <textarea className={inputCls} rows={2} value={form.address}
                      onChange={(e) => set("address", e.target.value)} />
                  </Field>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <Field label="City">
                      <input className={inputCls} value={form.city} onChange={(e) => set("city", e.target.value)} />
                    </Field>
                    <Field label="State">
                      <input className={inputCls} value={form.state} onChange={(e) => set("state", e.target.value)} />
                    </Field>
                    <Field label="GST Number">
                      <input className={`${inputCls} uppercase`} value={form.gst_number} maxLength={15}
                        onChange={(e) => set("gst_number", e.target.value.toUpperCase())} />
                    </Field>
                    <Field label="Website">
                      <input className={inputCls} value={form.website} placeholder="https://"
                        onChange={(e) => set("website", e.target.value)} />
                    </Field>
                  </div>
                </>
              )}

              <label className="flex items-center gap-2.5 text-sm text-gray-700 cursor-pointer select-none pt-1">
                <input type="checkbox" checked={form.is_active} onChange={(e) => set("is_active", e.target.checked)}
                  className="w-4 h-4 rounded border-gray-300 text-indigo-600" />
                Active (can log in)
              </label>
            </>
          )}

          {tab === "access" && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-semibold text-gray-900 flex items-center gap-2">
                    <LayoutGrid className="w-4 h-4 text-indigo-600" />
                    Sidebar Page Management
                  </h3>
                  <p className="text-xs text-gray-500 mt-0.5">
                    Choose which pages this {isCompany ? "company" : "user"} can open in the dashboard sidebar.
                  </p>
                </div>
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-indigo-50 text-indigo-700 ring-1 ring-indigo-100">
                  <span className="w-1.5 h-1.5 rounded-full bg-indigo-500" />
                  {keys.length || 1} / {pages.length} pages enabled
                </span>
              </div>

              {/* Quick actions & Search bar */}
              <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1">
                <div className="relative flex-1 min-w-[200px] max-w-xs">
                  <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                  <input
                    type="text"
                    value={pageSearch}
                    onChange={(e) => setPageSearch(e.target.value)}
                    placeholder="Search pages..."
                    className="w-full pl-9 pr-7 py-1.5 text-xs border border-gray-200 rounded-xl bg-gray-50/50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/25 focus:border-indigo-400 transition placeholder:text-gray-400"
                  />
                  {pageSearch && (
                    <button
                      type="button"
                      onClick={() => setPageSearch("")}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
                <div className="flex items-center gap-1.5 text-xs font-semibold">
                  <button
                    type="button"
                    className="px-2.5 py-1.5 rounded-lg text-indigo-600 hover:bg-indigo-50 transition"
                    onClick={() => setKeys(pages.map((p) => p.key))}
                  >
                    Select all
                  </button>
                  <button
                    type="button"
                    className="px-2.5 py-1.5 rounded-lg text-gray-500 hover:bg-gray-100 transition"
                    onClick={() => setKeys(isEmployeeRole ? ["my-profile"] : ["dashboard"])}
                  >
                    Deselect all
                  </button>
                  <button
                    type="button"
                    className="px-2.5 py-1.5 rounded-lg text-gray-500 hover:bg-gray-100 transition"
                    onClick={() => setKeys(permKeys(DEFAULT_PERMISSIONS[form.role] || DEFAULT_PERMISSIONS.employee))}
                  >
                    Reset default
                  </button>
                </div>
              </div>

              {/* Cards Grid identical to User Access page */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                {filteredPages.map((page) => {
                  const meta = PAGE_META[page.key] || PAGE_META.dashboard;
                  const Icon = meta.icon;
                  const isDash = page.key === "dashboard" && !isEmployeeRole;
                  const cardLabel = isCompany && isDash ? "Company Dashboard (Client Profile)" : page.label;
                  const cardBlurb = isCompany && isDash ? "Client profile dashboard, KPIs, charts & task table" : meta.blurb;
                  const on = isDash || keys.includes(page.key);
                  const disabled = isDash;

                  return (
                    <button
                      key={page.key}
                      type="button"
                      disabled={disabled}
                      onClick={() => toggleKey(page.key)}
                      className={`group relative text-left rounded-2xl border p-3.5 transition-all duration-200 ${
                        on
                          ? `bg-gradient-to-br ${meta.tint} border-transparent ring-1 ${meta.ring} shadow-sm`
                          : "bg-white border-gray-200 hover:border-gray-300 hover:shadow-sm"
                      } ${
                        disabled
                          ? "cursor-default opacity-90"
                          : "cursor-pointer active:scale-[0.98]"
                      }`}
                    >
                      <div className="flex items-start gap-3">
                        <div
                          className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 transition ${
                            on ? meta.iconBg : "bg-gray-100 text-gray-400"
                          }`}
                        >
                          <Icon className="w-5 h-5" />
                        </div>
                        <div className="min-w-0 flex-1 pt-0.5">
                          <div className="flex items-center justify-between gap-2">
                            <p
                              className={`text-sm font-semibold truncate ${
                                on ? "text-gray-900" : "text-gray-600"
                              }`}
                            >
                              {cardLabel}
                            </p>
                            <span
                              className={`shrink-0 w-5 h-5 rounded-full flex items-center justify-center transition ${
                                on
                                  ? "bg-indigo-600 text-white shadow-sm shadow-indigo-500/30"
                                  : "bg-gray-100 text-transparent ring-1 ring-gray-200"
                              }`}
                            >
                              <CheckCircle2 className="w-3 h-3" />
                            </span>
                          </div>
                          <p className="text-[11px] text-gray-500 mt-0.5 line-clamp-1">
                            {cardBlurb}
                          </p>
                          {isDash && (
                            <span className="inline-block mt-1 text-[10px] font-bold uppercase tracking-wider text-sky-600/90">
                              Always on
                            </span>
                          )}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>

              {filteredPages.length === 0 && (
                <div className="py-8 text-center text-sm text-gray-500">
                  No pages found matching &ldquo;{pageSearch}&rdquo;.
                </div>
              )}

              <p className="text-[11.5px] text-gray-400 pt-1">
                Pages enabled above are saved directly in the user&apos;s database record (<code>permission</code> column) and will be displayed in their sidebar.
              </p>
            </div>
          )}
        </div>

        <div className="flex justify-end gap-2 px-5 py-4 border-t border-gray-100 bg-gray-50/60">
          <button type="button" onClick={onClose}
            className="px-4 py-2.5 rounded-xl text-sm font-semibold text-gray-600 hover:bg-gray-100">Cancel</button>
          <button type="submit" disabled={saving}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-indigo-600 text-white text-sm font-semibold hover:bg-indigo-700 disabled:opacity-60">
            <Save className="w-4 h-4" /> {saving ? "Saving…" : mode === "create" ? "Create" : "Save changes"}
          </button>
        </div>
      </form>
    </div>,
    document.body
  );
}

/**
 * Settings page: list + create + edit for accounts in public.users.
 *   kind="user"    -> roles employee / admin / hod
 *   kind="company" -> role company
 */
export default function AccountManager({ kind, title, subtitle, icon: Icon }) {
  const isCompany = kind === "company";
  const roles = isCompany ? ["company"] : ["employee", "admin", "hod"];

  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [deptFilter, setDeptFilter] = useState("all");
  const [modal, setModal] = useState(null); // { mode, row }
  const [handoverUser, setHandoverUser] = useState(null);
  const [linkedIds, setLinkedIds] = useState(null); // null = not checked, so no delete
  const [deletingId, setDeletingId] = useState(null);
  const [departments, setDepartments] = useState([]);
  const [ordersByCompany, setOrdersByCompany] = useState(new Map());
  const [accountManagers, setAccountManagers] = useState([]);
  const [managerNameById, setManagerNameById] = useState(new Map());

  // Dept filter dropdown state
  const [deptDropOpen, setDeptDropOpen] = useState(false);
  const [addingFilterDept, setAddingFilterDept] = useState(false);
  const [newFilterDeptName, setNewFilterDeptName] = useState("");
  const [savingFilterDept, setSavingFilterDept] = useState(false);
  const [deletingDeptId, setDeletingDeptId] = useState(null);
  const filterDeptRef = useRef(null);
  useEffect(() => {
    if (!deptDropOpen) return;
    const handler = (e) => { if (filterDeptRef.current && !filterDeptRef.current.contains(e.target)) { setDeptDropOpen(false); setAddingFilterDept(false); } };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [deptDropOpen]);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [accountRows, deptRows, orderRows] = await Promise.all([
        fetchAccounts(roles),
        fetchDepartments({ includeInactive: false }).catch(() => []),
        isCompany ? fetchOrders().catch(() => []) : Promise.resolve([]),
      ]);
      setRows(accountRows);
      setDepartments(deptRows);

      if (!isCompany) {
        setLinkedIds(null);
        fetchLinkedUserIds(accountRows)
          .then(setLinkedIds)
          .catch((e) => console.error("linked users check", e));
      }

      if (isCompany) {
        const userMap = new Map(
          accountRows.map((u) => [Number(u.id), u.name || u.username])
        );
        try {
          const internal = await fetchAccounts(["employee", "admin", "hod"]).catch(() => []);
          internal.forEach((u) => userMap.set(Number(u.id), u.name || u.username));
          setAccountManagers(
            internal.filter((u) => u.is_active !== false && ["employee", "admin"].includes((u.role || "").toLowerCase()))
          );
        } catch {}
        setManagerNameById(userMap);

        const byCompany = new Map();
        (orderRows || []).forEach((o) => {
          const key = String(o.party_name || "").trim().toLowerCase();
          if (!key) return;
          const uid = Number(o.account_manager_id || o.mis_id || o.staff_id);
          const name = o.account_manager?.name || o.account_manager?.username || o.mis?.name || o.mis?.username || (uid ? userMap.get(uid) : null);
          if (!name) return;
          if (!byCompany.has(key)) byCompany.set(key, new Set());
          byCompany.get(key).add(name);
        });
        setOrdersByCompany(byCompany);
      }
    } catch (e) {
      setError(friendlyError(e, "Could not load. Please try again."));
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(""), 3500);
    return () => clearTimeout(t);
  }, [toast]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((u) => {
      if (roleFilter !== "all" && u.role !== roleFilter) return false;
      if (statusFilter === "active" && !u.is_active) return false;
      if (statusFilter === "inactive" && u.is_active) return false;
      if (!isCompany && deptFilter !== "all") {
        const userDept = u.dept?.name || u.department || "";
        if (userDept !== deptFilter) return false;
      }
      if (!q) return true;
      return [u.name, u.username, u.phone, u.email, u.department, u.company_name, u.contact_person, u.city]
        .some((v) => String(v || "").toLowerCase().includes(q));
    });
  }, [rows, search, roleFilter, statusFilter, deptFilter, isCompany]);

  const openCreate = () => {
    const f = blankForm(kind);
    const defPerm = DEFAULT_PERMISSIONS[f.role] || DEFAULT_PERMISSIONS.employee;
    setModal({ mode: "create", row: null, form: { ...f, __keys: permKeys(defPerm) } });
  };
  const openEdit = (u) => {
    let keys = [];
    let perm = u.permission;
    if (typeof perm === "string") {
      try {
        perm = JSON.parse(perm);
      } catch {
        /* ignore */
      }
    }
    if (perm && typeof perm === "object") {
      if (perm.all === true) {
        keys = (isCompany
          ? SIDEBAR_PAGE_OPTIONS.filter((p) => COMPANY_PAGES.has(p.key))
          : SIDEBAR_PAGE_OPTIONS.filter((p) => INTERNAL_USER_PAGES.has(p.key))
        ).map((p) => p.key);
      } else {
        keys = permKeys(perm);
      }
    }
    if (keys.length === 0) {
      const defPerm = DEFAULT_PERMISSIONS[u.role] || DEFAULT_PERMISSIONS.employee;
      keys = permKeys(defPerm);
    }
    // For company accounts: sidebar always shows all default company pages regardless of DB
    // so merge existing keys with company defaults to keep UI in sync with actual sidebar
    if (u.role === "company") {
      const companyDefaults = permKeys(DEFAULT_PERMISSIONS.company);
      keys = [...new Set([...keys, ...companyDefaults])];
    } else if (perm && typeof perm === "object" && perm.all !== true) {
      // Legacy DB rows saved before new pages existed don't have these keys yet:
      // treat undefined as enabled for their target roles, while respecting explicit false.
      const roleDefaults =
        u.role === "admin"
          ? ["my-profile", "autorocket-tasks", "leave-approvals", "mis-dashboard"]
          : u.role === "employee" || u.role === "user"
            ? ["my-profile"]
            : [];
      roleDefaults.forEach((k) => {
        if (perm[k] === undefined && !keys.includes(k)) keys.push(k);
      });
    }
    if (u.role === "employee" || u.role === "user") {
      keys = keys.filter((k) => k !== "dashboard");
    }
    setModal({ mode: "edit", row: u, form: { ...fromRow(u), __keys: keys } });
  };

  const toggleActive = async (u) => {
    try {
      await setUserActive(u.id, !u.is_active);
      setRows((prev) => prev.map((r) => (r.id === u.id ? { ...r, is_active: !u.is_active } : r)));
    } catch (e) {
      alert(friendlyError(e, "Could not update status. Please try again."));
    }
  };

  const currentUserId = (() => {
    try {
      return Number(JSON.parse(sessionStorage.getItem("userSession") || "{}").userId);
    } catch {
      return null;
    }
  })();

  const removeUser = async (u) => {
    if (!window.confirm(`Delete ${u.name || u.username}? This cannot be undone.`)) return;
    setDeletingId(u.id);
    try {
      await deleteUnlinkedUser(u);
      setRows((prev) => prev.filter((r) => r.id !== u.id));
      setToast(`${u.name || u.username} deleted.`);
    } catch (e) {
      alert(friendlyError(e, "Could not delete this user. Please try again."));
      load();
    } finally {
      setDeletingId(null);
    }
  };

  const onSaved = (saved, mode) => {
    setModal(null);
    setToast(`${saved.name} ${mode === "create" ? "created" : "updated"}.`);
    // If updated user is the current session user, sync local session immediately
    try {
      const currentSession = JSON.parse(sessionStorage.getItem("userSession") || "{}");
      if (currentSession.userId === saved.id || currentSession.username === saved.username) {
        currentSession.permission = saved.permission;
        currentSession.permissions = saved.permission;
        const granted = Object.keys(saved.permission || {}).filter((k) => saved.permission[k] === true);
        currentSession.pagination = saved.permission?.all === true ? "all" : granted;
        sessionStorage.setItem("userSession", JSON.stringify(currentSession));
        window.dispatchEvent(new CustomEvent("userSessionUpdated", { detail: currentSession }));
      }
    } catch {
      /* ignore */
    }
    load();
  };

  const [visiblePasswords, setVisiblePasswords] = useState(new Set());
  const togglePw = (id) =>
    setVisiblePasswords((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });

  const roleBadge = {
    admin: "bg-blue-100 text-blue-800", hod: "bg-indigo-100 text-indigo-800",
    employee: "bg-emerald-100 text-emerald-800", company: "bg-amber-100 text-amber-900",
  };

  const userCols = ["Name", "Role", "Department", "Phone", "Email", "Username", "Password", "Status", "Actions"];
  const cell = "px-4 py-3 text-sm text-gray-700 whitespace-nowrap";

  // Avatar color based on first char
  const avatarColor = (name = "") => {
    const colors = [
      "bg-violet-100 text-violet-700", "bg-sky-100 text-sky-700",
      "bg-emerald-100 text-emerald-700", "bg-amber-100 text-amber-700",
      "bg-rose-100 text-rose-700", "bg-indigo-100 text-indigo-700",
      "bg-teal-100 text-teal-700", "bg-orange-100 text-orange-700",
    ];
    return colors[(name.charCodeAt(0) || 0) % colors.length];
  };

  return (
    <div className="max-w-7xl mx-auto">
      {/* Header */}
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="p-2.5 rounded-xl bg-indigo-50 text-indigo-600"><Icon className="w-6 h-6" /></div>
          <div>
            <h1 className="text-xl font-bold text-gray-900">{title}</h1>
            <p className="text-sm text-gray-500">{subtitle}</p>
          </div>
        </div>
        <button onClick={openCreate}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-indigo-600 text-white text-sm font-semibold hover:bg-indigo-700 shadow-sm shadow-indigo-200">
          <Plus className="w-4 h-4" /> {isCompany ? "Add Company" : "Add User"}
        </button>
      </div>

      {/* Filters */}
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input className={`${inputCls} pl-9`} placeholder="Search name, username, phone…" value={search}
            onChange={(e) => setSearch(e.target.value)} />
        </div>
        {!isCompany && (
          <select className={`${inputCls} !w-auto`} value={roleFilter} onChange={(e) => setRoleFilter(e.target.value)}>
            <option value="all">All roles</option>
            <option value="employee">Employee</option>
            <option value="admin">Admin</option>
            <option value="hod">HOD</option>
          </select>
        )}
        {!isCompany && (
          <div className="relative" ref={filterDeptRef}>
            <button
              type="button"
              onClick={() => { setDeptDropOpen((v) => !v); setAddingFilterDept(false); }}
              className={`${inputCls} !w-auto inline-flex items-center gap-2 min-w-[160px] justify-between`}
            >
              <span className={deptFilter === "all" ? "text-gray-500" : "text-gray-900 font-medium"}>
                {deptFilter === "all" ? "All departments" : deptFilter}
              </span>
              <svg className={`w-4 h-4 text-gray-400 transition-transform shrink-0 ${deptDropOpen ? "rotate-180" : ""}`} fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" /></svg>
            </button>

            {deptDropOpen && (
              <div data-kbd-menu className="absolute z-50 left-0 mt-1 w-56 bg-white border border-gray-200 rounded-xl shadow-xl overflow-hidden">
                {/* All departments option */}
                <button
                  type="button"
                  data-kbd-option
                  onClick={() => { setDeptFilter("all"); setDeptDropOpen(false); }}
                  className={`w-full px-3.5 py-2.5 text-sm text-left transition ${deptFilter === "all" ? "bg-indigo-50 text-indigo-700 font-semibold" : "text-gray-700 hover:bg-gray-50"}`}
                >
                  All departments
                </button>

                <div className="border-t border-gray-100" />

                {/* Department list with delete */}
                <div className="max-h-52 overflow-y-auto">
                  {[...new Set([
                    ...departments.map((d) => d.name),
                    ...rows.map((u) => u.dept?.name || u.department).filter(Boolean),
                  ])].sort().map((name) => {
                    const deptObj = departments.find((d) => d.name === name);
                    return (
                      <div
                        key={name}
                        className={`flex items-center justify-between gap-1 px-3.5 py-2 transition ${deptFilter === name ? "bg-indigo-50" : "hover:bg-gray-50"}`}
                      >
                        <button
                          type="button"
                          data-kbd-option
                          onClick={() => { setDeptFilter(name); setDeptDropOpen(false); }}
                          className={`flex-1 text-sm text-left ${deptFilter === name ? "text-indigo-700 font-semibold" : "text-gray-700"}`}
                        >
                          {name}
                        </button>
                        {deptObj && (
                          <button
                            type="button"
                            disabled={deletingDeptId === deptObj.id}
                            title="Delete department"
                            onClick={async (e) => {
                              e.stopPropagation();
                              if (!window.confirm(`Delete department "${name}"?`)) return;
                              setDeletingDeptId(deptObj.id);
                              try {
                                await deleteDepartment(deptObj.id);
                                setDepartments((prev) => prev.filter((d) => d.id !== deptObj.id));
                                if (deptFilter === name) setDeptFilter("all");
                                setToast(`"${name}" deleted.`);
                              } catch (ex) {
                                setToast(friendlyError(ex, "Could not delete this. Please try again."));
                              } finally {
                                setDeletingDeptId(null);
                              }
                            }}
                            className="shrink-0 p-1 rounded-md text-gray-400 hover:text-red-500 hover:bg-red-50 transition"
                          >
                            {deletingDeptId === deptObj.id
                              ? <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                              : <Trash2 className="w-3.5 h-3.5" />}
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>

                <div className="border-t border-gray-100" />

                {/* Add new department */}
                {!addingFilterDept ? (
                  <button
                    type="button"
                    data-kbd-option
                    onClick={() => { setAddingFilterDept(true); setNewFilterDeptName(""); }}
                    className="w-full px-3.5 py-2.5 text-sm text-left text-indigo-600 font-semibold hover:bg-indigo-50 flex items-center gap-2 transition"
                  >
                    <Plus className="w-4 h-4" /> Add New Department
                  </button>
                ) : (
                  <div className="p-2.5 space-y-2">
                    <input
                      autoFocus
                      className="w-full px-3 py-2 text-sm border border-indigo-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500/25"
                      placeholder="Department name…"
                      value={newFilterDeptName}
                      onChange={(e) => setNewFilterDeptName(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Escape") { e.preventDefault(); setAddingFilterDept(false); }
                        if (e.key === "Enter") {
                          e.preventDefault(); // save the department, don't pick a dropdown option
                          e.currentTarget.closest("div").querySelector("button[data-save]")?.click();
                        }
                      }}
                    />
                    <div className="flex gap-1.5">
                      <button
                        data-save
                        type="button"
                        disabled={savingFilterDept || !newFilterDeptName.trim()}
                        onClick={async () => {
                          if (!newFilterDeptName.trim()) return;
                          setSavingFilterDept(true);
                          try {
                            const saved = await createDepartment({ name: newFilterDeptName.trim() });
                            setDepartments((prev) => [...prev, saved].sort((a, b) => a.name.localeCompare(b.name)));
                            setDeptFilter(saved.name);
                            setAddingFilterDept(false);
                            setDeptDropOpen(false);
                            setToast(`"${saved.name}" added.`);
                          } catch (ex) {
                            setToast(friendlyError(ex, "Could not add department. Please try again."));
                          } finally {
                            setSavingFilterDept(false);
                          }
                        }}
                        className="flex-1 px-3 py-1.5 rounded-lg text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 transition"
                      >
                        {savingFilterDept ? "Saving…" : "Save"}
                      </button>
                      <button
                        type="button"
                        onClick={() => setAddingFilterDept(false)}
                        className="px-3 py-1.5 rounded-lg text-xs font-semibold text-gray-600 hover:bg-gray-100 transition"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
        <select className={`${inputCls} !w-auto`} value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
          <option value="all">All status</option>
          <option value="active">Active</option>
          <option value="inactive">Inactive</option>
        </select>
        <button onClick={load} title="Refresh" className="p-2.5 rounded-xl border border-gray-200 text-gray-500 hover:bg-gray-50">
          <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
        </button>
      </div>

      {toast && (
        <div className="mb-3 flex items-center gap-2 rounded-xl bg-emerald-50 text-emerald-700 text-sm px-3.5 py-2.5">
          <CheckCircle2 className="w-4 h-4" /> {toast}
        </div>
      )}
      {error && (
        <div className="mb-3 flex items-center gap-2 rounded-xl bg-red-50 text-red-700 text-sm px-3.5 py-2.5">
          <AlertCircle className="w-4 h-4" /> {error}
        </div>
      )}

      {/* ── TABLE (company + user) ── */}
      {(() => {
        const isLoading = loading && rows.length === 0;
        const isEmpty = !isLoading && filtered.length === 0;
        const companyCols = ["#", "Company", "Account Manager", "Contact Person", "Phone / WhatsApp", "Email", "City", "State", "Industry", "GST No.", "Website", "Username", "Password", "Status", ""];
        const cols = isCompany ? companyCols : userCols;

        return (
          <div className="rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left min-w-max">
                <thead>
                  <tr className="bg-gray-50 border-b border-gray-100">
                    {cols.map((c, i) => (
                      <th key={i} className={`px-4 py-3 text-[11px] font-semibold uppercase tracking-wider text-gray-500 ${c === "" ? "w-24" : ""}`}>
                        {c}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="bg-white divide-y divide-gray-50">
                  {isLoading ? (
                    <tr><td colSpan={cols.length} className="px-4 py-12 text-center text-sm text-gray-400">Loading…</td></tr>
                  ) : isEmpty ? (
                    <tr><td colSpan={cols.length} className="px-4 py-12 text-center text-sm text-gray-400">Nothing found.</td></tr>
                  ) : filtered.map((u, idx) => {
                    const pwVisible = visiblePasswords.has(u.id);
                    const displayName = isCompany ? (u.company_name || u.name) : u.name;
                    return (
                      <tr key={u.id} className="hover:bg-indigo-50/30 transition-colors group">
                        {/* Serial */}
                        {isCompany && (
                          <td className="px-4 py-3 text-xs font-mono text-gray-400 w-10">{idx + 1}</td>
                        )}

                        {/* Name */}
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-2.5">
                            <div className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 text-xs font-bold ${avatarColor(displayName)}`}>
                              {(displayName || "?").charAt(0).toUpperCase()}
                            </div>
                            <span className="text-sm font-semibold text-gray-900 whitespace-nowrap">{displayName || "—"}</span>
                          </div>
                        </td>

                        {isCompany ? (
                          <>
                            <td className="px-4 py-3 whitespace-nowrap">
                              {(() => {
                                const directMgr = u.account_manager_id
                                  ? managerNameById.get(Number(u.account_manager_id)) || `User #${u.account_manager_id}`
                                  : null;
                                const key = String(u.company_name || u.name || "").trim().toLowerCase();
                                const names = directMgr
                                  ? [directMgr]
                                  : Array.from(ordersByCompany.get(key) || []);
                                if (names.length === 0) return <span className="text-gray-300">—</span>;
                                return (
                                  <div className="flex flex-wrap gap-1 max-w-[220px]">
                                    {names.map((n) => (
                                      <span
                                        key={n}
                                        className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold bg-indigo-50 text-indigo-700 border border-indigo-100"
                                      >
                                        {n}
                                      </span>
                                    ))}
                                  </div>
                                );
                              })()}
                            </td>
                            <td className="px-4 py-3 whitespace-nowrap">
                              {u.contact_person
                                ? <span className="text-sm font-medium text-gray-800">{u.contact_person}</span>
                                : <span className="text-gray-300">—</span>}
                            </td>
                            <td className="px-4 py-3 whitespace-nowrap">
                              {u.phone
                                ? <a href={`tel:${u.phone}`} className="text-sm text-indigo-600 hover:underline font-mono">{u.phone}</a>
                                : <span className="text-gray-300">—</span>}
                            </td>
                            <td className="px-4 py-3 text-sm text-indigo-600 whitespace-nowrap max-w-[180px]">
                              <span className="truncate block">{u.email || <span className="text-gray-300">—</span>}</span>
                            </td>
                            <td className="px-4 py-3 text-sm text-gray-600 whitespace-nowrap">{u.city || <span className="text-gray-300">—</span>}</td>
                            <td className="px-4 py-3 text-sm text-gray-600 whitespace-nowrap">{u.state || <span className="text-gray-300">—</span>}</td>
                            <td className="px-4 py-3 text-sm text-gray-600 whitespace-nowrap">{u.industry || <span className="text-gray-300">—</span>}</td>
                            <td className="px-4 py-3 whitespace-nowrap">
                              {u.gst_number
                                ? <span className="text-xs font-mono px-2 py-0.5 rounded-md bg-orange-50 text-orange-700 border border-orange-100">{u.gst_number}</span>
                                : <span className="text-gray-300 text-sm">—</span>}
                            </td>
                            <td className="px-4 py-3 whitespace-nowrap max-w-[160px]">
                              {u.website
                                ? <a href={u.website.startsWith("http") ? u.website : `https://${u.website}`} target="_blank" rel="noopener noreferrer" className="text-xs text-indigo-500 hover:underline truncate block max-w-[150px]">{u.website.replace(/^https?:\/\//, "")}</a>
                                : <span className="text-gray-300 text-sm">—</span>}
                            </td>
                          </>
                        ) : (
                          <>
                            <td className="px-4 py-3 whitespace-nowrap">
                              <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold capitalize ${roleBadge[u.role] || ""}`}>{u.role}</span>
                            </td>
                            <td className="px-4 py-3 text-sm text-gray-600 whitespace-nowrap">{u.dept?.name || u.department || <span className="text-gray-300">—</span>}</td>
                            <td className="px-4 py-3 text-sm text-gray-600 whitespace-nowrap">{u.phone || <span className="text-gray-300">—</span>}</td>
                            <td className="px-4 py-3 text-sm text-indigo-600 whitespace-nowrap max-w-[180px]">
                              <span className="truncate block">{u.email || <span className="text-gray-300">—</span>}</span>
                            </td>
                          </>
                        )}

                        {/* Username */}
                        <td className="px-4 py-3 whitespace-nowrap">
                          <span className="text-xs font-mono bg-gray-50 text-gray-700 px-2 py-1 rounded-md border border-gray-100">{u.username || "—"}</span>
                        </td>

                        {/* Password */}
                        <td className="px-4 py-3 whitespace-nowrap">
                          <div className="flex items-center gap-1.5">
                            <span className={`text-xs font-mono ${pwVisible ? "text-gray-800" : "text-gray-400 tracking-widest"}`}>
                              {u.password ? (pwVisible ? u.password : "••••••••") : "—"}
                            </span>
                            {u.password && (
                              <button type="button" onClick={() => togglePw(u.id)}
                                className="text-gray-400 hover:text-indigo-500 transition shrink-0"
                                title={pwVisible ? "Hide" : "Show"}>
                                {pwVisible ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                              </button>
                            )}
                          </div>
                        </td>

                        {/* Status */}
                        <td className="px-4 py-3 whitespace-nowrap">
                          <button onClick={() => toggleActive(u)} title="Toggle active"
                            className={`inline-flex items-center gap-1 text-xs font-semibold transition ${u.is_active ? "text-emerald-600 hover:text-emerald-700" : "text-gray-400 hover:text-gray-600"}`}>
                            {u.is_active ? <ToggleRight className="w-5 h-5" /> : <ToggleLeft className="w-5 h-5" />}
                            {u.is_active ? "Active" : "Inactive"}
                          </button>
                        </td>

                        {/* Edit / Transfer Tasks */}
                        <td className="px-4 py-3 whitespace-nowrap text-right">
                          <div className="inline-flex items-center gap-1.5">
                            {!isCompany && (
                              <button
                                type="button"
                                onClick={() => setHandoverUser(u)}
                                title="Transfer all open & recurring tasks to another user"
                                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-amber-700 bg-amber-50 hover:bg-amber-100 transition border border-amber-200 shadow-sm"
                              >
                                <ArrowRightLeft className="w-3.5 h-3.5" /> Transfer Tasks
                              </button>
                            )}
                            <button onClick={() => openEdit(u)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-indigo-700 bg-white hover:bg-indigo-50 transition border border-indigo-100 shadow-sm">
                              <Pencil className="w-3.5 h-3.5" /> Edit
                            </button>
                            {!isCompany && linkedIds && !linkedIds.has(u.id) && Number(u.id) !== currentUserId && (
                              <button
                                type="button"
                                onClick={() => removeUser(u)}
                                disabled={deletingId === u.id}
                                title="Delete user (no tasks linked)"
                                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-red-600 bg-white hover:bg-red-50 transition border border-red-100 shadow-sm disabled:opacity-50"
                              >
                                <Trash2 className="w-3.5 h-3.5" /> Delete
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        );
      })()}
      <p className="mt-2 text-xs text-gray-400">{filtered.length} of {rows.length} shown</p>

      {modal && (
        <AccountModal
          kind={kind}
          mode={modal.mode}
          initial={modal.form}
          editingId={modal.row?.id ?? null}
          existing={rows}
          onClose={() => setModal(null)}
          onSaved={onSaved}
          departments={departments}
          onDeptAdded={(saved) => setDepartments((prev) => [...prev, saved].sort((a, b) => a.name.localeCompare(b.name)))}
          accountManagers={accountManagers}
        />
      )}
      {handoverUser && (
        <TaskHandoverModal
          user={handoverUser}
          onClose={() => setHandoverUser(null)}
          onUserDeactivated={(uid) => {
            setRows((prev) => prev.map((r) => (r.id === uid ? { ...r, is_active: false } : r)));
            setHandoverUser((prev) => (prev && prev.id === uid ? { ...prev, is_active: false } : prev));
          }}
        />
      )}
    </div>
  );
}
