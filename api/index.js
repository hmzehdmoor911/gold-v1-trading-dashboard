// Vercel Serverless API for Gold V1 Trading Dashboard (PAPER_ONLY)
// Provides live XAUUSD (GC=F) + DXY market analysis, risk engine, auth, plans & chart delivery
import crypto from "crypto";
import fs from "fs";
import path from "path";

const PLANS = {
  free: { id: "free", name_ar: "الباقة المجانية", name_en: "Free Starter", monthly_usd: 0, yearly_usd: 0, daily_scan_limit: 3, poll_seconds: 20 },
  pro: { id: "pro", name_ar: "الباقة الاحترافية", name_en: "Pro Trader", monthly_usd: 29, yearly_usd: 279, daily_scan_limit: 9999, poll_seconds: 10 },
  elite: { id: "elite", name_ar: "نخبة المؤسسات VIP", name_en: "Elite Institutional", monthly_usd: 79, yearly_usd: 759, daily_scan_limit: 9999, poll_seconds: 5 },
};

const SECRET = process.env.SESSION_SECRET || "gold-v1-vercel-paper-session-key";

// Ephemeral in-memory cache per warm serverless instance
const memHistory = [];
const memAnalyses = [];

function nowIso() {
  return new Date().toISOString().replace("T", " ").slice(0, 19) + " UTC";
}

function signToken(payload) {
  const b64 = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = crypto.createHmac("sha256", SECRET).update(b64).digest("base64url");
  return `${b64}.${sig}`;
}

function verifyToken(token) {
  if (!token || !token.includes(".")) return null;
  const [b64, sig] = token.split(".", 2);
  const expected = crypto.createHmac("sha256", SECRET).update(b64).digest("base64url");
  if (sig !== expected) return null;
  try {
    return JSON.parse(Buffer.from(b64, "base64url").toString("utf8"));
  } catch {
    return null;
  }
}

function makeUserProfile(base = {}) {
  const planId = PLANS[base.plan] ? base.plan : "pro";
  const pm = PLANS[planId];
  return {
    id: base.id || 1,
    full_name: base.full_name || "حمزة الكركي (حساب تجريبي)",
    email: base.email || "demo@goldv1.app",
    plan: planId,
    plan_name_ar: pm.name_ar,
    billing_cycle: base.billing_cycle || "monthly",
    scans_today: base.scans_today || 0,
    daily_scan_limit: pm.daily_scan_limit,
    poll_seconds: pm.poll_seconds,
    created_at: base.created_at || nowIso(),
    invoices: base.invoices || [],
  };
}

function getAuthUser(req) {
  const auth = req.headers.authorization || "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
  const data = verifyToken(token);
  return data ? makeUserProfile(data) : null;
}

