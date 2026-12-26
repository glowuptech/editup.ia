import {useRef} from 'react'
import {CodeXml,SlidersHorizontal,Sparkles} from 'lucide-react'

const tabs = [
  ['copilot','Copiloto',Sparkles],
  ['adjustments','Ajustes',SlidersHorizontal],
  ['code','Código',CodeXml]
]

export default function StudioTabs({active,onChange,children}) {
  const buttons=useRef([])
  function navigate(event,index) {
    let next
    if(event.key==='ArrowRight') next=(index+1)%tabs.length
    if(event.key==='ArrowLeft') next=(index+tabs.length-1)%tabs.length
    if(event.key==='Home') next=0
    if(event.key==='End') next=tabs.length-1
    if(next===undefined)return
    event.preventDefault()
    onChange(tabs[next][0])
    buttons.current[next]?.focus()
  }

  return <section className="studio-workbench" aria-label="Ferramentas de edição">
    <div className="studio-tabs" role="tablist" aria-label="Ferramentas de edição">
      {tabs.map(([id,label,Icon],index)=><button key={id} ref={node=>{buttons.current[index]=node}}
        type="button" id={'studio-tab-'+id} role="tab" aria-selected={active===id}
        aria-controls={'studio-panel-'+id} tabIndex={active===id?0:-1}
        onKeyDown={event=>navigate(event,index)} onClick={()=>onChange(id)}>
        <Icon size={16} aria-hidden="true"/>{label}
      </button>)}
    </div>
    {children}
  </section>
}

export function StudioPanel({id,active,className='',children}) {
  return <section id={'studio-panel-'+id} className={'studio-panel '+className}
    role="tabpanel" aria-labelledby={'studio-tab-'+id} hidden={active!==id}>
    {children}
  </section>
}
