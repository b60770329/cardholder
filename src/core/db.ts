const STORES = ['meta', 'cards', 'images'] as const;
export type Store = (typeof STORES)[number];
let conn: Promise<IDBDatabase> | null = null;

function connect(): Promise<IDBDatabase> {
  conn ??= new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open('cardholder', 1);
    req.onupgradeneeded = () => { for (const s of STORES) req.result.createObjectStore(s); };
    req.onsuccess = () => {
      // iOS может закрыть соединение в фоне — тогда откроем заново.
      req.result.onclose = () => { conn = null; };
      resolve(req.result);
    };
    req.onerror = () => reject(req.error);
  }).catch((e) => { conn = null; throw e; });
  return conn;
}

async function begin(stores: readonly Store[], mode: IDBTransactionMode): Promise<IDBTransaction> {
  try { return (await connect()).transaction(stores, mode); } catch {
    conn = null;
    return (await connect()).transaction(stores, mode);
  }
}

const result = <T>(req: IDBRequest<T>) => new Promise<T>((ok, fail) => {
  req.onsuccess = () => ok(req.result);
  req.onerror = () => fail(req.error);
});

const finished = (tx: IDBTransaction) => new Promise<void>((ok, fail) => {
  tx.oncomplete = () => ok();
  tx.onabort = () => fail(tx.error ?? new Error('Не удалось записать данные'));
});

export async function get<T>(store: Store, key: string): Promise<T | undefined> {
  return result((await begin([store], 'readonly')).objectStore(store).get(key));
}

export async function all<T>(store: Store): Promise<[string, T][]> {
  const s = (await begin([store], 'readonly')).objectStore(store);
  const [keys, values] = await Promise.all([result(s.getAllKeys()), result(s.getAll())]);
  return keys.map((k, i) => [String(k), values[i] as T]);
}

export interface Op { store: Store; key: string; value?: unknown }

/** Все операции применяются вместе или не применяются совсем. Без value — удаление. */
export async function write(ops: Op[]): Promise<void> {
  const tx = await begin(STORES, 'readwrite');
  for (const o of ops) {
    const s = tx.objectStore(o.store);
    if (o.value === undefined) s.delete(o.key); else s.put(o.value, o.key);
  }
  return finished(tx);
}

export async function clear(): Promise<void> {
  const tx = await begin(STORES, 'readwrite');
  for (const s of STORES) tx.objectStore(s).clear();
  return finished(tx);
}
