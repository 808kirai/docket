// The officer persona: the case queue, the case file, and the suggestions the timers leave.
import { test } from "@playwright/test";

test.fixme("an officer sees the case queue and opens a case file", async () => {
  // Needs WP12 (the officer screens), which is not on main yet.
});

test.fixme("an officer skips the demo clock and sees the overdue and reopened notices", async () => {
  // Needs WP12 (the skip control on the officer screen). The database and the job are tested in db/tests.
});
