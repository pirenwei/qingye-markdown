import { EditorState, Plugin, TextSelection } from 'prosemirror-state'
import { Decoration, DecorationSet } from 'prosemirror-view'
import { baseKeymap, toggleMark, setBlockType, wrapIn, lift, chainCommands, exitCode } from 'prosemirror-commands'
import { wrapInList, splitListItem, sinkListItem, liftListItem } from 'prosemirror-schema-list'
import { inputRules, textblockTypeInputRule, wrappingInputRule, undoInputRule } from 'prosemirror-inputrules'
import { undo, redo, history } from 'prosemirror-history'
import { keymap } from 'prosemirror-keymap'
import { tableEditing, goToNextCell, isInTable } from 'prosemirror-tables'
import { gapCursor } from 'prosemirror-gapcursor'
import { dropCursor } from 'prosemirror-dropcursor'
import { schema } from './markdown.js'

const {nodes:N,marks:M}=schema
const names={bold:'strong',italic:'em',underline:'underline',strike:'strike',code:'code',link:'link',paint:'paint'}
export function markAt(state,key) {
  const {selection,storedMarks}=state
  const {from,to,$from}=selection
  const type=M[names[key]]
  if(selection.empty) return type.isInSet(storedMarks||$from.marks()) || (key==='link'&&type.isInSet($from.nodeAfter?.marks||[]))
  let found=null
  state.doc.nodesBetween(from,to,node=>{
    if (found) return false
    if(node.isInline) found=type.isInSet(node.marks)
  })
  return found
}
export function ancestor(state,type) {
  const {$from}=state.selection
  for(let d=$from.depth;d>0;d--) if($from.node(d).type===N[type]) return {node:$from.node(d),pos:$from.before(d)}
}
function changePaint(key,value) {
  return (state,dispatch)=>{
    const {tr,selection:{empty,from,to}}=state
    function merged(mark) {
      const attrs={...mark?.attrs,[key]:value}
      return Object.values(attrs).some(Boolean)?M.paint.create(attrs):null
    }
    if (empty) {
      const mark=merged(markAt(state,'paint'))
      if(mark) tr.addStoredMark(mark)
      else tr.removeStoredMark(M.paint)
    } else {
      state.doc.nodesBetween(from,to,(n,pos,parent)=>{
        if (!n.isText || !parent.type.allowsMarkType(M.paint)) return
        const start=Math.max(from,pos),end=Math.min(to,pos+n.nodeSize)
        const mark=merged(M.paint.isInSet(n.marks))
        if(mark) tr.addMark(start,end,mark)
        else tr.removeMark(start,end,M.paint)
      })
    }
    dispatch(tr)
    return true
  }
}
function clear(state,dispatch) {
  const {tr,selection:{from,to,empty,$from}}=state
  if (empty) {
    if ($from.parent.isTextblock) tr.removeMark($from.start(),$from.end())
    tr.setStoredMarks([])
  } else tr.removeMark(from,to)
  dispatch(tr)
  return true
}
export function linkRange(state) {
  const {from,to,empty,$from}=state.selection
  const mark=markAt(state,'link')
  if (!mark||!empty) return {from,to,mark}
  let start=from,end=to
  $from.parent.forEach((node,offset)=>{
    const pos=$from.start()+offset
    if(mark.isInSet(node.marks)&&pos<=end&&pos+node.nodeSize>=from) {
      start=Math.min(start,pos);end=Math.max(end,pos+node.nodeSize)
    }
  })
  return {from:start,to:end,mark}
}
export function updateLink(state,dispatch,href) {
  const {from,to}=linkRange(state), tr=state.tr
  if (!href) tr.removeMark(from,to,M.link)
  else {
    if (from===to) tr.insertText(href,from,to)
    tr.addMark(from,from===to?from+href.length:to,M.link.create({href}))
  }
  dispatch(tr.scrollIntoView())
}
export function applyCommand(view,key,value) {
  const {state,dispatch}=view
  let fn
  if (['bold','italic','strike','underline','code'].includes(key)) fn=toggleMark(M[names[key]])
  if (['font','color','size','bg'].includes(key)) fn=changePaint(key,value)
  if(key==='clear') fn=clear
  if(key==='undo') fn=undo
  if(key==='redo') fn=redo
  if(key==='block') fn=value==='code'?setBlockType(N.code_block):value?setBlockType(N.heading,{level:value}):setBlockType(N.paragraph)
  if(key==='list') {
    const name=value==='ordered'?'ordered_list':'bullet_list'
    const list=ancestor(state,'bullet_list')||ancestor(state,'ordered_list')
    if(list&&list.node.type===N[name]) fn=liftListItem(N.list_item)
    else if(list) fn=(s,d)=>{d(s.tr.setNodeMarkup(list.pos,N[name],{tight:true}));return true}
    else fn=wrapInList(N[name],{tight:true})
  }
  if(key==='quote') fn=ancestor(state,'blockquote')?lift:wrapIn(N.blockquote)
  if(fn) {
    if (state.selection.$from.parent.type.spec.code && !['undo','redo','block'].includes(key)) return false
    const result=fn(state,dispatch,view)
    view.focus()
    return result
  }
  return false
}

