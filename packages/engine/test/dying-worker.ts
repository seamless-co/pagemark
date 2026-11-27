import { callerPort } from "../src/caller-port.ts";
import { serve } from "../src/remote.ts";

const die = () => process.exit(3);

/** NOTE: stands in for an engine that crashes on a page. */
serve(callerPort(), { open: () => ({ pageCount: 1 }), pageSize: die, readPage: die, drawPage: die });
