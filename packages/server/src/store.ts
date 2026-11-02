import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

/**
 * NOTE: where a document's files are kept, as named pieces under the document's id. The server is handed one and never
 * touches the disk itself, so a bucket or a database can stand in for the folder.
 */
export type Store = {
  ids(): Promise<string[]>;
  get(id: string, key: string): Promise<Uint8Array | null>;
  put(id: string, key: string, bytes: Uint8Array): Promise<void>;
};

export function folderStore(directory: string): Store {
  const file = (id: string, key: string) => path.join(directory, id, key);
  return {
    async ids() {
      await mkdir(directory, { recursive: true });
      return readdir(directory);
    },
    async get(id, key) {
      return existsSync(file(id, key)) ? readFile(file(id, key)) : null;
    },
    async put(id, key, bytes) {
      await mkdir(path.join(directory, id), { recursive: true });
      await writeFile(file(id, key), bytes);
    },
  };
}
