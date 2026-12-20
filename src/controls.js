import { Menu,FolderOpen,FilePlus2,Save,Undo2,Redo2,ChevronDown,ChevronUp,Bold,Italic,Underline,
  Strikethrough,Pencil,Link2,List,Quote,RemoveFormatting,Search,Code,Minus,Plus,
  Check,X,Ellipsis,Feather,SquarePen } from 'lucide'
import {undoDepth,redoDepth} from 'prosemirror-history'
import {fonts} from './markdown.js'
import {ancestor,markAt,linkRange,updateLink} from './commands.js'
export const $=id=>document.getElementById(id)
export function el(tag,cls='',label='') {
  const node=document.createElement(tag)
  if (cls) node.className=cls
  if (label)node.textContent=label
  return node
}
export function icon(paths,small=false) {
  const ns='http://www.w3.org/2000/svg'
  const make=(tag,attrs)=>{
    const node=document.createElementNS(ns,tag)
    for(const key in attrs)node.setAttribute(key,attrs[key])
    return node
  }
  const svg=make('svg',{viewBox:'0 0 24 24',fill:'none',stroke:'currentColor','stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':true})
  for(const [tag,attrs] of paths) svg.append(make(tag,attrs))
  if(small)svg.classList.add('small')
  return svg
}
function button(host,id,title,paths,label,fn,cls='') {
  const b=el('button',cls)
  b.id=id
  b.title=title
  b.setAttribute('aria-label',title.split('  ')[0])
  if(paths)b.append(icon(paths))
  if(label)b.append(el('span','',label))
  b.onmousedown=e=>e.preventDefault()
  b.onclick=fn
  host.append(b)
  return b
}
const palette=['#202327','#696e74','#ba3031','#d36c14','#957419','#008b76','#20834a','#1b70d7','#274695','#7d44c0','#c33989','#ffffff']
const highlights=['#fff49c','#ffdda2','#ffcaca','#ffd5ee','#dfcaff','#cfe3ff','#acf1de','#c5efb1','#e0e4e7','#fad975','#f0a4ae','#a9d9f8']
const blocks=['正文','标题 1','标题 2','标题 3','标题 4','标题 5','标题 6']
const dropdowns=['block','font','size','bg','color','link','more','list']
const formats=['block','font','size','bold','italic','underline','strike','color','bg','link','list','quote','clear']
const menu=$('popover')
const ctrl=$('toolbar')
export const arrow=()=>icon(ChevronDown,true)
let owner=null
export function dismiss(){
  if (owner)owner.setAttribute('aria-expanded','false')
  owner=null
  menu.hidden=true
  menu.replaceChildren()
}
export function controls(ctx) {
  function action(id,paths,title,label,cls='') {
    return button(ctrl,id,title,paths,label,()=>ctx.run(id),cls)
  }
  action('sidebar',Menu,'文档大纲  ⌥⌘S')
  action('open',FolderOpen,'打开文件  ⌘O','打开')
  action('new',FilePlus2,'新建文档  ⌘N',null,'narrow')
  action('save',Save,'保存  ⌘S')
  ctrl.append(el('i'))
  action('undo',Undo2,'撤销  ⌘Z',null,'narrow')
  action('redo',Redo2,'重做  ⇧⌘Z',null,'narrow')
  ctrl.append(el('i','narrow'))
  action('block',null,'段落样式','正文','dropdown').append(arrow())
  action('font',null,'字体','苹方','dropdown').append(arrow())
  action('size',null,'字号（像素）','17','dropdown').append(arrow())
  ctrl.append(el('i'))
  action('bold',Bold,'加粗  ⌘B')
  action('italic',Italic,'斜体  ⌘I')
  action('underline',Underline,'下划线  ⌘U')
  action('strike',Strikethrough,'删除线  ⇧⌘X',null,'less')
  action('color',null,'文字颜色','A')
  action('bg',Pencil,'高亮颜色')
  action('link',Link2,'插入或编辑链接  ⌘K',null,'less')
  action('list',List,'列表',null,'less')
  action('quote',Quote,'引用',null,'less')
  action('clear',RemoveFormatting,'清除文字格式  ⇧⌘\\',null,'less')
  action('more',Ellipsis,'更多格式').style.display='none'
  ctrl.append(el('i'))
  action('find',Search,'查找  ⌘F')
  action('sourceMode',Code,'切换源码  ⇧⌘M','源码')
  for (const id of dropdowns) $(id).setAttribute('aria-haspopup','true')
  $('nameplate').append(icon(Feather),el('span','','轻页'))
  button($('zoom'),'smaller','缩小  ⌘−',Minus,null,()=>ctx.run('smaller'))
  button($('zoom'),'resetZoom','实际大小  ⌘0',null,'100%',()=>ctx.run('resetZoom'))
  button($('zoom'),'bigger','放大  ⌘+',Plus,null,()=>ctx.run('bigger'))
  for (const [id,paths,title] of [['previous',ChevronUp,'上一处'],['next',ChevronDown,'下一处'],['done',X,'结束查找']])
    button($('search'),id,title,paths,null,()=>ctx.run(id))
  document.addEventListener('mousedown',e=>{
    if(!menu.hidden&&!menu.contains(e.target)&&!owner?.contains(e.target)) dismiss()
  })
  window.addEventListener('resize',dismiss)
}
function item(label,fn,checked=false) {
  const b=el('button','item'+(checked?' checked':''),label)
  if (checked)b.append(icon(Check,true))
  b.onmousedown=e=>e.preventDefault()
  b.onclick=()=>{dismiss();fn()}
  menu.append(b)
  return b
}
function divider(){menu.append(el('div','divider'))}
export function showMenu(id,ctx) {
  if(!dropdowns.includes(id))return false
  const {view,run,style}=ctx
  const prev=owner
  dismiss()
  if(prev===$(id))return true
  owner=$(id).offsetWidth?$(id):$('more')
  owner.setAttribute('aria-expanded','true')
  menu.style.width=({size:95,block:144,font:212,color:236,bg:236,link:310})[id]+'px'
  if(['more','list'].includes(id))menu.style.width='168px'
  const {state}=view
  if(id==='font'){
    item('跟随正文',()=>run('font',null),!style.font)
    divider()
    for(const [font,name] of Object.entries(fonts)){
      if(!document.fonts.check('16px "'+font+'"','中文Aa')||font==='Microsoft YaHei'&&!ctx.hasYahei)continue
      const b=item(name,()=>run('font',font),style.font===font)
      b.style.fontFamily=font
      b.style.fontSize='16px'
      b.style.height='35px'
    }
  }
  if(id==='size'){
    item('默认',()=>run('size',null),!style.size)
    divider()
    for(const sz of [10,12,13,14,15,16,17,18,20,22,24,26,28,32,36,40,48,56,64,72])
      item(String(sz),()=>run('size',sz),style.size===sz)
  }
  if(id==='block'){
    blocks.forEach((label,i)=>{
      const b=item(label,()=>run('block',i),ctx.block===i)
      if (i) {b.style.fontWeight=600;b.style.fontSize=(22-i*1.35)+'px';b.style.height='35px'}
    })
    divider()
    item('代码块',()=>run('block','code'),ctx.block==='code')
    item('行内代码',()=>run('code'),!!markAt(state,'code'))
  }
  if(id==='color'||id==='bg'){
    item(id==='bg'?'移除高亮':'默认文字颜色',()=>run(id,null),!style[id])
    const grid=el('div','grid')
    for(const c of (id==='bg'?highlights:palette)) {
      const b=button(grid,'swatch-'+c.slice(1),c,null,null,()=>{dismiss();run(id,c)})
      b.style.backgroundColor=c
      if(c===style[id]){b.style.color=Number.parseInt(c.slice(1,3),16)>185?'#191e22':'#fff';b.append(icon(Check,true))}
    }
    menu.append(grid)
    const form=el('form')
    const input=el('input')
    input.placeholder='自定义色值，如 #008B76'
    input.setAttribute('aria-label','自定义颜色，输入后按回车')
    input.pattern='#?[0-9A-Fa-f]{6}'
    input.value=style[id]||''
    input.required=true
    form.append(input)
    form.onsubmit=e=>{e.preventDefault();const v='#'+input.value.replace('#','').toLowerCase();dismiss();run(id,v)}
    menu.append(form)
  }
  if(id==='list'){
    item('项目符号列表',()=>run('list','bullet'),!!ancestor(state,'bullet_list'))
    item('编号列表',()=>run('list','ordered'),!!ancestor(state,'ordered_list'))
  }
  if(id==='more') {
    for(const [name,key,val] of [['删除线','strike'],['链接','link'],['项目符号列表','list','bullet'],['编号列表','list','ordered'],['引用','quote'],['清除格式','clear']])
      item(name,()=>run(key,val))
    if (innerWidth<=720) {
      divider()
      for(const [label,k] of [['新建','new'],['撤销','undo'],['重做','redo']])item(label,()=>run(k))
    }
  }
  if(id==='link'){
    const {mark}=linkRange(state)
    const form=el('form'),input=el('input'),row=el('div')
    input.type='text';input.value=mark?.attrs.href||'';input.placeholder='网址或相对文件路径';input.required=true
    input.setAttribute('aria-label',input.placeholder)
    const set=href=>{updateLink(state,view.dispatch,href);dismiss();view.focus()}
    if(mark) {
      const remove=el('button','','移除链接')
      remove.type='button';remove.onclick=()=>set(null);row.append(remove)
      const open=el('button','','打开链接')
      open.type='button';open.onclick=()=>{dismiss();ctx.follow(mark.attrs.href)};row.append(open)
    }
    row.append(el('button','primary','确定'))
    form.append(input,row)
    form.onsubmit=e=>{
      e.preventDefault()
      const href=input.value.trim()
      if(!href||(/^[a-z][a-z0-9+.-]*:/i.test(href)&&!/^https?:\/\//i.test(href)))return ctx.notice('请输入网页地址或相对路径')
      set(href.replace(/ /g,'%20'))
    }
    menu.append(form)
  }
  menu.hidden=false
  const r=owner.getBoundingClientRect()
  menu.style.left=Math.max(7,Math.min(innerWidth-menu.offsetWidth-7,r.left-3))+'px'
  menu.style.top=(r.bottom+5)+'px'
  if(id==='link'){menu.querySelector('input').select();menu.querySelector('input').focus()}
  return true
}

function active(id,on) {
  $(id).classList.toggle('active',!!on)
  $(id).setAttribute('aria-pressed',String(!!on))
}
export function reflect(ctx) {
  const {view,sourceMode}=ctx
  for(const key of [...formats,'more'])$(key).disabled=sourceMode
  active('sourceMode',sourceMode)
  $('sourceMode').replaceChildren(icon(sourceMode?SquarePen:Code),el('span','',sourceMode?'正文':'源码'))
  $('sourceMode').title=(sourceMode?'回到正文':'切换源码')+'  ⇧⌘M'
  $('mode').textContent=sourceMode?'Markdown 源码':'Markdown'
  if(sourceMode){$('undo').disabled=$('redo').disabled=false;return}
  const {state}=view
  $('undo').disabled=!undoDepth(state)
  $('redo').disabled=!redoDepth(state)
  const {parent}=state.selection.$from
  ctx.block=parent.type.name==='heading'?parent.attrs.level:parent.type.spec.code?'code':0
  ctx.style=markAt(state,'paint')?.attrs||{}
  $('block').querySelector('span').textContent=blocks[ctx.block]||'代码块'
  $('size').querySelector('span').textContent=ctx.style.size||({1:35,2:25,3:21,4:19,5:18,6:16})[ctx.block]||17
  $('font').querySelector('span').textContent=fonts[ctx.style.font]||(ctx.block==='code'?'Menlo':'苹方')
  for(const key of ['bold','italic','underline','strike','link']) active(key,markAt(state,key))
  for(const key of ['bg','color']) {
    $(key).style.setProperty('--swatch',ctx.style[key]||'')
    active(key,ctx.style[key])
  }
  active('list',ancestor(state,'bullet_list')||ancestor(state,'ordered_list'))
  active('quote',ancestor(state,'blockquote'))
}
