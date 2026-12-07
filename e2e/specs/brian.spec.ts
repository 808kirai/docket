// The demo script for Brian (plan.md, the demo script): the advocate replies late, IHADR is accepted, and the
// settlement is made at the first clock skip. The seed does not hold this state; the flow makes it.
import { test } from "@playwright/test";

test.fixme("Brian's advocate replies late, admitting the full deposit, and the officer accepts IHADR", async () => {
  // Needs WP10 (the late reply) and WP12 (the officer accepts the IHADR suggestion, which creates the settlement
  // with three instalments of KSh 15,000 = 4,500,000 cents). Not on main yet.
});

test.fixme("Brian misses the second instalment at demo day T+42 and his case reopens", async () => {
  // Needs the flow above, then the demo clock skip (WP12). The reopen itself is tested in db/tests/ihadr.test.ts.
});
