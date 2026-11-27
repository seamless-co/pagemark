import { callerPort } from "../src/caller-port.ts";
import { serve } from "../src/remote.ts";

const MB = 1_000_000;

/** NOTE: stands in for an engine that answers with far more than was asked of it: a page's picture is 64 MB whatever its size. */
const picture = () => ({ rgba: new Uint8Array(64 * MB), width: 1, height: 1 });

serve(callerPort(), { open: () => ({ pageCount: process.pid }), pageSize: () => ({ width: 612, height: 792 }), readPage: picture, drawPage: picture });
