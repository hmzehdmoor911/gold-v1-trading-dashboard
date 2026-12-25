import { useState } from 'react';
import { AlertTriangle, Check, Crown, ShieldCheck, Sparkles, Zap } from 'lucide-react';
import type { BillingCycle, PlanId, UserProfile } from '../types';

interface PricingViewProps {
  user: UserProfile;
  onUpgrade: (plan: PlanId, cycle: BillingCycle) => Promise<void>;
}

interface TierConfig {
  id: PlanId;
  name: string;
  tagline: string;
  monthlyUsd: number;
  yearlyUsd: number;
  popular?: boolean;
  badge?: string;
  features: string[];
}

const TIERS: TierConfig[] = [
  {
    id: 'free',
    name: 'الباقة المجانية',
    tagline: 'للمتابعة اليومية وتجربة الماسح الأساسي',
    monthlyUsd: 0,
    yearlyUsd: 0,
    features: [
      'عرض قرار اليوم (شراء / بيع / انتظار)',
      '3 فحوصات حية يومياً للذهب (XAUUSD)',
      'عرض مؤشرات السعر الأساسية (EMA20 / ATR / RSI)',
      'معاينة الشارت الحي المرسوم من Antigravity',
      'فلتر الدولار الماكرو (DXY) وهيكلة الساعة',
    ],
  },
  {
    id: 'pro',
    name: 'الباقة الاحترافية Pro',
    tagline: 'للمتداول الجاد الذي يريد خطة مخاطر كاملة',
    monthlyUsd: 29,
    yearlyUsd: 279,
    popular: true,
    badge: 'الأكثر طلباً',
    features: [
      'فحوصات غير محدودة على مدار الساعة',
      'خطة المخاطر الحتمية الكاملة (SL / Break-Even / Trail)',
      'حساب حجم اللوت الدقيق بعد خصم السبريد والانزلاق',
      'تحديث تلقائي للشارت كل 10 ثوانٍ + تحميل عالي الدقة',
      'بوابة المحلل المعاكس الكاملة + سجل Audit Log كامل',
    ],
  },
  {
    id: 'elite',
    name: 'نخبة المؤسسات VIP',
    tagline: 'أسرع مزامنة وتقارير احترافية للمحافظ الكبيرة',
    monthlyUsd: 79,
    yearlyUsd: 759,
    badge: 'مزامنة فائقة 5s',
    features: [
      'جميع مميزات الباقة الاحترافية Pro بدون حدود',
      'مزامنة فائقة للشارت والإشارات كل 5 ثوانٍ',
      'تصدير تقرير Markdown/JSON جاهز بضغطة زر',
      'إعدادات مخاطرة مرنة للمحافظ الكبيرة حتى $10M',
      'أولوية في الميزات القادمة وتنبيهات الصفقات',
    ],
  },
];

