import { uploadFixtures } from "./support/server.ts";

/** NOTE: gives the server the made-up files once, before any check, so each check only looks up their ids. */
export default async function globalSetup(): Promise<void> {
  await uploadFixtures();
}
