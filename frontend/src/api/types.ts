import type { AccountStatus, BillingCycle, PaymentKind, SubscriptionStatus, UserRole } from '../constants/backend';

export interface Message {
  success: boolean;
  message: string;
}

export interface PageMeta {
  page: number;
  page_size: number;
  total: number;
  total_pages: number;
  has_next: boolean;
  has_prev: boolean;
}

export interface Page<T> {
  items: T[];
  meta: PageMeta;
}

export interface PageParams {
  page?: number;
  page_size?: number;
  sort?: string;
  q?: string;
}

export interface UserRegister {
  full_name: string;
  email: string;
  password: string;
  confirm_password: string;
  dob?: string | null;
  contact_no?: string | null;
  address?: string | null;
  country?: string | null;
  preferred_currency?: string | null;
  timezone?: string | null;
  accept_terms: boolean;
}

export interface RegistrationResponse {
  success: boolean;
  message: string;
  user_id: string;
  email: string;
  email_sent: boolean;
  email_delivery: string;
  verification_required: boolean;
}

export interface LoginRequest {
  identifier: string;
  password: string;
  mfa_code?: string;
  remember_me?: boolean;
  device_label?: string;
}

export interface UserOut {
  id: number;
  user_id: string;
  full_name: string;
  email: string;
  role: UserRole | string;
  account_status: AccountStatus | string;
  status_reason?: string | null;
  email_verified: boolean;
  mfa_enabled: boolean;
  must_change_password: boolean;
  contact_no?: string | null;
  address?: string | null;
  dob?: string | null;
  country?: string | null;
  avatar_url?: string | null;
  last_login_at?: string | null;
  last_seen_at?: string | null;
  created_at: string;
  preferred_currency?: string | null;
  timezone?: string | null;
  locale?: string | null;
  theme?: 'light' | 'dark' | 'system' | string | null;
}

export interface TokenPair {
  access_token: string;
  token_type: 'bearer' | string;
  expires_in: number;
  session_id: string;
  user: UserOut;
  mfa_required?: boolean;
}

export interface MfaChallenge {
  mfa_required: true;
  challenge_token?: string;
  message: string;
}

export interface SessionOut {
  session_id: string;
  device_label?: string | null;
  user_agent?: string | null;
  ip_address?: string | null;
  location_hint?: string | null;
  created_at: string;
  last_used_at?: string | null;
  expires_at: string;
  is_current: boolean;
  is_admin_session: boolean;
}

export interface PasswordStrengthOut {
  score: number;
  valid: boolean;
  message: string;
  suggestions: string[];
}

export interface PreferencesOut {
  currency: string;
  timezone: string;
  locale: string;
  theme: 'light' | 'dark' | 'system' | string;
  date_format: string;
  week_start: number;
  monthly_budget_cap?: number | null;
  default_reminder_days: string;
}

export type PreferencesUpdate = Partial<PreferencesOut>;

export interface NotificationPrefsOut {
  email_renewals: boolean;
  email_security: boolean;
  email_budget: boolean;
  email_monthly_digest: boolean;
  email_broadcasts: boolean;
  inapp_renewals: boolean;
  inapp_price_changes: boolean;
  inapp_trials: boolean;
  quiet_hours_start?: number | null;
  quiet_hours_end?: number | null;
}

export type NotificationPrefsUpdate = Partial<NotificationPrefsOut>;

export interface CategoryOut {
  id: number;
  name: string;
  slug: string;
  description?: string | null;
  icon: string;
  color_hex: string;
  is_active: boolean;
  is_system: boolean;
  sort_order: number;
  subscriptions_count?: number;
  monthly_total?: number;
}

export interface CategoryCreate {
  name: string;
  description?: string | null;
  icon?: string;
  color_hex?: string;
  is_active?: boolean;
  sort_order?: number;
}

export type CategoryUpdate = Partial<CategoryCreate>;

export interface PaymentMethodBrief {
  id: number;
  kind: PaymentKind | string;
  label: string;
  masked_identifier: string;
  last4: string;
  color_hex?: string | null;
  provider?: string | null;
  network?: string | null;
  bank_name?: string | null;
}

