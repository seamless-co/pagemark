import { serve } from "@hono/node-server";

import { loadStoredDocuments } from "./documents.ts";
import { app } from "./http.ts";

const port = Number(process.env.PAGEMARK_PORT ?? 8787);

await loadStoredDocuments();
serve({ fetch: app.fetch, port }, () => {
  console.log(`pagemark server on http://localhost:${port}`);
});
