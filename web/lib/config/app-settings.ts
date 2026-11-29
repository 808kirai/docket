/**
 * APP SETTINGS — product choices, NOT law. Never cite a section of any Act for these,
 * and never present them to users as legal requirements (G2).
 */
export const APP_SETTINGS = {
  /** Reminders to the advocate at these fractions of the officer-set response window. */
  reminderAtFractions: [0.5, 0.9],
  /** Magic links for advocates. A new link can be requested at any time. */
  magicLinkTtlHours: 72,
  magicLinkSingleUse: true,
  /** How often the deadline job runs. */
  deadlineJobEveryMinutes: 60,
  /** LLM calls: retry once, then hand the item to a human. */
  llmMaxRetries: 1,
  /** The demo clock exists only when DEMO_MODE=true. */
  demoClockRequiresDemoMode: true,
} as const;
