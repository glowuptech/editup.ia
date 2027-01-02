import type { Clip, Track, Marker } from './types'

export interface SavedStudio {
  id: string
  name: string
  date: number
  aspect: string
  /** Optional for legacy IndexedDB rows. */
  fps?: number
  custom?: { w: number; h: number }
  sourceRevision?: { projectId: string; revision: number }
  clips: Clip[]
  tracks: Track[]
  markers: Marker[]
  media: { id: string; name: string; kind: 'video' | 'audio' | 'image'; duration: number; hasAudio: boolean; file: File }[]
}

function database(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('editup-studio', 1)
    req.onupgradeneeded = () => req.result.createObjectStore('projects', { keyPath: 'id' })
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}
async function request<T>(mode: IDBTransactionMode, op: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await database()
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction('projects', mode)
      const req = op(tx.objectStore('projects'))
      tx.oncomplete = () => resolve(req.result)
      req.onerror = () => reject(req.error)
      tx.onabort = () => reject(tx.error)
    })
  } finally { db.close() }
}
export const saveStudio = (row: SavedStudio) => request('readwrite', s => s.put(row))
/** New imports must never replace an existing project, even on a UUID collision. */
export const addStudio = (row: SavedStudio) => request('readwrite', s => s.add(row))
export const loadStudio = (id: string) => request<SavedStudio | undefined>('readonly', s => s.get(id))
export const listStudios = () => request<SavedStudio[]>('readonly', s => s.getAll())
export const deleteStudio = (id: string) => request('readwrite', s => s.delete(id))
