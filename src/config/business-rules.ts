/**
 * Business-rule DEFAULTS supplied by the business owner.
 *
 * These are only the defaults used when no value is configured. The source of
 * truth will be a settings table in PostgreSQL (see docs/DOMAIN.md), and all
 * financial calculations (invoice totals, GST, overdue interest) must be done
 * server-side in Postgres functions / Edge Functions, never trusted from the client.
 *
 * Deliberately NOT defined here: GST rates, HSN codes, product prices.
 * Those must be entered by the business and stored in the database.
 */
export const BUSINESS_RULE_DEFAULTS = {
  /** Default credit period for credit sales, in days. */
  creditPeriodDays: 90,
  /** Simple annual interest rate (percent) charged on overdue credit balances. */
  overdueInterestAnnualPercent: 18,
} as const
