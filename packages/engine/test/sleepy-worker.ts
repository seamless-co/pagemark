import { callerPort } from "../src/caller-port.ts";
import { serve } from "../src/remote.ts";

/** NOTE: stands in for an engine that never finishes opening a file, though it is free to hear its caller all the while. */
serve(callerPort(), { open: () => new Promise(() => undefined) });
