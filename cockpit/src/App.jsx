/*
 * 更新时间: 2026-07-17 19:20:00 CST
 * 更新内容: 新增最新月/上月经营回看，统一总览、交付与 AI 月份，同时保持算力外部接口独立刷新。
 */
/*
 * 更新时间: 2026-07-16 23:32:00 CST
 * 更新内容: 移除懒加载页面切换时的文字占位，首次访问页面 chunk 时不再显示中间态文案。
 */
/*
 * 更新时间: 2026-07-16 23:02:48 CST
 * 更新内容: 首屏数据就绪后后台预取三个懒加载页面 chunk（算力/交付/数据维护），保持代码分割带来的首屏体积收益不变。
 */
/*
 * 更新时间: 2026-07-16 14:56:43 CST
 * 更新内容: 同步最新 main 时保留费比界面，将四张渠道费比卡放在趋势图右侧，并在下方保留独立总投入和广告 ROI 卡。
 */
import { lazy, Suspense, useCallback, useMemo, useState, useRef, useLayoutEffect, useEffect } from 'react';
import gsap from 'gsap';

import Sidebar from './components/Sidebar';
import LoginPage from './components/LoginPage';
import ExpandableSearch from './components/ExpandableSearch';
import SearchResultBorder from './components/SearchResultBorder';
import KpiModal from './components/KpiModal';
import MonthlyTrend from './components/MonthlyTrend';
import VersionFinancePanel from './components/VersionFinancePanel';
import OpeningMetricCards from './components/OpeningMetricCards';
import AdRoiCard from './components/AdRoiCard';
import ChannelExpenseRatioCards, { ChannelCostSummaryCard } from './components/ChannelExpenseRatioCards';
import './components/ChannelSourcePanel.css';
import OperatingOverview from './components/OperatingOverview';
import ChangePasswordDialog from './components/ChangePasswordDialog';
import AnalysisMonthSwitch from './components/AnalysisMonthSwitch';

import {
  appendComputeCustomerRows,
  applyBusinessDashboardSnapshot,
  META,
  MENU,
  MAINTENANCE_MENU,
  getComputeOverview,
  getDashboardChannelKey,
} from './data/mock';
import { loadComputeCustomerPage, loadComputeData, loadDashboardData } from './data/liveData';
import { DEFAULT_FILTER_RANGE, getFilteredKpiCards } from './lib/filterKpiCards';
import { buildCardCompanionCue } from './lib/mascotCompanion';
import { matchesSearchTerm } from './lib/searchMatch';
import { AUTH_REFRESH_EVENT, fetchCurrentUser, logout } from './lib/auth';
import {
  buildDashboardMenu,
  buildMaintenanceMenu,
  buildSystemMenu,
  canOpenMaintenancePage,
  canUseSystemManagement,
  getRoleLabel,
  hasPermission,
  isSystemPage,
  PERMISSIONS,
} from './lib/permissions';
import { useDashboardTheme } from './lib/theme';
import './dashboard.css';

const DEFAULT_MAINTENANCE_MENU = MAINTENANCE_MENU[0]?.key ?? 'target-maintenance';
const CUSTOMER_SYNC_PAGE_SIZE = 200;
// 页面 chunk 的 import 工厂与 lazy 共用，预取后模块进入缓存，lazy 首次挂载即时完成。
// AIAnalysisWidget 常驻侧栏、启动即加载，无需预取。
const loadComputeUsagePageChunk = () => import('./components/ComputeUsagePage');
const loadCustomerManagementPageChunk = () => import('./components/CustomerManagementPage');
const loadCustomerWorkbookMaintenancePageChunk = () => import('./components/CustomerWorkbookMaintenancePage');
const loadDailyDataCorrectionPageChunk = () => import('./components/DailyDataCorrectionPage');
const loadDeliveryPanelChunk = () => import('./components/DeliveryPanel');
const loadMaintenancePageChunk = () => import('./components/MaintenancePage');
const loadAdminDataPageChunk = () => import('./components/AdminDataPage');
const loadAdminAccountsPageChunk = () => import('./components/AdminAccountsPage');
const AIAnalysisWidget = lazy(() => import('./components/AIAnalysisWidget'));
const ComputeUsagePage = lazy(loadComputeUsagePageChunk);
const CustomerManagementPage = lazy(loadCustomerManagementPageChunk);
const CustomerWorkbookMaintenancePage = lazy(loadCustomerWorkbookMaintenancePageChunk);
const DailyDataCorrectionPage = lazy(loadDailyDataCorrectionPageChunk);
const DeliveryPanel = lazy(loadDeliveryPanelChunk);
const MaintenancePage = lazy(loadMaintenancePageChunk);
const AdminDataPage = lazy(loadAdminDataPageChunk);
const AdminAccountsPage = lazy(loadAdminAccountsPageChunk);

