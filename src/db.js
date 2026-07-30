let _db = null

function openDb() {
  if (_db) return _db
  _db = new Promise((res, rej) => {
    const req = indexedDB.open('ratio-music', 1)
    req.onupgradeneeded = () => {
      req.result.createObjectStore('projects', { keyPath: 'id', autoIncrement: true })
    }
    req.onsuccess = () => res(req.result)
    req.onerror = () => rej(req.error)
  })
  return _db
}

function reqp(r) {
  return new Promise((res, rej) => {
    r.onsuccess = () => res(r.result)
    r.onerror = () => rej(r.error)
  })
}

async function store(mode) {
  const db = await openDb()
  return db.transaction('projects', mode).objectStore('projects')
}

export async function listProjects() {
  const all = await reqp((await store('readonly')).getAll())
  all.sort((a, b) => b.mtime - a.mtime)
  return all
}

export async function getProject(id) {
  return reqp((await store('readonly')).get(id))
}

export async function putProject(p) {
  return reqp((await store('readwrite')).put(p))
}

export async function deleteProject(id) {
  return reqp((await store('readwrite')).delete(id))
}
