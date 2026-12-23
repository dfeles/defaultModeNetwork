// Autosave to IndexedDB. Geometries are stored once each and never rewritten,
// so saving a move in a 50 MB drawing only writes a few numbers.
const DB = 'dmn-canvas';

const wrap = (req) =>
  new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });

let dbPromise = null;
const open = () => {
  if (!dbPromise) {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore('geos', { keyPath: 'id' });
      req.result.createObjectStore('state');
    };
    dbPromise = wrap(req);
  }
  return dbPromise;
};

const stored = new Set();

export async function saveState({ doc, view }) {
  const db = await open();
  const tx = db.transaction(['geos', 'state'], 'readwrite');
  const geos = tx.objectStore('geos');
  const used = new Set();
  const added = [];
  for (const { geo } of doc.objects) {
    if (!stored.has(geo.id) && !used.has(geo.id)) {
      geos.put(geo);
      added.push(geo.id);
    }
    used.add(geo.id);
  }
  const removed = [...stored].filter((id) => !used.has(id));
  removed.forEach((id) => geos.delete(id));
  const objects = doc.objects.map(({ geo, ...rest }) => ({ ...rest, geo: geo.id }));
  tx.objectStore('state').put({ doc: { ...doc, objects }, view }, 'current');
  await new Promise((resolve, reject) => {
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
  added.forEach((id) => stored.add(id));
  removed.forEach((id) => stored.delete(id));
}

export async function loadState() {
  const db = await open();
  const tx = db.transaction(['geos', 'state']);
  const [state, geos] = await Promise.all([
    wrap(tx.objectStore('state').get('current')),
    wrap(tx.objectStore('geos').getAll()),
  ]);
  const byId = new Map(geos.map((g) => [g.id, g]));
  byId.forEach((g, id) => stored.add(id));
  if (!state) return null;
  const objects = state.doc.objects
    .filter((o) => byId.has(o.geo))
    .map((o) => ({ ...o, geo: byId.get(o.geo) }));
  return { ...state, doc: { ...state.doc, objects } };
}