export function PricingView({ user, onUpgrade }: PricingViewProps) {
  const [cycle, setCycle] = useState<BillingCycle>(user.billing_cycle || 'monthly');
  const [busyPlan, setBusyPlan] = useState<PlanId | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleSelect = async (planId: PlanId) => {
    setBusyPlan(planId);
    setSuccessMsg(null);
    setErrorMsg(null);
    try {
      await onUpgrade(planId, cycle);
      const chosen = TIERS.find((t) => t.id === planId);
      const cycleLabel = planId === 'free' ? '' : cycle === 'yearly' ? ' (سنوي)' : ' (شهري)';
      setSuccessMsg(`تم تفعيل «${chosen?.name ?? planId}${cycleLabel}» على حسابك بنجاح!`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر تحديث الباقة حالياً، حاول مرة أخرى.');
    } finally {
      setBusyPlan(null);
    }
  };

  return (
    <div className="space-y-7">
      {/* Header + Billing Toggle */}
      <div className="flex flex-col items-start justify-between gap-5 rounded-3xl border border-white/10 bg-[#0C1322]/90 p-6 sm:flex-row sm:items-center">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-400/30 bg-amber-400/10 px-3 py-1 text-xs font-bold text-amber-300">
            <Crown className="h-3.5 w-3.5" />
            الباقات والاشتراكات
          </span>
          <h2 className="mt-2.5 text-2xl font-bold text-white">
            اختر الباقة المناسبة لأسلوب تداولك
          </h2>
          <p className="mt-1 text-sm text-slate-400">
            يمكنك الترقية أو التبديل فوراً (وضع Sandbox تجريبي بدون دفع حقيقي).
          </p>
        </div>

        {/* Monthly / Yearly Toggle */}
        <div className="inline-flex items-center gap-1 rounded-2xl border border-white/10 bg-[#050810] p-1.5">
          <button
            type="button"
            onClick={() => setCycle('monthly')}
            className={`cursor-pointer rounded-xl px-4 py-2 text-xs font-bold transition ${
              cycle === 'monthly'
                ? 'bg-white/15 text-white'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            شهري
          </button>
          <button
            type="button"
            onClick={() => setCycle('yearly')}
            className={`inline-flex cursor-pointer items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold transition ${
              cycle === 'yearly'
                ? 'bg-gradient-to-l from-amber-400 to-amber-500 text-slate-950'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            سنوي
            <span
              className={`rounded-full px-1.5 py-0.5 text-[10px] ${
                cycle === 'yearly'
                  ? 'bg-slate-950/20 text-slate-950'
                  : 'bg-emerald-500/20 text-emerald-300'
              }`}
            >
              وفر 20%
            </span>
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="flex items-center gap-2.5 rounded-2xl border border-rose-500/35 bg-rose-500/12 px-4 py-3 text-sm font-semibold text-rose-200">
          <AlertTriangle className="h-5 w-5 text-rose-400" />
          <span>{errorMsg}</span>
        </div>
      )}

      {successMsg && (
        <div className="flex items-center gap-2.5 rounded-2xl border border-emerald-500/35 bg-emerald-500/12 px-4 py-3 text-sm font-semibold text-emerald-200">
          <ShieldCheck className="h-5 w-5 text-emerald-400" />
          <span>{successMsg}</span>
        </div>
      )}

      {/* 3 Luxury Tier Cards */}
      <div className="grid gap-6 lg:grid-cols-3">
        {TIERS.map((tier) => {
          const isSamePlan = user.plan === tier.id;
          const isCurrent = isSamePlan && (tier.monthlyUsd === 0 || user.billing_cycle === cycle);
          const price =
            cycle === 'yearly'
              ? Math.round(tier.yearlyUsd / 12)
              : tier.monthlyUsd;

          return (
            <div
              key={tier.id}
              className={`relative flex flex-col rounded-3xl border p-6 transition ${
                tier.popular
                  ? 'border-amber-400/50 bg-gradient-to-b from-amber-500/12 via-[#0E1628] to-[#0A101E] shadow-[0_24px_60px_rgba(245,158,11,0.14)]'
                  : 'border-white/10 bg-[#0C1322]/90'
              }`}
            >
              {tier.badge && (
                <span
                  className={`absolute left-5 top-5 inline-flex items-center gap-1 rounded-full px-3 py-1 text-[11px] font-bold ${
                    tier.popular
                      ? 'bg-gradient-to-l from-amber-400 to-amber-500 text-slate-950'
                      : 'border border-sky-400/35 bg-sky-400/10 text-sky-300'
                  }`}
                >
                  {tier.popular ? <Sparkles className="h-3 w-3" /> : <Zap className="h-3 w-3" />}
                  {tier.badge}
                </span>
              )}

              <div className="mb-5">
                <h3 className="text-lg font-bold text-white">{tier.name}</h3>
                <p className="mt-1 text-xs text-slate-400">{tier.tagline}</p>
              </div>

              <div className="mb-6 flex items-baseline gap-1.5">
                <span className="font-mono-num text-4xl font-bold text-white" dir="ltr">
                  ${price}
                </span>
                <span className="text-xs text-slate-400">/ شهرياً</span>
                {cycle === 'yearly' && tier.yearlyUsd > 0 && (
                  <span className="font-mono-num mr-auto rounded-lg bg-white/5 px-2 py-0.5 text-[11px] text-amber-300" dir="ltr">
                    ${tier.yearlyUsd}/yr
                  </span>
                )}
              </div>

              <ul className="mb-7 flex-1 space-y-3">
                {tier.features.map((feat) => (
                  <li key={feat} className="flex items-start gap-2.5 text-xs leading-relaxed text-slate-200">
                    <span
                      className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full ${
                        tier.popular
                          ? 'bg-amber-400/20 text-amber-300'
                          : 'bg-emerald-500/15 text-emerald-400'
                      }`}
                    >
                      <Check className="h-3 w-3" />
                    </span>
                    <span>{feat}</span>
                  </li>
                ))}
              </ul>

              <button
                type="button"
                disabled={isCurrent || busyPlan !== null}
                onClick={() => handleSelect(tier.id)}
                className={`w-full cursor-pointer rounded-xl py-3 text-sm font-bold transition disabled:cursor-default ${
                  isCurrent
                    ? 'border border-emerald-500/35 bg-emerald-500/15 text-emerald-300'
                    : tier.popular
                    ? 'bg-gradient-to-l from-amber-400 to-amber-500 text-slate-950 shadow-[0_8px_24px_rgba(245,158,11,0.3)] hover:brightness-105'
                    : 'border border-white/15 bg-white/5 text-white hover:bg-white/10'
                }`}
              >
                {isCurrent
                  ? 'باقتك الحالية المفعّلة ✓'
                  : busyPlan === tier.id
                  ? 'جاري التفعيل...'
                  : isSamePlan
                  ? cycle === 'yearly'
                    ? 'التبديل للاشتراك السنوي (وفر 20%)'
                    : 'التبديل للاشتراك الشهري'
                  : tier.monthlyUsd === 0
                  ? 'التبديل للمجانية'
                  : `اشترك في ${tier.name}`}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
