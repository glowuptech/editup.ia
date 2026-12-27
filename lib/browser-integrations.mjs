import {createCipheriv,createDecipheriv,randomBytes} from 'node:crypto'

const lifetime=30*24*60*60

export function browserKey() {
  const value=process.env.EDITUP_BROWSER_INTEGRATIONS_KEY || process.env.EDITUP_SETTINGS_ENCRYPTION_KEY
  return /^[0-9a-f]{64}$/i.test(value) ? Buffer.from(value,'hex') : null
}

export function sameOrigin(request) {
  const url=new URL(request.url)
  return request.headers.get('origin')===url.origin &&
    (url.protocol==='https:' || ['localhost','127.0.0.1'].includes(url.hostname))
}

const name=provider=>'editup_browser_'+provider
const context=(origin,provider)=>Buffer.from(JSON.stringify(['editup-browser-v1',origin,provider]))

export function browserCredential(request,provider,key=browserKey()) {
  const entry=request.headers.get('cookie')?.split(';').map(item=>item.trim())
    .find(item=>item.startsWith(name(provider)+'='))
  if (!entry || !key) return null
  try {
    const encoded=entry.slice(name(provider).length+1)
    const bytes=Buffer.from(encoded,'base64url')
    const cipher=createDecipheriv('aes-256-gcm',key,bytes.subarray(0,12))
    cipher.setAAD(context(new URL(request.url).origin,provider))
    cipher.setAuthTag(bytes.subarray(-16))
    const data=JSON.parse(Buffer.concat([cipher.update(bytes.subarray(12,-16)),cipher.final()]).toString())
    return data.expires>Date.now() ? data.value : null
  } catch { return null }
}

export function credentialCookie(request,provider,value,key=browserKey()) {
  const url=new URL(request.url)
  let sealed=''
  if (value) {
    const iv=randomBytes(12)
    const cipher=createCipheriv('aes-256-gcm',key,iv)
    cipher.setAAD(context(url.origin,provider))
    sealed=Buffer.concat([iv,cipher.update(JSON.stringify({value,expires:Date.now()+lifetime*1000})),
      cipher.final(),cipher.getAuthTag()]).toString('base64url')
  }
  const partitioned=url.protocol==='https:'
  const header=name(provider)+'='+sealed+'; Path=/api; HttpOnly; SameSite='+
    (partitioned?'None':'Strict')+'; Max-Age='+(value?lifetime:0)+
    (partitioned?'; Secure; Partitioned':'')
  if (header.length>3900) throw Error('Credencial extensa demais.')
  return header
}
