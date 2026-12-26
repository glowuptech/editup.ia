import {partBytes} from './media.mjs'

// Pull only one part at a time. Don't retain a JS array of the entire original.
export async function downloadFile(api,entry,signal,progress) {
  let offset = 0
  let type
  const stream = new ReadableStream({
    async pull(controller) {
      signal.throwIfAborted()
      const response = await api('download',{item:entry.id,rev:entry.rev,offset})
      const bytes = new Uint8Array(await response.arrayBuffer())
      signal.throwIfAborted()
      const mime = response.headers.get('content-type')
      if (!mime || (type && mime!==type) || bytes.length!==Math.min(partBytes,entry.size-offset)) {
        throw Error('Parte da mídia incompleta. Atualize a pasta e tente novamente.')
      }
      type = mime
      offset += bytes.length
      controller.enqueue(bytes)
      progress(offset / entry.size)
      if (offset===entry.size) controller.close()
    }
  })
  const blob = await new Response(stream).blob()
  signal.throwIfAborted()
  return new File([blob],entry.name,{type})
}
