export type PlanId = 'free' | 'pro' | 'elite';
export type BillingCycle = 'monthly' | 'yearly';

export interface InvoiceRecord {
  id: number;
  plan: PlanId;
  billing_cycle: BillingCycle;
  amount_usd: number;
  status: string;
  created_at: string;
}

export interface UserProfile {
  id: number;
  full_name: string;
  email: string;
  plan: PlanId;
  plan_name_ar: string;
  billing_cycle: BillingCycle;
  scans_today: number;
  daily_scan_limit: number;
  poll_seconds: number;
  created_at: string;
  invoices: InvoiceRecord[];
}

export interface RiskPlan {
  account_balance_usd: number;
  risk_pct: number;
  risk_usd: number;
  entry_ref: number;
  initial_sl: number;
  sl_distance_usd: number;
  be_trigger_price: number;
  trail_distance_usd: number;
  est_friction_usd: number;
  position_oz: number;
  position_lots_100oz: number;
}

export interface ScanResult {
  scan_time_utc: string;
  execution_mode: string;
  data_source: string;
  last_bar_utc: string;
  data_age_hours: number;
  market_likely_closed: boolean;
  last_close: number;
  ema20: number;
  ema100: number;
  h1_atr14: number;
  h1_rsi14: number;
  dxy_prev_close: number;
  dxy_prev_sma20: number;
  dxy_macro_bias: string;
  h1_structure_bias: string;
  in_active_session: boolean;
  raw_signal: 'LONG' | 'SHORT' | 'WAIT' | string;
  final_decision: 'LONG' | 'SHORT' | 'WAIT' | 'BLOCKED_FAIL_CLOSED' | string;
  setup_grade: 'A+' | 'B' | 'SKIP' | string;
  distance_to_ema20_usd: number;
  devils_advocate_warnings: string[];
  risk_plan: RiskPlan | null;
}

export interface ChartMeta {
  exists: boolean;
  mtime: number;
  size_bytes: number;
  url: string | null;
}

export interface SavedAnalysis {
  id: number;
  user_id: number | null;
  symbol: string;
  timeframe: string;
  source: 'antigravity_studio' | 'scanner_v1' | 'scanner_v1_fallback' | string;
  decision: string;
  setup_grade: string;
  entry_price: number | null;
  stop_loss: number | null;
  take_profit: number | null;
  analysis_markdown: string;
  chart_filename: string;
  chart_url: string;
  conversation_id: string;
  created_at: string;
}

export interface StudioJob {
  id: string;
  symbol: string;
  timeframe: string;
  balance: number;
  risk_pct: number;
  conversation_id: string;
  status: 'queued' | 'running' | 'completed' | 'failed';
  status_message: string;
  analysis_id: number | null;
  analysis: SavedAnalysis | null;
  error_message: string;
  created_at: string;
  updated_at: string;
}

export interface DashboardPayload {
  latest: ScanResult | null;
  history: ScanResult[];
  chart: ChartMeta;
  report_markdown?: string;
  latest_analysis?: SavedAnalysis | null;
  analyses?: SavedAnalysis[];
  antigravity_connected?: boolean;
  user?: UserProfile | null;
  report_exists?: boolean;
  ok?: boolean;
  error?: string;
}
