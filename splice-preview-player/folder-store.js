async function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("sine-recordings", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("settings");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function folderTransaction(mode, operation) {
  const database = await openDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const transaction = database.transaction("settings", mode);
      const request = operation(transaction.objectStore("settings"));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onabort = () => reject(transaction.error || request.error);
    });
  } finally {
    database.close();
  }
}

export function readFolder() {
  return folderTransaction("readonly", (store) => store.get("recordings-folder"));
}

export async function saveFolder(handle) {
  const folder = { handle, id: crypto.randomUUID() };
  await folderTransaction("readwrite", (store) => store.put(folder, "recordings-folder"));
  return folder;
}
