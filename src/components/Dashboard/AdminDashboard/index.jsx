"use client";

import React, { useState, useEffect, lazy, Suspense } from "react";
import { motion } from "framer-motion";
import {
  Users,
  Plus,
  Clock,
  CheckCircle,
  AlertTriangle,
  BarChart3,
  FileText,
  Settings,
  LogOut,
  Search,
  Filter,
  Download,
  Eye,
  Edit,
  TrendingUp,
  Target,
  Activity,
  X,
  Code,
  GitBranch,
  ChevronDown,
} from "lucide-react";
import Button from "../../ui/Button";
import supabase from "../../../supabaseClient";
import {
  fetchAllUserTaskRows,
  isExtraAssigneeRow,
  determineUserRole,
  processTeamDataFromSupabase,
} from "./helpers";
const AssignTaskForm = lazy(() => import("../AssignTaskForm"));
const TaskList = lazy(() => import("../TaskList"));
const TroubleShootPage = lazy(() => import("../TroubleShootPage"));
const TasksTable = lazy(() => import("../TaskTable"));
const DashboardCharts = lazy(() => import("../DashboardCharts"));
const AiHelperPage = lazy(() => import("../AiHelper"));
const ReportsPage = lazy(() => import("../Report"));
const UserAccess = lazy(() => import("../UserAccess"));
const AddUser = lazy(() => import("../Settings/AddUser"));
const AddCompany = lazy(() => import("../Settings/AddCompany"));
const HolidaysPage = lazy(() => import("../Holidays"));
const DelegationForm = lazy(() => import("../DelegationForm"));
const DelegationTasks = lazy(() => import("../DelegationTasks"));
const PCPage = lazy(() => import("../PCPage"));
const AssignTester = lazy(() => import("../AssignTester"));
const Tester = lazy(() => import("../Tester/Tester"));
const ApprovalForDelivery = lazy(() => import("../ApprovalForDelivery"));
const InformToCustomer = lazy(() => import("../InformToCustomer"));
const CompanyProfile = lazy(() => import("../CompanyProfile"));
const SystemApprovals = lazy(() => import("../SystemApprovals"));
const ChecklistAssign = lazy(() => import("../ChecklistAssign"));
const ChecklistPending = lazy(() => import("../ChecklistPending"));
const OrderList = lazy(() => import("../OrderList"));
const CompanySystemsPage = lazy(() => import("../CompanySystemsPage"));
const CompanyTasksPage = lazy(() => import("../CompanyTasksPage"));
const SystemTasksPage = lazy(() => import("../SystemTasksPage"));
const MeetingTrainingPage = lazy(() => import("../Meeting"));
const MISTasksPage = lazy(() => import("../MISTasks"));
const AutorocketTasks = lazy(() => import("../AutorocketTasks"));
const MISDashboard = lazy(() => import("../MISDashboard"));
const MISHistory = lazy(() => import("../MISDashboard/HistoryPage"));
const OverviewContent = lazy(() => import("./OverviewContent"));
const ProfilePage = lazy(() => import("../ProfilePage"));
const CompanyDashboardPage = lazy(() => import("../CompanyDashboardPage"));
const LeaveApprovals = lazy(() => import("../LeaveApprovals"));

// Tabs with their own page; any other tab (and "overview") shows the Overview content.
const CONTENT_TABS = new Set(["add-company", "add-user", "ai-helper", "approval-delivery", "assign-task", "assign-tester", "autorocket-tasks", "checklist-assign", "checklist-pending", "company-profile", "company-systems", "company-tasks", "completed-tasks", "delegation-form", "delegation-tasks", "holidays", "inform-customer", "leave-approvals", "meeting", "mis-dashboard", "mis-history", "mis-tasks", "my-profile", "order-list", "pc-page", "pending-tasks", "reports", "system-approvals", "system-tasks", "tasks-table", "tester", "troubleshoot", "user-access"]);

const PageLoader = () => (
  <div className="flex items-center justify-center py-16">
    <div className="w-6 h-6 border-2 border-blue-500 rounded-full animate-spin border-t-transparent" />
  </div>
);

