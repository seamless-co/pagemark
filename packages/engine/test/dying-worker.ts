import { parentPort } from "node:worker_threads";

import { nodePort, serve } from "../src/remote.ts";

const die = () => process.exit(3);

/** NOTE: stands in for an engine that crashes on a page. */
if (parentPort) serve(nodePort(parentPort), { open: () => ({ pageCount: 1 }), pageSize: die, readPage: die, drawPage: die });