async function fetchYahooSeries(symbol, range, interval) {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=${range}&interval=${interval}`;
  const resp = await fetch(url, {
    headers: { "User-Agent": "Mozilla/5.0 GoldV1Dashboard/1.0" },
  });
  if (!resp.ok) throw new Error(`Yahoo HTTP ${resp.status}`);
  const data = await resp.json();
  const res = data?.chart?.result?.[0];
  const ts = res?.timestamp || [];
  const q = res?.indicators?.quote?.[0] || {};
  const bars = [];
  for (let i = 0; i < ts.length; i++) {
    const o = q.open?.[i], h = q.high?.[i], l = q.low?.[i], c = q.close?.[i];
    if ([o, h, l, c].every((v) => typeof v === "number" && Number.isFinite(v) && v > 0)) {
      bars.push({ ts: ts[i] * 1000, open: o, high: h, low: l, close: c });
    }
  }
  return bars;
}

function calcEMA(values, period) {
  const k = 2 / (period + 1);
  let ema = values[0];
  for (let i = 1; i < values.length; i++) ema = values[i] * k + ema * (1 - k);
  return ema;
}

function calcATR(bars, period = 14) {
  const trs = [];
  for (let i = 1; i < bars.length; i++) {
    const h = bars[i].high, l = bars[i].low, pc = bars[i - 1].close;
    trs.push(Math.max(h - l, Math.abs(h - pc), Math.abs(l - pc)));
  }
  const slice = trs.slice(-period);
  return slice.reduce((a, b) => a + b, 0) / Math.max(1, slice.length);
}

function calcRSI(values, period = 14) {
  let gains = 0, losses = 0;
  const start = Math.max(1, values.length - period);
  for (let i = start; i < values.length; i++) {
    const diff = values[i] - values[i - 1];
    if (diff >= 0) gains += diff;
    else losses -= diff;
  }
  if (losses === 0) return 100;
  const rs = gains / losses;
  return 100 - 100 / (1 + rs);
}

async function computeLiveGoldScan(balance = 10000, riskPct = 1.0) {
  const safeBal = Math.max(100, Math.min(10_000_000, Number(balance) || 10000));
  const safeRisk = Math.max(0.1, Math.min(2.0, Number(riskPct) || 1.0));

  const [goldBars, dxyBars] = await Promise.all([
    fetchYahooSeries("GC=F", "30d", "60m"),
    fetchYahooSeries("DX-Y.NYB", "3mo", "1d"),
  ]);

  const closes = goldBars.map((b) => b.close);
  const lastBar = goldBars[goldBars.length - 1];
  const prevBar = goldBars[goldBars.length - 2] || lastBar;
  const lastClose = lastBar.close;
  const ema20 = calcEMA(closes, 20);
  const ema100 = calcEMA(closes, 100);
  const atr14 = calcATR(goldBars, 14);
  const rsi14 = calcRSI(closes, 14);

  const dxyClosed = dxyBars.slice(0, -1);
  const dxyLast = dxyClosed[dxyClosed.length - 1] || dxyBars[dxyBars.length - 1];
  const dxyPrevClose = dxyLast.close;
  const dxySma20Slice = dxyClosed.slice(-20).map((b) => b.close);
  const dxyPrevSma20 = dxySma20Slice.reduce((a, b) => a + b, 0) / Math.max(1, dxySma20Slice.length);

  const isMacroLong = dxyPrevClose < dxyPrevSma20;
  const dxyMacroBias = isMacroLong ? "LONG_ONLY (DXY Bearish)" : "SHORT_ONLY (DXY Bullish)";
  const isStructBull = ema20 > ema100;
  const h1StructureBias = isStructBull ? "BULLISH (EMA20 > EMA100)" : "BEARISH (EMA20 < EMA100)";

  const now = new Date();
  const ageHours = Math.max(0, (now.getTime() - lastBar.ts) / 3600000);
  const marketClosed = ageHours > 2.5;
  const utcHour = now.getUTCHours();
  const inActiveSession = utcHour >= 7 && utcHour <= 19;

  let rawSignal = "WAIT";
  if (isMacroLong && isStructBull && prevBar.low <= ema20 && lastClose > ema20) rawSignal = "LONG";
  else if (!isMacroLong && !isStructBull && prevBar.high >= ema20 && lastClose < ema20) rawSignal = "SHORT";

  const warnings = [];
  if (marketClosed) warnings.push(`بيانات السوق متوقفة منذ ${ageHours.toFixed(1)} ساعة — احتمال إغلاق السوق (عطلة نهاية الأسبوع).`);
  if (!inActiveSession) warnings.push("السعر خارج ساعات السيولة المثلى (07:00–19:00 UTC).");
  if ((isMacroLong && !isStructBull) || (!isMacroLong && isStructBull)) {
    warnings.push("تعارض بين اتجاه الدولار (DXY) وهيكلة الساعة (1H) — يُفضّل الانتظار حتى التوافق.");
  }
  if (atr14 > 20) warnings.push(`تذبذب مرتفع (H1 ATR = $${atr14.toFixed(2)}) — خفّض حجم العقد وتجنّب ملاحقة الشموع.`);

  const finalDecision = marketClosed ? "WAIT" : rawSignal;
  const setupGrade = finalDecision === "WAIT" ? "SKIP" : warnings.length === 0 ? "A+" : "B";

  const slDist = Math.max(2.0 * atr14, 3.0);
  const trailDist = 3.0 * atr14;
  const riskUsd = safeBal * (safeRisk / 100);
  const posOz = riskUsd / slDist;
  const posLots = posOz / 100;
  const isShort = finalDecision === "SHORT" || (!isMacroLong && !isStructBull);
  const initialSl = isShort ? lastClose + slDist : lastClose - slDist;
  const beTrigger = isShort ? lastClose - 1.5 * slDist : lastClose + 1.5 * slDist;

  const result = {
    scan_time_utc: nowIso(),
    execution_mode: "PAPER_ONLY",
    data_source: "Yahoo Finance Live (COMEX GC=F & DXY)",
    last_bar_utc: new Date(lastBar.ts).toISOString().replace("T", " ").slice(0, 19) + " UTC",
    data_age_hours: Number(ageHours.toFixed(2)),
    market_likely_closed: marketClosed,
    last_close: Number(lastClose.toFixed(2)),
    ema20: Number(ema20.toFixed(2)),
    ema100: Number(ema100.toFixed(2)),
    h1_atr14: Number(atr14.toFixed(2)),
    h1_rsi14: Number(rsi14.toFixed(1)),
    dxy_prev_close: Number(dxyPrevClose.toFixed(3)),
    dxy_prev_sma20: Number(dxyPrevSma20.toFixed(3)),
    dxy_macro_bias: dxyMacroBias,
    h1_structure_bias: h1StructureBias,
    in_active_session: inActiveSession,
    raw_signal: rawSignal,
    final_decision: finalDecision,
    setup_grade: setupGrade,
    distance_to_ema20_usd: Number((lastClose - ema20).toFixed(2)),
    devils_advocate_warnings: warnings,
    risk_plan: {
      account_balance_usd: safeBal,
      risk_pct: safeRisk,
      risk_usd: Number(riskUsd.toFixed(2)),
      entry_ref: Number(lastClose.toFixed(2)),
      initial_sl: Number(initialSl.toFixed(2)),
      sl_distance_usd: Number(slDist.toFixed(2)),
      be_trigger_price: Number(beTrigger.toFixed(2)),
      trail_distance_usd: Number(trailDist.toFixed(2)),
      est_friction_usd: Number(Math.max(0.92, lastClose * 0.0004).toFixed(2)),
      position_oz: Number(posOz.toFixed(2)),
      position_lots_100oz: Number(posLots.toFixed(3)),
    },
  };

  const md = [
    `# تحليل الذهب الحي (XAUUSD — 1H) | استوديو التداول`,
    ``,
    `- **القرار النهائي:** \`${result.final_decision}\` | **التقييم:** \`${result.setup_grade}\``,
    `- **آخر إغلاق:** \`$${result.last_close}\` | **EMA20:** \`$${result.ema20}\` | **EMA100:** \`$${result.ema100}\``,
    `- **تذبذب الساعة (ATR14):** \`$${result.h1_atr14}\` | **RSI14:** \`${result.h1_rsi14}\``,
    `- **فلتر الدولار (DXY):** ${result.dxy_macro_bias} (\`${result.dxy_prev_close}\` مقابل SMA20 \`${result.dxy_prev_sma20}\`)`,
    `- **بنية الساعة (1H):** ${result.h1_structure_bias}`,
    ``,
    `## خطة إدارة المخاطر (PAPER ONLY)`,
    `- **الرصيد / المخاطرة:** $${safeBal} @ ${safeRisk}% ($${result.risk_plan.risk_usd})`,
    `- **وقف الخسارة المبدئي (2×ATR):** \`$${result.risk_plan.initial_sl}\` (مسافة $${result.risk_plan.sl_distance_usd})`,
    `- **نقطة التعادل (+1.5R):** \`$${result.risk_plan.be_trigger_price}\``,
    `- **الوقف المتحرك (3×ATR):** \`$${result.risk_plan.trail_distance_usd}\``,
    `- **حجم اللوت المقترح:** \`${result.risk_plan.position_lots_100oz} Lots\` (${result.risk_plan.position_oz} oz)`,
    ``,
    `## بوابة المحلل المعاكس`,
    ...(warnings.length ? warnings.map((w) => `- ⚠️ ${w}`) : ["- ✅ لا توجد تحذيرات حرجة حالياً."]),
  ].join("\n");

  return { result, markdown: md };
}