export interface SubscriptionCreate {
  name: string;
  provider?: string | null;
  logo_url?: string | null;
  website?: string | null;
  category_id: number;
  account_type?: 'Personal' | 'Business' | 'Family';
  associated_email?: string | null;
  username?: string | null;
  associated_contact?: string | null;
  account_reference?: string | null;
  notes?: string | null;
  plan_type: string;
  cost: number;
  currency?: string;
  billing_cycle: BillingCycle | string;
  purchased_date: string;
  next_billing_date: string;
  end_date?: string | null;
  is_trial?: boolean;
  trial_end_date?: string | null;
  post_trial_cost?: number | null;
  auto_renewal?: boolean;
  reminder_enabled?: boolean;
  reminder_days?: string;
  payment_method_id?: number | null;
  status?: SubscriptionStatus | string;
  usage_rating?: number | null;
}

export type SubscriptionUpdate = Partial<Omit<SubscriptionCreate, 'category_id'>> & {
  category_id?: number | null;
  price_change_note?: string | null;
};

export interface SubscriptionOut {
  id: number;
  name: string;
  provider?: string | null;
  logo_url?: string | null;
  website?: string | null;
  category_id: number;
  category: CategoryOut;
  account_type: string;
  associated_email?: string | null;
  username?: string | null;
  associated_contact?: string | null;
  account_reference?: string | null;
  notes?: string | null;
  plan_type: string;
  cost: number;
  currency: string;
  billing_cycle: BillingCycle | string;
  purchased_date: string;
  next_billing_date: string;
  last_billed_date?: string | null;
  end_date?: string | null;
  is_trial: boolean;
  trial_end_date?: string | null;
  post_trial_cost?: number | null;
  auto_renewal: boolean;
  reminder_enabled: boolean;
  reminder_days: string;
  status: SubscriptionStatus | string;
  status_changed_at?: string | null;
  is_shared: boolean;
  usage_rating?: number | null;
  last_used_at?: string | null;
  payment_method_id?: number | null;
  payment_method?: PaymentMethodBrief | null;
  created_at: string;
  updated_at: string;
  monthly_cost: number;
  yearly_cost: number;
  days_until_renewal?: number | null;
  tenure_months: number;
  total_paid: number;
  price_changed_recently: boolean;
}

export interface PriceHistoryOut { id: number; old_cost?: number | null; new_cost: number; currency: string; effective_from: string; note?: string | null; created_at: string; }
export interface BillingEventOut { id: number; event_type: string; amount: number; currency: string; billed_on: string; period_start?: string | null; period_end?: string | null; source: string; note?: string | null; }
export interface ShareOut { id: number; member_user_id?: number | null; member_name: string; member_email?: string | null; share_percent: number; share_amount?: number | null; is_payer: boolean; settled: boolean; }
export interface ShareCreate { member_name: string; member_email?: string | null; share_percent: number; is_payer?: boolean; }
export interface SubscriptionDetailOut extends SubscriptionOut { price_history: PriceHistoryOut[]; billing_events: BillingEventOut[]; shares: ShareOut[]; }

export interface SubscriptionStats {
  total: number; active: number; trial: number; paused: number; expired: number; cancelled: number;
  monthly_total: number; yearly_total: number; by_category: unknown[]; by_cycle: unknown[]; by_payment_kind: unknown[]; currency: string;
}

export interface CalendarOut { month: string; currency: string; total: number; days: { date: string; total: number; items: unknown[] }[]; }

export interface BudgetOut { id: number; category_id?: number | null; category?: CategoryOut | null; period: 'monthly' | 'yearly' | string; limit_amount: number; currency: string; alert_threshold_pct: number; is_active: boolean; spent: number; used_pct: number; remaining: number; status: string; }
export interface BudgetCreate { category_id?: number | null; period?: 'monthly' | 'yearly'; limit_amount: number; currency?: string; alert_threshold_pct?: number; }
export type BudgetUpdate = Partial<BudgetCreate> & { is_active?: boolean };

