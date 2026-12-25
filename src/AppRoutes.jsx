import { useState, useEffect, lazy, Suspense } from "react"
import { Routes, Route, Navigate, useNavigate, useLocation } from "react-router-dom"
import { getCookie, setCookie, deleteCookie } from "./utils/jwt"
import supabase from "./supabaseClient"
import LoginModal from "./site/components/LoginModal"
import MarketingLayout from "./site/components/Layout"
import ScrollToTop from "./site/components/ScrollToTop"

const DashboardLayout = lazy(() => import("./components/Layout/Layout"))
const HomePage        = lazy(() => import("./site/pages/HomePage"))
const AboutPage       = lazy(() => import("./site/pages/AboutPage"))
const ServicesPage    = lazy(() => import("./site/pages/ServicesPage"))
const BotivateOSPage  = lazy(() => import("./site/pages/BotivateOSPage"))
const FrogPlannerPage = lazy(() => import("./site/pages/FrogPlannerPage"))
const MemoriesPage    = lazy(() => import("./site/pages/MemoriesPage"))
const CareersPage     = lazy(() => import("./site/pages/CareersPage"))
const CloudInfraPage  = lazy(() => import("./site/pages/CloudInfraPage"))

const FullScreenLoader = () => (
  <div className="min-h-screen bg-white flex items-center justify-center">
    <div className="text-gray-700 text-xl">Loading...</div>
  </div>
)

