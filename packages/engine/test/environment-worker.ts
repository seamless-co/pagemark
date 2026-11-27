import { callerPort } from "../src/caller-port.ts";
import { serve } from "../src/remote.ts";

/** NOTE: stands in for an engine that looks at what it was started with: a page is as wide as the names in its environment, and as high as the one secret a test plants there. */
const size = () => ({ width: Object.keys(process.env).length, height: Number("PAGEMARK_TEST_SECRET" in process.env) });

serve(callerPort(), { open: () => ({ pageCount: 1 }), pageSize: size, readPage: size, drawPage: size });
