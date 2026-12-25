import { useCallback, useEffect, useState, type ReactNode } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  Bot,
  Check,
  Clock,
  Copy,
  CreditCard,
  Crown,
  Download,
  FileText,
  History,
  LayoutDashboard,
  Lock,
  LogOut,
  Maximize2,
  PauseCircle,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  TrendingDown,
  TrendingUp,
  User as UserIcon,
  X,
} from 'lucide-react';
import { AuthView } from './components/AuthView';
import { PricingView } from './components/PricingView';
import type {
  BillingCycle,
  ChartMeta,
  DashboardPayload,
  PlanId,
  SavedAnalysis,
  ScanResult,
  StudioJob,
  UserProfile,
} from './types';

type TabKey = 'terminal' | 'signals' | 'pricing' | 'account';

const TOKEN_STORAGE_KEY = 'gold_v1_session_token';

function formatMoney(val: number | undefined | null, digits = 2): string {
  if (val === undefined || val === null || Number.isNaN(val)) return '—';
  return val.toLocaleString('en-US', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

function getDecisionMeta(decision: string | undefined) {
  switch (decision) {
    case 'LONG':
      return {
        label: 'إشارة شراء (LONG)',
        shortLabel: 'شراء',
        sub: 'توافق الماكرو وهيكلة الساعة مع شرارة ارتداد صاعد — صفقة شراء ورقية جاهزة',
        badgeClass: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40',
        cardBorder: 'border-emerald-500/40',
        glow: 'from-emerald-500/18 via-emerald-500/5 to-transparent',
        Icon: TrendingUp,
      };
    case 'SHORT':
      return {
        label: 'إشارة بيع (SHORT)',
        shortLabel: 'بيع',
        sub: 'توافق الدولار الصاعد مع بنية الذهب الهابطة وإغلاق أسفل EMA20 — صفقة بيع ورقية جاهزة',
        badgeClass: 'bg-rose-500/15 text-rose-300 border-rose-500/40',
        cardBorder: 'border-rose-500/40',
        glow: 'from-rose-500/18 via-rose-500/5 to-transparent',
        Icon: TrendingDown,
      };
    case 'BLOCKED_FAIL_CLOSED':
      return {
        label: 'متوقف للأمان (BLOCKED)',
        shortLabel: 'موقوف',
        sub: 'بوابة الأمان أوقفت الإشارة بسبب بيانات غير مكتملة أو غير صالحة',
        badgeClass: 'bg-rose-500/15 text-rose-300 border-rose-500/40',
        cardBorder: 'border-rose-500/40',
        glow: 'from-rose-500/12 via-transparent to-transparent',
        Icon: AlertTriangle,
      };
    default:
      return {
        label: 'انتظار — لا دخول حالياً (WAIT)',
        shortLabel: 'انتظار',
        sub: 'راقب إغلاق شمعة الساعة (1H) حول مستوى EMA20 عند توفر السيولة الحية',
        badgeClass: 'bg-amber-500/15 text-amber-300 border-amber-500/40',
        cardBorder: 'border-amber-500/35',
        glow: 'from-amber-500/15 via-amber-500/4 to-transparent',
        Icon: PauseCircle,
      };
  }
}

function getPlanBadgeStyle(plan: PlanId) {
  if (plan === 'elite') {
    return 'border-sky-400/40 bg-sky-400/15 text-sky-200';
  }
  if (plan === 'pro') {
    return 'border-amber-400/45 bg-amber-400/15 text-amber-300';
  }
  return 'border-white/15 bg-white/5 text-slate-300';
}

export default function App() {
  const [token, setToken] = useState<string | null>(() =>
    localStorage.getItem(TOKEN_STORAGE_KEY)
  );
  const [user, setUser] = useState<UserProfile | null>(null);
  const [authChecking, setAuthChecking] = useState<boolean>(true);
  const [activeTab, setActiveTab] = useState<TabKey>('terminal');

  const [latest, setLatest] = useState<ScanResult | null>(null);
  const [history, setHistory] = useState<ScanResult[]>([]);
  const [chart, setChart] = useState<ChartMeta>({
    exists: false,
    mtime: 0,
    size_bytes: 0,
    url: null,
  });

  const [balance, setBalance] = useState<string>('10000');
  const [riskPct, setRiskPct] = useState<string>('1.0');
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isScanning, setIsScanning] = useState<boolean>(false);
  const [activeJob, setActiveJob] = useState<StudioJob | null>(null);
  const [latestAnalysis, setLatestAnalysis] = useState<SavedAnalysis | null>(null);
  const [analyses, setAnalyses] = useState<SavedAnalysis[]>([]);
  const [reportMarkdown, setReportMarkdown] = useState<string>('');
  const [antigravityConnected, setAntigravityConnected] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<boolean>(false);
  const [zoomOpen, setZoomOpen] = useState<boolean>(false);
  const [viewingArchiveId, setViewingArchiveId] = useState<number | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<string>('');

  // Verify existing session on boot
  useEffect(() => {
    const verify = async () => {
      if (!token) {
        setAuthChecking(false);
        return;
      }
      try {
        const res = await fetch('/api/auth/me', {
          headers: { Authorization: `Bearer ${token}` },
          cache: 'no-store',
        });
        const data = await res.json();
        if (res.ok && data.ok && data.user) {
          setUser(data.user);
        } else {
          localStorage.removeItem(TOKEN_STORAGE_KEY);
          setToken(null);
          setUser(null);
        }
      } catch {
        // Keep token on transient network error
      } finally {
        setAuthChecking(false);
      }
    };
    verify();
  }, [token]);

  const fetchLatest = useCallback(async (silent = false) => {
    try {
      if (!silent) setIsLoading(true);
      const res = await fetch('/api/latest', {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        cache: 'no-store',
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data: DashboardPayload = await res.json();
      setLatest(data.latest);
      setHistory(data.history || []);
      if (data.analyses) setAnalyses(data.analyses);
      if (viewingArchiveId === null) {
        if (data.chart) setChart(data.chart);
        if (data.latest_analysis !== undefined) setLatestAnalysis(data.latest_analysis);
        if (data.report_markdown !== undefined) setReportMarkdown(data.report_markdown);
      }
      if (data.antigravity_connected !== undefined) {
        setAntigravityConnected(Boolean(data.antigravity_connected));
      }
      setError(null);
      setLastSyncedAt(
        new Date().toLocaleTimeString('ar-JO', {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        })
      );
    } catch (err) {
      if (!silent) {
        setError(
          err instanceof Error
            ? `تعذر الاتصال بخادم الماسح المحلي: ${err.message}`
            : 'تعذر الاتصال بخادم الماسح المحلي'
        );
      }
    } finally {
      if (!silent) setIsLoading(false);
    }
  }, [token, viewingArchiveId]);

  // Close zoom modal on Escape key
  useEffect(() => {
    if (!zoomOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setZoomOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [zoomOpen]);

  useEffect(() => {
    if (!user) return;
    fetchLatest(false);
    const pollMs = Math.max(5, user.poll_seconds || 10) * 1000;
    const timer = window.setInterval(() => fetchLatest(true), pollMs);
    return () => window.clearInterval(timer);
  }, [user, fetchLatest]);

  const handleAuthSuccess = (newToken: string, profile: UserProfile) => {
    localStorage.setItem(TOKEN_STORAGE_KEY, newToken);
    setToken(newToken);
    setUser(profile);
    setActiveTab('terminal');
  };

  const handleLogout = async () => {
    if (token) {
      await fetch('/api/auth/logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      }).catch(() => {});
    }
    localStorage.removeItem(TOKEN_STORAGE_KEY);
    setToken(null);
    setUser(null);
  };

  const handleUpgradePlan = async (plan: PlanId, cycle: BillingCycle) => {
    if (!token) return;
    const res = await fetch('/api/subscription/upgrade', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ plan, billing_cycle: cycle }),
    });
    const data = await res.json();
    if (!res.ok || !data.ok) {
      throw new Error(data.error || 'تعذر ترقية الباقة');
    }
    setUser(data.user);
  };

  // Poll active Antigravity Trading Studio job until chart + analysis arrive (max 3 min)
  useEffect(() => {
    if (!activeJob || activeJob.status === 'completed' || activeJob.status === 'failed') {
      return;
    }
    const startedAt = Date.now();
    const timer = window.setInterval(async () => {
      if (Date.now() - startedAt > 180_000) {
        setActiveJob((prev) =>
          prev ? { ...prev, status: 'failed', error_message: 'انتهت مهلة انتظار استوديو Antigravity' } : null
        );
        setError('انتهت مهلة انتظار استوديو Antigravity — يمكنك استخدام «فحص سريع» أو المحاولة مجدداً.');
        return;
      }
      try {
        const res = await fetch(`/api/studio/jobs/${activeJob.id}`, {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
          cache: 'no-store',
        });
        if (!res.ok) return;
        const data = await res.json();
        if (data.ok && data.job) {
          const job: StudioJob = data.job;
          setActiveJob(job);
          if (job.status === 'completed') {
            setViewingArchiveId(null);
            if (job.analysis) setLatestAnalysis(job.analysis);
            fetchLatest(true);
          } else if (job.status === 'failed') {
            setError(job.error_message || 'تعذر إكمال التحليل في استوديو Antigravity');
          }
        }
      } catch {
        // transient poll error
      }
    }, 3000);
    return () => window.clearInterval(timer);
  }, [activeJob, fetchLatest, token]);

  const handleStudioAnalyze = async () => {
    const parsedBalance = Number(balance);
    const parsedRisk = Number(riskPct);
    if (!Number.isFinite(parsedBalance) || parsedBalance < 100) {
      setError('أدخل رصيداً صالحاً (100 دولار فأكثر).');
      return;
    }
    if (!Number.isFinite(parsedRisk) || parsedRisk < 0.1 || parsedRisk > 2.0) {
      setError('نسبة المخاطرة المسموحة أمنياً بين 0.1% و 2.0% فقط.');
      return;
    }

    try {
      setIsScanning(true);
      setError(null);
      const res = await fetch('/api/studio/analyze', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          symbol: 'XAUUSD',
          timeframe: '1H',
          balance: parsedBalance,
          risk: parsedRisk,
        }),
      });
      const data = await res.json();
      if (!res.ok || data.ok === false) {
        throw new Error(data.error || 'فشل تشغيل استوديو التداول في Antigravity');
      }
      if (data.job) {
        setActiveJob(data.job);
        if (data.job.status === 'completed') {
          if (data.job.analysis) setLatestAnalysis(data.job.analysis);
          fetchLatest(true);
        }
      }
      if (data.user) setUser(data.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'حدث خطأ أثناء تشغيل استوديو التداول');
    } finally {
      setIsScanning(false);
    }
  };

  const handleRunScan = async () => {
    const parsedBalance = Number(balance);
    const parsedRisk = Number(riskPct);
    if (!Number.isFinite(parsedBalance) || parsedBalance < 100) {
      setError('أدخل رصيداً صالحاً (100 دولار فأكثر).');
      return;
    }
    if (!Number.isFinite(parsedRisk) || parsedRisk < 0.1 || parsedRisk > 2.0) {
      setError('نسبة المخاطرة المسموحة أمنياً بين 0.1% و 2.0% فقط.');
      return;
    }

    try {
      setIsScanning(true);
      setError(null);
      const res = await fetch('/api/scan', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ balance: parsedBalance, risk: parsedRisk }),
      });
      const data: DashboardPayload = await res.json();
      if (!res.ok || data.ok === false) {
        throw new Error(data.error || 'فشل تشغيل الماسح');
      }
      setLatest(data.latest);
      setHistory(data.history || []);
      setViewingArchiveId(null);
      if (data.chart) setChart(data.chart);
      if (data.latest_analysis !== undefined) setLatestAnalysis(data.latest_analysis);
      if (data.analyses) setAnalyses(data.analyses);
      if (data.report_markdown !== undefined) setReportMarkdown(data.report_markdown);
      if (data.user) setUser(data.user);
      setLastSyncedAt(
        new Date().toLocaleTimeString('ar-JO', {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        })
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'حدث خطأ أثناء التحليل');
    } finally {
      setIsScanning(false);
    }
  };

  const handleCopyTicket = async () => {
    if (!latest || !latest.risk_plan) return;
    const rp = latest.risk_plan;
    const text = [
      `Gold V1 Signal (${latest.scan_time_utc})`,
      `Decision: ${latest.final_decision} | Grade: ${latest.setup_grade}`,
      `Macro DXY: ${latest.dxy_macro_bias} | H1 Structure: ${latest.h1_structure_bias}`,
      `Last Close: ${rp.entry_ref} | EMA20 Trigger: ${latest.ema20}`,
      `Initial SL (2xATR): ${rp.initial_sl} ($${rp.sl_distance_usd})`,
      `Break-Even (+1.5R): ${rp.be_trigger_price}`,
      `Trailing Stop (3xATR): $${rp.trail_distance_usd}`,
      `Lot Size (${rp.account_balance_usd} USD @ ${rp.risk_pct}%): ${rp.position_lots_100oz} lots (${rp.position_oz} oz)`,
    ].join('\n');

    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore
    }
  };

  const handleExportReport = (format: 'md' | 'json') => {
    const content =
      format === 'md'
        ? latestAnalysis?.analysis_markdown || reportMarkdown || 'No report available.'
        : JSON.stringify(
            {
              exported_at_utc: new Date().toISOString(),
              latest,
              latest_analysis: latestAnalysis,
            },
            null,
            2
          );
    const mime = format === 'md' ? 'text/markdown;charset=utf-8' : 'application/json;charset=utf-8';
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `gold_v1_report_${new Date().toISOString().slice(0, 10)}.${format}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  if (authChecking) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <div className="flex items-center gap-3 rounded-2xl border border-white/10 bg-[#0C1322] px-6 py-4 text-sm text-slate-300">
          <RefreshCw className="h-4 w-4 animate-spin text-amber-400" />
          جاري تحميل منصة Gold V1 Terminal...
        </div>
      </div>
    );
  }

  if (!user) {
    return <AuthView onAuthSuccess={handleAuthSuccess} />;
  }

  const isProOrAbove = user.plan === 'pro' || user.plan === 'elite';
  const decisionMeta = getDecisionMeta(latest?.final_decision);
  const DecisionIcon = decisionMeta.Icon;
  const rp = latest?.risk_plan;
  const hasLatest = Boolean(latest);
  const isMacroShort = Boolean(latest?.dxy_macro_bias?.includes('SHORT'));
  const isStructBearish = Boolean(latest?.h1_structure_bias?.includes('BEARISH'));
  const isConfluent =
    hasLatest &&
    ((isMacroShort && isStructBearish) || (!isMacroShort && !isStructBearish));
  const brandTierLabel = user.plan === 'elite' ? 'VIP' : user.plan === 'pro' ? 'Pro' : 'Free';

  const navItems: { id: TabKey; label: string; icon: typeof LayoutDashboard }[] = [
    { id: 'terminal', label: 'لوحة التداول', icon: LayoutDashboard },
    { id: 'signals', label: 'سجل الإشارات', icon: History },
    { id: 'pricing', label: 'الباقات والاشتراك', icon: Crown },
    { id: 'account', label: 'حسابي والفواتير', icon: UserIcon },
  ];

  return (
    <div className="min-h-screen text-slate-100">
      <div className="mx-auto flex max-w-[1480px] flex-col lg:flex-row">
        {/* Luxury Desktop Sidebar */}
        <aside className="hidden w-64 shrink-0 flex-col justify-between border-l border-white/10 bg-[#080D18]/90 p-5 backdrop-blur-xl lg:sticky lg:top-0 lg:flex lg:h-screen">
          <div className="space-y-7">
            {/* Brand */}
            <div className="flex items-center gap-3 px-1">
              <div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-amber-400/35 bg-gradient-to-br from-amber-400/30 to-amber-600/10 text-amber-300 shadow-[0_0_24px_rgba(245,158,11,0.22)]">
                <Sparkles className="h-5 w-5" />
              </div>
              <div>
                <div className="text-base font-bold text-white">
                  Gold V1 <span className="gold-shimmer">{brandTierLabel}</span>
                </div>
                <div className="text-[11px] text-slate-400">XAUUSD · 1H Terminal</div>
              </div>
            </div>

            {/* Navigation */}
            <nav className="space-y-1.5">
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActiveTab(item.id)}
                    className={`flex w-full cursor-pointer items-center gap-3 rounded-2xl px-3.5 py-3 text-sm font-semibold transition ${
                      active
                        ? 'border border-amber-400/30 bg-gradient-to-l from-amber-500/20 to-amber-500/5 text-amber-200 shadow-sm'
                        : 'border border-transparent text-slate-400 hover:bg-white/[0.04] hover:text-white'
                    }`}
                  >
                    <Icon className={`h-4 w-4 ${active ? 'text-amber-300' : 'text-slate-500'}`} />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>

            {/* Upgrade Promo Card for Free users */}
            {!isProOrAbove && (
              <div className="rounded-2xl border border-amber-400/30 bg-gradient-to-b from-amber-500/15 to-[#0C1322] p-4">
                <div className="flex items-center gap-2 text-xs font-bold text-amber-300">
                  <Crown className="h-4 w-4" />
                  افتح خطة المخاطر الكاملة
                </div>
                <p className="mt-1.5 text-[11px] leading-relaxed text-slate-300">
                  رقّي لباقة Pro للحصول على حجم اللوت الدقيق، الوقف المتحرك، وفحوصات غير محدودة.
                </p>
                <button
                  type="button"
                  onClick={() => setActiveTab('pricing')}
                  className="mt-3 w-full cursor-pointer rounded-xl bg-gradient-to-l from-amber-400 to-amber-500 py-2 text-xs font-bold text-slate-950 transition hover:brightness-105"
                >
                  عرض الباقات
                </button>
              </div>
            )}
          </div>

          {/* Sidebar User Footer */}
          <div className="space-y-3 border-t border-white/10 pt-4">
            <div className="flex items-center gap-3 rounded-2xl border border-white/8 bg-white/[0.03] p-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-400/20 text-sm font-bold text-amber-300">
                {user.full_name.charAt(0).toUpperCase()}
              </div>
              <div className="min-w-0 flex-1">
                <div className="truncate text-xs font-bold text-white">
                  {user.full_name}
                </div>
                <span
                  className={`mt-0.5 inline-flex rounded-full border px-2 py-0.5 text-[10px] font-bold ${getPlanBadgeStyle(
                    user.plan
                  )}`}
                >
                  {user.plan_name_ar}
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={handleLogout}
              className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-white/10 bg-white/[0.03] py-2.5 text-xs font-semibold text-slate-400 transition hover:border-rose-500/35 hover:bg-rose-500/10 hover:text-rose-300"
            >
              <LogOut className="h-3.5 w-3.5" />
              تسجيل الخروج
            </button>
          </div>
        </aside>

        {/* Main Workspace Column */}
        <div className="flex min-w-0 flex-1 flex-col pb-20 lg:pb-12">
          {/* Top Command Header */}
          <header className="sticky top-0 z-30 border-b border-white/10 bg-[#050810]/85 backdrop-blur-xl">
            <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 sm:px-6">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-amber-400/30 bg-amber-400/15 text-amber-300 lg:hidden">
                  <Sparkles className="h-4 w-4" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-bold text-white sm:text-base">
                      {navItems.find((n) => n.id === activeTab)?.label}
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-0.5 text-[10px] font-bold text-emerald-300">
                      <ShieldCheck className="h-3 w-3" />
                      PAPER ONLY
                    </span>
                    <span
                      className={`hidden rounded-full border px-2.5 py-0.5 text-[10px] font-bold sm:inline-flex ${getPlanBadgeStyle(
                        user.plan
                      )}`}
                    >
                      {user.plan_name_ar}
                    </span>
                  </div>
                </div>
              </div>

              {/* Quick Live Scan Controls */}
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-1.5 rounded-xl border border-white/10 bg-[#0C1322] px-2.5 py-1.5">
                  <label htmlFor="balance-input" className="text-[11px] text-slate-400">
                    الرصيد ($)
                  </label>
                  <input
                    id="balance-input"
                    type="number"
                    min={100}
                    step={500}
                    value={balance}
                    onChange={(e) => setBalance(e.target.value)}
                    className="font-mono-num w-18 bg-transparent text-left text-xs font-bold text-white outline-none sm:w-20 sm:text-sm"
                    dir="ltr"
                  />
                </div>

                <div className="flex items-center gap-1.5 rounded-xl border border-white/10 bg-[#0C1322] px-2.5 py-1.5">
                  <label htmlFor="risk-input" className="text-[11px] text-slate-400">
                    المخاطرة (%)
                  </label>
                  <input
                    id="risk-input"
                    type="number"
                    min={0.1}
                    max={2.0}
                    step={0.1}
                    value={riskPct}
                    onChange={(e) => setRiskPct(e.target.value)}
                    className="font-mono-num w-12 bg-transparent text-left text-xs font-bold text-amber-300 outline-none sm:text-sm"
                    dir="ltr"
                  />
                </div>

                <button
                  type="button"
                  onClick={handleStudioAnalyze}
                  disabled={isScanning || activeJob?.status === 'running'}
                  title="تشغيل استوديو التداول في Antigravity لرسم الشارت وإرسال التحليل"
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-gradient-to-l from-amber-400 to-amber-500 px-4 py-2 text-xs font-bold text-slate-950 shadow-[0_6px_22px_rgba(245,158,11,0.3)] transition hover:brightness-105 active:scale-[0.98] disabled:opacity-60 sm:px-5 sm:text-sm"
                >
                  <Bot
                    className={`h-4 w-4 ${
                      isScanning || activeJob?.status === 'running' ? 'animate-pulse' : ''
                    }`}
                  />
                  {activeJob?.status === 'running'
                    ? 'جاري التحليل في Antigravity...'
                    : 'تحليل'}
                </button>

                <button
                  type="button"
                  onClick={handleRunScan}
                  disabled={isScanning}
                  title="فحص سريع عبر الماسح المحلي"
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-xs font-semibold text-slate-200 transition hover:bg-white/10 disabled:opacity-50"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${isScanning ? 'animate-spin' : ''}`} />
                  فحص سريع
                </button>
              </div>
            </div>
          </header>

          {/* Main Content Area */}
          <main className="flex-1 space-y-6 px-4 pt-6 sm:px-6">
            {error && (
              <div className="flex items-center justify-between gap-3 rounded-2xl border border-rose-500/35 bg-rose-500/10 px-4 py-3 text-xs font-medium text-rose-200 sm:text-sm">
                <div className="flex items-center gap-2.5">
                  <AlertTriangle className="h-4 w-4 shrink-0 text-rose-400" />
                  <span>{error}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setError(null)}
                  className="cursor-pointer text-rose-300 hover:text-white"
                  aria-label="إغلاق"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            )}

            {activeJob && (
              <div
                className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl border px-4 py-3 text-xs sm:text-sm ${
                  activeJob.status === 'completed'
                    ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-200'
                    : 'border-sky-400/35 bg-sky-500/10 text-sky-100'
                }`}
              >
                <div className="flex items-center gap-2.5">
                  {activeJob.status === 'running' ? (
                    <RefreshCw className="h-4 w-4 shrink-0 animate-spin text-sky-300" />
                  ) : (
                    <Check className="h-4 w-4 shrink-0 text-emerald-400" />
                  )}
                  <div>
                    <span className="font-bold">استوديو التداول (Antigravity): </span>
                    <span>{activeJob.status_message}</span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveJob(null)}
                  className="cursor-pointer opacity-75 hover:opacity-100"
                  aria-label="إغلاق"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            )}

            {/* TAB 1: TERMINAL */}
            {activeTab === 'terminal' && (
              <>
                {isLoading && !latest ? (
                  <div className="grid gap-5 lg:grid-cols-12">
                    <div className="h-44 animate-pulse rounded-3xl bg-white/5 lg:col-span-12" />
                    <div className="h-96 animate-pulse rounded-3xl bg-white/5 lg:col-span-8" />
                    <div className="h-96 animate-pulse rounded-3xl bg-white/5 lg:col-span-4" />
                  </div>
                ) : (
                  <>
                    {/* Hero Verdict Banner */}
                    <section
                      className={`glass-panel relative overflow-hidden rounded-3xl p-6 ${decisionMeta.cardBorder}`}
                    >
                      <div
                        aria-hidden="true"
                        className={`pointer-events-none absolute inset-0 bg-gradient-to-l ${decisionMeta.glow}`}
                      />
                      <div className="relative flex flex-col justify-between gap-6 xl:flex-row xl:items-center">
                        <div className="space-y-3">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-bold ${decisionMeta.badgeClass}`}
                            >
                              <DecisionIcon className="h-3.5 w-3.5" />
                              قرار اليوم: {decisionMeta.shortLabel}
                            </span>
                            <span className="rounded-full border border-white/10 bg-white/5 px-3 py-1 text-xs font-semibold text-slate-300">
                              التقييم:{' '}
                              <strong className="font-mono-num text-white">
                                {latest?.setup_grade ?? '—'}
                              </strong>
                            </span>
                            <span className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/5 px-3 py-1 text-xs text-slate-400">
                              <Clock className="h-3.5 w-3.5 text-amber-400" />
                              <span className="font-mono-num text-slate-200">
                                {latest?.scan_time_utc ?? '—'}
                              </span>
                            </span>
                          </div>

                          <h2 className="text-2xl font-bold tracking-tight text-white sm:text-3xl">
                            {decisionMeta.label}
                          </h2>
                          <p className="max-w-2xl text-sm leading-relaxed text-slate-300">
                            {decisionMeta.sub}
                          </p>
                        </div>

                        {/* Telemetry Strip */}
                        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 xl:min-w-[430px]">
                          <MetricBox
                            label="آخر إغلاق (XAU)"
                            value={formatMoney(latest?.last_close)}
                            accent="text-amber-300"
                          />
                          <MetricBox
                            label="شرارة EMA20"
                            value={formatMoney(latest?.ema20)}
                            accent="text-sky-300"
                          />
                          <MetricBox
                            label="تذبذب H1 ATR"
                            value={`$${formatMoney(latest?.h1_atr14)}`}
                            accent="text-white"
                          />
                          <MetricBox
                            label="مؤشر RSI (14)"
                            value={formatMoney(latest?.h1_rsi14, 1)}
                            accent="text-white"
                          />
                        </div>
                      </div>
                    </section>

                    {/* Chart + Trade Ticket Grid */}
                    <div className="grid gap-6 xl:grid-cols-12">
                      {/* Live Chart Panel */}
                      <section className="glass-panel flex flex-col rounded-3xl p-5 xl:col-span-8">
                        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                          <div>
                            <h3 className="flex items-center gap-2 text-base font-bold text-white">
                              <span
                                className={`h-2 w-2 rounded-full ${
                                  viewingArchiveId !== null
                                    ? 'bg-amber-400 shadow-[0_0_10px_#fbbf24]'
                                    : 'bg-emerald-400 shadow-[0_0_10px_#34d399]'
                                }`}
                              />
                              {viewingArchiveId !== null
                                ? `أرشيف الشارت المحفوظ (#${viewingArchiveId})`
                                : 'الشارت الحي المرسوم (1H · Antigravity Chart)'}
                            </h3>
                            <p className="mt-0.5 text-xs text-slate-400">
                              {viewingArchiveId !== null
                                ? 'عرض أرشيفي ثابت — لن يتم استبداله بالتحديث التلقائي'
                                : `مزامنة تلقائية كل ${user.poll_seconds} ثوانٍ${lastSyncedAt ? ` · آخر تحديث ${lastSyncedAt}` : ''}`}
                            </p>
                          </div>

                          <div className="flex items-center gap-2">
                            {viewingArchiveId !== null && (
                              <button
                                type="button"
                                onClick={() => {
                                  setViewingArchiveId(null);
                                  fetchLatest(false);
                                }}
                                className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-emerald-400/35 bg-emerald-500/15 px-3 py-1.5 text-xs font-bold text-emerald-200 transition hover:bg-emerald-500/25"
                              >
                                العودة للشارت الحي
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                setViewingArchiveId(null);
                                fetchLatest(false);
                              }}
                              className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-semibold text-slate-200 transition hover:bg-white/10"
                            >
                              <RefreshCw className="h-3.5 w-3.5" />
                              تحديث
                            </button>
                            {chart.exists && chart.url && (
                              <>
                                {isProOrAbove && (
                                  <a
                                    href={chart.url}
                                    download="latest_gold_v1_chart.png"
                                    className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-semibold text-slate-200 transition hover:bg-white/10"
                                  >
                                    <Download className="h-3.5 w-3.5" />
                                    حفظ
                                  </a>
                                )}
                                <button
                                  type="button"
                                  onClick={() => setZoomOpen(true)}
                                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-amber-400/35 bg-amber-400/10 px-3 py-1.5 text-xs font-semibold text-amber-300 transition hover:bg-amber-400/20"
                                >
                                  <Maximize2 className="h-3.5 w-3.5" />
                                  تكبير
                                </button>
                              </>
                            )}
                          </div>
                        </div>

                        <div className="relative flex-1 overflow-hidden rounded-2xl border border-white/10 bg-[#050810]">
                          {chart.exists && chart.url ? (
                            <img
                              src={chart.url}
                              alt="Gold V1 Live Chart"
                              onClick={() => setZoomOpen(true)}
                              className="h-full w-full cursor-zoom-in object-contain"
                            />
                          ) : (
                            <div className="flex min-h-[340px] flex-col items-center justify-center gap-3 p-8 text-center">
                              <Activity className="h-10 w-10 text-slate-600" />
                              <p className="text-sm font-semibold text-slate-300">
                                لم يتم رسم الشارت بعد
                              </p>
                              <p className="max-w-sm text-xs text-slate-500">
                                اضغط «تحليل» أو «فحص سريع» بالأعلى لتوليد الشارت الحي مباشرة.
                              </p>
                            </div>
                          )}
                        </div>

                        {/* Macro & Structure Strip */}
                        <div className="mt-4 grid gap-3 sm:grid-cols-3">
                          <div className="rounded-2xl border border-white/8 bg-[#050810]/70 p-3.5">
                            <div className="flex items-center justify-between">
                              <span className="text-xs text-slate-400">فلتر الدولار (DXY)</span>
                              {hasLatest && (isMacroShort ? (
                                <ArrowDownRight className="h-4 w-4 text-rose-400" />
                              ) : (
                                <ArrowUpRight className="h-4 w-4 text-emerald-400" />
                              ))}
                            </div>
                            <div className="mt-1 text-sm font-bold text-white">
                              {!hasLatest
                                ? 'بانتظار أول فحص'
                                : isMacroShort
                                ? 'بيع فقط (دولار صاعد)'
                                : 'شراء فقط (دولار هابط)'}
                            </div>
                            <div className="font-mono-num mt-1 text-xs text-slate-400" dir="ltr">
                              DXY {formatMoney(latest?.dxy_prev_close)} vs SMA20{' '}
                              {formatMoney(latest?.dxy_prev_sma20, 3)}
                            </div>
                          </div>

                          <div className="rounded-2xl border border-white/8 bg-[#050810]/70 p-3.5">
                            <div className="flex items-center justify-between">
                              <span className="text-xs text-slate-400">بنية الساعة (1H)</span>
                              {hasLatest && (isStructBearish ? (
                                <TrendingDown className="h-4 w-4 text-rose-400" />
                              ) : (
                                <TrendingUp className="h-4 w-4 text-emerald-400" />
                              ))}
                            </div>
                            <div className="mt-1 text-sm font-bold text-white">
                              {!hasLatest ? (
                                'بانتظار أول فحص'
                              ) : isStructBearish ? (
                                <>
                                  هابطة (<span dir="ltr">EMA20 &lt; EMA100</span>)
                                </>
                              ) : (
                                <>
                                  صاعدة (<span dir="ltr">EMA20 &gt; EMA100</span>)
                                </>
                              )}
                            </div>
                            <div className="font-mono-num mt-1 text-xs text-slate-400" dir="ltr">
                              EMA100: {formatMoney(latest?.ema100)}
                            </div>
                          </div>

                          <div className="rounded-2xl border border-white/8 bg-[#050810]/70 p-3.5">
                            <div className="flex items-center justify-between">
                              <span className="text-xs text-slate-400">توافق الاستراتيجية</span>
                              <span
                                className={`h-2.5 w-2.5 rounded-full ${
                                  !hasLatest
                                    ? 'bg-slate-500'
                                    : isConfluent
                                    ? 'bg-emerald-400 shadow-[0_0_10px_#34d399]'
                                    : 'bg-amber-400'
                                }`}
                              />
                            </div>
                            <div className="mt-1 text-sm font-bold text-white">
                              {!hasLatest
                                ? '—'
                                : isConfluent
                                ? 'توافق كامل (Macro + H1)'
                                : 'تعارض — انتظار التوافق'}
                            </div>
                            <div className="mt-1 text-xs text-slate-400">
                              {latest?.market_likely_closed
                                ? `السوق مغلق (${formatMoney(latest.data_age_hours, 1)}h)`
                                : latest?.in_active_session
                                ? 'داخل ساعات السيولة (07–19 UTC)'
                                : 'خارج ساعات الذروة'}
                            </div>
                          </div>
                        </div>
                        {/* Antigravity Studio Full Analysis Report */}
                        <div className="mt-4 rounded-2xl border border-amber-400/20 bg-[#050810]/85 p-4">
                          <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <FileText className="h-4 w-4 text-amber-400" />
                              <h4 className="text-sm font-bold text-white">
                                التحليل التفصيلي (استوديو التداول — Antigravity)
                              </h4>
                            </div>
                            <div className="flex items-center gap-2">
                              <span
                                className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[10px] font-bold ${
                                  antigravityConnected
                                    ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300'
                                    : 'border-amber-500/35 bg-amber-500/10 text-amber-300'
                                }`}
                              >
                                {antigravityConnected
                                  ? 'جسر Antigravity متصل'
                                  : 'وضع الماسح المحلي'}
                              </span>
                              {latestAnalysis && (
                                <span className="font-mono-num text-[11px] text-slate-400">
                                  #{latestAnalysis.id} · {latestAnalysis.created_at}
                                </span>
                              )}
                              {isProOrAbove && (latestAnalysis?.analysis_markdown || reportMarkdown) && (
                                <div className="flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => handleExportReport('md')}
                                    className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2 py-1 text-[10px] font-bold text-slate-200 transition hover:bg-white/10"
                                  >
                                    <Download className="h-3 w-3" />
                                    MD
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleExportReport('json')}
                                    className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2 py-1 text-[10px] font-bold text-slate-200 transition hover:bg-white/10"
                                  >
                                    <Download className="h-3 w-3" />
                                    JSON
                                  </button>
                                </div>
                              )}
                            </div>
                          </div>

                          {latestAnalysis?.analysis_markdown || reportMarkdown ? (
                            <pre
                              className="max-h-72 overflow-y-auto whitespace-pre-wrap rounded-xl border border-white/6 bg-[#080D18] p-3.5 font-sans text-xs leading-relaxed text-slate-200"
                              dir="auto"
                            >
                              {latestAnalysis?.analysis_markdown || reportMarkdown}
                            </pre>
                          ) : (
                            <p className="text-xs text-slate-400">
                              اضغط على زر «تحليل» بالأعلى لتشغيل استوديو التداول في Antigravity ورسم الشارت وإرسال التقرير هنا.
                            </p>
                          )}
                        </div>
                      </section>

                      {/* Trade Ticket + Devil's Advocate Column */}
                      <div className="flex flex-col gap-6 xl:col-span-4">
                        {/* Risk Plan Card (Gated for Free Plan) */}
                        <section className="glass-panel relative overflow-hidden rounded-3xl p-5">
                          <div className="mb-4 flex items-center justify-between">
                            <div>
                              <h3 className="text-base font-bold text-white">
                                خطة الصفقة والمخاطر
                              </h3>
                              <p className="text-xs text-slate-400">
                                حسابات حتمية دقيقة خارج الذكاء الاصطناعي
                              </p>
                            </div>
                            {isProOrAbove && (
                              <button
                                type="button"
                                onClick={handleCopyTicket}
                                disabled={!rp}
                                className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-semibold text-slate-200 transition hover:bg-white/10 disabled:opacity-40"
                              >
                                {copied ? (
                                  <>
                                    <Check className="h-3.5 w-3.5 text-emerald-400" />
                                    تم النسخ
                                  </>
                                ) : (
                                  <>
                                    <Copy className="h-3.5 w-3.5" />
                                    نسخ
                                  </>
                                )}
                              </button>
                            )}
                          </div>

                          <div className={!isProOrAbove ? 'pointer-events-none select-none blur-[6px]' : ''}>
                            {rp ? (
                              <div className="space-y-2.5">
                                <div className="flex items-center justify-between gap-2 rounded-2xl border border-amber-400/30 bg-amber-400/10 px-4 py-3">
                                  <span className="whitespace-nowrap text-xs font-semibold text-amber-200">
                                    حجم الصفقة الموصى به
                                  </span>
                                  <div className="text-left" dir="ltr">
                                    <div className="font-mono-num text-lg font-bold text-amber-300">
                                      {formatMoney(rp.position_lots_100oz, 3)} Lots
                                    </div>
                                    <div className="font-mono-num text-[11px] text-amber-200/75">
                                      {formatMoney(rp.position_oz, 2)} oz · Risk ${formatMoney(rp.risk_usd)}
                                    </div>
                                  </div>
                                </div>
                                <TicketRow
                                  label="السعر المرجعي (Entry Ref)"
                                  value={formatMoney(rp.entry_ref)}
                                  tone="neutral"
                                />
                                <TicketRow
                                  label={
                                    <>
                                      وقف الخسارة (<span dir="ltr">2×ATR · ${formatMoney(rp.sl_distance_usd)}</span>)
                                    </>
                                  }
                                  value={formatMoney(rp.initial_sl)}
                                  tone="danger"
                                />
                                <TicketRow
                                  label={
                                    <>
                                      نقطة التعادل (<span dir="ltr">+1.5R Break-Even</span>)
                                    </>
                                  }
                                  value={formatMoney(rp.be_trigger_price)}
                                  tone="success"
                                />
                                <TicketRow
                                  label={
                                    <>
                                      مسافة الوقف المتحرك (<span dir="ltr">3×ATR</span>)
                                    </>
                                  }
                                  value={`$${formatMoney(rp.trail_distance_usd)}`}
                                  tone="info"
                                />
                              </div>
                            ) : (
                              <p className="rounded-2xl border border-white/8 bg-[#050810] p-4 text-xs text-slate-400">
                                اضغط «تحليل» أو «فحص سريع» لتوليد خطة المخاطر.
                              </p>
                            )}
                          </div>

                          {/* Lock Overlay for Free Tier */}
                          {!isProOrAbove && (
                            <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#070B12]/70 p-6 text-center backdrop-blur-[2px]">
                              <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl border border-amber-400/40 bg-amber-400/15 text-amber-300">
                                <Lock className="h-5 w-5" />
                              </div>
                              <h4 className="text-sm font-bold text-white">
                                ميزة حصرية لباقة Pro و VIP
                              </h4>
                              <p className="mt-1 max-w-xs text-xs text-slate-300">
                                قم بالترقية لفتح حجم اللوت الدقيق، وقف الخسارة، ونقطة التعادل.
                              </p>
                              <button
                                type="button"
                                onClick={() => setActiveTab('pricing')}
                                className="mt-4 inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-gradient-to-l from-amber-400 to-amber-500 px-4 py-2 text-xs font-bold text-slate-950 shadow-lg"
                              >
                                <Crown className="h-3.5 w-3.5" />
                                الترقية الآن
                              </button>
                            </div>
                          )}
                        </section>

                        {/* Devil's Advocate Card */}
                        <section className="glass-panel rounded-3xl p-5">
                          <div className="mb-3 flex items-center gap-2">
                            <AlertTriangle className="h-4 w-4 text-amber-400" />
                            <h3 className="text-base font-bold text-white">
                              بوابة المحلل المعاكس
                            </h3>
                          </div>

                          {latest && (latest.devils_advocate_warnings?.length ?? 0) > 0 ? (
                            <ul className="space-y-2.5">
                              {latest.devils_advocate_warnings.map((w, idx) => (
                                <li
                                  key={idx}
                                  className="rounded-2xl border border-amber-500/25 bg-amber-500/10 p-3.5 text-xs leading-relaxed text-amber-100"
                                  dir="auto"
                                >
                                  {w}
                                </li>
                              ))}
                            </ul>
                          ) : (
                            <div className="flex items-center gap-2.5 rounded-2xl border border-emerald-500/25 bg-emerald-500/10 p-3.5 text-xs font-medium text-emerald-200">
                              <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-400" />
                              لا توجد تحذيرات حرجة حالياً — ظروف الفحص سليمة.
                            </div>
                          )}

                          <div className="mt-4 rounded-2xl border border-white/8 bg-[#050810]/70 p-3.5 text-xs text-slate-400">
                            <div className="flex justify-between">
                              <span>مصدر البيانات:</span>
                              <span className="font-mono-num text-slate-200">
                                {latest?.data_source ?? '—'}
                              </span>
                            </div>
                            <div className="mt-1.5 flex justify-between">
                              <span>آخر شمعة:</span>
                              <span className="font-mono-num text-slate-200">
                                {latest?.last_bar_utc ?? '—'}
                              </span>
                            </div>
                          </div>
                        </section>
                      </div>
                    </div>
                  </>
                )}
              </>
            )}

            {/* TAB 2: SIGNALS AUDIT HISTORY */}
            {activeTab === 'signals' && (
              <section className="glass-panel rounded-3xl p-6">
                <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-xl font-bold text-white">
                      سجل الإشارات والفحوصات (Audit Log)
                    </h2>
                    <p className="mt-0.5 text-xs text-slate-400">
                      سجل دائم غير قابل للتعديل لكل فحص تم عبر ماسح الذهب V1
                    </p>
                  </div>
                  <span className="rounded-full border border-white/10 bg-white/5 px-3 py-1 text-xs font-bold text-slate-300">
                    {history.length} سجل محفوظ
                  </span>
                </div>

                {analyses.length > 0 && (
                  <div className="mb-8">
                    <h3 className="mb-3 text-sm font-bold text-amber-300">
                      التحليلات المحفوظة في قاعدة البيانات ({analyses.length})
                    </h3>
                    <div className="grid gap-3 md:grid-cols-2">
                      {analyses.slice(0, 8).map((a) => {
                        const m = getDecisionMeta(a.decision);
                        return (
                          <button
                            key={a.id}
                            type="button"
                            onClick={() => {
                              setViewingArchiveId(a.id);
                              setLatestAnalysis(a);
                              if (a.chart_url) {
                                setChart({
                                  exists: true,
                                  mtime: Date.now(),
                                  size_bytes: 0,
                                  url: a.chart_url,
                                });
                              }
                              setActiveTab('terminal');
                            }}
                            className="flex cursor-pointer items-center justify-between gap-3 rounded-2xl border border-white/10 bg-[#050810]/80 p-3.5 text-right transition hover:border-amber-400/40"
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${m.badgeClass}`}>
                                  {m.shortLabel}
                                </span>
                                <span className="font-mono-num text-xs font-bold text-white">
                                  {a.symbol} · {a.timeframe}
                                </span>
                                <span className="text-[10px] text-sky-300">
                                  {a.source === 'antigravity_studio' ? 'Antigravity AI' : 'Scanner V1'}
                                </span>
                              </div>
                              <div className="font-mono-num mt-1 text-[11px] text-slate-400">
                                {a.created_at} · التقييم: {a.setup_grade}
                              </div>
                            </div>
                            <span className="shrink-0 text-xs font-semibold text-amber-300">
                              عرض الشارت ←
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                <div className="overflow-x-auto">
                  <table className="w-full min-w-[680px] text-right text-sm">
                    <thead>
                      <tr className="border-b border-white/10 text-xs text-slate-400">
                        <th className="pb-3 font-semibold">التوقيت (UTC)</th>
                        <th className="pb-3 font-semibold">القرار</th>
                        <th className="pb-3 font-semibold">التقييم</th>
                        <th className="pb-3 font-semibold">إغلاق الذهب</th>
                        <th className="pb-3 font-semibold">EMA20</th>
                        <th className="pb-3 font-semibold">فلتر DXY</th>
                        <th className="pb-3 font-semibold">اللوت</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/5">
                      {history.map((item, idx) => {
                        const m = getDecisionMeta(item.final_decision);
                        return (
                          <tr
                            key={`${item.scan_time_utc}-${idx}`}
                            className="transition hover:bg-white/[0.03]"
                          >
                            <td className="font-mono-num py-3.5 text-xs text-slate-300">
                              {item.scan_time_utc}
                            </td>
                            <td className="py-3.5">
                              <span
                                className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs font-bold ${m.badgeClass}`}
                              >
                                {m.shortLabel}
                              </span>
                            </td>
                            <td className="font-mono-num py-3.5 text-xs font-bold text-white">
                              {item.setup_grade}
                            </td>
                            <td className="font-mono-num py-3.5 text-xs text-amber-300">
                              {formatMoney(item.last_close)}
                            </td>
                            <td className="font-mono-num py-3.5 text-xs text-sky-300">
                              {formatMoney(item.ema20)}
                            </td>
                            <td className="py-3.5 text-xs text-slate-300">
                              {item.dxy_macro_bias?.includes('SHORT') ? 'بيع فقط' : 'شراء فقط'}
                            </td>
                            <td className="font-mono-num py-3.5 text-xs text-slate-200">
                              {isProOrAbove && item.risk_plan
                                ? formatMoney(item.risk_plan.position_lots_100oz, 3)
                                : 'Pro 🔒'}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </section>
            )}

            {/* TAB 3: PRICING & PLANS */}
            {activeTab === 'pricing' && (
              <PricingView user={user} onUpgrade={handleUpgradePlan} />
            )}

            {/* TAB 4: ACCOUNT & BILLING */}
            {activeTab === 'account' && (
              <div className="grid gap-6 lg:grid-cols-12">
                <section className="glass-panel rounded-3xl p-6 lg:col-span-5">
                  <h2 className="mb-5 text-lg font-bold text-white">بيانات الحساب</h2>
                  <div className="flex items-center gap-4 rounded-2xl border border-white/10 bg-[#050810]/70 p-4">
                    <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-amber-400/30 to-amber-600/10 text-xl font-bold text-amber-300">
                      {user.full_name.charAt(0).toUpperCase()}
                    </div>
                    <div>
                      <div className="text-base font-bold text-white">{user.full_name}</div>
                      <div className="font-mono-num text-xs text-slate-400" dir="ltr">
                        {user.email}
                      </div>
                      <span
                        className={`mt-1.5 inline-flex rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${getPlanBadgeStyle(
                          user.plan
                        )}`}
                      >
                        {user.plan_name_ar} · {user.billing_cycle === 'yearly' ? 'سنوي' : 'شهري'}
                      </span>
                    </div>
                  </div>

                  <div className="mt-5 space-y-3">
                    <div className="rounded-2xl border border-white/8 bg-[#050810]/70 p-4">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-slate-400">استهلاك الفحوصات اليومي</span>
                        <span className="font-mono-num font-bold text-white">
                          {user.scans_today} /{' '}
                          {user.daily_scan_limit >= 9999 ? '∞' : user.daily_scan_limit}
                        </span>
                      </div>
                      <div className="mt-2 h-2 overflow-hidden rounded-full bg-white/10">
                        <div
                          className="h-full rounded-full bg-gradient-to-l from-amber-400 to-emerald-400"
                          style={{
                            width:
                              user.daily_scan_limit >= 9999
                                ? '18%'
                                : `${Math.min(100, (user.scans_today / user.daily_scan_limit) * 100)}%`,
                          }}
                        />
                      </div>
                    </div>

                    <div className="flex gap-2.5 pt-2">
                      <button
                        type="button"
                        onClick={() => setActiveTab('pricing')}
                        className="flex-1 cursor-pointer rounded-xl bg-gradient-to-l from-amber-400 to-amber-500 py-2.5 text-xs font-bold text-slate-950"
                      >
                        إدارة أو ترقية الباقة
                      </button>
                      <button
                        type="button"
                        onClick={handleLogout}
                        className="cursor-pointer rounded-xl border border-rose-500/35 bg-rose-500/10 px-4 py-2.5 text-xs font-bold text-rose-300"
                      >
                        خروج
                      </button>
                    </div>
                  </div>
                </section>

                <section className="glass-panel rounded-3xl p-6 lg:col-span-7">
                  <div className="mb-4 flex items-center gap-2">
                    <CreditCard className="h-4 w-4 text-amber-400" />
                    <h2 className="text-lg font-bold text-white">سجل الفواتير والاشتراكات</h2>
                  </div>

                  {user.invoices.length > 0 ? (
                    <div className="space-y-2.5">
                      {user.invoices.map((inv) => (
                        <div
                          key={inv.id}
                          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/8 bg-[#050810]/70 px-4 py-3"
                        >
                          <div>
                            <div className="text-sm font-bold text-white">
                              ترقية إلى {inv.plan.toUpperCase()} ({inv.billing_cycle === 'yearly' ? 'سنوي' : 'شهري'})
                            </div>
                            <div className="font-mono-num text-[11px] text-slate-400">
                              {inv.created_at}
                            </div>
                          </div>
                          <div className="flex items-center gap-3">
                            <span className="font-mono-num text-sm font-bold text-amber-300" dir="ltr">
                              ${inv.amount_usd.toFixed(2)}
                            </span>
                            <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-300">
                              {inv.status}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="rounded-2xl border border-white/8 bg-[#050810]/70 p-6 text-center text-xs text-slate-400">
                      لا توجد فواتير مسجلة بعد — يمكنك الترقية من صفحة «الباقات والاشتراك».
                    </p>
                  )}
                </section>
              </div>
            )}
          </main>
        </div>
      </div>

      {/* Mobile Bottom Navigation Bar */}
      <nav className="fixed inset-x-0 bottom-0 z-40 flex items-center justify-around border-t border-white/10 bg-[#080D18]/95 px-2 py-2 backdrop-blur-xl lg:hidden">
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              className={`flex flex-col items-center gap-1 rounded-xl px-3 py-1.5 text-[11px] font-semibold ${
                active ? 'text-amber-300' : 'text-slate-400'
              }`}
            >
              <Icon className="h-4 w-4" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Fullscreen Chart Zoom Modal */}
      {zoomOpen && chart.url && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => setZoomOpen(false)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4 backdrop-blur-md"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[92vh] max-w-6xl flex-col overflow-hidden rounded-3xl border border-white/15 bg-[#0E1522] p-3 shadow-2xl"
          >
            <div className="mb-2 flex items-center justify-between px-2">
              <span className="text-xs font-bold text-slate-300">
                معاينة الشارت بالحجم الكامل (اضغط Esc للإغلاق)
              </span>
              <button
                type="button"
                onClick={() => setZoomOpen(false)}
                className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border border-white/20 bg-white/10 text-white transition hover:bg-white/20"
                aria-label="إغلاق"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <img
              src={chart.url}
              alt="Gold V1 Full Chart"
              className="max-h-[82vh] w-full rounded-2xl object-contain"
            />
          </div>
        </div>
      )}
    </div>
  );
}

function MetricBox({
  label,
  value,
  accent,
}: {
  label: string;
  value: string;
  accent: string;
}) {
  return (
    <div className="rounded-2xl border border-white/10 bg-[#050810]/75 p-3.5">
      <span className="text-[11px] font-medium text-slate-400">{label}</span>
      <div className={`font-mono-num mt-1 text-xl font-bold ${accent}`}>{value}</div>
    </div>
  );
}

function TicketRow({
  label,
  value,
  tone,
}: {
  label: ReactNode;
  value: string;
  tone: 'neutral' | 'danger' | 'success' | 'info' | 'muted';
}) {
  const toneClass = {
    neutral: 'text-white',
    danger: 'text-rose-400',
    success: 'text-emerald-400',
    info: 'text-sky-300',
    muted: 'text-slate-300',
  }[tone];

  return (
    <div className="flex items-center justify-between gap-2 rounded-xl border border-white/6 bg-[#050810]/70 px-3.5 py-2.5">
      <span className="text-xs text-slate-400">{label}</span>
      <span className={`font-mono-num text-sm font-bold ${toneClass}`} dir="ltr">
        {value}
      </span>
    </div>
  );
}
