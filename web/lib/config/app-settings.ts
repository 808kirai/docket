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
  /** One LLM request gives up after this long. It counts as a failed attempt (retry, then human). */
  llmTimeoutSeconds: 30,
  /** Extraction and routing calls run cold: temperature 0 to 0.3 (docs/plan.md, prompt rule 4). */
  llmTemperature: 0.2,
  llmMaxTemperature: 0.3,
  /** The demo clock exists only when DEMO_MODE=true. */
  demoClockRequiresDemoMode: true,
  /** USSD PIN tries: this many wrong tries per file reference, or per phone, inside the window, then refused. */
  ussdMaxPinAttempts: 5,
  ussdAttemptWindowMinutes: 15,
  /** A document is read as a type only at or above this confidence; below it the person is asked. */
  documentTypeMinConfidence: 0.7,
  /** How long a staff sign-in lasts in the browser (the cookies). The access token itself renews on its own. */
  staffSessionHours: 12,
  /** An instalment is missed this many days after its due instant, and only if not paid by then (a product choice). */
  instalmentGraceDays: 0,
  /** A statement PDF a staff member uploads is refused above this size (bytes). A product limit, not a legal one. */
  statementMaxBytes: 5 * 1024 * 1024,
  /** How long a signed link to a stored statement works. Short on purpose: a viewer asks again for a new one. */
  statementLinkSeconds: 300,
  /** How long the document parser may take on one statement before the upload is refused. */
  docsvcTimeoutSeconds: 60,
  /** The wake-up call to the document parser's /health when an officer opens a case. Short: the result is ignored. */
  docsvcWarmTimeoutSeconds: 5,
  /** Room for the form fields and the multipart framing around a statement, on top of statementMaxBytes. */
  statementRequestMarginBytes: 512 * 1024,
  /**
   * The most working days an officer may give the advocate to answer (route 53_4_cd). A product limit, not a legal
   * one: the Act gives no number. The default period is DEFAULT_ADVOCATE_RESPONSE_DAYS. The database keeps a copy
   * (app.max_answer_working_days, migration 0026); db/tests/call-for-answer.test.ts checks the two agree.
   */
  maxAnswerWorkingDays: 60,
  /**
   * Shared rate limits on the public forms, counted in the database by every server instance (migration 0028).
   * Product choices against abuse, not law. Each counts every request in a fixed window of rateLimitWindowMinutes.
   * The per-IP numbers are generous because many people can share one address (mobile networks, cyber cafes).
   */
  rateLimitWindowMinutes: 15,
  /** Tracker checks of one file reference, from any address. Caps PIN guessing on one case. */
  trackChecksPerRef: 5,
  /** Tracker checks from one IP address, across all references. */
  trackChecksPerIp: 60,
  /** Complaint saves from one IP address. */
  intakeSavesPerIp: 20,
  /** Intake chat turns from one IP address (each turn may call the language model). */
  intakeTurnsPerIp: 60,
  /** Working-copy PDFs from one IP address (each one asks the document service to build a PDF). */
  intakePdfsPerIp: 20,
  /** Staff sign-in tries from one IP address. Caps password guessing; an office shares one address, so it is not tight. */
  staffSignInsPerIp: 30,
  /** A rate-limit check that takes longer than this is given up and the request is allowed (fail open). */
  rateLimitTimeoutSeconds: 3,
} as const;
