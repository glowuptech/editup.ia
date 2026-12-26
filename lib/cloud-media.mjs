import {fingerprint, makeSnapshot} from './snapshot.mjs'
import {mediaTypes} from './media.mjs'

export class TransferError extends Error {}

async function authorize(client, space, action, asset, signal) {
  const {data:{session}} = await client.auth.getSession()
  if (!session) throw new TransferError('Entre na conta novamente.')
  const response = await fetch('/api/media',{
    method:'POST',signal,cache:'no-store',
    headers:{Authorization:'Bearer '+session.access_token,'Content-Type':'application/json'},
    body:JSON.stringify({space,action,size:asset.size,digest:asset.digest,type:asset.blobType})
  })
  const data = await response.json()
  if (!response.ok) throw new TransferError(data.error)
  return data
}

async function send(pathname,file,options) {
  const {put} = await import('@vercel/blob/client')
  return put(pathname,file,options)
}

// Process one file at a time. The SDK handles parallel parts and per-part retries.
export async function uploadOriginals(session,name,{client,space,signal,report,put=send}) {
  const {assets} = session
  for (const {file,kind} of assets) {
    if (!mediaTypes.has(file.type) || !file.type.startsWith(kind+'/')) {
      throw new TransferError('Formato não habilitado para armazenamento privado: '+file.name)
    }
  }
  const snapshot = await makeSnapshot(session,name,{signal,progress:(i,ratio)=>report('Conferindo',i,ratio)})
  for (const [i,asset] of snapshot.assets.entries()) {
    signal.throwIfAborted()
    const file = assets[i].file
    asset.blobType = file.type
    report('Preparando',i,0)
    const slot = await authorize(client,space,'prepare',asset,signal)
    if (!slot.ready) {
      if (!slot.uploadToken || !slot.pathname) throw new TransferError('Falha na autorização de envio.')
      await put(slot.pathname,file,{
        token:slot.uploadToken,access:'private',contentType:file.type,abortSignal:signal,
        multipart:file.size>8*1024**2,
        onUploadProgress:({loaded})=>report('Enviando',i,loaded/file.size)
      })
      signal.throwIfAborted()
      report('Confirmando',i,1)
      const checked = await authorize(client,space,'verify',asset,signal)
      if (!checked.ready) throw new TransferError('O envio não foi confirmado.')
    }
    report('Disponível',i,1)
  }
  signal.throwIfAborted()
  return snapshot
}

export async function restoreOriginals(snapshot,{client,space,signal,report}) {
  const assets = []
  for (const [i,asset] of snapshot.assets.entries()) {
    signal.throwIfAborted()
    report('Baixando',i,0)
    const {url} = await authorize(client,space,'read',asset,signal)
    const response = await fetch(url,{signal,cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer'})
    if (!response.ok || !response.body) throw new TransferError('Falha ao recuperar o original.')
    let bytes = 0
    const stream = response.body.pipeThrough(new TransformStream({
      transform(chunk,controller) {
        bytes+=chunk.byteLength
        if (bytes>asset.size) throw new TransferError('Tamanho inesperado.')
        report('Baixando',i,bytes/asset.size)
        controller.enqueue(chunk)
      }
    }))
    const file = new File([await new Response(stream).blob()],asset.name,{type:asset.blobType})
    if (file.size!==asset.size || await fingerprint(file,{signal,progress:r=>report('Conferindo',i,r)})!==asset.digest) {
      throw new TransferError('A cópia não corresponde ao original.')
    }
    assets.push({...asset,file})
  }
  signal.throwIfAborted()
  return {...snapshot,assets}
}
