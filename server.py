"""
Gold V1 Dashboard — Backend API, SQLite Database & Antigravity Trading Studio Bridge
====================================================================================
SECURITY MODE: PAPER / RESEARCH ONLY — ZERO LIVE ORDER EXECUTION.
Provides:
- SQLite Database (`gold_v1_users.db`):
  * users, sessions, invoices
  * analyses (permanent archive of every drawn chart + Arabic analysis)
  * studio_jobs (live tracking of Antigravity Trading Studio runs)
- Antigravity Trading Studio Bridge (`POST /api/studio/analyze`, `GET /api/studio/jobs/<id>`,
  `POST /api/studio/callback`) using Antigravity's local ConversationService HTTP+JSON API
- Live fallback bridge to `scanner.py`, `audit_log.jsonl`, `latest_gold_v1_chart.png`
"""
from __future__ import annotations

import base64
import hashlib
import hmac
import json
import math
import mimetypes
import os
import secrets
import shutil
import sqlite3
import subprocess
import sys
import threading
import urllib.error
import urllib.request
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Optional
from urllib.parse import urlparse

APP_DIR = Path(__file__).resolve().parent
DIST_DIR = APP_DIR / "dist"
DB_PATH = APP_DIR / "gold_v1_users.db"
UPLOADS_DIR = APP_DIR / "uploads" / "charts"
UPLOADS_DIR.mkdir(parents=True, exist_ok=True)

TRADING_ROOT = Path(r"c:\Users\Hmzeh_ALkaraki\Desktop\مهارات التداول")
SCANNER_DIR = TRADING_ROOT / "03_مشاريع_وباكتيست" / "gold_v1_paper_scanner"
SCANNER_PY = SCANNER_DIR / "scanner.py"
AUDIT_LOG = SCANNER_DIR / "audit_log.jsonl"
REPORT_DIR = TRADING_ROOT / "04_تقارير_جاهزة"
LATEST_CHART = REPORT_DIR / "latest_gold_v1_chart.png"
LATEST_MD = REPORT_DIR / "latest_gold_v1_signal.md"

DEFAULT_TRADING_PROJECT_ID = "8686296d-5a40-4877-9e6e-4e5f0a006932"
SERVER_PORT = int(os.environ.get("GOLD_DASHBOARD_PORT", "8765"))

_scan_lock = threading.Lock()
_db_lock = threading.Lock()


def _load_dotenv() -> dict[str, str]:
    env_map: dict[str, str] = {}
    env_file = APP_DIR / ".env"
    if not env_file.exists():
        return env_map
    for line in env_file.read_text(encoding="utf-8").splitlines():
        s = line.strip()
        if not s or s.startswith("#") or "=" not in s:
            continue
        k, v = s.split("=", 1)
        env_map[k.strip()] = v.strip().strip('"').strip("'")
    return env_map


def _get_cfg(key: str, default: str = "") -> str:
    val = os.environ.get(key, "").strip()
    if val:
        return val
    return _load_dotenv().get(key, default).strip()


CALLBACK_SECRET = _get_cfg("STUDIO_CALLBACK_SECRET") or secrets.token_urlsafe(24)

PLANS = {
    "free": {
        "id": "free",
        "name_ar": "الباقة المجانية",
        "name_en": "Free Starter",
        "monthly_usd": 0,
        "yearly_usd": 0,
        "daily_scan_limit": 3,
        "poll_seconds": 20,
    },
    "pro": {
        "id": "pro",
        "name_ar": "الباقة الاحترافية",
        "name_en": "Pro Trader",
        "monthly_usd": 29,
        "yearly_usd": 279,
        "daily_scan_limit": 9999,
        "poll_seconds": 10,
    },
    "elite": {
        "id": "elite",
        "name_ar": "نخبة المؤسسات VIP",
        "name_en": "Elite Institutional",
        "monthly_usd": 79,
        "yearly_usd": 759,
        "daily_scan_limit": 9999,
        "poll_seconds": 5,
    },
}


def _now_iso() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S UTC")


def _today_utc() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%d")


def _hash_password(password: str, salt: Optional[str] = None) -> str:
    salt_hex = salt or secrets.token_hex(16)
    dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), bytes.fromhex(salt_hex), 120_000)
    return f"{salt_hex}${dk.hex()}"


def _verify_password(password: str, stored: str) -> bool:
    try:
        salt_hex, expected_hex = stored.split("$", 1)
        candidate = _hash_password(password, salt_hex)
        return hmac.compare_digest(candidate, f"{salt_hex}${expected_hex}")
    except Exception:
        return False