export interface PaymentMethodBase { id: number; kind: PaymentKind | string; label: string; masked_identifier: string; last4: string; is_default: boolean; is_active: boolean; color_hex?: string | null; created_at: string; updated_at: string; subscriptions_count: number; }
export interface BankCreate { label?: string | null; bank_name: string; branch_name?: string | null; account_holder?: string | null; account_number: string; routing_number?: string | null; swift_code?: string | null; is_default?: boolean; color_hex?: string | null; }
export type BankUpdate = Partial<Omit<BankCreate, 'account_number'>>;
export interface BankOut extends PaymentMethodBase { bank_name: string; branch_name?: string | null; account_holder?: string | null; masked_routing?: string | null; swift_code?: string | null; }
export interface CardCreate { label: string; network: string; card_category?: 'Credit' | 'Debit' | 'Prepaid'; issuer_bank?: string | null; card_holder?: string | null; card_number: string; cvc?: string | null; expiry: string; is_default?: boolean; color_hex?: string | null; }
export type CardUpdate = Partial<Pick<CardCreate, 'label' | 'card_holder' | 'issuer_bank' | 'expiry' | 'is_default' | 'color_hex'>>;
export interface CardOut extends PaymentMethodBase { network: string; card_category: string; issuer_bank?: string | null; card_holder?: string | null; expiry: string; is_expired: boolean; expires_soon: boolean; }
export interface MobileCreate { label?: string | null; provider: string; account_type?: 'Personal' | 'Merchant' | 'Agent'; mobile_number: string; is_default?: boolean; color_hex?: string | null; }
export type MobileUpdate = Partial<Pick<MobileCreate, 'label' | 'account_type' | 'is_default' | 'color_hex'>>;
export interface MobileOut extends PaymentMethodBase { provider: string; account_type: string; }
export interface WalletOverview { banks: BankOut[]; cards: CardOut[]; mobile: MobileOut[]; total_methods: number; default_method_id?: number | null; monthly_by_method: unknown[]; }
export interface RevealOut { kind: string; full_identifier: string; expires_in_seconds: number; }

export interface NotificationOut { id: number; subscription_id?: number | null; category: string; priority: string; title: string; message: string; action_url?: string | null; is_read: boolean; read_at?: string | null; created_at: string; }
export interface UnreadSummary { total_unread: number; by_category: Record<string, number>; latest?: NotificationOut | null; }
export interface BroadcastOut { id: number; title: string; message: string; audience?: string; severity: string; action_url?: string | null; send_email?: boolean; scheduled_for?: string | null; sent_at?: string | null; expires_at?: string | null; is_pinned?: boolean; recipient_count?: number; read_count?: number; created_at: string; created_by_name?: string | null; }

export interface ReportFilters { report_type?: string; format?: 'pdf' | 'csv' | 'xlsx' | 'json' | string; period?: string; start?: string; end?: string; status?: string; category_id?: number; subscription_id?: number; payment_kind?: string; currency?: string; }
export interface AnalyticsResponse { period: string; currency: string; kpis: Record<string, unknown>; spending_over_time?: unknown[]; spending_by_category?: unknown[]; billing_cycle_distribution?: unknown[]; payment_source_distribution?: unknown[]; [key: string]: unknown; }
export interface SmartSavingsResponse { [key: string]: unknown; }

