import { readFileSync } from "node:fs";

import { callerPort } from "../src/caller-port.ts";
import { serve } from "../src/remote.ts";

const none = () => ({ width: 0, height: 0 });

/** NOTE: stands in for an engine on Linux: it has as many pages as its standing with a machine short of memory, from the least likely to be ended to 1000, the first. */
serve(callerPort(), { open: () => ({ pageCount: Number(readFileSync("/proc/self/oom_score_adj", "utf8")) }), pageSize: none, readPage: none, drawPage: none });
