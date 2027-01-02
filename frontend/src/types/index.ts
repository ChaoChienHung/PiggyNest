export interface User {
  id: number;
  username: string;
  email: string;
  /** Transactions shown per page in a PiggyBank; 0 shows all. */
  transactions_per_page: number;
  /** YYYY-MM-DD, DD/MM/YYYY, or MM/DD/YYYY; the API itself always uses ISO dates. */
  date_format: string;
  display_currency: string;
  net_worth_hidden: boolean;
}

export interface PiggyBank {
  id: number;
  user_id: number;
  name: string;
  currency: string;
  is_pinned?: boolean;
}

export interface Category {
  id: number;
  user_id: number;
  name: string;
  /** False leaves its transactions out of income and spending; balances always include them. */
  counts_in_totals: boolean;
  created_at?: string;
}

export interface Transaction {
  transaction_id: string;
  id: number;
  piggy_bank_id: number;
  amount: number;
  type: string;
  category?: string;
  description?: string;
  date: string;
  recurring_rule_id?: number | null;
  /** False when the entry's category is left out of income and spending. */
  counts_in_totals?: boolean;
  /** Cross-currency entries only: the foreign amount charged; `amount` is the confirmed PiggyBank-currency amount. */
  original_amount?: number | null;
  original_currency?: string | null;
}

export interface PendingTransaction {
  id: number;
  piggy_bank_id: number;
  piggy_bank_name?: string | null;
  piggy_bank_currency?: string | null;
  amount: number;
  type: string;
  category?: string | null;
  description?: string | null;
  expected_date?: string | null;
  /** Cross-currency only: the foreign charge; `amount` is then an estimate until confirmed. */
  original_amount?: number | null;
  original_currency?: string | null;
  recurring_rule_id?: number | null;
  /** The scheduled date of the recurring run that staged this item (its period). */
  recurring_scheduled_date?: string | null;
  status: 'pending' | 'confirmed' | 'cancelled';
  confirmed_transaction_id?: number | null;
  created_at?: string | null;
  confirmed_at?: string | null;
}

export interface AppNotification {
  id: number;
  kind: string;
  title: string;
  body: string;
  is_read: boolean;
  event_key?: string | null;
  created_at?: string | null;
  read_at?: string | null;
}

export interface NotificationListResponse {
  items: AppNotification[];
  unread_count: number;
}

export type RecurrenceFrequency = 'daily' | 'weekly' | 'monthly' | 'yearly';
export type RecurrenceStatus = 'active' | 'paused' | 'stopped' | 'archived';

/** The signed part of a schedule that one PiggyBank pays, in the schedule's currency. */
export interface RecurringAccount {
  piggy_bank_id: number;
  piggy_bank_name: string;
  piggy_bank_currency: string;
  amount: number;
  /** Cross-currency only: `amount` in the PiggyBank's currency at today's saved rate. */
  estimated_amount?: number | null;
}

export interface RecurringRule {
  id: number;
  accounts: RecurringAccount[];
  /** False when a deleted PiggyBank left part of the amount without an account. */
  is_covered: boolean;
  /** The whole amount, in `currency`; with `balance_percent`, what a run today would use. */
  amount: number;
  /** Signed share of the PiggyBank's balance, worked out again at each run. */
  balance_percent?: number | null;
  currency: string;
  /** Runs wait in the Pending Cart (always true for cross-currency or flexible-date rules). */
  requires_confirmation?: boolean;
  /** The real date varies: runs are staged on the first day of each period with the date left open. */
  flexible_date?: boolean;
  /** Days ahead to notify the owner of each run; null for no reminder. */
  remind_days?: number | null;
  type: string;
  category?: string | null;
  description?: string | null;
  frequency: RecurrenceFrequency;
  interval: number;
  start_date: string;
  next_run_date: string;
  /** Day of month that monthly and yearly runs fall on. */
  anchor_day: number;
  end_date?: string | null;
  status: RecurrenceStatus;
  execution_count: number;
  created_at?: string | null;
}

export interface Balance {
  balance: number;
  pending_amount: number;
  pending_count: number;
  available_balance: number;
  transaction_count: number;
}

export type IncomeMode = 'actual' | 'manual';
export type PlanPeriod = 'daily' | 'weekly' | 'monthly' | 'yearly';

export type AllocationKind = 'cap' | 'target' | 'goal';

/**
 * One plan item with its own cycle (`period`), counted from the plan's start date.
 * A cap spends at most its budget in `categories`; a target grows the balance of `piggy_bank_ids`
 * by at least its budget; a goal item adds at least its budget to `goal_ids`.
 * Exactly one of `percentage` (share of income) or `amount` (per the item's period) is set.
 */
export interface PlanAllocation {
  id?: number;
  name: string;
  kind: AllocationKind;
  period: PlanPeriod;
  percentage: number | null;
  amount: number | null;
  categories: string[];
  piggy_bank_ids: number[];
  goal_ids?: number[];
  /** Cap: the most it may hold. Goal item without a goal: the amount to reach of the goal it creates. */
  limit?: number | null;
  sort_order?: number;
}

export interface MonthlyPlan {
  exists: boolean;
  id?: number | null;
  name: string;
  period: PlanPeriod;
  /** `YYYY-MM-DD`; cycles are counted from this date. */
  start_date: string;
  income_mode: IncomeMode;
  manual_income: number | null;
  /** Categories that count as income; empty counts all income. */
  income_categories?: string[];
  is_active: boolean;
  allocations: PlanAllocation[];
  updated_at?: string | null;
}

export interface MonthlyPlanPayload {
  name: string;
  period: PlanPeriod;
  start_date: string;
  income_mode: IncomeMode;
  manual_income: number | null;
  income_categories: string[];
  is_active?: boolean;
  allocations: Array<{
    name: string;
    kind: AllocationKind;
    period: PlanPeriod;
    percentage: number | null;
    amount: number | null;
    categories: string[];
    piggy_bank_ids: number[];
    goal_ids: number[];
    limit: number | null;
  }>;
}

/** Money kept for one purpose, in its own currency. It belongs to no PiggyBank. */
export interface SavingsGoal {
  id: number;
  name: string;
  currency: string;
  /** The amount to reach. */
  target: number | null;
  amount: number;
  /** Adjustments after the starting amount, one per day (`YYYY-MM-DD`). */
  changes: Array<{ day: string; amount: number }>;
}

export interface SavingsGoalPayload {
  name: string;
  /** What the goal holds now, not a difference. */
  amount: number;
  target: number | null;
  day: string;
}

export interface FinanceNote {
  id: number;
  title: string;
  content: string;
  is_pinned: boolean;
  created_at?: string | null;
  updated_at?: string | null;
}

export interface FinanceNotePayload {
  title: string;
  content: string;
  is_pinned: boolean;
}
