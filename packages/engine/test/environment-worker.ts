import { getHeapStatistics } from "node:v8";

import { callerPort } from "../src/caller-port.ts";
import { serve } from "../src/remote.ts";

/**
 * NOTE: stands in for an engine that looks at what it was started with: a page is as wide as the names in its
 * environment, and as high as the one secret a test plants there. It has as many pages as megabytes its JavaScript
 * may hold.
 */
const size = () => ({ width: Object.keys(process.env).length, height: Number("PAGEMARK_TEST_SECRET" in process.env) });

serve(callerPort(), { open: () => ({ pageCount: Math.round(getHeapStatistics().heap_size_limit / 1_000_000) }), pageSize: size, readPage: size, drawPage: size });