export function findMatches(doc,q) {
  const hits=[]
  if(!q) return hits
  const lower=q.toLowerCase()
  doc.descendants((node,pos)=>{
    if(!node.isTextblock)return
    const plain=node.textBetween(0,node.content.size,'','\uFFFC').toLowerCase()
    for(let i=0;(i=plain.indexOf(lower,i))>=0;i+=lower.length) {
      if(i+q.length<=node.content.size) hits.push({from:pos+1+i,to:pos+1+i+q.length})
    }
    return false
  })
  return hits
}

export function createState(doc,search,notify) {
  const rules=[
    wrappingInputRule(/^\s*>\s$/,N.blockquote),
    wrappingInputRule(/^\s*([-+*])\s$/,N.bullet_list,{tight:true}),
    wrappingInputRule(/^(\d+)\.\s$/,N.ordered_list,m=>({order:Number(m[1]),tight:true})),
    textblockTypeInputRule(/^(#{1,6})\s$/,N.heading,m=>({level:m[1].length})),
    textblockTypeInputRule(/^\x60\x60\x60$/,N.code_block)
  ]
  const special=new Plugin({props:{
    decorations(state) {
      if(!search.text) return null
      const hits=findMatches(state.doc,search.text)
      return DecorationSet.create(state.doc,hits.map(({from,to},i)=>Decoration.inline(from,to,
        {class:i===search.index?'currentMatch':'match'})))
    },
    handleClickOn(view,pos,node,nodePos,event) {
      if (node.type!==N.list_item||node.attrs.checked==null||event.target.tagName!=='INPUT')return false
      view.dispatch(view.state.tr.setNodeMarkup(nodePos,null,{checked:!node.attrs.checked}))
      return true
    },
    handleKeyDown(view,event) {
      if (event.isComposing||view.composing) return false
      if(event.key==='Enter'&&isInTable(view.state)) return goToNextCell(event.shiftKey?-1:1)(view.state,view.dispatch)||true
      if(event.metaKey&&event.shiftKey&&event.code==='KeyX') return applyCommand(view,'strike')
      if(event.metaKey&&event.shiftKey&&event.code==='Backslash') return applyCommand(view,'clear')
      return false
    },
    handlePaste(view,event) {
      if (event.clipboardData?.files?.length) { notify('请用 Markdown 图片链接插入本地图片');return true }
      return false
    }
  }})
  const keys={
    'Mod-z':undo, 'Shift-Mod-z':redo, 'Mod-y':redo, 'Backspace':undoInputRule,
    'Mod-b':toggleMark(M.strong),'Mod-i':toggleMark(M.em),'Mod-u':toggleMark(M.underline),
    'Enter':splitListItem(N.list_item,{checked:null}),
    'Tab':chainCommands(goToNextCell(1),sinkListItem(N.list_item)),
    'Shift-Tab':chainCommands(goToNextCell(-1),liftListItem(N.list_item)),
    'Shift-Enter':chainCommands(exitCode,(s,d)=>{
      if (!s.selection.$from.parent.type.allowsMarkType(M.strong)) return false
      d(s.tr.replaceSelectionWith(N.hard_break.create()).scrollIntoView());return true
    })
  }
  return EditorState.create({doc,plugins:[special,history(),inputRules({rules}),keymap(keys),
    keymap(baseKeymap),dropCursor({color:'#0aa58e'}),gapCursor(),tableEditing()]})
}

export function jump(view,pos) {
  view.dispatch(view.state.tr.setSelection(TextSelection.near(view.state.doc.resolve(pos))).scrollIntoView())
  view.focus()
}