export default function AppRoutes() {
  const [user, setUser] = useState(null)
  const [userFilterData, setUserFilterData] = useState(null)
  const [companyData, setCompanyData] = useState(null)
  const [isLoading, setIsLoading] = useState(true)
  const navigate = useNavigate()
  const { pathname } = useLocation()
  // The login modal lives at /login so the URL reflects it (and can be shared/linked).
  const isLoginOpen = pathname === "/login"
  const openLogin = () => navigate("/login")
  const closeLogin = () => navigate("/", { replace: true })

  // Map a decoded session payload onto React state
  const applySession = (session) => {
    const userId =
      session.filterData?.userId ??
      session.companyData?.userId ??
      session.userId ??
      null
    setUser({
      type: session.role,
      role: session.role,
      username: session.username,
      pagination: session.role === "superadmin" ? "all" : session.pagination,
      permission: session.permission || session.permissions || null,
      permissions: session.permissions || session.permission || null,
      userId,
      id: userId,
    })
    setUserFilterData(session.filterData ?? null)
    setCompanyData(session.companyData ?? null)
    // Keep sessionStorage in sync so forms can resolve posted_by after refresh
    try {
      sessionStorage.setItem("userSession", JSON.stringify(session))
    } catch {
      /* ignore quota */
    }
  }

  // Restore session from cookie / localStorage JWT backup (or sessionStorage) on first load.
  useEffect(() => {
    try {
      let session = getCookie("userSession")
      if (!session || !session.role) {
        const raw = sessionStorage.getItem("userSession")
        if (raw) session = JSON.parse(raw)
      }
      if (session && session.role) {
        applySession(session)
      }
    } catch (e) {
      console.error("Error restoring session:", e)
      deleteCookie("userSession")
    } finally {
      setIsLoading(false)
    }
  }, [])

  // Called by LoginModal on a successful login. The cookie is already written
  // by the modal; here we update state and route into the dashboard.
  const handleLogin = (role, username, pagination, filterData, companyInfo = null, permission = null) => {
    let paginationValue = pagination
    if (typeof pagination === "object") {
      try {
        paginationValue = pagination
      } catch (e) {
        console.warn("Could not parse pagination, using as is:", pagination)
      }
    }
    // Superadmin always full; admin & others use DB-driven pagination from LoginModal
    const finalPagination = role === "superadmin" ? "all" : paginationValue
    const userId = filterData?.userId ?? companyInfo?.userId ?? null

    const userData = {
      type: role,
      role,
      username,
      pagination: finalPagination,
      permission: permission || null,
      permissions: permission || null,
      userId,
      id: userId,
    }
    setUser(userData)
    setUserFilterData(filterData ?? null)
    setCompanyData(companyInfo ?? null)

    // Keep legacy storage in sync for any dashboard code that reads it.
    const sessionData = {
      role,
      username,
      pagination: finalPagination,
      permission: permission || null,
      permissions: permission || null,
      filterData,
      companyData: companyInfo,
      userId,
    }
    sessionStorage.removeItem("activeTab")
    sessionStorage.setItem("userSession", JSON.stringify(sessionData))
    localStorage.setItem("userData", JSON.stringify(userData))
    setCookie("userSession", sessionData, 7)

    navigate("/dashboard")
  }

  const handleLogout = () => {
    setUser(null)
    setUserFilterData(null)
    setCompanyData(null)

    deleteCookie("userSession")
    deleteCookie("currentPage")
    sessionStorage.clear()
    localStorage.removeItem("user")
    localStorage.removeItem("currentUser")
    localStorage.removeItem("userData")
    localStorage.removeItem("role")
    localStorage.removeItem("company_name")

    navigate("/", { replace: true })
  }

  // Force logout when an admin deactivates the signed-in account. Checks on load, every 30s and
  // when the tab regains focus. Network errors never log anyone out (fail open).
  useEffect(() => {
    const uid = user?.userId
    if (!uid) return
    let stopped = false
    const check = async () => {
      try {
        const { data, error } = await supabase
          .from("users")
          .select("is_active")
          .eq("id", uid)
          .maybeSingle()
        if (stopped || error) return
        // No row means the account was deleted, which also ends the session.
        if (data?.is_active !== true) {
          stopped = true
          handleLogout()
          alert("Your account has been deactivated by an administrator. You have been logged out.")
        }
      } catch {
        /* ignore transient failures */
      }
    }
    check()
    const timer = setInterval(check, 30_000)
    const onVisible = () => { if (document.visibilityState === "visible") check() }
    document.addEventListener("visibilitychange", onVisible)
    window.addEventListener("focus", check)
    return () => {
      stopped = true
      clearInterval(timer)
      document.removeEventListener("visibilitychange", onVisible)
      window.removeEventListener("focus", check)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.userId])

  // Browser Back / swipe inside the dashboard steps through dashboard pages (Layout handles the tab
  // change). A guard entry is pushed so Back from the first page stays on the dashboard instead of
  // logging out — use the Logout button to sign out.
  useEffect(() => {
    if (!user || pathname !== "/dashboard") return
    window.history.pushState({ dashboardGuard: true }, "", window.location.href)
    const onBack = (e) => {
      if (e.state?.dashboardGuard) return
      window.history.pushState({ dashboardGuard: true }, "", window.location.href)
    }
    window.addEventListener("popstate", onBack)
    return () => window.removeEventListener("popstate", onBack)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, pathname])

  return (
    <>
      <ScrollToTop />

      <LoginModal
        isOpen={isLoginOpen}
        onClose={closeLogin}
        onLogin={handleLogin}
      />

      <Suspense fallback={null}>
        <Routes>
          {/* Public marketing site */}
          <Route
            element={
              <MarketingLayout
                onLoginClick={openLogin}
                user={user}
              />
            }
          >
            <Route index element={<HomePage />} />
            <Route
              path="/login"
              element={user && !isLoading ? <Navigate to="/dashboard" replace /> : <HomePage />}
            />
            <Route path="/about" element={<AboutPage />} />
            <Route path="/services" element={<ServicesPage />} />
            <Route path="/cloud-infra" element={<CloudInfraPage />} />
            <Route path="/autorocket" element={<BotivateOSPage />} />
            <Route path="/frog-planner" element={<FrogPlannerPage />} />
            {/* <Route path="/memories" element={<MemoriesPage />} /> */}
            {/* <Route path="/careers" element={<CareersPage />} /> */}
          </Route>

          {/* Protected dashboard (the "inner section") */}
          <Route
            path="/dashboard"
            element={
              isLoading ? (
                <FullScreenLoader />
              ) : user ? (
                <Suspense fallback={<FullScreenLoader />}>
                  <DashboardLayout
                    user={user}
                    userFilterData={userFilterData}
                    companyData={companyData}
                    onLogout={handleLogout}
                  />
                </Suspense>
              ) : (
                <Navigate to="/login" replace />
              )
            }
          />

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
    </>
  )
}
