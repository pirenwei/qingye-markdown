import './style.css'
import { EditorView } from 'prosemirror-view'
import { TextSelection } from 'prosemirror-state'
import {parseFile} from './markdown.js'
import {applyCommand,createState,findMatches,jump} from './commands.js'
import {controls,reflect,showMenu,dismiss,$,el,arrow} from './controls.js'

const host=window.webkit?.messageHandlers?.host
const post=(action,args={})=>host?.postMessage({action,...args})
const scroll=$('scroll'), source=$('source'), aside=document.querySelector('aside')
const search={text:'',index:0}
const ctx={view:null,sourceMode:false,run,follow,notice,style:{},block:0}
let file, baseline='', name='', scale=100, dirty=false, timer, refreshTimer
let headings=[], cachedDoc, cachedOutput, sourceSnapshot, sourceScroll=0
const images=new Map()
function notice(message) {
  $('notice').textContent=message
  $('notice').hidden=false
  clearTimeout(timer)
  timer=setTimeout(()=>$('notice').hidden=true,2600)
}
function focus() {
  if(ctx.sourceMode) source.focus()
  else ctx.view?.focus()
}
function setDirty(next,force=false) {
  if(force||dirty!==next)post('dirty',{dirty:next})
  dirty=next
  $('dirty').textContent=dirty?'· 未保存':''
}
function getText() {
  if(ctx.sourceMode)return source.value
  const doc=ctx.view.state.doc
  if(cachedDoc!==doc) {
    cachedOutput=file.save(doc)
    cachedDoc=doc
  }
  return cachedOutput
}
function countText() {
  const doc=ctx.view?.state.doc
  const text=ctx.sourceMode?source.value:doc?.textContent||''
  const selected=ctx.sourceMode?source.value.slice(source.selectionStart,source.selectionEnd):
    doc?.textBetween(ctx.view.state.selection.from,ctx.view.state.selection.to,'')||''
  const size=s=>Array.from(s.replace(/\s/g,'')).length
  $('count').textContent=(selected?'已选 '+size(selected)+' / ':'共 ')+size(text)+' 个字符'
}
function updateOutline() {
  const list=$('outline')
  const oldPos=list.scrollTop
  list.replaceChildren()
  headings=[]
  if(ctx.sourceMode) {
    const pattern=/^(#{1,6})\s+(.+)$/gm
    for (const m of source.value.matchAll(pattern))headings.push({level:m[1].length,text:m[2],pos:m.index})
  } else {
    ctx.view.state.doc.descendants((n,pos)=>{
      if(n.type.name==='heading')headings.push({level:n.attrs.level,text:n.textContent,pos})
      if(n.isTextblock)return false
    })
  }
  if(!headings.length)list.append(el('div','empty','还没有标题'))
  const min=headings.reduce((v,h)=>Math.min(v,h.level),6)
  for(const h of headings){
    const b=el('button')
    const top=h.level===min
    if(top)b.append(arrow())
    b.style.setProperty('--indent',top?'10px':(36+Math.min(3,h.level-min-1)*12)+'px')
    b.append(el('span','',h.text||'未命名标题'))
    b.title=h.text
    b.onclick=()=>goHeading(h)
    h.button=b
    list.append(b)
  }
  list.scrollTop=oldPos
  activeHeading()
}
function goHeading(h) {
  if (innerWidth<720)aside.hidden=true
  if (ctx.sourceMode) selectSource(h.pos,h.pos)
  else {
    jump(ctx.view,h.pos+1)
    const node=ctx.view.nodeDOM(h.pos)
    if(node)scroll.scrollTop+=node.getBoundingClientRect().top-scroll.getBoundingClientRect().top-38
  }
  activeHeading(h.pos)
}
function activeHeading(pos) {
  pos??=ctx.sourceMode?source.selectionStart:ctx.view.state.selection.from
  let current=headings[0]
  for(const h of headings)if(h.pos<=pos)current=h
  for(const h of headings) if(h.button.classList.contains('active')!==(h===current))h.button.classList.toggle('active',h===current)
}
function refresh() {
  clearTimeout(refreshTimer)
  try {setDirty(getText()!==baseline)} catch {notice('暂时无法转换这段格式，请尝试撤销');setDirty(true)}
  countText()
  updateOutline()
  if(search.text)showHits(false)
}
function changed() {
  setDirty(true)
  clearTimeout(refreshTimer)
  refreshTimer=setTimeout(refresh,180)
}
function localImage(node) {
  const {src,alt}=node.attrs
  const span=el('span')
  span.contentEditable='false'
  span.title=src
  let entry=images.get(src)
  if (!entry){
    entry={views:new Set(),data:''}
    images.set(src,entry)
    if(/^data:image\/(png|jpe?g|gif|webp);base64,[a-z0-9+/=]+$/i.test(src))entry.data=src
    else if(!/^([a-z]+:|\/)/i.test(src)&&/\.(png|jpe?g|gif|webp)([?#]|$)/i.test(src))post('image',{src})
  }
  function render() {
    span.replaceChildren()
    if (entry.data) {
      const img=el('img')
      img.alt=alt||'';img.src=entry.data
      span.className=''
      span.append(img)
    } else {
      span.className='imageRef'
      span.textContent='图片 · '+(alt||src.split('/').pop()||'未命名')
    }
  }
  entry.views.add(render)
  render()
  return {dom:span,ignoreMutation:()=>true,destroy(){entry.views.delete(render)}}
}
function follow(href) {
  if(href.startsWith('#')) {
    let key=href.slice(1)
    try {key=decodeURIComponent(key)}catch{}
    const match=headings.find(h=>h.text===key||h.text.toLowerCase().replace(/\s+/g,'-')===key.toLowerCase())
    if(match)goHeading(match)
    else notice('未找到链接指向的标题')
  } else if(/^https?:\/\//i.test(href))post('external',{url:href})
  else if(/\.(md|markdown|mdown|mkd|mdwn|mkdn)([?#]|$)/i.test(href))post('relative',{url:href})
  else notice('可打开网页、文档内标题和同目录下的 Markdown 文件')
}
function createEditor(text) {
  const parsed=parseFile(text)
  const state=createState(parsed.doc,search,notice)
  ctx.view?.destroy()
  file=parsed
  ctx.view=new EditorView($('mount'),{
    state,attributes:{'aria-label':'可编辑正文',role:'textbox','aria-multiline':'true',spellcheck:'false',autocorrect:'off',autocapitalize:'off'},
    nodeViews:{image:localImage},
    handleDOMEvents:{
      click(view,e) {
        const a=e.target.closest('a[data-href]')
        if(!a)return false
        e.preventDefault()
        if(e.metaKey||e.ctrlKey)follow(a.dataset.href)
        else notice('⌘ 点按打开链接，⌘K 编辑链接')
        return true
      },
      drop(view,e) {if(e.dataTransfer?.files?.length){e.preventDefault();return true}return false}
    },
    dispatchTransaction(tr) {
      const next=this.state.apply(tr)
      this.updateState(next)
      if(tr.docChanged)changed()
      if(tr.docChanged||tr.selectionSet||tr.storedMarksSet) {
        reflect(ctx)
        if(!tr.docChanged){activeHeading();countText()}
      }
    }
  })
  if (state.doc.firstChild?.type.name==='heading' && state.doc.childCount>1 && state.doc.child(1).type.name==='paragraph'){
    const pos=state.doc.child(0).nodeSize+1
    ctx.view.dispatch(state.tr.setSelection(TextSelection.create(state.doc,pos)))
  }
}
function load(data) {
  clearTimeout(refreshTimer)
  dismiss()
  name=data.name
  baseline=data.text
  document.title=name+' — 轻页'
  images.clear()
  search.text='';search.index=0;$('search').hidden=true;$('query').value=''
  sourceSnapshot=null;source.value='';sourceScroll=0
  ctx.sourceMode=false
  try { createEditor(data.text) }
  catch {ctx.sourceMode=true;source.value=data.text;notice('此文档含暂不支持的结构，已保留原文并打开源码')}
  scroll.hidden=ctx.sourceMode;source.hidden=!ctx.sourceMode
  scroll.scrollTop=0;source.scrollTop=0
  updateOutline();reflect(ctx);countText()
  setDirty(false,true)
  if (!data.text) focus()
}
function saved(data) {
  baseline=data.text;name=data.name
  document.title=name+' — 轻页'
  setDirty(getText()!==baseline,true)
  notice(dirty?'已保存，仍有新的更改':'已保存到 '+name)
}
function toggleSource() {
  endFind()
  if(!ctx.sourceMode) {
    try {sourceSnapshot=getText()}catch{return notice('无法转换为 Markdown，请尝试撤销上一次操作')}
    sourceScroll=scroll.scrollTop
    if(source.value!==sourceSnapshot)source.value=sourceSnapshot
    const pos=ctx.view.state.selection.$from
    const needle=pos.parent.textContent.slice(0,pos.parentOffset).slice(-16)
    const approx=Math.round(source.value.length*pos.pos/Math.max(1,ctx.view.state.doc.content.size))
    const near=needle?source.value.indexOf(needle,Math.max(0,approx-80)):-1
    const cursor=near>=0?near+needle.length:approx
    ctx.sourceMode=true
    scroll.hidden=true;source.hidden=false
    selectSource(cursor,cursor)
  } else {
    const changed=source.value!==sourceSnapshot
    if(changed) {
      try {createEditor(source.value)}catch{return notice('无法显示此结构，请继续在源码中编辑')}
    }
    ctx.sourceMode=false;scroll.hidden=false;source.hidden=true
    if(changed) {
      const fraction=source.selectionStart/Math.max(1,source.value.length)
      jump(ctx.view,Math.round(fraction*ctx.view.state.doc.content.size))
      scroll.scrollTop=fraction*scroll.scrollHeight-scroll.clientHeight/3
    }else{scroll.scrollTop=sourceScroll;focus()}
  }
  refresh();reflect(ctx)
}
function selectSource(start,end) {
  source.focus()
  source.setSelectionRange(start,end)
  const above=source.value.slice(0,start).split('\n')
  const lineHeight=Number.parseFloat(getComputedStyle(source).lineHeight)
  const estimate=above.length/Math.max(1,source.value.split('\n').length)
  source.scrollTop=Math.max(0,estimate*Math.max(above.length*lineHeight,source.scrollHeight)-source.clientHeight/3)
}
function showHits(move=true,step=0) {
  const q=search.text
  let hits=[]
  if(q&&ctx.sourceMode) {
    const str=source.value.toLowerCase()
    for(let i=0;(i=str.indexOf(q.toLowerCase(),i))>=0;i+=q.length)hits.push({from:i,to:i+q.length})
  } else if(q) hits=findMatches(ctx.view.state.doc,q)
  search.index=hits.length?(search.index+step+hits.length)%hits.length:0
  $('hits').textContent=q?(hits.length?search.index+1:0)+' / '+hits.length:''
  const active=hits[search.index]
  if(ctx.sourceMode){
    if(active&&move) {selectSource(active.from,active.to);$('query').focus()}
  } else {
    const {state,dispatch}=ctx.view
    const tr=state.tr.setMeta('addToHistory',false)
    if(active&&move)tr.setSelection(TextSelection.create(state.doc,active.from,active.to)).scrollIntoView()
    dispatch(tr)
    if(active&&move) {
      const target=scroll.querySelector('.currentMatch')
      if(target) {
        const rect=target.getBoundingClientRect()
        const area=scroll.getBoundingClientRect()
        if(rect.top<area.top+65||rect.bottom>area.bottom-15)scroll.scrollTop+=rect.top-area.top-area.height/3
      }
    }
  }
}
function endFind() {
  if($('search').hidden)return
  $('search').hidden=true;search.text='';search.index=0
  showHits(false)
  focus()
}
function run(key,value) {
  if(['undo','redo'].includes(key) && (ctx.sourceMode || document.activeElement.tagName==='INPUT')) {
    document.execCommand(key);return
  }
  if(['save','saveAs','new','open'].includes(key)){dismiss();post(key);return}
  if(['sourceMode','source'].includes(key)){dismiss();toggleSource();return}
  if(key==='sidebar'){aside.hidden=!aside.hidden;return}
  if(['smaller','bigger','resetZoom'].includes(key)){
    scale=key==='resetZoom'?100:Math.max(60,Math.min(220,scale+(key==='bigger'?10:-10)))
    document.documentElement.style.setProperty('--scale',scale/100)
    $('resetZoom').querySelector('span').textContent=scale+'%'
    $('smaller').disabled=scale===60;$('bigger').disabled=scale===220
    return
  }
  if(key==='find'){
    dismiss();$('search').hidden=false
    const selected=ctx.sourceMode?source.value.slice(source.selectionStart,source.selectionEnd):getSelection().toString()
    if(selected&&selected.length<100)$('query').value=selected
    $('query').focus();$('query').select()
    search.text=$('query').value;search.index=0;showHits()
    return
  }
  if(key==='next'||key==='previous'){showHits(true,key==='next'?1:-1);return}
  if(key==='done'){endFind();return}
  if(ctx.sourceMode)return notice('回到正文后可设置文字格式')
  if(value===undefined && showMenu(key,ctx))return
  dismiss()
  if(!applyCommand(ctx.view,key,value)&&!['undo','redo'].includes(key))notice('此处不支持该格式')
  reflect(ctx)
}
$('query').oninput=e=>{search.text=e.target.value;search.index=0;showHits()}
$('query').onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();run(e.shiftKey?'previous':'next')}}
source.oninput=changed
source.onselect=countText
source.onkeyup=()=>activeHeading()
source.onclick=()=>activeHeading()
document.addEventListener('keydown',e=>{
  if(e.isComposing)return
  if(e.key==='Escape') {
    if(!$('popover').hidden) {dismiss();focus()}
    else endFind()
    return
  }
  if(!e.metaKey||e.altKey)return
  const key=(e.shiftKey?{KeyM:'source',KeyX:'strike',Backslash:'clear',KeyS:'saveAs',Equal:'bigger'}:
    {KeyF:'find',KeyK:'link',KeyS:'save',KeyN:'new',KeyO:'open',Equal:'bigger',Minus:'smaller',Digit0:'resetZoom'})[e.code]
  if(key) {e.preventDefault();run(key)}
})
scroll.addEventListener('scroll',()=>{
  if(ctx.sourceMode||!ctx.view||!headings.length)return
  const rect=scroll.getBoundingClientRect()
  const pos=ctx.view.posAtCoords({left:rect.left+rect.width/2,top:rect.top+56})
  if(pos)activeHeading(pos.pos)
},{passive:true})
aside.hidden=innerWidth<=720
matchMedia('(max-width:720px)').addEventListener('change',e=>{aside.hidden=e.matches})
controls(ctx)
window.editorHost={load,saved,getText,command:run,image({src,data}){
  const entry=images.get(src)
  if(entry&&data){entry.data=data;for(const render of entry.views)render()}
}}
if(host)post('ready')
else load({name:'欢迎使用轻页.md',text:WELCOME_TEXT})
