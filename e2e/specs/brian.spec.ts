// The demo script for Brian (plan.md, the demo script): the advocate replies late, IHADR is accepted, and the
// settlement is made at the first clock skip. The seed does not hold this state; the flow makes it.
import { test } from "@playwright/test";

test.fixme("Brian's advocate replies late, admitting the full deposit, and the officer accepts IHADR", async () => {
  // WP10 (the advocate reply, #58) and WP12 (the officer workspace, #71) are on main. What is left: the multi-step
  // flow (the late reply, the IHADR route decision, the settlement with three instalments of KSh 15,000 =
  // 4,500,000 cents) has not been written or run against hosted, and it changes the demo database.
});

test.fixme("Brian misses the second instalment at demo day T+42 and his case reopens", async () => {
  // Needs the flow above, then the demo clock skip. The reopen itself is tested in db/tests/ihadr.test.ts.
});