export interface MetricCard { key: string; label: string; value: number | string; delta_pct?: number | null; trend?: string | null; format: 'int' | 'money' | 'pct' | string; }
export interface AdminDashboardMetrics { generated_at: string; currency: string; cards: MetricCard[]; totals: Record<string, unknown>; }
export interface AdminDashboardCharts { user_growth: unknown[]; user_growth_daily?: unknown[]; user_growth_weekly?: unknown[]; user_growth_monthly?: unknown[]; active_users_trend?: { dau: number; wau: number; mau: number; history: unknown[] }; subscription_growth: unknown[]; revenue_tracked: unknown[]; category_distribution: unknown[]; payment_kind_distribution: unknown[]; status_distribution: unknown[]; security_by_day: unknown[]; top_services: unknown[]; }
export interface AdminUserRow { id: number; user_id: string; full_name: string; email: string; role: string; account_status: string; email_verified: boolean; mfa_enabled: boolean; country?: string | null; avatar_url?: string | null; created_at: string; last_login_at?: string | null; last_seen_at?: string | null; subscriptions_count: number; monthly_spend: number; payment_methods_count: number; active_sessions: number; failed_login_attempts: number; is_locked: boolean; }
export interface AdminUserDetail { user: UserOut; stats: Record<string, unknown>; subscriptions: SubscriptionDetailOut[]; payment_methods: PaymentMethodBrief[] | unknown[]; sessions: SessionOut[]; recent_notifications: NotificationOut[]; recent_audit: AuditLogOut[]; security_events: SecurityEventOut[]; budgets: BudgetOut[]; }
export interface AdminUserCreate { full_name: string; email: string; password: string; role?: 'USER' | 'ADMIN' | 'SUPER_ADMIN'; send_welcome_email?: boolean; must_change_password?: boolean; }
export interface AdminUserUpdate { full_name?: string; email?: string; contact_no?: string | null; address?: string | null; country?: string | null; dob?: string | null; email_verified?: boolean; }
export interface AdminUserActionReq { action: string; reason?: string; notify_user?: boolean; }
export interface AdminBulkUserActionReq { user_ids: number[]; action: string; reason?: string; }
export interface AdminRoleChangeReq { role: 'USER' | 'ADMIN' | 'SUPER_ADMIN'; reason?: string; }
export interface AdminSetPasswordReq { new_password: string; must_change_password?: boolean; logout_all_sessions?: boolean; }
export interface AdminSubscriptionRow { id: number; name: string; provider?: string | null; category: string; category_color?: string | null; status: string; cost: number; currency: string; monthly_cost: number; billing_cycle: string; next_billing_date: string; is_trial: boolean; auto_renewal: boolean; payment_kind?: string | null; payment_masked?: string | null; created_at: string; owner_id: number; owner_user_id: string; owner_name: string; owner_email_masked: string; }
export interface AdminWalletRow { id: number; kind: string; label: string; masked_identifier: string; detail?: string | null; is_default: boolean; is_active: boolean; subscriptions_count: number; created_at: string; owner_id: number; owner_user_id: string; owner_name: string; owner_email_masked: string; }
export interface SecurityEventOut { id: number; user_id?: number | null; identifier_attempted?: string | null; event_type: string; severity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL' | string; description: string; ip_address?: string | null; user_agent?: string | null; attempt_count: number; resolved: boolean; resolved_at?: string | null; resolution_note?: string | null; created_at: string; user_email_masked?: string | null; user_public_id?: string | null; }
export interface SecurityMetrics { open_events: number; critical_open: number; failed_logins_24h: number; locked_accounts: number; suspended_accounts: number; banned_accounts: number; active_sessions: number; mfa_enabled_admins: number; admins_total: number; top_ips: unknown[]; by_type: unknown[]; }
export interface AuditLogOut { id: number; request_id?: string | null; actor_user_id?: number | null; actor_role?: string | null; target_user_id?: number | null; action: string; resource_type?: string | null; resource_id?: string | null; status: string; ip_address?: string | null; user_agent?: string | null; http_method?: string | null; path?: string | null; before_json?: unknown; after_json?: unknown; metadata_json?: unknown; created_at: string; actor_public_id?: string | null; actor_name?: string | null; target_public_id?: string | null; target_name?: string | null; }
export interface SystemSettingOut { key: string; value: unknown; value_type: string; group: string; label: string; description?: string | null; is_public: boolean; is_editable: boolean; updated_at?: string | null; }
export interface SystemSettingsUpdate { values: Record<string, unknown>; }
export interface BroadcastCreate { title: string; message: string; audience?: string; severity?: string; action_url?: string | null; send_email?: boolean; scheduled_for?: string | null; expires_at?: string | null; is_pinned?: boolean; }
export interface SystemHealth { status: string; version: string; environment: string; uptime_seconds: number; database: unknown; scheduler: unknown; websocket: unknown; email: unknown; storage: unknown; errors_last_hour: number; checked_at: string; }
export interface AdminAnalytics { period: string; currency: string; kpis: Record<string, unknown>; [key: string]: unknown; }