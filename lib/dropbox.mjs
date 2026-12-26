// Server-only. The service verifies ownership and folder membership before serving media.
const API='https://api.dropboxapi.com/2';
export async function dropboxRpc(token,endpoint,body,fetcher=fetch){
 if(!token||!['files/list_folder','files/list_folder/continue','files/get_metadata','users/get_current_account'].includes(endpoint))throw Error('Chamada Dropbox não autorizada.');
 const response=await fetcher(API+'/'+endpoint,{method:'POST',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(20000),headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(body)});
 if(!response.ok){const e=new Error('Dropbox retornou '+response.status);e.status=response.status;e.retryAfter=response.headers.get('Retry-After');throw e}
 return response.json();
}
export async function listFolder({token,path,fetcher=fetch,maxPages=100}){
 // Caller MUST validate path/root, workspace and connection before invocation.
 let page=await dropboxRpc(token,'files/list_folder',{path,recursive:false,include_deleted:false},fetcher),entries=[...page.entries],count=1;
 while(page.has_more){if(count++>=maxPages)throw Error('Paginação acima do limite; persista cursor no worker.');page=await dropboxRpc(token,'files/list_folder/continue',{cursor:page.cursor},fetcher);entries.push(...page.entries)}
 return {entries,cursor:page.cursor};
}
