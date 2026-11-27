import { isolatedEngine } from "../src/isolated.ts";

/**
 * NOTE: stands in for a caller that dies with a file open: it asks an engine in a process of its own for a page that
 * never finishes, says which process that engine is, and is gone without closing anything.
 */
const pdf = await isolatedEngine({ memoryLimit: 500_000_000, worker: new URL("./stuck-worker.ts", import.meta.url) })(new Uint8Array([1]));
Promise.resolve(pdf.readPage(0)).catch(() => undefined);
console.log(pdf.pageCount);
setTimeout(() => process.exit(0), 100);
