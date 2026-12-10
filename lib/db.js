const DB_NAME = "compare-shot-db";
const DB_VERSION = 1;
const STORE = "records";

let opening;

function openDatabase() {
  if (!opening) {
    opening = new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE)) {
          db.createObjectStore(STORE, { keyPath: "id" });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => {
        opening = undefined;
        reject(request.error || new Error("Could not open the local screenshot database."));
      };
    });
  }
  return opening;
}

export async function putRecord(record) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE, "readwrite");
    transaction.objectStore(STORE).put(record);
    transaction.oncomplete = () => resolve(record);
    transaction.onerror = () => reject(transaction.error || new Error("Could not save capture data."));
    transaction.onabort = () => reject(transaction.error || new Error("Saving capture data was aborted."));
  });
}

export async function getRecord(id) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const request = db.transaction(STORE, "readonly").objectStore(STORE).get(id);
    request.onsuccess = () => resolve(request.result || null);
    request.onerror = () => reject(request.error || new Error("Could not load capture data."));
  });
}

export async function getState() {
  const [base, target, job] = await Promise.all([
    getRecord("base"),
    getRecord("target"),
    getRecord("capture-job")
  ]);
  return {
    base: base && base.status === "complete" ? base : null,
    target: target && target.status === "complete" ? target : null,
    job: job || null
  };
}

export async function clearState() {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE, "readwrite");
    transaction.objectStore(STORE).clear();
    transaction.oncomplete = resolve;
    transaction.onerror = () => reject(transaction.error || new Error("Could not reset captures."));
  });
}