// Main AdminDashboard Component
export default function AdminDashboard({
  onLogout,
  username,
  pagination,
  activeTab,
  setActiveTab,
  user,
  userFilterData,
  companyData,
}) {
  const [tasks, setTasks] = useState([]);
  const [selectedUser, setSelectedUser] = useState(null);
  const [selectedCompanyId, setSelectedCompanyId] = useState(() => {
    if (companyData?.companyId) return companyData.companyId;
    try {
      return JSON.parse(sessionStorage.getItem("selectedCompanyId") || "null");
    } catch {
      return null;
    }
  });

  const [selectedSystem, setSelectedSystem] = useState(() => {
    try {
      return JSON.parse(sessionStorage.getItem("selectedSystem") || "null");
    } catch {
      return null;
    }
  });
  useEffect(() => {
    try {
      sessionStorage.setItem("selectedCompanyId", JSON.stringify(selectedCompanyId));
      sessionStorage.setItem("selectedSystem", JSON.stringify(selectedSystem));
    } catch {
      /* ignore */
    }
  }, [selectedCompanyId, selectedSystem]);
  const [showUserModal, setShowUserModal] = useState(false);
  const [userModalTab, setUserModalTab] = useState("pending");
  const [supabaseData, setSupabaseData] = useState([]);
  const [teamMembers, setTeamMembers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [totalTask, setTotalTask] = useState(0);
  const [pendingTask, setPendingTask] = useState(0);
  const [completeTask, setCompleteTask] = useState(0);

  const userRole = determineUserRole(username, userFilterData, companyData);

  const [syncedPermissions, setSyncedPermissions] = useState(() => {
    try {
      const sess = JSON.parse(sessionStorage.getItem("userSession") || "{}");
      if (sess?.permission) return sess.permission;
    } catch (_) {}
    return user?.permission || user?.permissions || null;
  });

  useEffect(() => {
    const onSessionUpdate = (e) => {
      if (e.detail?.permission) {
        setSyncedPermissions(e.detail.permission);
      }
    };
    window.addEventListener("userSessionUpdated", onSessionUpdate);
    return () => window.removeEventListener("userSessionUpdated", onSessionUpdate);
  }, []);

  useEffect(() => {
    const fetchFreshPerms = async () => {
      const uId = user?.userId || user?.id || userFilterData?.userId;
      const uName = username || user?.username;
      if (!uId && !uName) return;
      try {
        let query = supabase.from("users").select("permission");
        if (uId) query = query.eq("id", uId);
        else query = query.eq("username", uName);
        const { data: row } = await query.maybeSingle();
        if (row?.permission) {
          let p = row.permission;
          if (typeof p === "string") {
            try { p = JSON.parse(p); } catch (_) {}
          }
          if (p && typeof p === "object") {
            setSyncedPermissions(p);
          }
        }
      } catch (_) {}
    };
    fetchFreshPerms();
  }, [username, user?.userId, user?.id, userFilterData?.userId]);


  // The bulk task rows (every user_tasks row) are only used by the Overview page, so they are
  // loaded only when Overview is shown. Other pages fetch their own data and no longer wait
  // behind this download. Revisiting Overview shows the rows already loaded and refreshes quietly.
  const showsOverview = activeTab === "overview" || !CONTENT_TABS.has(activeTab);
  const needsBulkData = showsOverview && userRole !== "company";
  const bulkLoadedRef = React.useRef(false);

  // The stat cards (3 count queries) are only shown on Overview, so they are fetched only there.
  useEffect(() => {
    if (needsBulkData) fetchTaskCounts();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [needsBulkData, userRole, companyData, userFilterData]);

  useEffect(() => {
    bulkLoadedRef.current = false;
  }, [userRole, companyData, userFilterData]);

  useEffect(() => {
    if (!needsBulkData) {
      setLoading(false);
      return;
    }
    let alive = true;
    const fetchData = async () => {
      if (!bulkLoadedRef.current) setLoading(true);
      try {
        const allRows = await fetchAllUserTaskRows();
        if (!alive) return;
        const data = (allRows || []).filter((r) => r.task_no != null && !isExtraAssigneeRow(r));
        setSupabaseData(data);
        // team stats count the extra-assignee rows too (that is what they exist for)
        const processedTeamMembers = await processTeamDataFromSupabase(allRows || [], userRole);
        if (!alive) return;
        setTeamMembers(processedTeamMembers);
        bulkLoadedRef.current = true;
      } catch (error) {
        console.error("Error fetching data from Supabase:", error);
      } finally {
        if (alive) setLoading(false);
      }
    };

    fetchData();
    return () => {
      alive = false;
    };
  }, [needsBulkData, userRole, companyData, userFilterData]);

  // Fetch task counts from Supabase - OPTIMIZED VERSION
  const fetchTaskCounts = async () => {
    try {


      // Build base query — new schema: user_tasks
      let baseQuery = supabase
        .from("user_tasks")
        .select("*", { count: "exact", head: true });

      if (userRole === "company" && companyData?.companyId) {
        baseQuery = baseQuery.eq("company_id", companyData.companyId);
      } else if ((userRole === "employee" || userRole === "user") && userFilterData?.userId) {
        baseQuery = baseQuery.eq("assigned_member_1", userFilterData.userId);
      }

      // "<task_no>-M2/-M3" rows only exist so a 3rd+ assignee is counted for that member;
      // they are not separate tasks, so admin / company totals leave them out.
      const isMember = userRole === "employee" || userRole === "user";
      const hideExtra = (q) => (isMember ? q : q.not("task_no", "like", "%-M_"));
      baseQuery = hideExtra(baseQuery);

      // Pending tasks: status is Pending or In Progress and assigned to a member
      let pendingQuery = supabase
        .from("user_tasks")
        .select("*", { count: "exact", head: true })
        .in("status", ["Pending", "In Progress"])
        .not("assigned_member_1", "is", null);

      if (userRole === "admin" || userRole === "superadmin") {
        // Admins see all assigned pending tasks
      } else if (userRole === "company" && companyData?.companyId) {
        pendingQuery = pendingQuery.eq("company_id", companyData.companyId);
      } else if ((userRole === "employee" || userRole === "user") && userFilterData?.userId) {
        pendingQuery = pendingQuery.eq("assigned_member_1", userFilterData.userId);
      }
      pendingQuery = hideExtra(pendingQuery);

      // Completed tasks
      let completeQuery = supabase
        .from("user_tasks")
        .select("*", { count: "exact", head: true })
        .eq("status", "Completed");

      if (userRole === "company" && companyData?.companyId) {
        completeQuery = completeQuery.eq("company_id", companyData.companyId);
      } else if ((userRole === "employee" || userRole === "user") && userFilterData?.userId) {
        completeQuery = completeQuery.eq("assigned_member_1", userFilterData.userId);
      }
      completeQuery = hideExtra(completeQuery);

      // all three counts at once (they used to run one after another)
      const [totalRes, pendingRes, completeRes] = await Promise.all([baseQuery, pendingQuery, completeQuery]);
      if (totalRes.error) throw totalRes.error;
      if (pendingRes.error) throw pendingRes.error;
      if (completeRes.error) throw completeRes.error;
      setTotalTask(totalRes.count || 0);
      setPendingTask(pendingRes.count || 0);
      setCompleteTask(completeRes.count || 0);
    } catch (error) {
      console.error("Error fetching task counts:", error);
    }
  };

  const refreshStats = () => {
    if (needsBulkData) fetchTaskCounts();
  };

  // Create stats array with actual data
  const stats = [
    {
      label: "Total Tasks",
      value: loading ? "..." : totalTask.toString(),
      icon: Users,
      color: "from-blue-500 to-blue-600",
      // change: "+2 this month",
      trend: "up",
      loading: loading,
      tab: "pending-tasks",
    },
    {
      label: "Active Tasks",
      value: loading ? "..." : pendingTask.toString(),
      icon: Clock,
      color: "from-orange-500 to-orange-600",
      // change: "+5 today",
      trend: "up",
      loading: loading,
      tab: "pending-tasks",
    },
    {
      label: "Completed",
      value: loading ? "..." : completeTask.toString(),
      icon: CheckCircle,
      color: "from-green-500 to-green-600",
      // change: "+12% vs yesterday",
      trend: "up",
      loading: loading,
      tab: "completed-tasks",
    },
    {
      label: "Pending Issues",
      value: loading ? "..." : pendingTask.toString(),
      icon: AlertTriangle,
      color: "from-red-500 to-red-600",
      // change: "-2 resolved",
      trend: "down",
      loading: loading,
      tab: "troubleshoot",
    },
  ];

  const handleTaskCreated = (newTasks) => {
    setTasks((prev) => [...prev, ...newTasks]);
  };

  const handleViewUser = (user) => {
    setSelectedUser(user);
    setShowUserModal(true);
    setUserModalTab("pending");
  };
  
  const isTabPermitted = () => {
    if (!userRole) return true;
    const role = userRole.toLowerCase();
    if (role === "superadmin") return true;
    if ((role === "employee" || role === "user") && (activeTab === "overview" || activeTab === "dashboard")) {
      return false;
    }
    if (activeTab === "overview" || activeTab === "system-tasks") return true;

    // Internal members (employee, hod, admin, user) must always be allowed to access
    // their personal Pending Tasks view (checklist, delegation, weekly calls, mis tasks).
    if (activeTab === "checklist-pending" || activeTab === "delegation-tasks") {
      if (role !== "company") return true;
    }

    let currentPermObj = syncedPermissions || user?.permission || user?.permissions;
    try {
      if (!currentPermObj) {
        const stored = sessionStorage.getItem("userSession");
        if (stored) {
          const parsed = JSON.parse(stored);
          currentPermObj = parsed.permission || parsed.permissions;
        }
      }
    } catch (_) {}

    if (typeof currentPermObj === "string") {
      try {
        currentPermObj = JSON.parse(currentPermObj);
      } catch (_) {}
    }

    if (currentPermObj?.all === true) return true;

    if (activeTab === "mis-tasks") {
      return role === "admin" || role === "superadmin" || !!currentPermObj?.["mis-tasks"];
    }

    // History is part of the MIS module, so it shares the MIS Dashboard permission
    if (activeTab === "mis-dashboard" || activeTab === "mis-history") {
      if (role === "company") return false;
      if (currentPermObj && currentPermObj["mis-dashboard"] === false) return false;
      return role === "admin" || role === "superadmin" || !!currentPermObj?.["mis-dashboard"];
    }

    if (activeTab === "autorocket-tasks") {
      if (role === "company") return false;
      if (currentPermObj && currentPermObj["autorocket-tasks"] === false) return false;
      return role === "admin" || role === "superadmin" || !!currentPermObj?.["autorocket-tasks"];
    }

    if (activeTab === "my-profile") {
      if (role === "company") return false;
      if (currentPermObj && currentPermObj["my-profile"] === false) return false;
      return (
        role === "admin" ||
        role === "superadmin" ||
        role === "employee" ||
        role === "user" ||
        !!currentPermObj?.["my-profile"]
      );
    }

    if (activeTab === "leave-approvals") {
      if (role === "company") return false;
      if (currentPermObj && currentPermObj["leave-approvals"] === false) return false;
      return role === "admin" || role === "superadmin" || !!currentPermObj?.["leave-approvals"];
    }

    // Company tabs: always allowed for company role
    if (role === "company") {
      const companyAllowed = [
        "company-systems", "company-tasks", "company-profile",
        "pending-tasks", "completed-tasks", "system-approvals", "assign-task",
        "troubleshoot", "ai-helper",
      ]
      if (companyAllowed.includes(activeTab)) return true;
    }

    let currentPag = null;
    try {
      const stored = sessionStorage.getItem("userSession");
      if (stored) {
        const parsed = JSON.parse(stored);
        currentPag = parsed.pagination;
      }
    } catch (_) {}
    const pag = currentPag || pagination || user?.pagination;
    if (pag === "all") return true;

    const perms =
      currentPermObj && typeof currentPermObj === "object"
        ? Object.keys(currentPermObj).filter((k) => currentPermObj[k] === true)
        : Array.isArray(pag)
        ? pag
        : [];

    if (perms.length === 0) {
      if (role !== "company") {
        const isEmp = role === "employee" || role === "user";
        const internalAllowed = [
          ...(isEmp ? [] : ["dashboard", "overview"]),
          "my-profile",
          "checklist-pending",
          "pending-tasks",
          "completed-tasks",
          "assign-task",
          "tester",
          "meeting",
          "holidays",
          "pc-page",
        ];
        if (internalAllowed.includes(activeTab)) return true;
      }
      return true;
    }

    const tabNorm = activeTab.toLowerCase().replace(/[-_\s]/g, "");
    return perms.some((p) => {
      const pNorm = String(p).toLowerCase().replace(/[-_\s]/g, "");
      return (
        pNorm === tabNorm ||
        (pNorm === "dashboard" && tabNorm === "overview") ||
        (pNorm === "overview" && tabNorm === "dashboard") ||
        (pNorm === "useraccess" && tabNorm === "useraccess") ||
        (pNorm === "orderlist" && tabNorm === "companysystems") ||
        (pNorm === "pendingtask" && (tabNorm === "pendingtasks" || tabNorm === "checklistpending")) ||
        (pNorm === "pendingtasks" && (tabNorm === "pendingtasks" || tabNorm === "checklistpending")) ||
        (pNorm === "completedtask" && (tabNorm === "completedtasks" || tabNorm === "checklistcompleted")) ||
        (pNorm === "delegation" && (tabNorm === "delegationform" || tabNorm === "delegationtasks")) ||
        (pNorm === "checklist" && (tabNorm === "checklistassign" || tabNorm === "checklistpending")) ||
        (pNorm === "settings" && (tabNorm === "adduser" || tabNorm === "addcompany"))
      );
    });
  };

  const renderContent = () => {
    if (!isTabPermitted()) {
      const isEmployee = (userRole || "").toLowerCase() === "user" || (userRole || "").toLowerCase() === "employee";
      return (
        <div className="flex flex-col items-center justify-center min-h-[50vh] text-center p-8 bg-white rounded-2xl border border-gray-100 shadow-sm">
          <div className="w-12 h-12 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center mb-3">
            <AlertTriangle className="w-6 h-6" />
          </div>
          <h2 className="text-lg font-bold text-gray-900">Access Restricted</h2>
          <p className="text-sm text-gray-500 mt-1 max-w-md">
            You do not have permission to access this page. Please contact your administrator if you need access.
          </p>
          <button
            onClick={() => setActiveTab(isEmployee ? "my-profile" : "overview")}
            className="mt-4 px-4 py-2 rounded-xl bg-indigo-600 text-white text-sm font-semibold hover:bg-indigo-700"
          >
            {isEmployee ? "Return to My Profile" : "Return to Dashboard"}
          </button>
        </div>
      );
    }

    switch (activeTab) {
      case "my-profile":
        return (
          <ProfilePage
            user={user}
            userFilterData={userFilterData}
            companyData={companyData}
            username={username}
            setActiveTab={setActiveTab}
            userRole={userRole}
          />
        );
      case "leave-approvals":
        return <LeaveApprovals user={user} userFilterData={userFilterData} />;
      case "overview":
        // Company logins land on the client-profile style dashboard only.
        if (userRole === "company") {
          return (
            <CompanyDashboardPage companyData={companyData} />
          );
        }
        return (
          <OverviewContent
            users={teamMembers}
            stats={stats}
            activeTasks={[]}
            onViewUser={handleViewUser}
            userRole={userRole}
            companyData={companyData}
            userFilterData={userFilterData}
            supabaseData={supabaseData}
            setActiveTab={setActiveTab}
          />
        );
      case "assign-task": {
        return (
          <AssignTaskForm
            onTaskCreated={handleTaskCreated}
            userRole={userRole}
            user={user}
            userFilterData={userFilterData}
            companyData={companyData}
          />
        );
      }
      case "tasks-table":
        return (
          <TasksTable
            tasks={tasks}
            onRefreshStats={refreshStats}
            userRole={userRole}
            userFilterData={userFilterData}
            companyData={companyData}
          />
        );
      case "pending-tasks":
        return (
          <TaskList
            userRole={userRole}
            type="pending"
            userFilterData={userFilterData}
            companyData={companyData}
            supabaseData={supabaseData}
            onRefreshStats={refreshStats}
          />
        );
      case "completed-tasks":
        return (
          <TaskList
            userRole={userRole}
            type="completed"
            userFilterData={userFilterData}
            companyData={companyData}
            supabaseData={supabaseData}
            onRefreshStats={refreshStats}
          />
        );
      case "company-tasks":
        return (
          <CompanyTasksPage
            userRole={userRole}
            userFilterData={userFilterData}
            companyData={companyData}
            onRefreshStats={refreshStats}
          />
        );
      case "troubleshoot":
        return <TroubleShootPage />;
      case "ai-helper":
        return <AiHelperPage />;
      case "reports":
        return (
          <ReportsPage
            userRole={userRole}
          />
        );
      case "checklist-assign":
        return (
          <ChecklistAssign
            userRole={userRole}
            user={user}
            userFilterData={userFilterData}
            companyData={companyData}
          />
        );
      case "checklist-pending":
        return (
          <ChecklistPending
            userRole={userRole}
            user={user}
            userFilterData={userFilterData}
            companyData={companyData}
            setActiveTab={setActiveTab}
          />
        );
      case "delegation-form":
        return (
          <DelegationForm
            userRole={userRole}
            user={user}
            userFilterData={userFilterData}
            companyData={companyData}
          />
        );
      case "delegation-tasks":
        return (
          <DelegationTasks
            userRole={userRole}
            user={user}
            userFilterData={userFilterData}
          />
        );
      case "pc-page":
        return (
          <PCPage
            userRole={userRole}
            user={user}
            userFilterData={userFilterData}
          />
        );
      case "assign-tester":
        return <AssignTester userFilterData={userFilterData} />;
      case "tester":
        return <Tester userRole={userRole} userFilterData={userFilterData} />;
      case "system-approvals":
        return <SystemApprovals userFilterData={userFilterData} userRole={userRole} companyData={companyData} />;
      case "company-profile":
        return <CompanyProfile companyData={companyData} />;
      case "inform-customer":
        return <InformToCustomer userFilterData={userFilterData} />;
      case "approval-delivery":
        return <ApprovalForDelivery userFilterData={userFilterData} />;
      case "user-access":
        return <AddUser />;
      case "add-user":
        return <AddUser />;
      case "add-company":
        return <AddCompany />;
      case "holidays":
        return (
          <HolidaysPage
            userRole={userRole}
            userFilterData={userFilterData}
          />
        );
      case "mis-tasks":
        return (
          <MISTasksPage
            user={user}
            userRole={userRole}
            userFilterData={userFilterData}
            setActiveTab={setActiveTab}
          />
        );
      case "autorocket-tasks":
        return <AutorocketTasks />;
      case "mis-dashboard":
        return <MISDashboard user={user} userRole={userRole} userFilterData={userFilterData} setActiveTab={setActiveTab} />;
      case "mis-history":
        return <MISHistory user={user} userRole={userRole} userFilterData={userFilterData} />;
      case "order-list":
        return <OrderList userRole={userRole} user={user} setActiveTab={setActiveTab} setSelectedCompanyId={setSelectedCompanyId} />;
      case "company-systems":
        return <CompanySystemsPage selectedCompanyId={selectedCompanyId} userRole={userRole} user={user} userFilterData={userFilterData} companyData={companyData} setActiveTab={setActiveTab} setSelectedSystem={setSelectedSystem} />;
      case "system-tasks":
        return <SystemTasksPage selectedSystem={selectedSystem} setActiveTab={setActiveTab} />;
      case "meeting":
        return (
          <MeetingTrainingPage
            user={user}
            userRole={userRole}
            userFilterData={userFilterData}
          />
        );
      default:
        return (
          <OverviewContent
            users={teamMembers}
            stats={stats}
            activeTasks={[]}
            onViewUser={handleViewUser}
            userRole={userRole}
            companyData={companyData}
            userFilterData={userFilterData}
            supabaseData={supabaseData}
            setActiveTab={setActiveTab}
          />
        );
    }
  };

  return (
    <div className="flex-1 flex flex-col min-h-0 space-y-6">
      {/* Loading indicator */}
      {loading && (
        <div className="p-4 border border-blue-200 rounded-lg bg-blue-50">
          <div className="flex items-center space-x-2">
            <div className="w-4 h-4 border-2 border-blue-500 rounded-full animate-spin border-t-transparent"></div>
            <span className="text-sm text-blue-800">Loading data...</span>
          </div>
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1 min-h-0 overflow-auto">
        {/* each page is its own JS chunk, downloaded the first time it is opened */}
        <Suspense fallback={<PageLoader />}>{renderContent()}</Suspense>
      </main>

      {/* User Tasks Modal - Only for admin */}
      {showUserModal && selectedUser && (userRole === "admin" || userRole === "superadmin") && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50">
          <motion.div
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            className="bg-white rounded-2xl shadow-2xl max-w-4xl w-full max-h-[90vh] overflow-hidden"
          >
            {/* Modal Header */}
            <div className="p-6 text-white bg-gradient-to-r from-blue-500 to-purple-500">
              <div className="flex items-center justify-between">
                <div className="flex items-center space-x-4">
                  <div className="flex items-center justify-center w-12 h-12 bg-white/20 rounded-full">
                    <span className="text-lg font-bold text-white">
                      {selectedUser.avatar}
                    </span>
                  </div>
                  <div>
                    <h2 className="text-2xl font-bold">
                      {selectedUser.name}'s Tasks
                    </h2>
                    <p className="text-blue-100">
                      {selectedUser.tasksCompleted}/
                      {selectedUser.totalTasksGiven} tasks completed •{" "}
                      {selectedUser.completionRate}% completion rate
                    </p>
                  </div>
                </div>
                <button
                  onClick={() => setShowUserModal(false)}
                  className="p-2 text-white transition-colors rounded-lg hover:bg-white/20"
                >
                  <X className="w-6 h-6" />
                </button>
              </div>
            </div>

            {/* Modal Tabs */}
            <div className="border-b border-gray-200">
              <div className="flex">
                <button
                  onClick={() => setUserModalTab("inprogress")}
                  className={`flex-1 px-6 py-4 text-sm font-medium transition-colors ${userModalTab === "inprogress"
                    ? "text-blue-600 border-b-2 border-blue-600 bg-blue-50"
                    : "text-gray-500 hover:text-gray-700"
                    }`}
                >
                  <div className="flex items-center justify-center space-x-2">
                    <Clock className="w-4 h-4" />
                    <span>In Progress</span>
                    <span className="px-2 py-1 text-xs text-blue-800 bg-blue-100 rounded-full">
                      {selectedUser.inProgressTasks || 0}
                    </span>
                  </div>
                </button>
                <button
                  onClick={() => setUserModalTab("completed")}
                  className={`flex-1 px-6 py-4 text-sm font-medium transition-colors ${userModalTab === "completed"
                    ? "text-green-600 border-b-2 border-green-600 bg-green-50"
                    : "text-gray-500 hover:text-gray-700"
                    }`}
                >
                  <div className="flex items-center justify-center space-x-2">
                    <CheckCircle className="w-4 h-4" />
                    <span>Completed Tasks</span>
                    <span className="px-2 py-1 text-xs text-green-800 bg-green-100 rounded-full">
                      {selectedUser.tasksCompleted || 0}
                    </span>
                  </div>
                </button>
              </div>
            </div>

            {/* Modal Content */}
            <div className="p-6 overflow-y-auto max-h-96">
              {userModalTab === "pending" && (
                <div className="space-y-4">
                  <div className="py-8 text-center">
                    <Clock className="w-12 h-12 mx-auto mb-4 text-gray-300" />
                    <p className="text-gray-500">
                      Pending tasks data will be loaded from sheet in future
                      update
                    </p>
                  </div>
                </div>
              )}
              {userModalTab === "completed" && (
                <div className="space-y-4">
                  <div className="py-8 text-center">
                    <CheckCircle className="w-12 h-12 mx-auto mb-4 text-gray-300" />
                    <p className="text-gray-500">
                      Completed tasks data will be loaded from sheet in future
                      update
                    </p>
                  </div>
                </div>
              )}
            </div>
          </motion.div>
        </div>
      )}
    </div>
  );
}
