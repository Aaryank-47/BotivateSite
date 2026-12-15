"use client";
import { publishCount } from "../../../utils/sidebarCounts";
import { useState, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import {
    Search,
    Filter,
} from "lucide-react";
import supabase from "../../../supabaseClient";

import { TABLE_COLUMNS, transformSupabaseData, fetchMasterSheetLinkData } from "./dataTransform";
import { PAGE_SIZE, fetchTasksByType, forwardTaskApi } from "./taskApi";
import { isBulkCompletableType, bulkCompleteTask } from "../../../services/schemaApi";
import { requestCountsRefresh } from "../../../utils/sidebarCounts";
import { Button, LoadingState, ErrorState } from "./SubComponents";
import TaskTable from "./TaskTable";
import TaskUpdateModal from "./TaskUpdateModal";
import BulkCompleteModal from "./BulkCompleteModal";
import Select from "../shared/Select";
import { friendlyError } from "../../../utils/friendlyError";
import { getTopOverlay } from "../../../utils/keyboardManager";

export default function TaskList({
    type = "all",
    userFilterData = null,
    companyData = null,
    onRefreshStats = null,
    userRole: userRoleProp = null,
}) {
    // State
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);
    const [searchTerm, setSearchTerm] = useState("");
    const [filterPriority, setFilterPriority] = useState("");
    const [filterStatus, setFilterStatus] = useState("");
    const [filterParty, setFilterParty] = useState("all");
    const [filterAssignedMember, setFilterAssignedMember] = useState("all");
    const [updatingTask, setUpdatingTask] = useState(null);
    const [pendingData, setPendingData] = useState([]);
    const [historyData, setHistoryData] = useState([]);
    const [uniqueParties, setUniqueParties] = useState([]);
    const [uniqueAssignedMembers, setUniqueAssignedMembers] = useState([]);
    const [teamMembers1, setTeamMembers1] = useState([]);
    const [teamMembers2, setTeamMembers2] = useState([]);
    const [forwardingId, setForwardingId] = useState(null);
    // Bulk complete (pending employee view): ids of selected quick-completable tasks + in-flight flag
    const [selectedIds, setSelectedIds] = useState(() => new Set());
    const [bulkCompleting, setBulkCompleting] = useState(false);
    const [bulkError, setBulkError] = useState("");
    const [showBulkModal, setShowBulkModal] = useState(false);
    const [currentUser, setCurrentUser] = useState("");
    const [userRole, setUserRole] = useState("");
    const [masterSheetData, setMasterSheetData] = useState(null);
    const [masterSheetLoading, setMasterSheetLoading] = useState(false);

    // Pagination state (server-side, page-indexed). currentPage values are 1-indexed.
    const [itemsPerPage, setItemsPerPage] = useState(PAGE_SIZE);
    const [pendingCurrentPage, setPendingCurrentPage] = useState(1);
    const [historyCurrentPage, setHistoryCurrentPage] = useState(1);
    const [pendingCount, setPendingCount] = useState(0);
    useEffect(() => {
        if (type === "pending") publishCount("pending-tasks", pendingCount);
    }, [type, pendingCount]);
    const [historyCount, setHistoryCount] = useState(0);
    const [pageLoading, setPageLoading] = useState(false);
    // Refs mirror the latest page/size so the 5-min refresh interval (stale closure) refetches the current page
    const pageStateRef = useRef({ pending: 1, completed: 1, itemsPerPage: PAGE_SIZE });
    pageStateRef.current = { pending: pendingCurrentPage, completed: historyCurrentPage, itemsPerPage };
    // Per-type request sequence numbers so out-of-order responses from rapid page clicks are ignored
    const requestSeqRef = useRef({ pending: 0, completed: 0 });

    // Column visibility
    const [visibleColumns, setVisibleColumns] = useState(
        TABLE_COLUMNS.reduce((acc, col) => ({ ...acc, [col.key]: true }), {})
    );
    const [showColumnFilter, setShowColumnFilter] = useState(false);
    const [columnFilterPos, setColumnFilterPos] = useState(null);
    const columnFilterBtnRef = useRef(null);

    const handleColumnToggle = (columnKey) => {
        setVisibleColumns(prev => ({
            ...prev,
            [columnKey]: !prev[columnKey]
        }));
    };

    const handleSelectAllColumns = (selectAll) => {
        const newVisibleColumns = {};
        TABLE_COLUMNS.forEach(col => {
            newVisibleColumns[col.key] = selectAll;
        });
        setVisibleColumns(newVisibleColumns);
    };

    // Config

    // User type checks
    const isCompanyUser = companyData && companyData.companyName;
    const resolvedRole = (
      userRoleProp ||
      userRole ||
      (userFilterData?.isAdmin ? "admin" : "") ||
      ""
    ).toLowerCase();
    const isAdminUser =
      userFilterData?.isAdmin ||
      resolvedRole === "admin" ||
      resolvedRole === "superadmin";
    // Pending Tasks: Forward only for admin / superadmin (NOT HOD / employees).
    // HOD can forward only from Team Overview (to their own team members).
    const canForwardTask =
      resolvedRole === "admin" ||
      resolvedRole === "superadmin" ||
      !!userFilterData?.isAdmin;

    // Visible columns logic
    const getVisibleColumns = () => {
        let columns = TABLE_COLUMNS.filter(col => visibleColumns[col.key]);

        if (isCompanyUser) {
            const companyColumns = [
                { key: "typeOfWork", label: "Type Of Work" },
                { key: "partyName", label: "Party Name" },
                { key: "systemName", label: "System Name" },
                { key: "descriptionOfWork", label: "Description Of Work" },
                { key: "linkOfSystem", label: "Link Of System" },
                { key: "priorityInCustomer", label: "Priority In Customer" },
                { key: "notes", label: "Notes" },
                { key: "expectedDateToClose", label: "Expected Date To Close" },
            ];
            return companyColumns.filter(col => visibleColumns[col.key]);
        }

        if (type === "pending") {
            columns = columns.filter((col) => col.key !== "actualDate");
        }

        return columns;
    };

    const filteredColumns = getVisibleColumns();

    // User session helpers
    const getCurrentUser = () => {
        if (userFilterData && userFilterData.username) {
            return userFilterData.username;
        }
        try {
            const session = sessionStorage.getItem("userSession");
            if (session) {
                const userData = JSON.parse(session);
                return userData.username || currentUser;
            }
        } catch (e) {
            console.error("Error parsing session:", e);
        }
        return currentUser || "Unknown";
    };

    const getUserRole = () => {
        if (userFilterData) {
            return userFilterData.isAdmin ? "admin" : "user";
        }
        try {
            const session = sessionStorage.getItem("userSession");
            if (session) {
                const userData = JSON.parse(session);
                return userData.role || "user";
            }
        } catch (e) {
            console.error("Error parsing session:", e);
        }
        return "user";
    };

    useEffect(() => {
        const user = getCurrentUser();
        const role = getUserRole();
        setCurrentUser(user);
        setUserRole(role);
    }, []);

    // Access control
    const canUserAccessTask = (task) => {
        if (isCompanyUser || isAdminUser || canForwardTask) return true;
        if (userFilterData && userFilterData.showAllData) return true;
        // Employees: only the ACTIVE owner (Member 1) sees the task in Pending.
        // Member 2 sees it only after Forward (when they become Member 1).
        if (userFilterData && userFilterData.username) {
            const currentUsername = userFilterData.username.toLowerCase();
            const uid = userFilterData.userId ?? userFilterData.id ?? null;
            if (uid != null && task.assignedMember1Id != null) {
                return String(task.assignedMember1Id) === String(uid);
            }
            const assignedMember1 = task.assignedMember1
                ? task.assignedMember1.toString().toLowerCase()
                : "";
            return assignedMember1 === currentUsername;
        }
        return false;
    };

    const canUserSubmitTask = (task) => {
        if (isCompanyUser) return false;
        if (isAdminUser) return true;
        if (!userFilterData || !userFilterData.username) return false;

        const currentUsername = userFilterData.username.toLowerCase();
        const uid = userFilterData.userId ?? userFilterData.id ?? null;
        const statusAE = task.status1 ? task.status1.toString().toLowerCase() : "";

        if (statusAE.includes("completed by")) return false;
        if (task.submissionDate1 && task.submissionDate2) return false;

        // Only active owner (Member 1) can submit — not Member 2 until forwarded
        if (uid != null && task.assignedMember1Id != null) {
            return String(task.assignedMember1Id) === String(uid);
        }
        const assignedMember1 = task.assignedMember1
            ? task.assignedMember1.toString().toLowerCase()
            : "";
        return assignedMember1 === currentUsername;
    };

    const isTaskSelectable = (task) => canUserSubmitTask(task);

    // Master sheet loading
    const loadMasterSheetData = async () => {
        if (!isCompanyUser || masterSheetData) return masterSheetData;
        setMasterSheetLoading(true);
        try {
            const masterData = await fetchMasterSheetLinkData(supabase);
            if (masterData) {
                setMasterSheetData(masterData);
                return masterData;
            }
        } catch (error) {
            console.error("Error loading Master Sheet data:", error);
        } finally {
            setMasterSheetLoading(false);
        }
        return null;
    };

    // Which task types the current view displays. "pending"/"completed" views show one type;
    // any other type ("all", "user", ...) shows both combined, driven by one shared page index.
    const isCombinedView = type !== "pending" && type !== "completed";
    const viewTypes = type === "pending"
        ? ["pending"]
        : type === "completed"
            ? ["completed"]
            : ["pending", "completed"];

    /**
     * Fetch the given page (0-indexed) for each task type in `types` (fetched together, sharing one page index).
     * If the requested page is now past the end (e.g. tasks were completed/forwarded since), clamps to the last valid page.
     * @returns {Promise<{pageIndex: number, results: Array<{rows: Array, count: number|null}>}>} results aligned with `types`
     */
    // DB-level scope: company users see only their company; plain employees only their own tasks
    const dbScope = (() => {
        if (isCompanyUser && companyData?.companyId != null) return { companyId: companyData.companyId };
        if (!isCompanyUser && userFilterData && !isAdminUser && !userFilterData.showAllData) {
            const uid = userFilterData.userId ?? userFilterData.id ?? null;
            if (uid != null) return { memberId: uid };
        }
        return {};
    })();

    const loadPages = async (types, pageIndex, pageSize) => {
        const fetchOne = async (taskType, idx) => {
            try {
                return await fetchTasksByType(taskType, idx, pageSize, dbScope);
            } catch (err) {
                // PostgREST returns PGRST103 ("Requested range not satisfiable") when the offset is past the end
                if (err?.code === "PGRST103" && idx > 0) return { rows: [], count: null };
                throw err;
            }
        };

        let results = await Promise.all(types.map((t) => fetchOne(t, pageIndex)));

        if (pageIndex > 0 && results.every((r) => r.rows.length === 0)) {
            let counts = results.map((r) => r.count);
            if (counts.some((c) => c == null)) {
                counts = (await Promise.all(types.map((t) => fetchTasksByType(t, 0, pageSize, dbScope)))).map((r) => r.count);
            }
            const lastIndex = Math.max(0, ...counts.map((c) => Math.ceil((c || 0) / pageSize) - 1));
            if (lastIndex !== pageIndex) {
                pageIndex = lastIndex;
                results = await Promise.all(types.map((t) => fetchOne(t, pageIndex)));
            }
        }

        return { pageIndex, results };
    };

    // Replace (not append) a type's data with one fetched page
    const applyPageResult = (taskType, result, pageIndex) => {
        const { tasks, teamMembers1: tm1, teamMembers2: tm2 } = transformSupabaseData(result.rows);
        if (taskType === "pending") {
            setPendingData(tasks);
            if (result.count != null) setPendingCount(result.count);
            setPendingCurrentPage(pageIndex + 1);
            setTeamMembers1(tm1);
            setTeamMembers2(tm2);
        } else {
            setHistoryData(tasks);
            if (result.count != null) setHistoryCount(result.count);
            setHistoryCurrentPage(pageIndex + 1);
        }
    };

    // Fetch + apply, ignoring responses superseded by a newer request for the same type
    const runPageLoad = async (types, pageIndex, pageSize) => {
        const seqs = {};
        types.forEach((t) => {
            requestSeqRef.current[t] += 1;
            seqs[t] = requestSeqRef.current[t];
        });
        const { pageIndex: finalIndex, results } = await loadPages(types, pageIndex, pageSize);
        types.forEach((t, i) => {
            if (requestSeqRef.current[t] === seqs[t]) applyPageResult(t, results[i], finalIndex);
        });
    };

    // Full (re)fetch with the page-level loading state. Refetches each type's CURRENT page
    // (or page 1 when resetPage is true) at the current page size.
    const fetchTasks = async (fetchType = "both", { resetPage = false } = {}) => {
        // Read page state synchronously, before any await/re-render
        const { pending: pendingPg, completed: historyPg, itemsPerPage: pageSize } = pageStateRef.current;
        const startPage = {
            pending: resetPage ? 1 : pendingPg,
            completed: resetPage ? 1 : historyPg,
        };

        setLoading(true);
        setError(null);

        try {
            let currentMasterData = masterSheetData;
            if (isCompanyUser && !currentMasterData) {
                currentMasterData = await loadMasterSheetData();
                if (!currentMasterData) {
                    throw new Error("Failed to load company mapping data");
                }
            }

            const types = fetchType === "both" ? ["pending", "completed"] : [fetchType];
            // Combined view: both types share one page index, so load them as one group
            const groups = isCombinedView && types.length === 2 ? [types] : types.map((t) => [t]);

            await Promise.all(
                groups.map((group) => runPageLoad(group, startPage[group[0]] - 1, pageSize))
            );
        } catch (err) {
            console.error("Error fetching tasks:", err);
            setError(friendlyError(err, "Could not load the tasks. Please try again."));
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        // Parties dropdown reflects only the tasks visible in the current view
        const partiesSource =
            type === "pending"
                ? pendingData.filter((t) => !!t.assignedMember1Id || !!t.assignedMember1)
                : type === "completed"
                    ? historyData
                    : [...pendingData, ...historyData];
        setUniqueParties([
            ...new Set(partiesSource.map((item) => item.partyName).filter(Boolean)),
        ].sort((a, b) => a.localeCompare(b)));
        // Assigned members dropdown reflects Member 1 of currently-loaded pending tasks only
        const pendingWithOwner = pendingData.filter(
            (t) => !!t.assignedMember1Id || !!t.assignedMember1
        );
        const memberCountMap = {};
        pendingWithOwner.forEach((item) => {
            const name = (item.assignedMember1 || "").toString().trim();
            if (name) memberCountMap[name] = (memberCountMap[name] || 0) + 1;
        });
        setUniqueAssignedMembers(
            Object.entries(memberCountMap)
                .map(([name, count]) => ({ name, count }))
                .sort((a, b) => a.name.localeCompare(b.name))
        );
    }, [pendingData, historyData, type]);

    // Pagination values for the current view
    const pageCountFor = (count) => Math.max(1, Math.ceil(count / itemsPerPage));
    const currentPage = type === "completed" ? historyCurrentPage : pendingCurrentPage;
    const totalResults = type === "pending"
        ? pendingCount
        : type === "completed"
            ? historyCount
            : pendingCount + historyCount;
    const totalPages = isCombinedView
        ? Math.max(pageCountFor(pendingCount), pageCountFor(historyCount))
        : pageCountFor(totalResults);

    // Page change: fetch that page and REPLACE the view's data. Selection is page-scoped, so it resets.
    const handlePageChange = async (newPage) => {
        if (newPage < 1 || newPage > totalPages || newPage === currentPage) return;
        setSelectedIds(new Set());
        setPageLoading(true);
        try {
            await runPageLoad(viewTypes, newPage - 1, itemsPerPage);
        } catch (err) {
            console.error("Error loading tasks page:", err);
        } finally {
            setPageLoading(false);
        }
    };

    // Page size change: back to page 1 at the new size
    const handleItemsPerPageChange = async (n) => {
        const nextSize = Number(n);
        if (!Number.isFinite(nextSize) || nextSize <= 0) return;
        setSelectedIds(new Set());
        setBulkError("");
        setItemsPerPage(nextSize);
        pageStateRef.current = { ...pageStateRef.current, pending: 1, completed: 1, itemsPerPage: nextSize };
        setPageLoading(true);
        try {
            await runPageLoad(viewTypes, 0, nextSize);
        } catch (err) {
            console.error("Error loading tasks page:", err);
            setBulkError(friendlyError(err, "Could not load tasks for the selected page size. Please try again."));
        } finally {
            setPageLoading(false);
        }
    };

    // Initial fetch
    useEffect(() => {
        if (userFilterData) {
            setCurrentUser(userFilterData.username || "");
            setUserRole(userFilterData.isAdmin ? "admin" : "user");
        }

        fetchTasks("both", { resetPage: true });
        const interval = setInterval(() => fetchTasks("both"), 5 * 60 * 1000);
        return () => clearInterval(interval);
    }, [userFilterData, companyData?.companyName]);

    // Filtering
    const getFilteredTasks = () => {
        let tasksToFilter = [];

        if (type === "pending") {
            tasksToFilter = pendingData.filter((task) => !!task.assignedMember1Id || !!task.assignedMember1);
        } else if (type === "completed") {
            tasksToFilter = historyData;
        } else {
            tasksToFilter = [...pendingData, ...historyData];
        }

        if (isCompanyUser && companyData?.companyName) {
            const companyNameLower = companyData.companyName.toLowerCase().trim();
            tasksToFilter = tasksToFilter.filter((task) => {
                const taskPartyName = task.partyName ? task.partyName.toLowerCase().trim() : "";
                return taskPartyName === companyNameLower;
            });
        }

        // Employees: pending queue is owned by Member 1 only.
        // After forward, Member 1 swaps → task leaves old owner's pending and enters new owner's pending.
        // Completed: show if user was ever Member 1 or Member 2.
        if (!isCompanyUser && userFilterData) {
            if (isAdminUser || userFilterData.showAllData) {
                // Show all tasks
            } else if (userFilterData.username) {
                const username = userFilterData.username.toLowerCase();
                const uid = userFilterData.userId ?? userFilterData.id ?? null;
                tasksToFilter = tasksToFilter.filter((task) => {
                    if (type === "pending") {
                        if (uid != null && task.assignedMember1Id != null) {
                            return String(task.assignedMember1Id) === String(uid);
                        }
                        const m1 = task.assignedMember1
                            ? task.assignedMember1.toString().toLowerCase()
                            : "";
                        return m1 === username;
                    }
                    // completed / all — either role is fine for history
                    if (uid != null) {
                        if (task.assignedMember1Id != null && String(task.assignedMember1Id) === String(uid)) return true;
                        if (task.assignedMember2Id != null && String(task.assignedMember2Id) === String(uid)) return true;
                    }
                    const m1 = task.assignedMember1 ? task.assignedMember1.toString().toLowerCase() : "";
                    const m2 = task.assignedMember2 ? task.assignedMember2.toString().toLowerCase() : "";
                    return m1 === username || m2 === username;
                });
            }
        }

        const q = (searchTerm || "").toString().trim().toLowerCase();

        const finalTasks = tasksToFilter.filter((task) => {
            let matchesSearch = true;
            if (q) {
                const tokens = q.split(/\s+/).filter(Boolean);
                const blob = [
                    task.taskNo,
                    task.systemName,
                    task.descriptionOfWork,
                    task.partyName,
                    task.assignedMember1,
                    task.assignedMember2,
                    task.postedBy,
                    task.assignedBy,
                    task.remarks,
                    task.rejectedReason,
                    task.isRejected ? "rejected" : "",
                    task.rejectType,
                    task.relationType,
                    task.notes,
                    task.teamMemberName,
                    task.originalAssignee,
                ]
                    .filter(Boolean)
                    .join(" ")
                    .toLowerCase();

                matchesSearch = tokens.every((t) => blob.includes(t));
            }

            const matchesPriority = !filterPriority || task.priority === filterPriority;
            const normalizedStatus = (task.status || task.uiStatus || "").toString().toLowerCase();
            let matchesStatus = true;
            if (filterStatus) {
                const statusFilter = filterStatus.toLowerCase();
                // Company view uses granular statuses (exact match); admin view keeps broad pending/completed groups
                if (!isCompanyUser && statusFilter === "pending") {
                    matchesStatus =
                        normalizedStatus === "pending" ||
                        normalizedStatus === "in progress" ||
                        normalizedStatus === "assigned";
                } else if (!isCompanyUser && statusFilter === "completed") {
                    matchesStatus = normalizedStatus === "completed";
                } else {
                    matchesStatus = normalizedStatus === statusFilter;
                }
            }
            const matchesParty = filterParty === "all" || task.partyName === filterParty;
            const matchesAssignedMember =
                filterAssignedMember === "all" ||
                (task.assignedMember1 || "").toString().trim() === filterAssignedMember;

            return matchesSearch && matchesPriority && matchesStatus && matchesParty && matchesAssignedMember;
        });

        return finalTasks;
    };

    const filteredTasks = getFilteredTasks();

    // Bulk complete eligibility: pending employee view only, the active owner, and a work type
    // that needs no delivery inputs (NOT System Actual / System Dummy / New System).
    const isBulkEligible = (task) =>
        type === "pending" &&
        !isCompanyUser &&
        canUserSubmitTask(task) &&
        isBulkCompletableType(task.typeOfWork || task.type_of_work || "");

    const eligibleTasks = filteredTasks.filter(isBulkEligible);
    // Selection is scoped to the current page, so "select all" grabs exactly the loaded rows:
    // page size 50 → up to 50 selected, 100 → up to 100, etc.
    const allEligibleSelected =
        eligibleTasks.length > 0 && eligibleTasks.every((t) => selectedIds.has(t.id));
    const selectedCount = eligibleTasks.filter((t) => selectedIds.has(t.id)).length;
    const someSelected = selectedCount > 0;

    // Keep selection in sync with what's currently visible/eligible (filters, page, size, refresh)
    useEffect(() => {
        setSelectedIds((prev) => {
            if (prev.size === 0) return prev;
            const validIds = new Set(eligibleTasks.map((t) => t.id));
            let changed = false;
            const next = new Set();
            prev.forEach((id) => {
                if (validIds.has(id)) next.add(id);
                else changed = true;
            });
            return changed ? next : prev;
        });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [pendingData, historyData, searchTerm, filterParty, filterAssignedMember, filterStatus, filterPriority, type, itemsPerPage]);

    const toggleSelectTask = (task) => {
        if (!isBulkEligible(task)) return;
        setBulkError("");
        setSelectedIds((prev) => {
            const next = new Set(prev);
            if (next.has(task.id)) next.delete(task.id);
            else next.add(task.id);
            return next;
        });
    };

    const toggleSelectAll = () => {
        setBulkError("");
        setSelectedIds(() =>
            allEligibleSelected ? new Set() : new Set(eligibleTasks.map((t) => t.id))
        );
    };

    // Keyboard bulk flow (pending view): Ctrl/⌘+A selects every bulk-completable task on the page
    // (System types — New System / System Actual / System Dummy — are never selectable, they are
    // updated one by one); Enter with a selection opens the Update pop-up, which is filled by hand;
    // Esc clears the selection.
    // Listens on document so it runs before the app-wide table shortcuts on window.
    const bulkKeysRef = useRef({});
    bulkKeysRef.current = { eligibleTasks, selectedCount, bulkCompleting, showBulkModal };
    useEffect(() => {
        if (type !== "pending" || isCompanyUser) return;
        const isTyping = (el) => {
            const tag = el?.tagName?.toLowerCase();
            if (el?.isContentEditable || tag === "textarea" || tag === "select") return true;
            if (tag !== "input") return false;
            return !["checkbox", "radio", "button", "submit", "reset"].includes((el.type || "").toLowerCase());
        };
        const onKeyDown = (e) => {
            if (e.defaultPrevented || e.isComposing || e.altKey) return;
            const { eligibleTasks: el, selectedCount: n, bulkCompleting: busy, showBulkModal: open } = bulkKeysRef.current;
            if (open || busy || isTyping(e.target) || getTopOverlay()) return;
            const mod = e.ctrlKey || e.metaKey;
            // Esc clears the whole selection
            if (e.key === "Escape" && n > 0) {
                setBulkError("");
                setSelectedIds(new Set());
                return;
            }
            if (mod && (e.key === "a" || e.key === "A")) {
                if (el.length === 0) return;
                e.preventDefault();
                setBulkError("");
                setSelectedIds(new Set(el.map((t) => t.id)));
                return;
            }
            if (e.key === "Enter" && !mod && !e.shiftKey && !e.repeat && n > 0) {
                const tag = e.target?.tagName?.toLowerCase();
                // a focused button/link/checkbox keeps its own Enter
                if (tag === "button" || tag === "a" || tag === "input" || e.target?.closest?.('[role="button"]')) return;
                e.preventDefault();
                setBulkError("");
                setShowBulkModal(true);
            }
        };
        document.addEventListener("keydown", onKeyDown);
        return () => document.removeEventListener("keydown", onKeyDown);
    }, [type, isCompanyUser]);

    const handleBulkComplete = async ({ remarks = "" } = {}) => {
        const tasks = eligibleTasks.filter((t) => selectedIds.has(t.id));
        if (tasks.length === 0) return;
        setBulkError("");
        setBulkCompleting(true);
        const byUserId = userFilterData?.userId ?? userFilterData?.id ?? null;
        const byName = userFilterData?.name || userFilterData?.username || getCurrentUser();
        let done = 0;
        const failed = [];
        for (const task of tasks) {
            try {
                await bulkCompleteTask({ task, remarks, madeByUserId: byUserId, madeByName: byName });
                done += 1;
            } catch (e) {
                console.error("Bulk complete failed for task", task.id, e);
                failed.push(task.taskNo || task.id);
            }
        }
        if (done > 0) requestCountsRefresh({ "pending-tasks": -done });
        setSelectedIds(new Set());
        setBulkCompleting(false);
        setShowBulkModal(false);
        if (failed.length > 0) {
            setBulkError(
                `${failed.length} task(s) could not be completed: ${failed.join(", ")}.`
            );
        }
        await fetchTasks("both");
        if (typeof onRefreshStats === "function") onRefreshStats();
    };

    const handleTaskUpdated = async () => {
        setUpdatingTask(null);
        setSelectedIds(new Set());
        await fetchTasks("both");
        if (typeof onRefreshStats === "function") onRefreshStats();
    };

    // Forward only when assignment fields are filled (Member 1 + Member 2 required)
    const canForwardRow = (task) => {
        if (!canForwardTask) return false; // admin | superadmin only
        if (type !== "pending") return false;
        if (isCompanyUser) return false;
        if (!task) return false;
        // Sub-task members follow the main task — forward the main task instead
        if (task.isSubtask) return false;
        // Fields must be filled — no Forward on empty / partial rows
        if (!task.assignedMember1Id) return false;
        if (!task.assignedMember2Id) return false;
        return true;
    };

    const handleForwardRow = async (task) => {
        if (!canForwardRow(task)) return;
        const nextId = task.assignedMember2Id;
        if (!nextId) {
            alert("Member 2 is not set on this task.");
            return;
        }
        const byUserId = userFilterData?.userId ?? userFilterData?.id ?? null;
        setForwardingId(task.id);
        try {
            await forwardTaskApi(task.id, {
                nextMemberId: nextId,
                byUserId,
                requireOwner: false, // leadership can force-forward
                currentUserId: byUserId,
            });
            await fetchTasks("both");
            if (typeof onRefreshStats === "function") onRefreshStats();
        } catch (e) {
            alert(friendlyError(e, "Could not forward the task. Please try again."));
        } finally {
            setForwardingId(null);
        }
    };

    // Render states
    if (loading || (isCompanyUser && masterSheetLoading)) {
        return <LoadingState masterSheetLoading={masterSheetLoading} />;
    }

    if (error) {
        return <ErrorState error={error} />;
    }

    return (
        <div className="h-full flex flex-col min-h-0 space-y-6">
            {/* Filters */}
            <div className="flex flex-row flex-nowrap items-center gap-4 overflow-x-auto overflow-y-visible pb-1">
                <div className="relative flex-1 min-w-[200px] max-w-lg">
                    <Search className="absolute w-4 h-4 text-gray-400 transform -translate-y-1/2 left-3.5 top-1/2" />
                    <input
                        type="text"
                        placeholder="Search tasks..."
                        value={searchTerm}
                        onChange={(e) => setSearchTerm(e.target.value)}
                        className="w-full py-2.5 pl-10 pr-4 text-sm border border-gray-200 rounded-xl bg-gray-50 focus:bg-white focus:ring-2 focus:ring-blue-500 focus:border-transparent transition-colors"
                    />
                </div>
                <div className="relative flex-shrink-0" ref={columnFilterBtnRef}>
                    <Button
                        onClick={() => {
                            if (!showColumnFilter && columnFilterBtnRef.current) {
                                const rect = columnFilterBtnRef.current.getBoundingClientRect();
                                setColumnFilterPos({ top: rect.bottom + 8, left: Math.max(8, rect.right - 256) });
                            }
                            setShowColumnFilter(!showColumnFilter);
                        }}
                        className="flex items-center justify-center space-x-2 text-gray-700 bg-white border border-gray-200 hover:bg-gray-50 whitespace-nowrap rounded-xl px-4 py-2.5 text-sm"
                    >
                        <Filter className="w-4 h-4" />
                        <span>Filter Columns</span>
                    </Button>

                    {showColumnFilter && columnFilterPos && createPortal(
                        <div
                            className="fixed z-50 w-64 bg-white border border-gray-200 rounded-lg shadow-lg"
                            style={{ top: columnFilterPos.top, left: columnFilterPos.left }}
                        >
                            <div className="p-4">
                                <div className="flex items-center justify-between mb-3">
                                    <h3 className="text-sm font-medium text-gray-900">Show/Hide Columns</h3>
                                    <button
                                        onClick={() => setShowColumnFilter(false)}
                                        className="text-gray-400 hover:text-gray-600"
                                    >
                                        ×
                                    </button>
                                </div>

                                <div className="space-y-2 max-h-96 overflow-y-auto">
                                    <div className="pb-3 mb-3 border-b border-gray-200">
                                        <label className="flex items-center space-x-2 cursor-pointer hover:bg-gray-50 p-2 rounded">
                                            <input
                                                type="checkbox"
                                                checked={TABLE_COLUMNS.every(col => visibleColumns[col.key])}
                                                onChange={(e) => handleSelectAllColumns(e.target.checked)}
                                                className="w-4 h-4 text-blue-600 border-gray-300 rounded focus:ring-blue-500"
                                            />
                                            <span className="text-sm font-semibold text-gray-900">Select All</span>
                                        </label>
                                    </div>

                                    {TABLE_COLUMNS.map((column) => (
                                        <label
                                            key={column.key}
                                            className="flex items-center space-x-2 cursor-pointer hover:bg-gray-50 p-2 rounded"
                                        >
                                            <input
                                                type="checkbox"
                                                checked={visibleColumns[column.key]}
                                                onChange={() => handleColumnToggle(column.key)}
                                                className="w-4 h-4 text-blue-600 border-gray-300 rounded focus:ring-blue-500"
                                            />
                                            <span className="text-sm text-gray-700">{column.label}</span>
                                        </label>
                                    ))}
                                </div>
                            </div>
                        </div>,
                        document.body
                    )}
                </div>
                <Select
                    value={filterPriority}
                    onChange={(e) => setFilterPriority(e.target.value)}
                    className="flex-shrink-0 px-4 py-2.5 text-sm border border-gray-200 rounded-xl bg-gray-50 focus:bg-white focus:ring-2 focus:ring-blue-500 focus:border-transparent transition-colors"
                >
                    <option value="">All Priorities</option>
                    <option value="High">High</option>
                    <option value="Medium">Medium</option>
                    <option value="Low">Low</option>
                </Select>
                {!isCompanyUser && (
                    <Select
                        value={filterParty}
                        onChange={(e) => setFilterParty(e.target.value)}
                        className="flex-shrink-0 px-4 py-2.5 text-sm border border-gray-200 rounded-xl bg-gray-50 focus:bg-white focus:ring-2 focus:ring-blue-500 focus:border-transparent transition-colors"
                    >
                        <option value="all">All Parties</option>
                        {uniqueParties.map((party) => (
                            <option key={party} value={party}>
                                {party}
                            </option>
                        ))}
                    </Select>
                )}
                {!isCompanyUser && type === "pending" && (
                    <Select
                        value={filterAssignedMember}
                        onChange={(e) => setFilterAssignedMember(e.target.value)}
                        className="flex-shrink-0 px-4 py-2.5 text-sm border border-gray-200 rounded-xl bg-gray-50 focus:bg-white focus:ring-2 focus:ring-blue-500 focus:border-transparent transition-colors"
                    >
                        <option value="all">All Assigned Members</option>
                        {uniqueAssignedMembers.map((member) => (
                            <option key={member.name} value={member.name}>
                                {member.name} ({member.count})
                            </option>
                        ))}
                    </Select>
                )}
                {!isCompanyUser && type !== "pending" && (
                    <Select
                        value={filterStatus}
                        onChange={(e) => setFilterStatus(e.target.value)}
                        className="flex-shrink-0 px-4 py-2.5 text-sm border border-gray-200 rounded-xl bg-gray-50 focus:bg-white focus:ring-2 focus:ring-blue-500 focus:border-transparent transition-colors"
                    >
                        <option value="">All Status</option>
                        <option value="pending">Pending</option>
                        <option value="completed">Completed</option>
                    </Select>
                )}

                {isCompanyUser && isCombinedView && (
                    <Select
                        value={filterStatus}
                        onChange={(e) => setFilterStatus(e.target.value)}
                        className="flex-shrink-0 px-4 py-2.5 text-sm border border-gray-200 rounded-xl bg-gray-50 focus:bg-white focus:ring-2 focus:ring-blue-500 focus:border-transparent transition-colors"
                    >
                        <option value="">All Status</option>
                        <option value="Pending">Pending</option>
                        <option value="In Progress">In Progress</option>
                        <option value="Completed">Completed</option>
                    </Select>
                )}

            </div>

            {/* Bulk complete bar — pending employee view, only for quick-completable work types
                (Existing System Edit & Update, Complaint Report / Error Received, Meeting) */}
            {type === "pending" && !isCompanyUser && (eligibleTasks.length > 0 || bulkError) && (
                <div className="flex flex-wrap items-center justify-end gap-3">
                    {bulkError && (
                        <p className="mr-auto text-xs text-red-600">{bulkError}</p>
                    )}
                    {eligibleTasks.length > 0 && (
                        <>
                            <span className="text-xs text-gray-500">
                                {selectedCount} selected
                            </span>
                            <button
                                type="button"
                                onClick={() => {
                                    setBulkError("");
                                    setShowBulkModal(true);
                                }}
                                disabled={bulkCompleting || selectedCount === 0}
                                className="px-4 py-1 text-sm font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-40 disabled:cursor-not-allowed"
                            >
                                {`Update${selectedCount > 0 ? ` (${selectedCount})` : ""}`}
                            </button>
                        </>
                    )}
                </div>
            )}

            {/* Tasks Table (shared DataTable: desktop table / mobile cards + pagination footer) */}
            <div
                className={`flex flex-col flex-1 min-h-0 overflow-hidden bg-white border border-gray-100 rounded-2xl shadow-sm transition-opacity ${pageLoading ? "opacity-60 pointer-events-none" : ""}`}
                aria-busy={pageLoading}
            >
                <TaskTable
                    filteredTasks={filteredTasks}
                    filteredColumns={filteredColumns}
                    onUpdateRow={setUpdatingTask}
                    isTaskSelectable={isTaskSelectable}
                    isBulkEligible={isBulkEligible}
                    selectedIds={selectedIds}
                    onToggleSelect={toggleSelectTask}
                    onToggleSelectAll={toggleSelectAll}
                    allEligibleSelected={allEligibleSelected}
                    someSelected={someSelected}
                    hasEligible={eligibleTasks.length > 0}
                    bulkCompleting={bulkCompleting}
                    isCompanyUser={isCompanyUser}
                    isAdminUser={isAdminUser}
                    type={type}
                    canForwardRow={canForwardRow}
                    onForwardRow={handleForwardRow}
                    forwardingId={forwardingId}
                    canForward={canForwardTask}
                    currentPage={currentPage}
                    totalPages={totalPages}
                    itemsPerPage={itemsPerPage}
                    onPageChange={handlePageChange}
                    onItemsPerPageChange={handleItemsPerPageChange}
                    totalResults={totalResults}
                />
            </div>

            {showBulkModal && (
                <BulkCompleteModal
                    count={selectedCount}
                    saving={bulkCompleting}
                    error={bulkError}
                    onClose={() => {
                        if (!bulkCompleting) setShowBulkModal(false);
                    }}
                    onConfirm={handleBulkComplete}
                />
            )}

            {updatingTask && (
                <TaskUpdateModal
                    task={updatingTask}
                    userId={userFilterData?.userId ?? userFilterData?.id ?? null}
                    userName={userFilterData?.name || userFilterData?.username || getCurrentUser()}
                    onClose={() => setUpdatingTask(null)}
                    onSaved={handleTaskUpdated}
                />
            )}
        </div>
    );
}
