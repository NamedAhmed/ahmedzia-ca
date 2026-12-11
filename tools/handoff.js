// Pass a file from one tool page to another (a File cannot travel in a URL). Stored in IndexedDB until the next page takes it.
const db = () => new Promise((ok, no) => { const r = indexedDB.open('azca-handoff', 1); r.onupgradeneeded = () => r.result.createObjectStore('f'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
export async function putHandoff(key, file) {
  const d = await db();
  await new Promise((ok, no) => { const t = d.transaction('f', 'readwrite'); t.objectStore('f').put(file, key); t.oncomplete = ok; t.onerror = () => no(t.error); });
}
export async function takeHandoff(key) {
  try {
    const d = await db();
    return await new Promise((ok, no) => {
      const t = d.transaction('f', 'readwrite'), s = t.objectStore('f'), g = s.get(key);
      g.onsuccess = () => { s.delete(key); ok(g.result || null); }; g.onerror = () => no(g.error);
    });
  } catch { return null; }
}
