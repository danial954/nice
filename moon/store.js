// What stays on the phone: small things in localStorage, pictures in IndexedDB.
export const get = (k, d) => { try { return JSON.parse(localStorage.getItem('moon.' + k)) ?? d; } catch { return d; } };
export const set = (k, v) => { try { localStorage.setItem('moon.' + k, JSON.stringify(v)); } catch { /* private mode */ } };
const open = () => new Promise((ok, bad) => {
  const r = indexedDB.open('moon', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('pictures', { keyPath: 'id' });
  r.onsuccess = () => ok(r.result);
  r.onerror = () => bad(r.error);
});
async function run(mode, fn) {
  const db = await open();
  return new Promise((ok, bad) => {
    const t = db.transaction('pictures', mode), r = fn(t.objectStore('pictures'));
    t.oncomplete = () => { db.close(); ok(r.result); };
    t.onerror = () => { db.close(); bad(t.error); };
  });
}
/** kind: 'look' (from the mirror) or 'diary' (recovery). */
export const addPicture = (p) => run('readwrite', (s) => s.put({ id: Date.now(), ...p }));
export const pictures = async (kind) => (await run('readonly', (s) => s.getAll())).filter((p) => p.kind === kind).sort((a, b) => b.id - a.id);
export const removePicture = (id) => run('readwrite', (s) => s.delete(id));
export async function wipe() {
  for (const k of Object.keys(localStorage)) if (k.startsWith('moon.') || k.startsWith('nice-lips')) localStorage.removeItem(k);
  await run('readwrite', (s) => s.clear());
}