const PANEL_KEYWORDS = {
  trend: ['趋势', '月度', '回款', '目标', '完成率'],
  version: ['版本', '启航', '卓越', '至尊', '财务', '健康', '应收', '广告', '缺口', '续费'],
  delivery: ['交付', '实施', '配置', '知识库', '人效'],
};

function makeCompanionCueId(card) {
  return `${card?.key ?? 'card'}-${Date.now()}`;
}

export default function App() {
  const { theme, setTheme } = useDashboardTheme();
  const [activeMenu, setActiveMenu] = useState('overview');
  const [maintenanceMode, setMaintenanceMode] = useState(false);
  const [activeMaintenanceMenu, setActiveMaintenanceMenu] = useState(DEFAULT_MAINTENANCE_MENU);
  const dim = 'month';
  const dateRange = DEFAULT_FILTER_RANGE;
  const [searchTerm, setSearchTerm] = useState('');
  const [searchStats, setSearchStats] = useState({ current: 0, total: 0 });
  const [activeSearchIndex, setActiveSearchIndex] = useState(0);
  const [openCard, setOpenCard] = useState(null);
  const [companionCue, setCompanionCue] = useState(null);
  const [dashboardDataState, setDashboardDataState] = useState({ status: 'loading', error: '' });
  const [dashboardDataVersion, setDashboardDataVersion] = useState(0);
  const [analysisMonthRequest, setAnalysisMonthRequest] = useState('');
  const [analysisRequestVersion, setAnalysisRequestVersion] = useState(0);
  const [analysisMeta, setAnalysisMeta] = useState({
    businessMonth: '',
    latestAvailableMonth: '',
    previousAvailableMonth: '',
    isHistorical: false,
  });
  const [analysisSwitchState, setAnalysisSwitchState] = useState({ status: 'idle', error: '' });
  const [computeDataState, setComputeDataState] = useState({ status: 'idle', error: '' });
  const [computeCustomerSyncState, setComputeCustomerSyncState] = useState({ status: 'idle', total: 0 });
  const [authState, setAuthState] = useState({ status: 'loading', user: null });
  const [authError, setAuthError] = useState('');

  const gridRef = useRef(null);
  const pendingMenuScrollRef = useRef(false);
  const pendingSearchScrollRef = useRef(false);
  const pendingAiInsightRef = useRef(null);
  const aiInsightFocusTimerRef = useRef(null);
  const dashboardReadyRef = useRef(false);
  const isMaintenancePage = maintenanceMode;
  const isComputePage = activeMenu === 'compute';
  const isCustomerPage = activeMenu === 'customers';
  const isDeliveryPage = activeMenu === 'delivery';
  const activeChannelKey = getDashboardChannelKey(activeMenu);
  const sidebarBrandMeta = analysisMeta.businessMonth ? META.monthLabel : '经营数据';
  const sidebarAccountLabel = authState.user?.displayName || authState.user?.username || '';
  const sidebarAccountRole = getRoleLabel(authState.user?.role);
  const canUseMaintenance = hasPermission(authState.user, PERMISSIONS.ACCESS_MAINTENANCE);
  const canWriteBusinessData = hasPermission(authState.user, PERMISSIONS.WRITE_BUSINESS_DATA);
  const sidebarItems = maintenanceMode
    ? (isSystemPage(activeMaintenanceMenu)
        ? buildSystemMenu(authState.user)
        : buildMaintenanceMenu(MAINTENANCE_MENU, authState.user))
    : buildDashboardMenu(MENU, authState.user);
  const sidebarActive = maintenanceMode ? activeMaintenanceMenu : activeMenu;
  const sidebarTransitionKey = maintenanceMode ? 'maintenance' : 'dashboard';
  const contentKey = maintenanceMode ? activeMaintenanceMenu : activeMenu;
  const isDashboardDataReady = dashboardDataState.status === 'ready';
  const filteredKpiCards = getFilteredKpiCards({ dim, dateRange, channel: activeChannelKey });
  const monthKpiCard = filteredKpiCards.find((card) => card.key === 'month');
  const yearKpiCard = filteredKpiCards.find((card) => card.key === 'year');
  const financeKpiCards = filteredKpiCards.filter((card) => card.key === 'cost');
  const openCardData = useMemo(
    () => filteredKpiCards.find((card) => card.key === openCard?.key) ?? openCard ?? null,
    [filteredKpiCards, openCard]
  );

  const refreshIdentity = useCallback(async () => {
    try {
      const user = await fetchCurrentUser();
      setAuthError('');
      setAuthState(user ? { status: 'authenticated', user } : { status: 'unauthenticated', user: null });
      return user;
    } catch (error) {
      setAuthError(error.message || '身份服务暂时不可用');
      setAuthState((current) => (
        current.status === 'authenticated' ? current : { status: 'error', user: null }
      ));
      return null;
    }
  }, []);

  useEffect(() => {
    refreshIdentity();
  }, [refreshIdentity]);

  useEffect(() => {
    function handleFocus() {
      refreshIdentity();
    }
    function handleAuthRefresh() {
      refreshIdentity();
    }
    window.addEventListener('focus', handleFocus);
    window.addEventListener(AUTH_REFRESH_EVENT, handleAuthRefresh);
    return () => {
      window.removeEventListener('focus', handleFocus);
      window.removeEventListener(AUTH_REFRESH_EVENT, handleAuthRefresh);
    };
  }, [refreshIdentity]);

  useEffect(() => {
    if (!maintenanceMode || canOpenMaintenancePage(authState.user, activeMaintenanceMenu)) return;
    setMaintenanceMode(false);
    setActiveMenu('overview');
    setActiveMaintenanceMenu(DEFAULT_MAINTENANCE_MENU);
  }, [activeMaintenanceMenu, authState.user, maintenanceMode]);

  useEffect(() => {
    if (authState.status !== 'authenticated' || authState.user?.mustChangePassword === true) return undefined;
    let cancelled = false;
    const controller = new AbortController();
    const hasReadySnapshot = dashboardReadyRef.current;

    if (hasReadySnapshot) {
      setAnalysisSwitchState({ status: 'loading', error: '' });
    } else {
      setDashboardDataState({ status: 'loading', error: '' });
    }

    loadDashboardData({
      month: analysisMonthRequest,
      signal: controller.signal,
      applySnapshot: false,
    })
      .then((payload) => {
        if (cancelled) return;
        applyBusinessDashboardSnapshot(payload);
        dashboardReadyRef.current = true;
        setAnalysisMeta((current) => ({ ...current, ...(payload.meta ?? {}) }));
        setDashboardDataState({ status: 'ready', error: '' });
        setAnalysisSwitchState({ status: 'idle', error: '' });
      })
      .catch((err) => {
        if (cancelled) return;
        const error = err.message || '经营数据加载失败';
        if (hasReadySnapshot) {
          setAnalysisSwitchState({ status: 'error', error: `月份切换失败，仍显示 ${META.monthLabel}：${error}` });
        } else {
          setDashboardDataState({ status: 'error', error });
        }
      });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [
    analysisMonthRequest,
    analysisRequestVersion,
    authState.status,
    authState.user?.id,
    authState.user?.mustChangePassword,
    dashboardDataVersion,
  ]);

  useEffect(() => {
    if (authState.status !== 'authenticated' || authState.user?.mustChangePassword === true) return;
    setComputeDataState({ status: 'idle', error: '' });
    setComputeCustomerSyncState({ status: 'idle', total: 0 });
  }, [authState.status, authState.user?.id, authState.user?.mustChangePassword]);

  // 首屏就绪后台预取懒加载页面 chunk，切换菜单时不再闪现页面占位。
  useEffect(() => {
    if (dashboardDataState.status !== 'ready') return;
    loadComputeUsagePageChunk();
    loadCustomerManagementPageChunk();
    loadCustomerWorkbookMaintenancePageChunk();
    loadDailyDataCorrectionPageChunk();
    loadDeliveryPanelChunk();
    loadMaintenancePageChunk();
  }, [dashboardDataState.status]);

  useEffect(() => {
    if (dashboardDataState.status !== 'ready'
      || authState.status !== 'authenticated'
      || authState.user?.mustChangePassword === true) return undefined;
    let cancelled = false;

    setComputeDataState({ status: 'loading', error: '' });
    loadComputeData()
      .then(() => {
        if (cancelled) return;
        setComputeDataState({ status: 'ready', error: '' });
      })
      .catch((err) => {
        if (cancelled) return;
        setComputeDataState({ status: 'error', error: err.message || '算力数据加载失败' });
      });

    return () => {
      cancelled = true;
    };
  }, [
    authState.status,
    authState.user?.id,
    authState.user?.mustChangePassword,
    dashboardDataState.status,
  ]);

  useEffect(() => {
    if (computeDataState.status !== 'ready' || computeCustomerSyncState.status !== 'idle') return undefined;
    let cancelled = false;

    async function syncAllComputeCustomers() {
      const overview = getComputeOverview();
      setComputeCustomerSyncState({ status: 'loading', total: overview.totalCustomers || 0 });

      let page = 1;
      for (;;) {
        if (cancelled) return;
        let payload;
        try {
          payload = await loadComputeCustomerPage({ page, pageSize: CUSTOMER_SYNC_PAGE_SIZE });
        } catch {
          if (!cancelled) setComputeCustomerSyncState((state) => ({ ...state, status: 'error' }));
          return;
        }
        if (cancelled) return;

        const loaded = appendComputeCustomerRows(payload.rows);
        setComputeCustomerSyncState({ status: 'loading', total: payload.total });

        if (!payload.rows.length || payload.rows.length < CUSTOMER_SYNC_PAGE_SIZE || loaded >= payload.total) break;
        page += 1;
      }

      if (!cancelled) setComputeCustomerSyncState((state) => ({ ...state, status: 'done' }));
    }

    syncAllComputeCustomers();

    return () => {
      cancelled = true;
    };
    // This effect owns computeCustomerSyncState.status transitions while paging.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [computeDataState.status]);

  async function handleComputeSyncComplete() {
    setComputeDataState({ status: 'loading', error: '' });
    setComputeCustomerSyncState({ status: 'idle', total: 0 });
    try {
      await loadComputeData();
      setComputeDataState({ status: 'ready', error: '' });
    } catch (err) {
      setComputeDataState({ status: 'error', error: err.message || '算力数据加载失败' });
    }
  }

  function scrollDashboardIntoView() {
    pendingMenuScrollRef.current = false;
    gridRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function handleMenuChange(nextMenu) {
    pendingMenuScrollRef.current = true;
    setActiveMenu(nextMenu);

    if (nextMenu === activeMenu) {
      requestAnimationFrame(scrollDashboardIntoView);
    }
  }

  function handleAnalysisPeriodChange(period) {
    const nextMonth = period === 'previous' ? analysisMeta.previousAvailableMonth : '';
    const isAlreadySelected = period === 'previous'
      ? analysisMeta.businessMonth === analysisMeta.previousAvailableMonth
      : analysisMeta.businessMonth === analysisMeta.latestAvailableMonth;
    if (!nextMonth && period === 'previous') return;
    if (isAlreadySelected && analysisSwitchState.status !== 'error') return;

    setOpenCard(null);
    setAnalysisSwitchState({ status: 'loading', error: '' });
    setAnalysisMonthRequest(nextMonth);
    setAnalysisRequestVersion((version) => version + 1);
  }

  function handleSidebarChange(nextMenu) {
    if (nextMenu === 'data-maintenance') {
      if (!canUseMaintenance) return;
      setMaintenanceMode(true);
      setActiveMaintenanceMenu(DEFAULT_MAINTENANCE_MENU);
      return;
    }

    // 系统管理和数据维护一样，主看板侧栏只露出一个入口，点进去才展开
    // 当前账号有权使用的全量数据、日数据修正和账户管理页面。
    if (nextMenu === 'system-management') {
      if (!canUseSystemManagement(authState.user)) return;
      const nextSystemPage = buildSystemMenu(authState.user)
        .find((item) => item.key !== 'dashboard-home')?.key;
      if (!nextSystemPage) return;
      setMaintenanceMode(true);
      setActiveMaintenanceMenu(nextSystemPage);
      return;
    }

    if (nextMenu === 'dashboard-home') {
      handleMaintenanceBack();
      return;
    }

    if (maintenanceMode) {
      if (!canOpenMaintenancePage(authState.user, nextMenu)) return;
      setActiveMaintenanceMenu(nextMenu);
      return;
    }

    handleMenuChange(nextMenu);
  }

  function handleMaintenanceBack() {
    setMaintenanceMode(false);
    setActiveMenu('overview');
    setActiveMaintenanceMenu(DEFAULT_MAINTENANCE_MENU);
  }

  function handleOpenCard(card) {
    setOpenCard(card);
    setCompanionCue({
      ...buildCardCompanionCue(card),
      id: makeCompanionCueId(card),
    });
  }

  function focusAiInsightTarget(target) {
    const root = gridRef.current;
    const targetNode = root?.querySelector(`[data-ai-insight-target="${target}"]`);
    if (!targetNode) return false;

    root.querySelectorAll('.ai-insight-focus').forEach((node) => {
      node.classList.remove('ai-insight-focus');
    });
    clearTimeout(aiInsightFocusTimerRef.current);
    targetNode.classList.add('ai-insight-focus');
    const focusBlock = target === 'compute' ? 'start' : 'center';
    targetNode.scrollIntoView({ behavior: 'smooth', block: focusBlock });
    aiInsightFocusTimerRef.current = window.setTimeout(() => {
      targetNode.classList.remove('ai-insight-focus');
    }, 2200);
    return true;
  }

  function handleAiInsightNavigation(target) {
    pendingAiInsightRef.current = target;
    pendingMenuScrollRef.current = false;
    setMaintenanceMode(false);

    const targetMenu = target === 'compute' ? 'compute' : 'overview';

    if (activeMenu === targetMenu) {
      requestAnimationFrame(() => {
        focusAiInsightTarget(target);
        pendingAiInsightRef.current = null;
      });
    } else {
      setActiveMenu(targetMenu);
    }
  }

  function jumpToNextSearchResult() {
    if (!searchStats.total) return;
    pendingSearchScrollRef.current = true;
    setActiveSearchIndex((index) => (index + 1) % Math.max(searchStats.total, 1));
  }

  useLayoutEffect(() => {
    pendingSearchScrollRef.current = Boolean(searchTerm.trim());
    setActiveSearchIndex(0);
  }, [searchTerm, contentKey]);

  useLayoutEffect(() => {
    const root = gridRef.current;
    if (!root) return;

    root.querySelectorAll('[data-search-current]').forEach((node) => {
      node.removeAttribute('data-search-current');
    });

    if (!searchTerm.trim()) {
      pendingSearchScrollRef.current = false;
      setSearchStats((stats) => (stats.current === 0 && stats.total === 0 ? stats : { current: 0, total: 0 }));
      return;
    }

    const matches = Array.from(root.querySelectorAll('[data-search-match="true"]'));
    const total = matches.length;
    const currentIndex = total ? activeSearchIndex % total : -1;

    matches.forEach((node, index) => {
      node.dataset.searchCurrent = index === currentIndex ? 'true' : 'false';
    });

    setSearchStats((stats) => {
      const next = { current: total ? currentIndex + 1 : 0, total };
      return stats.current === next.current && stats.total === next.total ? stats : next;
    });

    if (total && pendingSearchScrollRef.current) {
      matches[currentIndex]?.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });
    }
    pendingSearchScrollRef.current = false;
  }, [searchTerm, activeSearchIndex, contentKey, isComputePage, dashboardDataState.status, computeDataState.status]);

  // GSAP 入场：KPI 卡 + 面板 stagger fade-up（菜单切换时重放）
  useLayoutEffect(() => {
    const root = gridRef.current;
    if (!root) return;
    let scrollFrame = 0;
    if (pendingMenuScrollRef.current) {
      scrollFrame = requestAnimationFrame(scrollDashboardIntoView);
    }
    const targets = root.querySelectorAll('[data-anim]');
    if (!targets.length) {
      return () => {
        if (scrollFrame) cancelAnimationFrame(scrollFrame);
      };
    }
    const ctx = gsap.context(() => {
      gsap.fromTo(
        targets,
        { autoAlpha: 0, y: 24 },
        { autoAlpha: 1, y: 0, duration: 0.55, ease: 'power3.out', stagger: 0.08, clearProps: 'transform' }
      );
    }, root);
    return () => {
      if (scrollFrame) cancelAnimationFrame(scrollFrame);
      ctx.revert();
    };
  }, [contentKey]);

  useLayoutEffect(() => {
    const target = pendingAiInsightRef.current;
    if (!target) return undefined;

    const focusFrame = requestAnimationFrame(() => {
      focusAiInsightTarget(target);
      pendingAiInsightRef.current = null;
    });
    return () => cancelAnimationFrame(focusFrame);
  }, [contentKey, computeDataState.status]);

  useEffect(() => () => {
    clearTimeout(aiInsightFocusTimerRef.current);
  }, []);

  async function handleLogout() {
    try {
      await logout();
    } finally {
      setAuthState({ status: 'unauthenticated', user: null });
      setMaintenanceMode(false);
      setActiveMenu('overview');
      setActiveMaintenanceMenu(DEFAULT_MAINTENANCE_MENU);
      setDashboardDataState({ status: 'loading', error: '' });
      dashboardReadyRef.current = false;
      setAnalysisMonthRequest('');
      setAnalysisMeta({
        businessMonth: '',
        latestAvailableMonth: '',
        previousAvailableMonth: '',
        isHistorical: false,
      });
      setAnalysisSwitchState({ status: 'idle', error: '' });
      setComputeDataState({ status: 'idle', error: '' });
      setComputeCustomerSyncState({ status: 'idle', total: 0 });
    }
  }

  async function handlePasswordChanged(user) {
    if (user) {
      setAuthState({ status: 'authenticated', user });
    } else {
      await refreshIdentity();
    }
  }

  if (authState.status === 'loading') {
    return (
      <div className="app">
        <div className="bg" aria-hidden="true" />
        <main className="dash-data-state" role="status">
          <b>正在确认登录状态</b>
        </main>
      </div>
    );
  }

  if (authState.status === 'unauthenticated') {
    return (
      <div className="app">
        <div className="bg" aria-hidden="true" />
        <LoginPage onLoggedIn={(user) => { setAuthError(''); setAuthState({ status: 'authenticated', user }); }} />
      </div>
    );
  }

  if (authState.status === 'error') {
    return (
      <div className="app">
        <div className="bg" aria-hidden="true" />
        <main className="dash-data-state" role="alert">
          <b>暂时无法确认登录状态</b>
          <span>{authError}</span>
          <button type="button" onClick={refreshIdentity}>重新尝试</button>
        </main>
      </div>
    );
  }

  if (authState.user?.mustChangePassword === true) {
    return (
      <div className="app">
        <div className="bg" aria-hidden="true" />
        <ChangePasswordDialog
          open
          forced
          onChanged={handlePasswordChanged}
          onLogout={handleLogout}
        />
      </div>
    );
  }

  if (!isDashboardDataReady) {
    return (
      <div className="app">
        <div className="bg" aria-hidden="true" />
        <main className="dash-data-state" role={dashboardDataState.status === 'error' ? 'alert' : 'status'}>
          <b>{dashboardDataState.status === 'loading' ? '正在加载数据库数据' : '真实数据库数据加载失败'}</b>
          <span>
            {dashboardDataState.status === 'loading'
              ? '正在从 ceo_dashboard 读取经营、渠道和交付数据。'
              : dashboardDataState.error}
          </span>
        </main>
      </div>
    );
  }

  return (
    <div className="app">
      <div className="bg" aria-hidden="true" />

      <div className="dash-shell">
        <aside className="dash-aside">
          <Sidebar
            items={sidebarItems}
            active={sidebarActive}
            onChange={handleSidebarChange}
            transitionKey={sidebarTransitionKey}
            brandTitle="福客经营驾驶舱"
            brandMeta={sidebarBrandMeta}
            brandControl={!maintenanceMode ? (
              <AnalysisMonthSwitch
                mode={isComputePage ? 'compute' : 'business'}
                selectedMonth={analysisMeta.businessMonth}
                latestMonth={analysisMeta.latestAvailableMonth}
                previousMonth={analysisMeta.previousAvailableMonth}
                loading={analysisSwitchState.status === 'loading'}
                error={analysisSwitchState.status === 'error' ? analysisSwitchState.error : ''}
                onSelectPeriod={handleAnalysisPeriodChange}
              />
            ) : null}
            accountLabel={sidebarAccountLabel}
            accountRoleLabel={sidebarAccountRole}
            onLogout={handleLogout}
            theme={theme}
            onThemeChange={setTheme}
          />
          <div className="dash-sidebar-search">
            <ExpandableSearch
              placement="sidebar"
              onChange={setSearchTerm}
              currentIndex={searchStats.current}
              totalResults={searchStats.total}
              onNext={jumpToNextSearchResult}
            />
          </div>
          <Suspense fallback={null}>
            <AIAnalysisWidget
              activeMenu={activeMenu}
              dim={dim}
              channelKey={activeChannelKey}
              companionCue={companionCue}
              context={maintenanceMode ? 'maintenance' : 'dashboard'}
              computeDataState={computeDataState}
              businessMonth={analysisMeta.businessMonth}
              onNavigateInsight={handleAiInsightNavigation}
            />
          </Suspense>
        </aside>

        <div className="dash-main">
          <div className="dash-content" ref={gridRef} key={contentKey}>
            <Suspense fallback={null}>
              {isMaintenancePage ? (
                activeMaintenanceMenu === 'daily-data-correction' ? (
                  <DailyDataCorrectionPage
                    onDataChanged={() => setDashboardDataVersion((version) => version + 1)}
                  />
                ) : activeMaintenanceMenu === 'customer-workbook-maintenance' ? (
                  <CustomerWorkbookMaintenancePage
                    onDataChanged={() => setDashboardDataVersion((version) => version + 1)}
                  />
                ) : activeMaintenanceMenu === 'admin-data' ? (
                  <AdminDataPage
                    user={authState.user}
                    onDataChanged={() => setDashboardDataVersion((version) => version + 1)}
                    onComputeSyncComplete={handleComputeSyncComplete}
                  />
                ) : activeMaintenanceMenu === 'admin-accounts' ? (
                  <AdminAccountsPage currentUser={authState.user} onCurrentUserChanged={refreshIdentity} />
                ) : (
                  <MaintenancePage
                    activePage={activeMaintenanceMenu}
                    onBack={handleMaintenanceBack}
                    onDataChanged={() => setDashboardDataVersion((version) => version + 1)}
                  />
                )
              ) : isCustomerPage ? (
                <CustomerManagementPage />
              ) : isComputePage ? (
                <ComputeUsagePage
                  searchTerm={searchTerm}
                  dim="day"
                  dateRange={[]}
                  computeDataState={computeDataState}
                  customerSyncState={computeCustomerSyncState}
                />
              ) : isDeliveryPage ? (
                <div className="dash-secondary-delivery" data-anim>
                  <SearchResultBorder active={matchesSearchTerm(PANEL_KEYWORDS.delivery, searchTerm)}>
                    <DeliveryPanel
                      analysisMonthKey={analysisMeta.businessMonth}
                      canWriteBusinessData={canWriteBusinessData}
                    />
                  </SearchResultBorder>
                </div>
              ) : (
                <>
                <OperatingOverview
                  searchTerm={searchTerm}
                  monthKpiCard={monthKpiCard}
                  yearKpiCard={yearKpiCard}
                  onOpenKpi={handleOpenCard}
                />

                <div className="dash-secondary-grid">
                  <div className="dash-secondary-cell dash-secondary-cell--trend" data-ai-insight-target="trend" data-anim>
                    <SearchResultBorder active={matchesSearchTerm(PANEL_KEYWORDS.trend, searchTerm)}>
                      <MonthlyTrend channelKey={activeChannelKey} />
                    </SearchResultBorder>
                  </div>

                  <div className="dash-source-cell dash-channel-cost-cell" data-anim>
                    <ChannelExpenseRatioCards searchTerm={searchTerm} />
                  </div>
                </div>

                <div className="dash-overview-kpis" data-anim>
                  <OpeningMetricCards searchTerm={searchTerm} onOpenSecondary={handleOpenCard} />
                  {financeKpiCards.map((card) => (
                    <AdRoiCard searchTerm={searchTerm} onOpen={handleOpenCard} costCard={card} key={`${card.key}-roi`} />
                  ))}
                  {financeKpiCards.map((card) => (
                    <ChannelCostSummaryCard
                      searchTerm={searchTerm}
                      costCard={card}
                      onOpen={handleOpenCard}
                      key={card.key}
                    />
                  ))}
                </div>

                <div className="dash-version-row" data-ai-insight-target="versions" data-anim>
                  <SearchResultBorder active={matchesSearchTerm(PANEL_KEYWORDS.version, searchTerm)}>
                    <VersionFinancePanel channelKey={activeChannelKey} />
                  </SearchResultBorder>
                </div>
                </>
              )}
            </Suspense>
          </div>
        </div>
      </div>

      {openCardData && <KpiModal card={openCardData} onClose={() => setOpenCard(null)} />}
    </div>
  );
}
