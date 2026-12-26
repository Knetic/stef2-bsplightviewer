import {renderer,add,sub,mul,unit,cross} from './render.js'
const $=id=>document.getElementById(id)
const canvas=document.querySelector('canvas'),dialog=document.querySelector('dialog')
let places
const academy={
  'Atrium':[ -5800,1248,-78,0,4 ],
  'Spotlights':[ -1034,850,-138,-90,13 ],
  'Courtyard':[ -3310,-240,-8,-77,-10 ],
  'Glass walk':[ -3910,320,-63,0,-4 ],
  'Academy hall':[ -3340,580,-34,90,5 ],
  'Player start':[ -2424,5352,1170,225,0 ],
  'Sun lights':[ -2880,-5100,2450,90,0 ]
}
const state={mode:0,xray:false,selected:0,hovered:0,exposure:1.25,size:7}
let yaw,pitch,dirty=true,hidden=false,lights,render,visible=[],pending=null
const groups=['World only','Entity only','Shared'],types=['Point','Spot','Sun']
const enabled=new Set([...groups,...types]),keys=new Set()
const rad=Math.PI/180,fmt=n=>Number((+n).toFixed(4)).toString()
function orient(y,p){
  yaw=y;pitch=Math.max(-1.568,Math.min(1.568,p))
  state.front=[Math.cos(yaw)*Math.cos(pitch),Math.sin(yaw)*Math.cos(pitch),Math.sin(pitch)]
  state.right=[Math.sin(yaw),-Math.cos(yaw),0]
  state.up=cross(state.right,state.front)
  dirty=true
}
function jump([x,y,z,a,b]){
  state.eye=[x,y,z];orient(a*rad,b*rad);canvas.focus()
}
function fly(){
  const l=lights[state.selected-1]
  if(!l)return
  const dir=unit(sub(state.eye,l.pos))
  const offset=places===academy&&l.kind==='Spot'?sub([-1034,720,-115],l.pos):Math.hypot(...dir)?mul(dir,90):[90,0,0]
  state.eye=add(l.pos,offset)
  orient(Math.atan2(-offset[1],-offset[0]),Math.atan2(-offset[2],Math.hypot(...offset.slice(0,2))))
  canvas.focus()
}
function select(id){
  state.selected=id
  $('lights').value=String(id)
  $('focus').disabled=!id;$('clear').hidden=!id
  const pane=$('details')
  pane.replaceChildren()
  function element(tag,text,parent=pane){
    const el=document.createElement(tag);el.textContent=text;parent.append(el);return el
  }
  if(!id){
    element('p',visible.length?'Click a diamond to inspect it, or choose a light above and press F to move closer.':'No lights match the filters.')
    element('p','The filters control markers. The baked lightmaps stay visible.')
    if(visible.length){
      element('h3','Nearest lights')
      element('div','').id='nearby'
      nearest()
    }
  }else{
    const {raw:r,kind,group,pos,rgb,target,entity}=lights[id-1]
    const row=element('div','');row.className='row'
    const swatch=element('div','',row);swatch.className='swatch'
    swatch.style.background='rgb('+rgb.map(x=>Math.round(x*255)).join(',')+')'
    element('b',kind+' · '+group,row)
    function fields(obj){
      const dl=element('dl','')
      for(const [key,value] of Object.entries(obj)){
        element('dt',key,dl);element('dd',value,dl)
      }
    }
    fields({'Origin':pos.map(fmt).join('  '),'RGB':rgb.map(fmt).join('  '),'Brightness':fmt(r.brightness),'Spawnflags':r.spawnflags})
    if(kind!=='Sun'){
      element('h3','Falloff')
      fields({'Start distance':fmt(r.falloff_start_dist),'End distance':fmt(r.falloff_end_dist),
        'Curvature':fmt(r.falloff_curvature)+(Number(r.falloff_curvature)===0?' · Linear':' · Curved'),
        'Dot product weight':fmt(r.dot_product_weight)})
    }
    if(target){
      element('h3',kind==='Spot'?'Cone angles':'Direction')
      fields({'Target':r.target,'Target position':target.map(fmt).join(' ')})
      if(kind==='Spot')fields({'Hotspot':fmt(r.angle_hotspot)+'°','Penumbra':fmt(r.angle_penumbra)+'°','Spherical ambient':fmt(r.spherical_ambient)})
    }else if(r.target)element('p','Missing target '+r.target+'. Compiled as a point light.')
    const details=element('details','')
    element('summary','BSP entity '+entity+' · raw properties',details)
    element('pre',Object.entries(r).map(([k,v])=>k+'  '+v).join('\n'),details)
  }
  render.update(hidden?[]:visible,id);dirty=true
}
function nearest(){
  const list=$('nearby')
  if(!list||!state.eye)return
  const sorted=visible.map(l=>[l,Math.hypot(...sub(l.pos,state.eye))]).sort((a,b)=>a[1]-b[1])
  list.replaceChildren(...sorted.slice(0,6).map(([l,d])=>{
    const button=document.createElement('button')
    const dot=document.createElement('i'),distance=document.createElement('small')
    dot.style.background='rgb('+l.rgb.map(n=>Math.round(255*n)).join(',')+')'
    distance.textContent=Math.round(d)+' u'
    button.append(dot,'#'+l.id+' · '+l.kind+' · '+l.group,distance)
    button.onclick=()=>select(l.id)
    return button
  }))
}
function refresh(){
  visible=lights.filter(l=>enabled.has(l.group)&&enabled.has(l.kind))
  for(const g of groups){
    const label=document.querySelector('[data-group="'+g+'"]')
    label.firstChild.checked=enabled.has(g)
    label.lastChild.textContent=lights.filter(l=>l.group===g&&enabled.has(l.kind)).length
  }
  for(const t of types){
    const btn=$(t)
    btn.setAttribute('aria-pressed',enabled.has(t))
    btn.textContent=t+' '+lights.filter(l=>l.kind===t&&enabled.has(l.group)).length
  }
  $('total').textContent=visible.length+' / '+lights.length
  $('lights').replaceChildren(new Option('Choose a light…',0),...visible.map(l=>new Option('#'+l.id+' · '+l.kind+' · '+l.group,l.id)))
  select(visible.some(l=>l.id===state.selected)?state.selected:0)
}
function toggle(k){if(enabled.has(k))enabled.delete(k);else enabled.add(k);refresh()}
function controls(){
  for(const g of groups){
    const label=document.createElement('label'),check=document.createElement('input')
    label.dataset.group=g;check.type='checkbox';check.onchange=()=>toggle(g)
    label.append(check,g,document.createElement('span'));$('groups').append(label)
  }
  for(const t of types){
    const button=document.createElement('button');button.id=t;button.onclick=()=>toggle(t);$('types').append(button)
  }
  for(const name of Object.keys(places))$('place').add(new Option(name,name))
  $('place').onchange=()=>{if($('place').value)jump(places[$('place').value]);$('place').value=''}
  $('lights').onchange=()=>select(+$('lights').value)
  $('focus').onclick=fly;$('clear').onclick=()=>select(0)
  $('all').onclick=()=>{for(const k of [...groups,...types])enabled.add(k);if(hidden)$('hide').click();refresh()}
  $('xray').onclick=()=>{$('xray').setAttribute('aria-pressed',state.xray=!state.xray);dirty=true}
  $('hide').onclick=()=>{
    hidden=!hidden;$('hide').textContent=hidden?'Show lights':'Hide lights'
    $('hide').setAttribute('aria-pressed',hidden);render.update(hidden?[]:visible,state.selected);dirty=true
  }
  for(const k of ['exposure','size'])$(k).oninput=()=>{state[k]=+$(k).value;dirty=true}
  Array.from($('modes').children).forEach((b,i)=>b.onclick=()=>{
    $('modes').children[state.mode].classList.remove('on');state.mode=i;b.classList.add('on');dirty=true
  })
  $('help').onclick=()=>{keys.clear();dialog.showModal()}
  $('close').onclick=()=>dialog.close()
  window.onkeydown=e=>{
    if(dialog.open||e.altKey||e.metaKey)return
    if(e.target.matches('input,select')&&!['Escape','KeyF'].includes(e.code))return
    if(e.repeat)return
    if(e.code==='Escape'){select(0);canvas.focus()}
    if(e.code==='Home')jump(Object.values(places)[0])
    if(e.code==='KeyH')$('hide').click()
    if(e.code==='KeyX')$('xray').click()
    if(e.code==='KeyF')fly()
    if(e.key==='?')$('help').click()
    keys.add(e.code)
  }
  window.onkeyup=e=>keys.delete(e.code)
  window.onblur=()=>keys.clear()
  let drag=null
  function hover(id){
    state.hovered=id
    $('tag').style.display=id?'block':'none'
    if(id)$('tag').textContent='#'+id+' · '+lights[id-1].kind+' · '+lights[id-1].group
    canvas.style.cursor=id?'pointer':'crosshair'
  }
  function request(e,click){
    const r=canvas.getBoundingClientRect(),locked=document.pointerLockElement===canvas
    const x=locked?r.width/2:e.clientX-r.left,y=locked?r.height/2:e.clientY-r.top
    pending={xy:[Math.floor(x*canvas.width/r.width),Math.floor(y*canvas.height/r.height)],click,x,y}
  }
  canvas.oncontextmenu=e=>e.preventDefault()
  canvas.onpointerdown=e=>{
    canvas.focus();drag={x:e.clientX,y:e.clientY,moved:false}
    if(!document.pointerLockElement)canvas.setPointerCapture(e.pointerId)
    hover(0);pending=null
  }
  canvas.onpointermove=e=>{
    if(drag||document.pointerLockElement){
      if(drag&&Math.hypot(e.clientX-drag.x,e.clientY-drag.y)>3)drag.moved=true
      orient(yaw-e.movementX*.003,pitch-e.movementY*.003)
    }else if(!pending?.click)request(e,false)
  }
  canvas.onpointerup=e=>{if(drag&&!drag.moved&&e.button===0)request(e,true);drag=null}
  canvas.onpointercancel=()=>drag=null
  canvas.onpointerleave=()=>{if(!pending?.click)pending=null;hover(0);dirty=true}
  canvas.ondblclick=()=>canvas.requestPointerLock?.()
  document.onpointerlockchange=()=>{
    drag=null;hover(0);dirty=true
    $('scene').classList.toggle('locked',!!document.pointerLockElement)
  }
  canvas.onwheel=e=>{e.preventDefault();state.eye=add(state.eye,mul(state.front,-Math.sign(e.deltaY)*36));dirty=true}
  jump(Object.values(places)[0]);refresh()
  let last=performance.now(),listedAt=null
  function frame(t){
    const dt=Math.min(.06,(t-last)/1000);last=t
    const ratio=Math.min(devicePixelRatio,1.6)
    const w=Math.round(canvas.clientWidth*ratio),h=Math.round(canvas.clientHeight*ratio)
    if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;dirty=true}
    const axis=(a,b)=>Number(keys.has('Key'+a))-Number(keys.has('Key'+b))
    const move=add(add(mul(state.front,axis('W','S')),mul(state.right,axis('D','A'))),[0,0,axis('E','Q')])
    if(Math.hypot(...move)){
      const speed=keys.has('ShiftLeft')?1100:keys.has('ControlLeft')?65:300
      state.eye=add(state.eye,mul(unit(move),speed*dt));dirty=true
    }
    if(pending){
      const {xy,click,x,y}=pending;pending=null
      const id=render.draw(state,xy)
      if(click)select(id)
      hover(click?0:id)
      $('tag').style.left=Math.max(0,Math.min(x+14,canvas.clientWidth-190))+'px'
      $('tag').style.top=Math.max(0,y-36)+'px'
      dirty=true
    }
    if(dirty){
      if(listedAt!==state.eye){nearest();listedAt=state.eye}
      render.draw(state)
      $('coords').textContent=state.eye.map((n,i)=>'XYZ'[i]+' '+Math.round(n)).join('   ·   ')
      dirty=false
    }
    requestAnimationFrame(frame)
  }
  requestAnimationFrame(frame)
}
async function start(){
  const maps=await (await fetch('/maps')).json()
  if(!maps.length)throw Error('No BSP maps found in the installed PK3s.')
  const picker=$('map'),requested=new URLSearchParams(location.search).get('map')
  const name=maps.includes(requested)?requested:maps.includes('m2l1-sfa')?'m2l1-sfa':maps[0]
  const categories=[
    ['Campaign',/^m[0-9]/],['Enterprise',/^ent-/],['Multiplayer',/(^|_)(dm|ctf|hm)_/],['Other',/.*/]
  ]
  const groups=new Map()
  for(const id of maps.sort((a,b)=>a.localeCompare(b,'en',{numeric:true}))){
    const [label]=categories.find(([,pattern])=>pattern.test(id))
    if(!groups.has(label)){
      const group=document.createElement('optgroup')
      group.label=label;groups.set(label,group)
    }
    groups.get(label).append(new Option(id==='m2l1-sfa'?'m2l1-sfa � Starfleet Academy':id,id))
  }
  for(const [label] of categories)if(groups.has(label))picker.append(groups.get(label))
  picker.value=name;picker.disabled=false
  // Navigation releases the old WebGL context and gives each map a bookmarkable URL.
  picker.onchange=()=>location.search='?map='+encodeURIComponent(picker.value)
  window.onpageshow=()=>{picker.value=name}
  document.title=name+' � BSP Light Viewer'
  $('message').textContent='Reading '+name+'�'
  const response=await fetch('/map/'+encodeURIComponent(name))
  if(!response.ok)throw Error('Cannot load the map')
  const bytes=await response.arrayBuffer(),length=new DataView(bytes).getUint32(0,true)
  const info=JSON.parse(new TextDecoder().decode(new Uint8Array(bytes,4,length)))
  places=name==='m2l1-sfa'?academy:info.views
  if(!info.parts[2][1])$('note').textContent='No baked lightmaps'
  lights=info.lights;render=renderer(canvas,bytes.slice(4+length),info)
  controls();$('message').hidden=true
}
start().catch(e=>{$('message').textContent=e.message;console.error(e)})
