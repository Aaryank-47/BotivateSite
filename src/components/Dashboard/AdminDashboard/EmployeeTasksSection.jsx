import { useState, useEffect, useMemo, useCallback } from "react";
import {
  CheckCircle2,
  Clock,
  RefreshCw,
  Search,
  ArrowRight,
  AlertTriangle,
} from "lucide-react";
import {
  fetchAllTasksWithSubtasks,
  USER_TASKS_SELECT,
} from "../../../services/schemaApi";
import { formatDate } from "../../../utils/dateFormatters";
import ExpandableText from "../shared/ExpandableText";
import DataTable from "../shared/DataTable";
import Select from "../shared/Select";
import { getPriorityColor } from "../TaskList/SubComponents";

const HEADERS = [
  "Task No",
  "Status",
  "Priority",
  "Company",
  "System",
  "Type of Work",
  "Description",
  "Expected Date",
  "Completed On",
];

const PRIORITY_RANK = {
  high: 0,
  medium: 1,
  low: 2,
};

const todayISO = () => {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
};

const dayStr = (val) => (val ? String(val).slice(0, 10) : "");

const isCompletedStatus = (status) => {
  const s = String(status || "").trim().toLowerCase();
  return s === "completed" || s === "in testing";
};

const isCancelledStatus = (status) =>
  String(status || "").trim().toLowerCase() === "cancelled";

const getStatusBadgeStyle = (status) => {
  const s = String(status || "").trim().toLowerCase();
  if (s === "completed") return "bg-green-100 text-green-800 border-green-200";
  if (s === "in testing") return "bg-emerald-100 text-emerald-800 border-emerald-200";
  if (s === "in progress") return "bg-blue-100 text-blue-800 border-blue-200";
  if (s === "pending") return "bg-amber-100 text-amber-800 border-amber-200";
  return "bg-gray-100 text-gray-800 border-gray-200";
};

