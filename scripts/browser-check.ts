/**
 * NOTE: asserts what the demo does in a real browser, against the running server and demo (`pnpm dev`). It is the
 * regression gate for the viewer and the demo: run it before and after changing either.
 * NOTE: `node scripts/browser-check.ts <words>` runs only the checks whose names hold those words.
 * NOTE: the checks are in `browser-checks/`, one file for each part of the demo. Importing a file adds its checks
 * to the run, so they run in the order of the lines below.
 */
import "./browser-checks/pages.ts";
import "./browser-checks/opening.ts";
import "./browser-checks/rotation.ts";
import "./browser-checks/spread.ts";
import "./browser-checks/touch.ts";
import "./browser-checks/no-server.ts";
import "./browser-checks/marks.ts";
import "./browser-checks/keyboard.ts";
import "./browser-checks/selection.ts";
import "./browser-checks/links.ts";
import "./browser-checks/comparison.ts";
import "./browser-checks/pictures.ts";
import "./browser-checks/frame.ts";
import "./browser-checks/api.ts";

import { runChecks } from "./browser-checks/harness.ts";

process.exit((await runChecks(process.argv[2])) === 0 ? 0 : 1);
