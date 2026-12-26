// Keep the lightweight list independent of the potentially large media blobs.
async function transact(mode, action) {
  const db = await new Promise((resolve, reject) => {
    // Keep the original database name so pre-EditUp.IA local versions remain accessible.
    const request = indexedDB.open('frameflow', 1)
    request.onupgradeneeded = () => {
      request.result.createObjectStore('index')
      request.result.createObjectStore('versions')
    }
    request.onerror = () => reject(request.error)
    request.onsuccess = () => resolve(request.result)
  })
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(['index', 'versions'], mode)
      tx.onabort = () => reject(tx.error)
      try {
        const request = action(tx.objectStore('index'), tx.objectStore('versions'))
        tx.oncomplete = () => resolve(request.result)
      } catch (error) {
        tx.abort()
        reject(error)
      }
    })
  } finally {
    db.close()
  }
}

export async function listVersions() {
  const rows = await transact('readonly', index => index.getAll())
  return rows.sort((a,b) => b.date - a.date)
}

export function saveVersion({project, assets, installed, at, selected}, name) {
  const id = crypto.randomUUID()
  const row = {id, name, date: Date.now(), count: project.clips.length, aspect: project.aspect}
  return transact('readwrite', (index, versions) => {
    index.add(row, id)
    return versions.add({
      project: {...project, name}, installed, at, selected,
      assets: assets.map(({url, ...asset}) => asset)
    }, id)
  })
}

export function deleteVersion(id) {
  return transact('readwrite', (index, versions) => {
    index.delete(id)
    return versions.delete(id)
  })
}

export function loadVersion(id) {
  return transact('readonly', (_, versions) => versions.get(id))
}
