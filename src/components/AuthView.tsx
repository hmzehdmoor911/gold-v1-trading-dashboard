import { useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  Lock,
  Mail,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  User,
  Zap,
} from 'lucide-react';
import type { UserProfile } from '../types';

interface AuthViewProps {
  onAuthSuccess: (token: string, user: UserProfile) => void;
}

export function AuthView({ onAuthSuccess }: AuthViewProps) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [demoLoading, setDemoLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const endpoint = mode === 'login' ? '/api/auth/login' : '/api/auth/register';
      const payload =
        mode === 'login'
          ? { email: email.trim(), password }
          : { full_name: fullName.trim(), email: email.trim(), password };

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'تعذر إتمام العملية');
      }
      onAuthSuccess(data.token, data.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'حدث خطأ غير متوقع');
    } finally {
      setLoading(false);
    }
  };

  const handleDemoLogin = async () => {
    setError(null);
    setDemoLoading(true);
    try {
      const res = await fetch('/api/auth/demo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'تعذر الدخول التجريبي');
      onAuthSuccess(data.token, data.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر الدخول التجريبي');
    } finally {
      setDemoLoading(false);
    }
  };

  return (
    <div className="relative flex min-h-screen items-center justify-center px-4 py-10 sm:px-6">
      {/* Ambient Luxury Glow Orbs */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed left-1/4 top-10 h-72 w-72 rounded-full bg-amber-500/12 blur-[120px]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none fixed bottom-10 right-1/4 h-80 w-80 rounded-full bg-emerald-500/10 blur-[120px]"
      />

      <div className="relative grid w-full max-w-5xl overflow-hidden rounded-[32px] border border-white/10 bg-[#0A101D]/90 shadow-[0_32px_100px_rgba(0,0,0,0.75)] backdrop-blur-2xl lg:grid-cols-12">
        {/* Right Side (RTL start): Auth Form */}
        <div className="flex flex-col justify-center p-7 sm:p-10 lg:col-span-6">
          <div className="mb-7 flex items-center gap-3">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-amber-400/35 bg-gradient-to-br from-amber-400/30 to-amber-600/10 text-amber-300 shadow-[0_0_28px_rgba(245,158,11,0.22)]">
              <Sparkles className="h-6 w-6" />
            </div>
            <div>
              <h1 className="text-xl font-bold tracking-tight text-white">
                Gold V1 <span className="gold-shimmer">Terminal</span>
              </h1>
              <p className="text-xs text-slate-400">
                منصة التحليل الماكرو وإشارات الذهب الذكية
              </p>
            </div>
          </div>

          {/* Segmented Mode Tabs */}
          <div className="mb-6 grid grid-cols-2 rounded-2xl border border-white/10 bg-[#050810]/80 p-1">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError(null);
              }}
              className={`cursor-pointer rounded-xl py-2.5 text-sm font-bold transition ${
                mode === 'login'
                  ? 'bg-gradient-to-l from-amber-400 to-amber-500 text-slate-950 shadow-md'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              تسجيل الدخول
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('register');
                setError(null);
              }}
              className={`cursor-pointer rounded-xl py-2.5 text-sm font-bold transition ${
                mode === 'register'
                  ? 'bg-gradient-to-l from-amber-400 to-amber-500 text-slate-950 shadow-md'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              إنشاء حساب جديد
            </button>
          </div>

          {error && (
            <div className="mb-4 rounded-2xl border border-rose-500/35 bg-rose-500/10 px-4 py-3 text-xs font-medium text-rose-200">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === 'register' && (
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-300">
                  الاسم الكامل
                </label>
                <div className="relative">
                  <User className="pointer-events-none absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="حمزة الكركي"
                    className="w-full rounded-xl border border-white/10 bg-[#050810]/80 py-3 pl-4 pr-10 text-sm text-white placeholder-slate-500 outline-none transition focus:border-amber-400/60 focus:ring-2 focus:ring-amber-400/20"
                  />
                </div>
              </div>
            )}

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-300">
                البريد الإلكتروني
              </label>
              <div className="relative">
                <Mail className="pointer-events-none absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                <input
                  type="email"
                  required
                  dir="ltr"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="trader@example.com"
                  className="w-full rounded-xl border border-white/10 bg-[#050810]/80 py-3 pl-4 pr-10 text-left text-sm text-white placeholder-slate-500 outline-none transition focus:border-amber-400/60 focus:ring-2 focus:ring-amber-400/20"
                />
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-300">
                كلمة المرور
              </label>
              <div className="relative">
                <Lock className="pointer-events-none absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={6}
                  dir="ltr"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full rounded-xl border border-white/10 bg-[#050810]/80 py-3 pl-10 pr-10 text-left text-sm text-white placeholder-slate-500 outline-none transition focus:border-amber-400/60 focus:ring-2 focus:ring-amber-400/20"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute left-3 top-1/2 -translate-y-1/2 cursor-pointer text-slate-400 hover:text-white"
                  aria-label="إظهار أو إخفاء كلمة المرور"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="mt-2 inline-flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-gradient-to-l from-amber-400 via-amber-500 to-yellow-500 py-3.5 text-sm font-bold text-slate-950 shadow-[0_10px_30px_rgba(245,158,11,0.3)] transition hover:brightness-105 active:scale-[0.99] disabled:opacity-60"
            >
              {loading
                ? 'جاري المعالجة...'
                : mode === 'login'
                ? 'دخول إلى المنصة'
                : 'إنشاء الحساب والبدء مجاناً'}
              <ArrowLeft className="h-4 w-4" />
            </button>
          </form>

          {/* Divider */}
          <div className="my-5 flex items-center gap-3">
            <div className="h-px flex-1 bg-white/10" />
            <span className="text-xs text-slate-500">أو جرّب فوراً</span>
            <div className="h-px flex-1 bg-white/10" />
          </div>

          <button
            type="button"
            onClick={handleDemoLogin}
            disabled={demoLoading}
            className="inline-flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-amber-400/30 bg-amber-400/10 py-3 text-sm font-bold text-amber-200 transition hover:bg-amber-400/20 disabled:opacity-60"
          >
            <Zap className="h-4 w-4 text-amber-300" />
            {demoLoading ? 'جاري الدخول...' : 'دخول سريع بحساب Pro تجريبي'}
          </button>

          <p className="mt-5 flex items-center justify-center gap-1.5 text-center text-[11px] text-slate-500">
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
            نظام تداول ورقي وتحليل آمن (PAPER ONLY) — بياناتك محفوظة محلياً
          </p>
        </div>

        {/* Left Side (RTL end): Luxury Showcase Panel */}
        <div className="relative hidden flex-col justify-between overflow-hidden border-r border-white/10 bg-gradient-to-br from-[#0F172A] via-[#0B1222] to-[#060912] p-10 lg:col-span-6 lg:flex">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -left-20 -top-20 h-64 w-64 rounded-full bg-amber-400/15 blur-[90px]"
          />

          <div className="relative space-y-5">
            <span className="inline-flex items-center gap-2 rounded-full border border-amber-400/30 bg-amber-400/10 px-3.5 py-1 text-xs font-bold text-amber-300">
              <TrendingUp className="h-3.5 w-3.5" />
              استراتيجية Gold-DXY Macro V1
            </span>

            <h2 className="text-3xl font-bold leading-snug text-white">
              قرارك اليومي على <span className="gold-shimmer">الذهب</span> بأرقام دقيقة وشارت حي
            </h2>

            <p className="text-sm leading-relaxed text-slate-400">
              نظام متكامل يدمج فلتر مؤشر الدولار (DXY) مع هيكلة فريم الساعة (1H) وحاسبة مخاطر حتمية وشارت مرسوم تلقائياً من Antigravity.
            </p>
          </div>

          {/* Preview Signal Widget */}
          <div className="relative my-6 rounded-2xl border border-white/10 bg-[#050810]/85 p-5 shadow-2xl">
            <div className="mb-3 flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-400">معاينة تذكرة الصفقة</span>
              <span className="rounded-full border border-emerald-500/30 bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-bold text-emerald-300">
                Grade A+ · PAPER
              </span>
            </div>
            <div className="grid grid-cols-3 gap-2.5 text-center">
              <div className="rounded-xl border border-white/8 bg-white/[0.03] p-2.5">
                <div className="text-[10px] text-slate-400">وقف الخسارة</div>
                <div className="font-mono-num mt-0.5 text-sm font-bold text-rose-400" dir="ltr">2×ATR</div>
              </div>
              <div className="rounded-xl border border-white/8 bg-white/[0.03] p-2.5">
                <div className="text-[10px] text-slate-400">التعادل</div>
                <div className="font-mono-num mt-0.5 text-sm font-bold text-emerald-400" dir="ltr">+1.5R</div>
              </div>
              <div className="rounded-xl border border-white/8 bg-white/[0.03] p-2.5">
                <div className="text-[10px] text-slate-400">الوقف المتحرك</div>
                <div className="font-mono-num mt-0.5 text-sm font-bold text-sky-300" dir="ltr">3×ATR</div>
              </div>
            </div>
          </div>

          <ul className="relative space-y-2.5 text-xs text-slate-300">
            <li className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-amber-400" />
              تحديث لحظي للشارت الحي المرسوم مباشرة من Antigravity
            </li>
            <li className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-amber-400" />
              بوابة المحلل المعاكس (Devil&apos;s Advocate) لحماية الحساب وقت العطل
            </li>
            <li className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-amber-400" />
              باقات مرنة (مجانية، احترافية Pro، ونخبة المؤسسات VIP)
            </li>
          </ul>
        </div>
      </div>
    </div>
  );
}
