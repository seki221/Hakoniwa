/** Durable, per-tab recovery records. Callers own validation of their payload. */
export type RecoveryRecord<T> = {
  ownerId: string;
  worldId: number;
  tabId: string;
  revision: number;
  payload: T;
};

const DATABASE = 'hakoniwa-recovery';
const STORE = 'worlds';
const VERSION = 1;

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    let blocked = false;
    const request = indexedDB.open(DATABASE, VERSION);
    request.onupgradeneeded = () => {
      const store = request.result.createObjectStore(STORE, { keyPath: ['ownerId', 'worldId', 'tabId'] });
      store.createIndex('world', ['ownerId', 'worldId']);
    };
    request.onerror = () => reject(request.error ?? new Error('退避データを開けません。'));
    request.onblocked = () => { blocked = true; reject(new Error('退避データが別の画面で使用されています。')); };
    request.onsuccess = () => {
      if (blocked) request.result.close();
      else resolve(request.result);
    };
  });
}

function inStore<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore, setResult: (value: T) => void) => void): Promise<T> {
  return openDatabase().then((database) => new Promise<T>((resolve, reject) => {
    let result: T;
    let transaction: IDBTransaction;
    try {
      transaction = database.transaction(STORE, mode);
      action(transaction.objectStore(STORE), (value) => { result = value; });
    } catch (error) {
      database.close();
      reject(error);
      return;
    }
    transaction.oncomplete = () => { database.close(); resolve(result); };
    transaction.onabort = () => { database.close(); reject(transaction.error ?? new Error('退避データの処理に失敗しました。')); };
    transaction.onerror = () => { /* The transaction's abort reports the failure. */ };
  }));
}

/** Never replace a newer revision, even if asynchronous writes finish out of order. */
export function putRecovery<T>(record: RecoveryRecord<T>): Promise<boolean> {
  return inStore('readwrite', (store, setResult) => {
    const key = [record.ownerId, record.worldId, record.tabId];
    const request = store.get(key);
    request.onsuccess = () => {
      const previous = request.result as RecoveryRecord<T> | undefined;
      if (previous && previous.revision >= record.revision) { setResult(false); return; }
      store.put(record);
      setResult(true);
    };
  });
}

export function listRecovery<T>(ownerId: string, worldId: number): Promise<RecoveryRecord<T>[]> {
  return inStore('readonly', (store, setResult) => {
    const request = store.index('world').getAll(IDBKeyRange.only([ownerId, worldId]));
    request.onsuccess = () => setResult(request.result as RecoveryRecord<T>[]);
  });
}

/** A completed request may clear only the exact revision it confirmed. */
export function removeRecovery(ownerId: string, worldId: number, tabId: string, revision: number): Promise<boolean> {
  return inStore('readwrite', (store, setResult) => {
    const key = [ownerId, worldId, tabId];
    const request = store.get(key);
    request.onsuccess = () => {
      const previous = request.result as RecoveryRecord<unknown> | undefined;
      if (!previous || previous.revision !== revision) { setResult(false); return; }
      store.delete(key);
      setResult(true);
    };
  });
}
