export async function hasAudioTrack(file) {
  const {Input,BlobSource,ALL_FORMATS}=await import('mediabunny')
  const input=new Input({source:new BlobSource(file),formats:ALL_FORMATS})
  try { return Boolean(await input.getPrimaryAudioTrack()) }
  catch { return undefined }
  finally { input.dispose() }
}