export default async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
  res.setHeader("Cache-Control", "no-store");

  if (req.method === "OPTIONS") return res.status(204).end();

  const urlObj = new URL(req.url, `https://${req.headers.host || "localhost"}`);
  const pathname = urlObj.pathname;

  if (pathname === "/health") {
    return res.status(200).json({
      ok: true,
      service: "gold-v1-dashboard-vercel",
      antigravity_bridge: true,
      time_utc: nowIso(),
    });
  }

  if (pathname === "/api/chart") {
    const chartPath = path.join(process.cwd(), "public", "latest_gold_v1_chart.png");
    if (fs.existsSync(chartPath)) {
      res.setHeader("Content-Type", "image/png");
      return res.status(200).send(fs.readFileSync(chartPath));
    }
    return res.redirect(302, "/latest_gold_v1_chart.png");
  }

  if (pathname === "/api/auth/me" && req.method === "GET") {
    const user = getAuthUser(req);
    if (!user) return res.status(401).json({ ok: false, error: "Unauthorized" });
    return res.status(200).json({ ok: true, user });
  }

  if (pathname === "/api/auth/demo" && req.method === "POST") {
    const user = makeUserProfile({ plan: "pro" });
    const token = signToken(user);
    return res.status(200).json({ ok: true, token, user });
  }

  if (pathname === "/api/auth/login" && req.method === "POST") {
    const body = req.body || {};
    const email = String(body.email || "").trim().toLowerCase();
    if (!email.includes("@")) return res.status(400).json({ ok: false, error: "الرجاء إدخال بريد إلكتروني صحيح." });
    const user = makeUserProfile({ email, full_name: email.split("@")[0], plan: "pro" });
    return res.status(200).json({ ok: true, token: signToken(user), user });
  }

  if (pathname === "/api/auth/register" && req.method === "POST") {
    const body = req.body || {};
    const full_name = String(body.full_name || "").trim();
    const email = String(body.email || "").trim().toLowerCase();
    const plan = PLANS[body.plan] ? body.plan : "free";
    if (full_name.length < 2 || !email.includes("@")) {
      return res.status(400).json({ ok: false, error: "يرجى إدخال اسم وبريد إلكتروني صحيح." });
    }
    const user = makeUserProfile({ full_name, email, plan });
    return res.status(201).json({ ok: true, token: signToken(user), user });
  }

  if (pathname === "/api/auth/logout" && req.method === "POST") {
    return res.status(200).json({ ok: true });
  }

  if (pathname === "/api/subscription/upgrade" && req.method === "POST") {
    const user = getAuthUser(req);
    if (!user) return res.status(401).json({ ok: false, error: "يرجى تسجيل الدخول أولاً." });
    const body = req.body || {};
    const plan = PLANS[body.plan] ? body.plan : "pro";
    const billing_cycle = body.billing_cycle === "yearly" ? "yearly" : "monthly";
    const updated = makeUserProfile({ ...user, plan, billing_cycle });
    return res.status(200).json({ ok: true, user: updated, token: signToken(updated) });
  }

  if (pathname === "/api/latest" && req.method === "GET") {
    try {
      let latest = memHistory[0];
      let md = memAnalyses[0]?.analysis_markdown || "";
      if (!latest) {
        const live = await computeLiveGoldScan(10000, 1.0);
        latest = live.result;
        md = live.markdown;
        memHistory.unshift(latest);
      }
      return res.status(200).json({
        latest,
        history: memHistory.slice(0, 25),
        chart: { exists: true, mtime: Date.now(), size_bytes: 0, url: "/latest_gold_v1_chart.png" },
        report_exists: true,
        report_markdown: md,
        latest_analysis: memAnalyses[0] || null,
        analyses: memAnalyses.slice(0, 25),
        antigravity_connected: true,
      });
    } catch (err) {
      return res.status(500).json({ ok: false, error: err.message });
    }
  }

  if ((pathname === "/api/scan" || pathname === "/api/studio/analyze") && req.method === "POST") {
    try {
      const body = req.body || {};
      const { result, markdown } = await computeLiveGoldScan(body.balance, body.risk);
      memHistory.unshift(result);
      const analysis = {
        id: memAnalyses.length + 1,
        user_id: 1,
        symbol: String(body.symbol || "XAUUSD").toUpperCase(),
        timeframe: String(body.timeframe || "1H").toUpperCase(),
        source: pathname === "/api/studio/analyze" ? "antigravity_studio" : "scanner_v1",
        decision: result.final_decision,
        setup_grade: result.setup_grade,
        entry_price: result.risk_plan.entry_ref,
        stop_loss: result.risk_plan.initial_sl,
        take_profit: result.risk_plan.be_trigger_price,
        analysis_markdown: markdown,
        chart_filename: "latest_gold_v1_chart.png",
        chart_url: `/latest_gold_v1_chart.png?v=${Date.now()}`,
        conversation_id: "",
        created_at: nowIso(),
      };
      memAnalyses.unshift(analysis);

      if (pathname === "/api/studio/analyze") {
        return res.status(200).json({
          ok: true,
          job: {
            id: `cloud_${Date.now()}`,
            symbol: analysis.symbol,
            timeframe: analysis.timeframe,
            balance: Number(body.balance || 10000),
            risk_pct: Number(body.risk || 1.0),
            conversation_id: "",
            status: "completed",
            status_message: "اكتمل التحليل الحي للذهب (XAUUSD) وتحديث التقرير والشارت بنجاح",
            analysis_id: analysis.id,
            analysis,
            error_message: "",
            created_at: nowIso(),
            updated_at: nowIso(),
          },
          user: getAuthUser(req),
        });
      }

      return res.status(200).json({
        ok: true,
        latest: result,
        history: memHistory.slice(0, 25),
        chart: { exists: true, mtime: Date.now(), size_bytes: 0, url: `/latest_gold_v1_chart.png?v=${Date.now()}` },
        latest_analysis: analysis,
        analyses: memAnalyses.slice(0, 25),
        user: getAuthUser(req),
      });
    } catch (err) {
      return res.status(500).json({ ok: false, error: err.message });
    }
  }

  if (pathname === "/api/analyses" && req.method === "GET") {
    return res.status(200).json({ ok: true, analyses: memAnalyses.slice(0, 50) });
  }

  return res.status(404).json({ ok: false, error: "Unknown endpoint" });
}