const normalizeTask = (row) => {
  const status = row.status || "Pending";
  const priority = row.priority || row.priority_in_customer || "";
  const description = row.description_of_work || "";
  const isRejected =
    row.relation_type === "Testing Issue" ||
    row.relation_type === "Approval Not Done" ||
    row.relation_type === "Inform Not Done" ||
    row.is_testing_issue === true ||
    /^\[(?:Testing issue|Delivery not approved|Customer not informed)/i.test(description);

  return {
    id: row.id,
    taskNo: row.task_no || (row.id ? `TASK-${row.id}` : "—"),
    status,
    isCompleted: isCompletedStatus(status),
    priority,
    partyName:
      row.company?.company_name ||
      row.company?.name ||
      row.companies?.name ||
      row.party_name ||
      "—",
    systemName: row.systems?.name || row.system_name || "—",
    typeOfWork: row.type_of_work || row.type_of_system || "—",
    description: description || "—",
    expectedDate: row.expected_date_to_close || null,
    completedAt: row.completed_at || null,
    isSubtask: Boolean(row.is_subtask),
    isRejected,
  };
};

const sortTasksPendingFirst = (tasks) =>
  [...tasks].sort((a, b) => {
    // 1. Both pending statuses (Pending & In Progress) always come before completed
    if (a.isCompleted !== b.isCompleted) {
      return a.isCompleted ? 1 : -1;
    }

    if (!a.isCompleted) {
      // 2a. Within pending: sort by priority (High -> Medium -> Low -> None)
      const rankA = PRIORITY_RANK[String(a.priority || "").toLowerCase()] ?? 3;
      const rankB = PRIORITY_RANK[String(b.priority || "").toLowerCase()] ?? 3;
      if (rankA !== rankB) return rankA - rankB;

      // 2b. Soonest / overdue expected date first; undated last
      const dateA = dayStr(a.expectedDate);
      const dateB = dayStr(b.expectedDate);
      if (dateA && dateB && dateA !== dateB) return dateA < dateB ? -1 : 1;
      if (dateA && !dateB) return -1;
      if (!dateA && dateB) return 1;

      return (Number(b.id) || 0) - (Number(a.id) || 0);
    }

    // 3. Within completed: most recently completed first
    const compA = String(a.completedAt || "");
    const compB = String(b.completedAt || "");
    if (compA && compB && compA !== compB) return compA > compB ? -1 : 1;
    return (Number(b.id) || 0) - (Number(a.id) || 0);
  });

const filterFallbackRows = (rows, userFilterData) => {
  if (!Array.isArray(rows) || !userFilterData) return [];
  const uid = userFilterData.userId ?? userFilterData.id ?? null;
  const userName = (
    userFilterData.name ||
    userFilterData.username ||
    userFilterData.memberName ||
    ""
  )
    .toString()
    .trim()
    .toLowerCase();

  return rows.filter((row) => {
    if (isCancelledStatus(row.status)) return false;
    const completed = isCompletedStatus(row.status);
    if (uid != null && uid !== "") {
      if (String(row.assigned_member_1) === String(uid)) return true;
      if (completed && String(row.assigned_member_2) === String(uid)) return true;
      return false;
    }
    if (userName) {
      const n1 = String(row.team_member_name || row.employee_name_1 || "").trim().toLowerCase();
      const n2 = String(row.assigned_member?.name || row.assigned_member?.username || "").trim().toLowerCase();
      return n1 === userName || n2 === userName;
    }
    return false;
  });
};

/**
 * Displays the logged-in employee's tasks (both pending and completed) on the dashboard,
 * prioritizing pending tasks at the top.
 */
export default function EmployeeTasksSection({
  userFilterData,
  supabaseData,
  setActiveTab,
}) {
  const [tasks, setTasks] = useState([]);
  const [loading, setLoading] = useState(true);
  const [statusTab, setStatusTab] = useState("all"); // "all" | "pending" | "completed"
  const [priorityFilter, setPriorityFilter] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState(50);

  const userId = userFilterData?.userId ?? userFilterData?.id ?? null;
  const today = useMemo(() => todayISO(), []);

  const loadTasks = useCallback(async () => {
    setLoading(true);
    try {
      let rawRows = [];
      if (userId != null && userId !== "") {
        const fetched = await fetchAllTasksWithSubtasks(USER_TASKS_SELECT, (q) =>
          q.or(`assigned_member_1.eq.${userId},assigned_member_2.eq.${userId}`)
        );
        rawRows = (fetched || []).filter((r) => {
          if (isCancelledStatus(r.status)) return false;
          if (isCompletedStatus(r.status)) return true;
          // Active pending queue belongs to assigned_member_1
          return String(r.assigned_member_1) === String(userId);
        });
      } else {
        rawRows = filterFallbackRows(supabaseData, userFilterData);
      }

      const normalized = rawRows.map(normalizeTask);
      setTasks(sortTasksPendingFirst(normalized));
    } catch (err) {
      console.error("Error loading employee tasks:", err);
      const fallback = filterFallbackRows(supabaseData, userFilterData).map(normalizeTask);
      setTasks(sortTasksPendingFirst(fallback));
    } finally {
      setLoading(false);
    }
  }, [userId, supabaseData, userFilterData]);

  useEffect(() => {
    loadTasks();
  }, [loadTasks]);

  const counts = useMemo(() => {
    let pending = 0;
    let completed = 0;
    for (const t of tasks) {
      if (t.isCompleted) completed++;
      else pending++;
    }
    return { all: tasks.length, pending, completed };
  }, [tasks]);

  const filteredTasks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return tasks.filter((t) => {
      if (statusTab === "pending" && t.isCompleted) return false;
      if (statusTab === "completed" && !t.isCompleted) return false;
      if (priorityFilter && String(t.priority || "").toLowerCase() !== priorityFilter.toLowerCase()) {
        return false;
      }
      if (q) {
        const hay = `${t.taskNo} ${t.partyName} ${t.systemName} ${t.typeOfWork} ${t.description} ${t.status}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [tasks, statusTab, priorityFilter, searchQuery]);

  useEffect(() => {
    setCurrentPage(1);
  }, [statusTab, priorityFilter, searchQuery]);

  const totalPages = Math.max(1, Math.ceil(filteredTasks.length / itemsPerPage));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedTasks = useMemo(
    () => filteredTasks.slice((safePage - 1) * itemsPerPage, safePage * itemsPerPage),
    [filteredTasks, safePage, itemsPerPage]
  );

  const renderRow = (task) => {
    const overdue = !task.isCompleted && task.expectedDate && dayStr(task.expectedDate) < today;

    return (
      <tr
        key={`${task.isSubtask ? "sub" : "main"}-${task.id}`}
        className={`transition-colors ${
          task.isCompleted ? "bg-white hover:bg-gray-50/80 opacity-90" : "bg-amber-50/20 hover:bg-amber-50/40"
        }`}
      >
        <td className="px-3 py-3 whitespace-nowrap text-center align-middle">
          <div className="flex flex-col items-center gap-0.5">
            <span className="text-xs font-bold text-gray-900">{task.taskNo}</span>
            {task.isSubtask && (
              <span className="px-1.5 py-0.5 text-[10px] font-semibold rounded bg-indigo-50 text-indigo-700 border border-indigo-200">
                Subtask
              </span>
            )}
          </div>
        </td>
        <td className="px-3 py-3 whitespace-nowrap text-center align-middle">
          <div className="flex flex-col items-center gap-1">
            <span
              className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-full border ${getStatusBadgeStyle(
                task.status
              )}`}
            >
              {task.isCompleted ? (
                <CheckCircle2 className="w-3 h-3" />
              ) : (
                <Clock className="w-3 h-3" />
              )}
              {task.status}
            </span>
            {task.isRejected && !task.isCompleted && (
              <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 text-[10px] font-semibold rounded bg-rose-100 text-rose-700 border border-rose-200">
                <AlertTriangle className="w-2.5 h-2.5" />
                Rework
              </span>
            )}
          </div>
        </td>
        <td className="px-3 py-3 whitespace-nowrap text-center align-middle">
          <span
            className={`inline-flex px-2.5 py-1 text-xs font-semibold rounded-full ${getPriorityColor(
              task.priority
            )}`}
          >
            {task.priority || "Normal"}
          </span>
        </td>
        <td className="px-3 py-3 whitespace-nowrap text-center align-middle">
          <div className="text-sm font-medium text-gray-900 max-w-[160px] truncate mx-auto" title={task.partyName}>
            {task.partyName}
          </div>
        </td>
        <td className="px-3 py-3 whitespace-nowrap text-center align-middle">
          <div className="text-sm text-gray-800 max-w-[160px] truncate mx-auto" title={task.systemName}>
            {task.systemName}
          </div>
        </td>
        <td className="px-3 py-3 whitespace-nowrap text-center align-middle">
          <div className="text-xs font-medium text-gray-700">{task.typeOfWork}</div>
        </td>
        <td className="px-3 py-3 text-left align-middle">
          <div className="max-w-xs text-sm text-gray-800">
            <ExpandableText text={task.description} />
          </div>
        </td>
        <td className="px-3 py-3 whitespace-nowrap text-center align-middle">
          {task.expectedDate ? (
            <div className="flex flex-col items-center gap-0.5">
              <span className={`text-xs font-medium ${overdue ? "text-red-600 font-bold" : "text-gray-800"}`}>
                {formatDate(task.expectedDate)}
              </span>
              {overdue && (
                <span className="px-1.5 py-0.5 text-[10px] font-semibold rounded bg-red-100 text-red-700">
                  Overdue
                </span>
              )}
            </div>
          ) : (
            <span className="text-gray-400 text-xs">—</span>
          )}
        </td>
        <td className="px-3 py-3 whitespace-nowrap text-center align-middle">
          <span className="text-xs text-gray-700">
            {task.completedAt ? formatDate(task.completedAt) : "—"}
          </span>
        </td>
      </tr>
    );
  };

  const renderCard = (task) => {
    const overdue = !task.isCompleted && task.expectedDate && dayStr(task.expectedDate) < today;

    return (
      <div
        key={`${task.isSubtask ? "sub" : "main"}-${task.id}`}
        className={`p-4 flex flex-col gap-3 rounded-2xl shadow-sm border relative overflow-hidden ${
          task.isCompleted ? "bg-white border-gray-200" : "bg-amber-50/20 border-amber-200"
        }`}
      >
        <div
          className={`absolute top-0 left-0 right-0 h-1 ${
            task.isCompleted
              ? "bg-gradient-to-r from-green-500 to-emerald-500"
              : "bg-gradient-to-r from-amber-500 to-orange-500"
          }`}
        />
        <div className="flex items-start justify-between gap-2 pt-1">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs font-bold text-indigo-700">{task.taskNo}</span>
              {task.isSubtask && (
                <span className="px-1.5 py-0.5 text-[10px] font-semibold rounded bg-indigo-50 text-indigo-700">
                  Subtask
                </span>
              )}
            </div>
            <p className="text-sm font-semibold text-gray-900 truncate mt-0.5">{task.systemName}</p>
            <p className="text-xs text-gray-500 truncate">{task.partyName} • {task.typeOfWork}</p>
          </div>
          <div className="flex flex-col items-end gap-1.5 flex-shrink-0">
            <span
              className={`inline-flex items-center gap-1 px-2 py-0.5 text-xs font-semibold rounded-full border ${getStatusBadgeStyle(
                task.status
              )}`}
            >
              {task.status}
            </span>
            <span
              className={`inline-flex px-2 py-0.5 text-xs font-semibold rounded-full ${getPriorityColor(
                task.priority
              )}`}
            >
              {task.priority || "Normal"}
            </span>
          </div>
        </div>

        <div className="text-xs text-gray-700 bg-gray-50/80 p-3 rounded-xl border border-gray-100">
          <ExpandableText text={task.description} />
        </div>

        <div className="flex items-center justify-between text-xs text-gray-600">
          <span>
            Due:{" "}
            <strong className={overdue ? "text-red-600" : "text-gray-900"}>
              {task.expectedDate ? formatDate(task.expectedDate) : "—"}
            </strong>
            {overdue && " (Overdue)"}
          </span>
          {task.completedAt && (
            <span>
              Done: <strong className="text-gray-900">{formatDate(task.completedAt)}</strong>
            </span>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="bg-white border border-gray-200 shadow-sm rounded-2xl flex flex-col overflow-hidden">
      {/* Header */}
      <div className="p-4 md:p-5 border-b border-gray-200 flex flex-col gap-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-lg md:text-xl font-bold text-gray-900">
              My Tasks
            </h2>
            <p className="text-xs sm:text-sm text-gray-500">
              Pending tasks are prioritized at the top, followed by completed tasks ({counts.pending} pending · {counts.completed} completed)
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {typeof setActiveTab === "function" && (
              <>
                <button
                  type="button"
                  onClick={() => setActiveTab("pending-tasks")}
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-amber-700 bg-amber-50 hover:bg-amber-100 border border-amber-200 rounded-lg transition-colors"
                >
                  Pending Page
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab("completed-tasks")}
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-green-700 bg-green-50 hover:bg-green-100 border border-green-200 rounded-lg transition-colors"
                >
                  Completed Page
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </>
            )}
            <button
              type="button"
              onClick={loadTasks}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-gray-700 bg-gray-100 hover:bg-gray-200 rounded-lg transition-colors disabled:opacity-60"
              title="Refresh tasks"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
              Refresh
            </button>
          </div>
        </div>

        {/* Filter pills + Search + Priority filter */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="inline-flex items-center gap-1 bg-gray-100 p-1 rounded-xl w-fit">
            {[
              { id: "all", label: `All (${counts.all})` },
              { id: "pending", label: `Pending (${counts.pending})` },
              { id: "completed", label: `Completed (${counts.completed})` },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusTab(tab.id)}
                className={`px-3 py-1.5 rounded-lg text-xs sm:text-sm font-semibold transition-all whitespace-nowrap ${
                  statusTab === tab.id
                    ? "bg-white text-indigo-700 shadow-sm ring-1 ring-black/5"
                    : "text-gray-600 hover:text-gray-900"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
            <div className="relative">
              <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search task, company, system..."
                className="w-full sm:w-64 pl-9 pr-3 py-1.5 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            <Select
              value={priorityFilter}
              onChange={(e) => setPriorityFilter(e.target.value)}
              className="px-3 py-1.5 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500 bg-white"
            >
              <option value="">All Priorities</option>
              <option value="High">High</option>
              <option value="Medium">Medium</option>
              <option value="Low">Low</option>
            </Select>
          </div>
        </div>
      </div>

      {/* Table / Loading */}
      {loading && tasks.length === 0 ? (
        <div className="p-10 text-center text-sm text-gray-500">
          Loading your tasks...
        </div>
      ) : (
        <DataTable
          headers={HEADERS}
          data={paginatedTasks}
          renderRow={renderRow}
          renderCard={renderCard}
          minWidth="min-w-[1050px]"
          currentPage={safePage}
          totalPages={totalPages}
          itemsPerPage={itemsPerPage}
          onPageChange={setCurrentPage}
          onItemsPerPageChange={(n) => {
            setItemsPerPage(n);
            setCurrentPage(1);
          }}
          totalResults={filteredTasks.length}
        />
      )}
    </div>
  );
}