def _get_conn() -> sqlite3.Connection:
    conn = sqlite3.connect(str(DB_PATH), check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON;")
    return conn


def init_db() -> None:
    with _db_lock:
        conn = _get_conn()
        try:
            conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS users (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    full_name TEXT NOT NULL,
                    email TEXT NOT NULL UNIQUE,
                    password_hash TEXT NOT NULL,
                    plan TEXT NOT NULL DEFAULT 'free',
                    billing_cycle TEXT NOT NULL DEFAULT 'monthly',
                    scans_today INTEGER NOT NULL DEFAULT 0,
                    last_scan_date TEXT NOT NULL DEFAULT '',
                    created_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS sessions (
                    token TEXT PRIMARY KEY,
                    user_id INTEGER NOT NULL,
                    created_at TEXT NOT NULL,
                    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
                );
                CREATE TABLE IF NOT EXISTS invoices (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    user_id INTEGER NOT NULL,
                    plan TEXT NOT NULL,
                    billing_cycle TEXT NOT NULL,
                    amount_usd REAL NOT NULL,
                    status TEXT NOT NULL DEFAULT 'Paid (Sandbox)',
                    created_at TEXT NOT NULL,
                    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
                );
                CREATE TABLE IF NOT EXISTS analyses (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    user_id INTEGER,
                    symbol TEXT NOT NULL DEFAULT 'XAUUSD',
                    timeframe TEXT NOT NULL DEFAULT '1H',
                    source TEXT NOT NULL DEFAULT 'antigravity_studio',
                    decision TEXT NOT NULL DEFAULT 'WAIT',
                    setup_grade TEXT NOT NULL DEFAULT '—',
                    entry_price REAL,
                    stop_loss REAL,
                    take_profit REAL,
                    analysis_markdown TEXT NOT NULL DEFAULT '',
                    chart_filename TEXT NOT NULL DEFAULT '',
                    metrics_json TEXT NOT NULL DEFAULT '{}',
                    conversation_id TEXT NOT NULL DEFAULT '',
                    created_at TEXT NOT NULL,
                    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
                );
                CREATE INDEX IF NOT EXISTS idx_analyses_created_at ON analyses(created_at DESC);
                CREATE INDEX IF NOT EXISTS idx_analyses_user_id ON analyses(user_id);

                CREATE TABLE IF NOT EXISTS studio_jobs (
                    id TEXT PRIMARY KEY,
                    user_id INTEGER,
                    symbol TEXT NOT NULL DEFAULT 'XAUUSD',
                    timeframe TEXT NOT NULL DEFAULT '1H',
                    balance REAL NOT NULL DEFAULT 10000,
                    risk_pct REAL NOT NULL DEFAULT 1.0,
                    conversation_id TEXT NOT NULL DEFAULT '',
                    status TEXT NOT NULL DEFAULT 'queued',
                    status_message TEXT NOT NULL DEFAULT '',
                    chart_mtime_before INTEGER NOT NULL DEFAULT 0,
                    md_mtime_before INTEGER NOT NULL DEFAULT 0,
                    analysis_id INTEGER,
                    error_message TEXT NOT NULL DEFAULT '',
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL,
                    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL,
                    FOREIGN KEY (analysis_id) REFERENCES analyses(id) ON DELETE SET NULL
                );
                CREATE INDEX IF NOT EXISTS idx_studio_jobs_status ON studio_jobs(status);
                """
            )
            # Ensure demo Pro account exists
            cur = conn.execute("SELECT id FROM users WHERE email = ?", ("demo@goldv1.app",))
            if cur.fetchone() is None:
                conn.execute(
                    """
                    INSERT INTO users (full_name, email, password_hash, plan, billing_cycle, created_at)
                    VALUES (?, ?, ?, 'pro', 'monthly', ?)
                    """,
                    ("حمزة الكركي (حساب تجريبي)", "demo@goldv1.app", _hash_password("demo1234"), _now_iso()),
                )
            conn.commit()
        finally:
            conn.close()


def _serialize_user(conn: sqlite3.Connection, row: sqlite3.Row) -> dict:
    today = _today_utc()
    scans_today = row["scans_today"] if row["last_scan_date"] == today else 0
    plan_id = row["plan"] if row["plan"] in PLANS else "free"
    plan_meta = PLANS[plan_id]

    inv_rows = conn.execute(
        "SELECT id, plan, billing_cycle, amount_usd, status, created_at FROM invoices WHERE user_id = ? ORDER BY id DESC LIMIT 10",
        (row["id"],),
    ).fetchall()

    return {
        "id": row["id"],
        "full_name": row["full_name"],
        "email": row["email"],
        "plan": plan_id,
        "plan_name_ar": plan_meta["name_ar"],
        "billing_cycle": row["billing_cycle"],
        "scans_today": scans_today,
        "daily_scan_limit": plan_meta["daily_scan_limit"],
        "poll_seconds": plan_meta["poll_seconds"],
        "created_at": row["created_at"],
        "invoices": [dict(r) for r in inv_rows],
    }


def _serialize_analysis(row: sqlite3.Row) -> dict:
    chart_fn = row["chart_filename"] or ""
    chart_url = f"/api/charts/{chart_fn}" if chart_fn else (get_chart_meta().get("url") or "")
    try:
        metrics = json.loads(row["metrics_json"] or "{}")
    except json.JSONDecodeError:
        metrics = {}
    return {
        "id": row["id"],
        "user_id": row["user_id"],
        "symbol": row["symbol"],
        "timeframe": row["timeframe"],
        "source": row["source"],
        "decision": row["decision"],
        "setup_grade": row["setup_grade"],
        "entry_price": row["entry_price"],
        "stop_loss": row["stop_loss"],
        "take_profit": row["take_profit"],
        "analysis_markdown": row["analysis_markdown"],
        "chart_filename": chart_fn,
        "chart_url": chart_url,
        "metrics": metrics,
        "conversation_id": row["conversation_id"],
        "created_at": row["created_at"],
    }


def _serialize_job(conn: sqlite3.Connection, row: sqlite3.Row) -> dict:
    analysis = None
    if row["analysis_id"]:
        arow = conn.execute("SELECT * FROM analyses WHERE id = ?", (row["analysis_id"],)).fetchone()
        if arow:
            analysis = _serialize_analysis(arow)
    return {
        "id": row["id"],
        "symbol": row["symbol"],
        "timeframe": row["timeframe"],
        "balance": row["balance"],
        "risk_pct": row["risk_pct"],
        "conversation_id": row["conversation_id"],
        "status": row["status"],
        "status_message": row["status_message"],
        "analysis_id": row["analysis_id"],
        "analysis": analysis,
        "error_message": row["error_message"],
        "created_at": row["created_at"],
        "updated_at": row["updated_at"],
    }


def _get_auth_user(headers) -> Optional[dict]:
    auth = headers.get("Authorization", "")
    token = auth[7:].strip() if auth.startswith("Bearer ") else ""
    if not token:
        return None
    with _db_lock:
        conn = _get_conn()
        try:
            row = conn.execute(
                """
                SELECT u.* FROM sessions s
                JOIN users u ON u.id = s.user_id
                WHERE s.token = ?
                """,
                (token,),
            ).fetchone()
            if row is None:
                return None
            return _serialize_user(conn, row)
        finally:
            conn.close()


def _increment_user_scan(user_id: int) -> Optional[dict]:
    today = _today_utc()
    with _db_lock:
        conn = _get_conn()
        try:
            row = conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
            if not row:
                return None
            current = row["scans_today"] if row["last_scan_date"] == today else 0
            conn.execute(
                "UPDATE users SET scans_today = ?, last_scan_date = ? WHERE id = ?",
                (current + 1, today, user_id),
            )
            conn.commit()
            updated = conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
            return _serialize_user(conn, updated)
        finally:
            conn.close()


def read_audit_history(limit: int = 25) -> list[dict]:
    if not AUDIT_LOG.exists():
        return []
    rows: list[dict] = []
    for line in AUDIT_LOG.read_text(encoding="utf-8").splitlines():
        s = line.strip()
        if not s:
            continue
        try:
            rows.append(json.loads(s))
        except json.JSONDecodeError:
            continue
    return list(reversed(rows[-limit:]))


def get_chart_meta() -> dict:
    if LATEST_CHART.exists():
        st = LATEST_CHART.stat()
        return {
            "exists": True,
            "mtime": int(st.st_mtime * 1000),
            "size_bytes": st.st_size,
            "url": f"/api/chart?v={int(st.st_mtime * 1000)}",
        }
    return {"exists": False, "mtime": 0, "size_bytes": 0, "url": None}


def get_analyses_list(limit: int = 25) -> list[dict]:
    with _db_lock:
        conn = _get_conn()
        try:
            rows = conn.execute(
                "SELECT * FROM analyses ORDER BY id DESC LIMIT ?",
                (limit,),
            ).fetchall()
            return [_serialize_analysis(r) for r in rows]
        finally:
            conn.close()


def archive_chart_file(source_path: Optional[Path] = None, b64_png: str = "", prefix: str = "chart") -> str:
    ts = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S")
    fn = f"{prefix}_{ts}_{secrets.token_hex(3)}.png"
    dest = UPLOADS_DIR / fn

    if b64_png:
        cleaned = b64_png.split(",", 1)[-1].strip()
        raw = base64.b64decode(cleaned)
        dest.write_bytes(raw)
        try:
            REPORT_DIR.mkdir(parents=True, exist_ok=True)
            LATEST_CHART.write_bytes(raw)
        except Exception:
            pass
        return fn

    src = source_path if (source_path and source_path.is_file()) else (LATEST_CHART if LATEST_CHART.is_file() else None)
    if src:
        shutil.copy2(src, dest)
        if src.resolve() != LATEST_CHART.resolve():
            try:
                REPORT_DIR.mkdir(parents=True, exist_ok=True)
                shutil.copy2(src, LATEST_CHART)
            except Exception:
                pass
        return fn
    return ""


def save_analysis_record(
    *,
    user_id: Optional[int],
    symbol: str,
    timeframe: str,
    source: str,
    decision: str,
    setup_grade: str,
    analysis_markdown: str,
    chart_filename: str,
    entry_price: Optional[float] = None,
    stop_loss: Optional[float] = None,
    take_profit: Optional[float] = None,
    metrics: Optional[dict] = None,
    conversation_id: str = "",
) -> dict:
    with _db_lock:
        conn = _get_conn()
        try:
            cur = conn.execute(
                """
                INSERT INTO analyses (
                    user_id, symbol, timeframe, source, decision, setup_grade,
                    entry_price, stop_loss, take_profit, analysis_markdown,
                    chart_filename, metrics_json, conversation_id, created_at
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    user_id,
                    symbol,
                    timeframe,
                    source,
                    decision,
                    setup_grade,
                    entry_price,
                    stop_loss,
                    take_profit,
                    analysis_markdown,
                    chart_filename,
                    json.dumps(metrics or {}, ensure_ascii=False),
                    conversation_id,
                    _now_iso(),
                ),
            )
            conn.commit()
            row = conn.execute("SELECT * FROM analyses WHERE id = ?", (cur.lastrowid,)).fetchone()
            return _serialize_analysis(row)
        finally:
            conn.close()


def run_live_scan(balance: float, risk: float) -> dict:
    safe_balance = max(100.0, min(10_000_000.0, float(balance)))
    safe_risk = max(0.1, min(2.0, float(risk)))

    with _scan_lock:
        proc = subprocess.run(
            [
                sys.executable,
                str(SCANNER_PY),
                "--balance",
                f"{safe_balance:.2f}",
                "--risk",
                f"{safe_risk:.2f}",
            ],
            cwd=str(SCANNER_DIR),
            capture_output=True,
            text=True,
            encoding="utf-8",
            timeout=90,
        )
        if proc.returncode != 0:
            raise RuntimeError(proc.stderr.strip() or proc.stdout.strip() or "Scanner failed")

        raw = proc.stdout.strip()
        start_idx = raw.find("{")
        if start_idx == -1:
            raise RuntimeError("Scanner did not return valid JSON")
        return json.loads(raw[start_idx:])


# =========================================================================
# Antigravity Trading Studio Bridge (Connect HTTP+JSON ConversationService)
# =========================================================================
def _antigravity_call(method: str, payload: dict) -> dict:
    ls_addr = _get_cfg("ANTIGRAVITY_LS_ADDRESS")
    csrf = _get_cfg("ANTIGRAVITY_CSRF_TOKEN")
    if not ls_addr or not csrf:
        raise RuntimeError("ANTIGRAVITY_UNAVAILABLE")

    url = f"http://{ls_addr}/product.v1.ConversationService/{method}"
    data = json.dumps(payload, ensure_ascii=False).encode("utf-8")
    req = urllib.request.Request(
        url,
        data=data,
        method="POST",
        headers={
            "Content-Type": "application/json",
            "Connect-Protocol-Version": "1",
            "x-antigravity-csrf-token": csrf,
        },
    )
    with urllib.request.urlopen(req, timeout=15) as resp:
        return json.loads(resp.read().decode("utf-8"))


def is_antigravity_connected() -> bool:
    return bool(_get_cfg("ANTIGRAVITY_LS_ADDRESS") and _get_cfg("ANTIGRAVITY_CSRF_TOKEN"))


def build_studio_prompt(job_id: str, symbol: str, timeframe: str, balance: float, risk: float, notes: str = "") -> str:
    callback_url = f"http://127.0.0.1:{SERVER_PORT}/api/studio/callback"
    extra_notes = f"\nملاحظات إضافية من المستخدم: {notes}" if notes else ""
    return f"""طلب تحليل فوري وارد من موقع التداول (Job ID: {job_id}).

المطلوب تنفيذه فوراً وبدون انتظار موافقة إضافية (PAPER_ONLY):
1. شغّل ماسح الذهب المعتمد داخل الاستوديو:
   `python "{SCANNER_PY}" --balance {balance:.2f} --risk {risk:.2f}`
   وتأكد من رسم الشارت الاحترافي المحدّث في:
   `{LATEST_CHART}`
   (يمكنك أيضاً تحسين الرسم وإضافة مناطق العرض/الطلب والترند ومستويات الدخول والوقف على الشارت إن لزم).
2. اكتب تحليلاً عربياً احترافياً ومختصراً ومنظماً لـ **{symbol}** على فريم **{timeframe}** يتضمن:
   - القرار النهائي (`LONG` / `SHORT` / `WAIT`) وتقييم الجودة (`A+` / `B` / `SKIP`)
   - قراءة الماكرو (`DXY`) وهيكلة الساعة (`EMA20` / `EMA100` / `ATR` / `RSI`)
   - خطة الصفقة الورقية (نقطة الدخول المرجعية، وقف الخسارة، التعادل `+1.5R`، الوقف المتحرك، وحجم اللوت)
   - بوابة المحلل المعاكس (أهم المخاطر والتحذيرات)
   واحفظه أيضاً في `{LATEST_MD}`.
3. أرسل التحليل وصورة الشارت مباشرة إلى موقع التداول عبر HTTP POST إلى:
   `{callback_url}`
   بصيغة JSON UTF-8 تحتوي الحقول التالية:
   {{
     "job_id": "{job_id}",
     "secret": "{CALLBACK_SECRET}",
     "symbol": "{symbol}",
     "timeframe": "{timeframe}",
     "decision": "LONG أو SHORT أو WAIT",
     "setup_grade": "A+ أو B أو SKIP",
     "entry_price": 0.0,
     "stop_loss": 0.0,
     "take_profit": 0.0,
     "analysis_markdown": "النص الكامل للتحليل بالعربية بصيغة Markdown",
     "chart_path": "{str(LATEST_CHART).replace(chr(92), chr(92)*2)}"
   }}
{extra_notes}
نفّذ الخطوات 1 و 2 و 3 الآن مباشرة وأكّد نجاح الإرسال للموقع."""


def trigger_antigravity_studio_job(
    *,
    user_id: Optional[int],
    symbol: str,
    timeframe: str,
    balance: float,
    risk: float,
    notes: str = "",
) -> dict:
    job_id = f"job_{datetime.now(timezone.utc).strftime('%Y%m%d_%H%M%S')}_{secrets.token_hex(3)}"
    chart_mtime_before = int(LATEST_CHART.stat().st_mtime * 1000) if LATEST_CHART.exists() else 0
    md_mtime_before = int(LATEST_MD.stat().st_mtime * 1000) if LATEST_MD.exists() else 0
    project_id = _get_cfg("TRADING_STUDIO_PROJECT_ID", DEFAULT_TRADING_PROJECT_ID)
    now = _now_iso()

    prompt = build_studio_prompt(job_id, symbol, timeframe, balance, risk, notes)

    conv_id = ""
    status = "running"
    status_msg = "تم تشغيل استوديو التداول في Antigravity — جاري جلب البيانات ورسم الشارت وكتابة التحليل..."

    try:
        res = _antigravity_call(
            "CreateConversation",
            {
                "projectId": project_id,
                "title": f"تحليل {symbol} ({timeframe}) — موقع التداول",
                "model": "flash",
                "tags": ["trading-studio", "web-dashboard"],
                "prompt": [{"text": prompt}],
            },
        )
        conv = res.get("conversation") or {}
        conv_id = str(conv.get("id") or "")
    except Exception as exc:
        # Clean fallback to local scanner.py if Antigravity LS isn't reachable
        result = run_live_scan(balance=balance, risk=risk)
        md_text = LATEST_MD.read_text(encoding="utf-8") if LATEST_MD.exists() else ""
        chart_fn = archive_chart_file(LATEST_CHART, prefix="scan")
        rp = result.get("risk_plan") or {}
        saved = save_analysis_record(
            user_id=user_id,
            symbol=symbol,
            timeframe=timeframe,
            source="scanner_v1_fallback",
            decision=str(result.get("final_decision", "WAIT")),
            setup_grade=str(result.get("setup_grade", "—")),
            analysis_markdown=md_text,
            chart_filename=chart_fn,
            entry_price=rp.get("entry_ref"),
            stop_loss=rp.get("initial_sl"),
            take_profit=rp.get("be_trigger_price"),
            metrics=result,
            conversation_id="",
        )
        with _db_lock:
            conn = _get_conn()
            try:
                conn.execute(
                    """
                    INSERT INTO studio_jobs (
                        id, user_id, symbol, timeframe, balance, risk_pct,
                        conversation_id, status, status_message,
                        chart_mtime_before, md_mtime_before, analysis_id,
                        error_message, created_at, updated_at
                    ) VALUES (?, ?, ?, ?, ?, ?, '', 'completed', ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        job_id,
                        user_id,
                        symbol,
                        timeframe,
                        balance,
                        risk,
                        "تم التحليل عبر الماسح المحلي (جسر Antigravity غير متصل حالياً)",
                        chart_mtime_before,
                        md_mtime_before,
                        saved["id"],
                        str(exc),
                        now,
                        now,
                    ),
                )
                conn.commit()
                row = conn.execute("SELECT * FROM studio_jobs WHERE id = ?", (job_id,)).fetchone()
                return _serialize_job(conn, row)
            finally:
                conn.close()

    with _db_lock:
        conn = _get_conn()
        try:
            conn.execute(
                """
                INSERT INTO studio_jobs (
                    id, user_id, symbol, timeframe, balance, risk_pct,
                    conversation_id, status, status_message,
                    chart_mtime_before, md_mtime_before, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    job_id,
                    user_id,
                    symbol,
                    timeframe,
                    balance,
                    risk,
                    conv_id,
                    status,
                    status_msg,
                    chart_mtime_before,
                    md_mtime_before,
                    now,
                    now,
                ),
            )
            conn.commit()
            row = conn.execute("SELECT * FROM studio_jobs WHERE id = ?", (job_id,)).fetchone()
            return _serialize_job(conn, row)
        finally:
            conn.close()


def poll_studio_job(job_id: str) -> Optional[dict]:
    with _db_lock:
        conn = _get_conn()
        try:
            row = conn.execute("SELECT * FROM studio_jobs WHERE id = ?", (job_id,)).fetchone()
            if not row:
                return None
            if row["status"] in ("completed", "failed"):
                return _serialize_job(conn, row)
            job_dict = dict(row)
        finally:
            conn.close()

    # Check Antigravity conversation runState if we have a conversation_id
    run_state = "RUN_STATE_RUNNING"
    if job_dict["conversation_id"] and is_antigravity_connected():
        try:
            conv_res = _antigravity_call("GetConversation", {"conversationId": job_dict["conversation_id"]})
            conv = conv_res.get("conversation") or conv_res
            run_state = (conv.get("state") or {}).get("runState") or "RUN_STATE_RUNNING"
        except Exception:
            pass

    # If conversation finished (IDLE) without calling /api/studio/callback, auto-harvest latest outputs
    if run_state == "RUN_STATE_IDLE":
        cur_chart_mtime = int(LATEST_CHART.stat().st_mtime * 1000) if LATEST_CHART.exists() else 0
        cur_md_mtime = int(LATEST_MD.stat().st_mtime * 1000) if LATEST_MD.exists() else 0
        history = read_audit_history(limit=1)
        latest_scan = history[0] if history else {}
        rp = (latest_scan.get("risk_plan") or {}) if isinstance(latest_scan, dict) else {}
        md_text = LATEST_MD.read_text(encoding="utf-8") if LATEST_MD.exists() else ""

        if cur_chart_mtime > job_dict["chart_mtime_before"] or cur_md_mtime > job_dict["md_mtime_before"] or md_text:
            chart_fn = archive_chart_file(LATEST_CHART, prefix="studio")
            saved = save_analysis_record(
                user_id=job_dict["user_id"],
                symbol=job_dict["symbol"],
                timeframe=job_dict["timeframe"],
                source="antigravity_studio",
                decision=str(latest_scan.get("final_decision", "WAIT")),
                setup_grade=str(latest_scan.get("setup_grade", "—")),
                analysis_markdown=md_text,
                chart_filename=chart_fn,
                entry_price=rp.get("entry_ref"),
                stop_loss=rp.get("initial_sl"),
                take_profit=rp.get("be_trigger_price"),
                metrics=latest_scan,
                conversation_id=job_dict["conversation_id"],
            )
            with _db_lock:
                conn = _get_conn()
                try:
                    conn.execute(
                        """
                        UPDATE studio_jobs
                        SET status = 'completed',
                            status_message = 'اكتمل التحليل ورسم الشارت من استوديو Antigravity بنجاح',
                            analysis_id = ?,
                            updated_at = ?
                        WHERE id = ?
                        """,
                        (saved["id"], _now_iso(), job_id),
                    )
                    conn.commit()
                    row = conn.execute("SELECT * FROM studio_jobs WHERE id = ?", (job_id,)).fetchone()
                    return _serialize_job(conn, row)
                finally:
                    conn.close()

    with _db_lock:
        conn = _get_conn()
        try:
            row = conn.execute("SELECT * FROM studio_jobs WHERE id = ?", (job_id,)).fetchone()
            return _serialize_job(conn, row) if row else None
        finally:
            conn.close()


def _strip_pro_fields_for_free(scan: Optional[dict], user: Optional[dict]) -> Optional[dict]:
    if not scan:
        return scan
    plan = (user or {}).get("plan", "free")
    if plan in ("pro", "elite"):
        return scan
    sanitized = dict(scan)
    sanitized["risk_plan"] = None
    return sanitized


def _strip_history_for_free(history: list[dict], user: Optional[dict]) -> list[dict]:
    plan = (user or {}).get("plan", "free")
    if plan in ("pro", "elite"):
        return history
    return [_strip_pro_fields_for_free(item, user) or item for item in history]


def _ensure_demo_user(conn: sqlite3.Connection) -> sqlite3.Row:
    row = conn.execute("SELECT * FROM users WHERE email = ?", ("demo@goldv1.app",)).fetchone()
    if row is None:
        conn.execute(
            """
            INSERT INTO users (full_name, email, password_hash, plan, billing_cycle, created_at)
            VALUES (?, ?, ?, 'pro', 'monthly', ?)
            """,
            ("حمزة الكركي (حساب تجريبي)", "demo@goldv1.app", _hash_password("demo1234"), _now_iso()),
        )
        conn.commit()
        row = conn.execute("SELECT * FROM users WHERE email = ?", ("demo@goldv1.app",)).fetchone()
    return row


class DashboardHandler(BaseHTTPRequestHandler):
    def log_message(self, format: str, *args) -> None:
        return

    def _read_json_body(self) -> dict:
        raw_len = self.headers.get("Content-Length", "0")
        length = int(raw_len)
        if length < 0 or length > 10 * 1024 * 1024:
            raise ValueError("Invalid request body size")
        raw = self.rfile.read(length).decode("utf-8") if length > 0 else "{}"
        parsed = json.loads(raw or "{}")
        if not isinstance(parsed, dict):
            raise ValueError("JSON body must be an object")
        return parsed

    def _send_json(self, status: int, payload: object) -> None:
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_OPTIONS(self) -> None:
        self.send_response(204)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, Authorization")
        self.end_headers()

    def do_GET(self) -> None:
        parsed = urlparse(self.path)
        path = parsed.path

        if path == "/health":
            self._send_json(
                200,
                {
                    "ok": True,
                    "service": "gold-v1-dashboard",
                    "db_exists": DB_PATH.exists(),
                    "antigravity_bridge": is_antigravity_connected(),
                    "time_utc": _now_iso(),
                },
            )
            return

        if path == "/api/auth/me":
            user = _get_auth_user(self.headers)
            if not user:
                self._send_json(401, {"ok": False, "error": "Unauthorized"})
                return
            self._send_json(200, {"ok": True, "user": user})
            return

        if path == "/api/latest":
            user = _get_auth_user(self.headers)
            history = _strip_history_for_free(read_audit_history(limit=25), user)
            latest = history[0] if history else None
            analyses = get_analyses_list(limit=25)
            latest_analysis = analyses[0] if analyses else None
            self._send_json(
                200,
                {
                    "latest": latest,
                    "history": history,
                    "chart": get_chart_meta(),
                    "report_exists": LATEST_MD.exists(),
                    "report_markdown": LATEST_MD.read_text(encoding="utf-8") if LATEST_MD.exists() else "",
                    "latest_analysis": latest_analysis,
                    "analyses": analyses,
                    "antigravity_connected": is_antigravity_connected(),
                },
            )
            return

        if path == "/api/analyses":
            self._send_json(200, {"ok": True, "analyses": get_analyses_list(limit=50)})
            return

        if path.startswith("/api/studio/jobs/"):
            user = _get_auth_user(self.headers)
            if not user:
                self._send_json(401, {"ok": False, "error": "يرجى تسجيل الدخول أولاً."})
                return
            job_id = path.split("/api/studio/jobs/", 1)[1].strip("/")
            job = poll_studio_job(job_id)
            if not job:
                self._send_json(404, {"ok": False, "error": "Job not found"})
                return
            self._send_json(200, {"ok": True, "job": job})
            return

        if path == "/api/history":
            user = _get_auth_user(self.headers)
            self._send_json(200, {"history": _strip_history_for_free(read_audit_history(limit=50), user)})
            return

        if path == "/api/chart":
            if not LATEST_CHART.exists():
                self._send_json(404, {"error": "Chart not generated yet"})
                return
            data = LATEST_CHART.read_bytes()
            self.send_response(200)
            self.send_header("Content-Type", "image/png")
            self.send_header("Cache-Control", "no-store, max-age=0")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)
            return

        if path.startswith("/api/charts/"):
            fn = path.split("/api/charts/", 1)[1].strip("/")
            if "/" in fn or "\\" in fn or ".." in fn or not fn.endswith(".png"):
                self._send_json(400, {"error": "Invalid chart filename"})
                return
            target = (UPLOADS_DIR / fn).resolve()
            if not target.is_relative_to(UPLOADS_DIR.resolve()) or not target.is_file():
                self._send_json(404, {"error": "Archived chart not found"})
                return
            data = target.read_bytes()
            self.send_response(200)
            self.send_header("Content-Type", "image/png")
            self.send_header("Cache-Control", "public, max-age=3600")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)
            return

        if path == "/api/report":
            if not LATEST_MD.exists():
                self._send_json(404, {"error": "Report not found"})
                return
            self._send_json(200, {"markdown": LATEST_MD.read_text(encoding="utf-8")})
            return

        # Serve built frontend static files
        rel = path.lstrip("/") or "index.html"
        target = (DIST_DIR / rel).resolve()
        if not target.is_relative_to(DIST_DIR.resolve()) or not target.is_file():
            target = DIST_DIR / "index.html"

        if not target.is_file():
            self._send_json(503, {"error": "Frontend not built yet. Run npm run build."})
            return

        mime, _ = mimetypes.guess_type(str(target))
        data = target.read_bytes()
        self.send_response(200)
        self.send_header("Content-Type", mime or "application/octet-stream")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_POST(self) -> None:
        parsed = urlparse(self.path)
        path = parsed.path

        try:
            body = self._read_json_body()
        except Exception:
            self._send_json(400, {"ok": False, "error": "Invalid JSON body"})
            return

        # ── Auth: Register ──
        if path == "/api/auth/register":
            full_name = str(body.get("full_name", "")).strip()
            email = str(body.get("email", "")).strip().lower()
            password = str(body.get("password", ""))
            # Always start new registrations on free plan (prevent self-elevating to paid tiers)
            plan = "free"

            if len(full_name) < 2:
                self._send_json(400, {"ok": False, "error": "الرجاء إدخال الاسم الكامل."})
                return
            if "@" not in email or "." not in email:
                self._send_json(400, {"ok": False, "error": "الرجاء إدخال بريد إلكتروني صحيح."})
                return
            if len(password) < 6:
                self._send_json(400, {"ok": False, "error": "كلمة المرور يجب أن تكون 6 أحرف على الأقل."})
                return

            with _db_lock:
                conn = _get_conn()
                try:
                    exists = conn.execute("SELECT id FROM users WHERE email = ?", (email,)).fetchone()
                    if exists:
                        self._send_json(409, {"ok": False, "error": "هذا البريد الإلكتروني مسجّل مسبقاً."})
                        return
                    cur = conn.execute(
                        """
                        INSERT INTO users (full_name, email, password_hash, plan, billing_cycle, created_at)
                        VALUES (?, ?, ?, ?, 'monthly', ?)
                        """,
                        (full_name, email, _hash_password(password), plan, _now_iso()),
                    )
                    user_id = cur.lastrowid
                    token = secrets.token_urlsafe(32)
                    conn.execute(
                        "INSERT INTO sessions (token, user_id, created_at) VALUES (?, ?, ?)",
                        (token, user_id, _now_iso()),
                    )
                    conn.commit()
                    row = conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
                    self._send_json(201, {"ok": True, "token": token, "user": _serialize_user(conn, row)})
                finally:
                    conn.close()
            return

        # ── Auth: Login ──
        if path == "/api/auth/login":
            email = str(body.get("email", "")).strip().lower()
            password = str(body.get("password", ""))

            with _db_lock:
                conn = _get_conn()
                try:
                    row = conn.execute("SELECT * FROM users WHERE email = ?", (email,)).fetchone()
                    if not row or not _verify_password(password, row["password_hash"]):
                        self._send_json(401, {"ok": False, "error": "البريد الإلكتروني أو كلمة المرور غير صحيحة."})
                        return
                    token = secrets.token_urlsafe(32)
                    conn.execute(
                        "INSERT INTO sessions (token, user_id, created_at) VALUES (?, ?, ?)",
                        (token, row["id"], _now_iso()),
                    )
                    conn.commit()
                    self._send_json(200, {"ok": True, "token": token, "user": _serialize_user(conn, row)})
                finally:
                    conn.close()
            return

        # ── Auth: One-click Demo Login ──
        if path == "/api/auth/demo":
            with _db_lock:
                conn = _get_conn()
                try:
                    row = _ensure_demo_user(conn)
                    token = secrets.token_urlsafe(32)
                    conn.execute(
                        "INSERT INTO sessions (token, user_id, created_at) VALUES (?, ?, ?)",
                        (token, row["id"], _now_iso()),
                    )
                    conn.commit()
                    self._send_json(200, {"ok": True, "token": token, "user": _serialize_user(conn, row)})
                finally:
                    conn.close()
            return

        # ── Auth: Logout ──
        if path == "/api/auth/logout":
            auth = self.headers.get("Authorization", "")
            token = auth[7:].strip() if auth.startswith("Bearer ") else ""
            if token:
                with _db_lock:
                    conn = _get_conn()
                    try:
                        conn.execute("DELETE FROM sessions WHERE token = ?", (token,))
                        conn.commit()
                    finally:
                        conn.close()
            self._send_json(200, {"ok": True})
            return

        # ── Subscription Upgrade / Plan Switch ──
        if path == "/api/subscription/upgrade":
            user = _get_auth_user(self.headers)
            if not user:
                self._send_json(401, {"ok": False, "error": "يرجى تسجيل الدخول أولاً."})
                return

            plan = str(body.get("plan", "")).strip().lower()
            billing_cycle = str(body.get("billing_cycle", "monthly")).strip().lower()
            if plan not in PLANS:
                self._send_json(400, {"ok": False, "error": "الباقة المختارة غير صالحة."})
                return
            if billing_cycle not in ("monthly", "yearly"):
                billing_cycle = "monthly"

            plan_meta = PLANS[plan]
            amount = plan_meta["yearly_usd"] if billing_cycle == "yearly" else plan_meta["monthly_usd"]

            with _db_lock:
                conn = _get_conn()
                try:
                    conn.execute(
                        "UPDATE users SET plan = ?, billing_cycle = ? WHERE id = ?",
                        (plan, billing_cycle, user["id"]),
                    )
                    if amount > 0:
                        conn.execute(
                            """
                            INSERT INTO invoices (user_id, plan, billing_cycle, amount_usd, status, created_at)
                            VALUES (?, ?, ?, ?, 'Paid (Sandbox)', ?)
                            """,
                            (user["id"], plan, billing_cycle, amount, _now_iso()),
                        )
                    conn.commit()
                    row = conn.execute("SELECT * FROM users WHERE id = ?", (user["id"],)).fetchone()
                    self._send_json(200, {"ok": True, "user": _serialize_user(conn, row)})
                finally:
                    conn.close()
            return

        # ── Antigravity Trading Studio Trigger ("تحليل") ──
        if path == "/api/studio/analyze":
            user = _get_auth_user(self.headers)
            if not user:
                self._send_json(401, {"ok": False, "error": "يرجى تسجيل الدخول أولاً لتشغيل التحليل."})
                return
            if user["scans_today"] >= user["daily_scan_limit"]:
                self._send_json(
                    403,
                    {
                        "ok": False,
                        "error": "وصلت للحد اليومي للباقة المجانية (3 تحليلات يومياً). قم بالترقية إلى Pro لتحليلات غير محدودة.",
                    },
                )
                return

            try:
                raw_balance = float(body.get("balance", 10000.0))
                raw_risk = float(body.get("risk", 1.0))
                if not math.isfinite(raw_balance) or not math.isfinite(raw_risk):
                    self._send_json(400, {"ok": False, "error": "قيم الرصيد والمخاطرة يجب أن تكون أرقاماً صالحة."})
                    return
                balance = max(100.0, min(10_000_000.0, raw_balance))
                risk = max(0.1, min(2.0, raw_risk))
                symbol = str(body.get("symbol", "XAUUSD")).strip().upper()[:16] or "XAUUSD"
                timeframe = str(body.get("timeframe", "1H")).strip().upper()[:8] or "1H"
                notes = str(body.get("notes", "")).strip()[:400]

                job = trigger_antigravity_studio_job(
                    user_id=user["id"],
                    symbol=symbol,
                    timeframe=timeframe,
                    balance=balance,
                    risk=risk,
                    notes=notes,
                )
                updated_user = _increment_user_scan(user["id"])
                self._send_json(202, {"ok": True, "job": job, "user": updated_user})
            except (TypeError, ValueError):
                self._send_json(400, {"ok": False, "error": "قيم الرصيد والمخاطرة غير صالحة."})
            except Exception as exc:
                self._send_json(500, {"ok": False, "error": str(exc)})
            return

        # ── Antigravity Trading Studio Callback (Receives Drawn Chart + Analysis) ──
        if path == "/api/studio/callback":
            provided_secret = str(body.get("secret", "")).strip()
            if not hmac.compare_digest(provided_secret, CALLBACK_SECRET):
                self._send_json(403, {"ok": False, "error": "Invalid callback secret"})
                return

            job_id = str(body.get("job_id", "")).strip()
            symbol = str(body.get("symbol", "XAUUSD")).strip().upper() or "XAUUSD"
            timeframe = str(body.get("timeframe", "1H")).strip().upper() or "1H"
            decision = str(body.get("decision", "WAIT")).strip().upper() or "WAIT"
            setup_grade = str(body.get("setup_grade", "—")).strip() or "—"
            analysis_md = str(body.get("analysis_markdown", "")).strip()
            chart_path_str = str(body.get("chart_path", "")).strip()
            chart_b64 = str(body.get("chart_base64", "")).strip()

            def _opt_float(val) -> Optional[float]:
                try:
                    return float(val) if val is not None and val != "" else None
                except (TypeError, ValueError):
                    return None

            entry_price = _opt_float(body.get("entry_price"))
            stop_loss = _opt_float(body.get("stop_loss"))
            take_profit = _opt_float(body.get("take_profit"))

            chart_src = LATEST_CHART
            if chart_path_str:
                candidate = Path(chart_path_str).resolve()
                allowed_roots = [REPORT_DIR.resolve(), UPLOADS_DIR.resolve(), APP_DIR.resolve()]
                if candidate.suffix.lower() == ".png" and any(candidate.is_relative_to(r) for r in allowed_roots):
                    chart_src = candidate
            chart_fn = archive_chart_file(source_path=chart_src, b64_png=chart_b64, prefix="studio")

            if analysis_md:
                try:
                    REPORT_DIR.mkdir(parents=True, exist_ok=True)
                    LATEST_MD.write_text(analysis_md, encoding="utf-8")
                except Exception:
                    pass

            user_id = None
            conv_id = ""
            if job_id:
                with _db_lock:
                    conn = _get_conn()
                    try:
                        jrow = conn.execute("SELECT user_id, conversation_id FROM studio_jobs WHERE id = ?", (job_id,)).fetchone()
                        if jrow:
                            user_id = jrow["user_id"]
                            conv_id = jrow["conversation_id"]
                    finally:
                        conn.close()

            history = read_audit_history(limit=1)
            latest_scan = history[0] if history else {}

            saved = save_analysis_record(
                user_id=user_id,
                symbol=symbol,
                timeframe=timeframe,
                source="antigravity_studio",
                decision=decision,
                setup_grade=setup_grade,
                analysis_markdown=analysis_md,
                chart_filename=chart_fn,
                entry_price=entry_price,
                stop_loss=stop_loss,
                take_profit=take_profit,
                metrics=latest_scan,
                conversation_id=conv_id,
            )

            if job_id:
                with _db_lock:
                    conn = _get_conn()
                    try:
                        conn.execute(
                            """
                            UPDATE studio_jobs
                            SET status = 'completed',
                                status_message = 'وصل التحليل والشارت المرسوم من استوديو Antigravity',
                                analysis_id = ?,
                                updated_at = ?
                            WHERE id = ?
                            """,
                            (saved["id"], _now_iso(), job_id),
                        )
                        conn.commit()
                    finally:
                        conn.close()

            self._send_json(200, {"ok": True, "analysis": saved})
            return

        # ── Live Gold V1 Quick Scan (with Plan Quota Check & DB Archive) ──
        if path == "/api/scan":
            user = _get_auth_user(self.headers)
            if not user:
                self._send_json(401, {"ok": False, "error": "يرجى تسجيل الدخول أولاً لتشغيل الفحص."})
                return
            if user["scans_today"] >= user["daily_scan_limit"]:
                self._send_json(
                    403,
                    {
                        "ok": False,
                        "error": "وصلت للحد اليومي للباقة المجانية (3 فحوصات يومياً). قم بالترقية إلى Pro لفحوصات غير محدودة.",
                    },
                )
                return

            try:
                balance = float(body.get("balance", 10000.0))
                risk = float(body.get("risk", 1.0))
                if not math.isfinite(balance) or not math.isfinite(risk):
                    self._send_json(400, {"ok": False, "error": "قيم الرصيد والمخاطرة يجب أن تكون أرقاماً صالحة."})
                    return
                result = run_live_scan(balance=balance, risk=risk)
                history = _strip_history_for_free(read_audit_history(limit=25), user)

                md_text = LATEST_MD.read_text(encoding="utf-8") if LATEST_MD.exists() else ""
                chart_fn = archive_chart_file(LATEST_CHART, prefix="scan")
                rp = result.get("risk_plan") or {}
                saved = save_analysis_record(
                    user_id=user["id"],
                    symbol="XAUUSD",
                    timeframe="1H",
                    source="scanner_v1",
                    decision=str(result.get("final_decision", "WAIT")),
                    setup_grade=str(result.get("setup_grade", "—")),
                    analysis_markdown=md_text,
                    chart_filename=chart_fn,
                    entry_price=rp.get("entry_ref"),
                    stop_loss=rp.get("initial_sl"),
                    take_profit=rp.get("be_trigger_price"),
                    metrics=result,
                )

                updated_user = _increment_user_scan(user["id"])

                self._send_json(
                    200,
                    {
                        "ok": True,
                        "latest": _strip_pro_fields_for_free(result, user),
                        "history": history,
                        "chart": get_chart_meta(),
                        "report_markdown": md_text,
                        "latest_analysis": saved,
                        "analyses": get_analyses_list(limit=25),
                        "user": updated_user,
                    },
                )
            except (TypeError, ValueError):
                self._send_json(400, {"ok": False, "error": "قيم الرصيد والمخاطرة غير صالحة."})
            except Exception as exc:
                self._send_json(500, {"ok": False, "error": str(exc)})
            return

        self._send_json(404, {"error": "Unknown endpoint"})


def main() -> None:
    init_db()
    server = ThreadingHTTPServer(("127.0.0.1", SERVER_PORT), DashboardHandler)
    bridge_state = "CONNECTED" if is_antigravity_connected() else "LOCAL_FALLBACK"
    print(f"Gold V1 Dashboard running at http://127.0.0.1:{SERVER_PORT} [Antigravity Bridge: {bridge_state}]", flush=True)
    server.serve_forever()


if __name__ == "__main__":
    main()
