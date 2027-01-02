import {realpath,lstat,readFile,writeFile,mkdir,rename,rm} from 'node:fs/promises'
import path from 'node:path'
import {randomUUID,createHash} from 'node:crypto'
import {createReadStream} from 'node:fs'
import {assertAssetPath,assertId} from './manifest.mjs'

export async function workspaceRoot(root){
  const p=await realpath(path.resolve(root)), info=await lstat(p)
  if(!info.isDirectory())throw new Error('Workspace local inexistente')
  return p
}
export async function resolveAsset(root,rel){
  assertAssetPath(rel)
  let p=root
  for(const part of rel.split('/')){
    p=path.join(p,part)
    if((await lstat(p)).isSymbolicLink())throw new Error('Links simbólicos não permitidos')
  }
  const final=await realpath(p), relative=path.relative(root,final)
  if(!relative||relative.startsWith('..'+path.sep)||path.isAbsolute(relative)||!(await lstat(final)).isFile())throw new Error('Asset fora do workspace ou não é arquivo')
  return final
}
export async function ensureDirectory(root,rel){
  assertAssetPath(rel)
  let p=root
  for(const part of rel.split('/')){
    p=path.join(p,part)
    try{await mkdir(p)}catch(e){if(e.code!=='EEXIST')throw e}
    const s=await lstat(p)
    if(!s.isDirectory()||s.isSymbolicLink()||await realpath(p)!==p)throw new Error('Diretório inseguro')
  }
  return p
}
export async function writeJSON(file,value){
  const temp=file+'.'+randomUUID()+'.tmp'
  try{await writeFile(temp,JSON.stringify(value,null,2)+'\n',{flag:'wx',mode:0o600});await rename(temp,file)}
  finally{await rm(temp,{force:true})}
}
export async function readJSON(file,limit=2*1024*1024){
  const s=await lstat(file)
  if(!s.isFile()||s.isSymbolicLink()||s.size>limit)throw new Error('JSON inválido ou excede limite')
  return JSON.parse((await readFile(file,'utf8')).replace(/^\uFEFF/,''))
}
export async function hashFile(file,signal){
  const hash=createHash('sha256')
  for await(const chunk of createReadStream(file,{signal}))hash.update(chunk)
  return hash.digest('hex')
}
export async function createJobDirectory(root,id){
  assertId(id); const jobs=await ensureDirectory(root,'.editup-ai-first/jobs')
  const dir=path.join(jobs,id)
  await mkdir(dir,{mode:0o700}) // exclusive job ID, never overwrite previous result
  return dir
}
