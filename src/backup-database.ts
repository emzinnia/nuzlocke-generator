// Metadata and original files commit together. A listing never loads the file bodies.
export function request<T>(query: IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    query.onsuccess = () => resolve(query.result);
    query.onerror = () => reject(query.error);
  });
}

export function backupDatabase(name: string, setup?: (points: IDBObjectStore) => void) {
  function open() {
    const query = indexedDB.open(name, 1);
    query.onupgradeneeded = () => {
      const points = query.result.createObjectStore("points", { keyPath: "id" });
      setup?.(points);
      query.result.createObjectStore("files");
    };
    return request(query);
  }
  let database: Promise<IDBDatabase> | undefined;
  return async function transact<T>(
    mode: IDBTransactionMode,
    job: (points: IDBObjectStore, files: IDBObjectStore) => Promise<T>,
  ) {
    database ??= open().then((db) => {
      const forget = () => (database = undefined);
      db.onversionchange = () => (db.close(), forget());
      db.onclose = forget;
      return db;
    });
    database.catch(() => (database = undefined));
    const tx = (await database).transaction(["points", "files"], mode, { durability: "strict" });
    const done = new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error ?? new Error("Backup aborted."));
    });
    try {
      const result = await job(tx.objectStore("points"), tx.objectStore("files"));
      await done;
      return result;
    } catch (error) {
      try {
        tx.abort();
      } catch {
        /* Already finished. */
      }
      await done.catch(() => {});
      throw error;
    }
  };
}
