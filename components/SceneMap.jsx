import {useState} from 'react'
import {FPS,frames} from '../lib/timeline.mjs'
import {insertSceneCut,moveSceneStart,removeSceneCut,sceneFields} from '../lib/scene-map.mjs'

const seconds = frame=>(frame/FPS).toFixed(3)

export default function SceneMap({map,onChange,video}) {
  const [selected,setSelected] = useState(map.scenes[0].id)
  const [error,setError] = useState('')
  const index = Math.max(0,map.scenes.findIndex(scene=>scene.id===selected))
  const scene = map.scenes[index]
  const end = map.scenes[index+1]?.startFrame ?? map.endFrame

  function update(operation) {
    try {
      const next = operation()
      onChange(next)
      setError('')
      return next
    } catch (failure) { setError(failure.message) }
  }

  function download() {
    const url = URL.createObjectURL(new Blob([JSON.stringify(map,null,2)],{type:'application/json'}))
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = map.source.name.replace(/\.[^.]+$/,'') + '.editup-scenes.json'
    anchor.click()
    setTimeout(()=>URL.revokeObjectURL(url),1000)
  }

  return <section className="scene-map" aria-label="Mapa de cenas">
    <div className="settings-heading">
      <strong>Mapa de cenas · {map.scenes.length}</strong>
      <button className="btn" onClick={download}>Baixar mapa JSON</button>
    </div>
    <div className="settings-actions">
      <label>Cena
        <select value={scene.id} onChange={event=>{
          const id=event.target.value
          setSelected(id)
          setError('')
          video.current.currentTime=map.scenes.find(item=>item.id===id).startFrame/FPS
        }}>
          {map.scenes.map((item,i)=><option key={item.id} value={item.id}>
            {i+1} · {seconds(item.startFrame)}–{seconds(map.scenes[i+1]?.startFrame ?? map.endFrame)} s
          </option>)}
        </select>
      </label>
      <button className="btn" onClick={()=>{video.current.currentTime=scene.startFrame/FPS}}>Ver cena</button>
      <button className="btn" onClick={()=>{
        const frame=frames(video.current.currentTime)
        const next=update(()=>insertSceneCut(map,frame))
        if (next) setSelected(next.scenes.find(item=>item.startFrame===frame).id)
      }}>Adicionar corte no cursor</button>
    </div>
    <div className="settings-actions">
      <label>Quadro inicial
        <input key={scene.id+':'+scene.startFrame} type="number" step="1"
          min={(map.scenes[index-1]?.startFrame ?? -1)+1} max={end-1}
          defaultValue={scene.startFrame} disabled={index===0}
          onKeyDown={event=>{if (event.key==='Enter') event.currentTarget.blur()}}
          onBlur={event=>{
            const input=event.currentTarget
            const frame=input.valueAsNumber
            if (frame!==scene.startFrame && !update(()=>moveSceneStart(map,index,frame))) input.value=String(scene.startFrame)
          }}/>
      </label>
      <button className="btn" disabled={index===0} onClick={()=>{
        if (update(()=>removeSceneCut(map,index))) setSelected(map.scenes[index-1].id)
      }}>Unir à cena anterior</button>
    </div>
    {error && <p role="alert">{error}</p>}
    <div className="scene-annotations">
      {Object.entries(sceneFields).map(([field,label])=><label key={field}>{label}
        <textarea rows={2} maxLength={1000} value={scene[field]} onChange={event=>{
          const value=event.target.value
          onChange({...map,scenes:map.scenes.map(item=>item.id===scene.id?{...item,[field]:value}:item)})
        }}/>
      </label>)}
    </div>
  </section>
}
