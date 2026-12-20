import MarkdownIt from 'markdown-it'
import { Schema } from 'prosemirror-model'
import {
  schema as common, MarkdownParser, defaultMarkdownParser,
  MarkdownSerializer, defaultMarkdownSerializer
} from 'prosemirror-markdown'
import { tableNodes } from 'prosemirror-tables'

// Only these CSS values cross the boundary from the document to the editor.
export const fonts = {
  'PingFang SC': '苹方', 'Songti SC': '宋体', 'Kaiti SC': '楷体',
  'Hiragino Sans GB': '冬青黑体', 'Heiti SC': '黑体', 'Microsoft YaHei': '微软雅黑',
  Georgia: 'Georgia', 'Times New Roman': 'Times New Roman', Arial: 'Arial', Menlo: 'Menlo'
}
const cssKeys = {'font-family':'font', 'font-size':'size', 'color':'color', 'background-color':'bg'}
function plainStyle(css) {
  const out = {}
  for (const line of css.split(';')) {
    const pair = line.split(':')
    if (pair.length !== 2) continue
    const key = cssKeys[pair[0].trim().toLowerCase()]
    const value = pair[1].trim().replace(/^['"]|['"]$/g,'')
    if (key === 'font' && Object.hasOwn(fonts,value)) out.font = value
    if (key === 'size' && /^(?:[89]|[1-8][0-9]|9[0-6])px$/.test(value)) out.size = Number.parseInt(value)
    if ((key === 'color' || key === 'bg') && /^#[0-9a-f]{6}$/i.test(value)) out[key] = value.toLowerCase()
  }
  return out
}
function styleText(attrs) {
  const entries = []
  for (const [prop,key] of Object.entries(cssKeys)) {
    if (attrs[key]) entries.push(prop + ': ' + (key==='font' ? "'"+attrs[key]+"'" : attrs[key]+(key==='size'?'px':'')))
  }
  return entries.join('; ')
}
const cleanHref = value => /^https?:\/\//i.test(value)
const tableSpecs = tableNodes({
  tableGroup:'block',cellContent:'paragraph',
  cellAttributes:{align:{default:null,getFromDOM:el=>el.style.textAlign||null,
    setDOMAttr(v,attrs){ if (['left','right','center'].includes(v)) attrs.style='text-align:'+v }}}
})
tableSpecs.table.toDOM = () => ['div',{class:'tableWrap'},['table',['tbody',0]]]
const nodes = common.spec.nodes
  .update('image', {...common.spec.nodes.get('image'), toDOM(node) {
    const {src,alt} = node.attrs
    if (/^data:image\/(?:png|jpe?g|gif|webp);base64,[a-z0-9+/=]+$/i.test(src))
      return ['img',{src,alt:alt||''}]
    return ['span',{class:'imageRef',title:decodePath(src)},'图片 · '+(alt||decodePath(src.split('/').pop()))]
  }})
  .update('list_item', {...common.spec.nodes.get('list_item'),
    content: 'block+', attrs:{checked:{default:null}},
    toDOM(node) {
      if (node.attrs.checked==null) return ['li',0]
      return ['li',{class:'task'},['input',{type:'checkbox',contenteditable:'false',
        'aria-label':'完成任务',checked:node.attrs.checked?'checked':null}],['div',0]]
    }
  })
  .append({
    ...tableSpecs,
    soft_break:{inline:true,group:'inline',selectable:false,toDOM(){return ['br',{'data-soft':'1'}]}},
    literal_block:{...common.spec.nodes.get('code_block'),toDOM(){return ['pre',{class:'literal'},['code',0]]}}
  })
function decodePath(src) {
  try {return decodeURIComponent(src)} catch {return src}
}
const marks = common.spec.marks
  .update('link',{...common.spec.marks.get('link'), toDOM(node) {
    const {href,title}=node.attrs
    return ['a',{href:cleanHref(href)?href:null,'data-href':href,title:title||decodePath(href)},0]
  }})
  .addToStart('underline',{parseDOM:[{tag:'u'},{style:'text-decoration=underline'}],toDOM(){return ['u',0]}})
  .addToStart('strike',{parseDOM:[{tag:'s'},{tag:'del'},{tag:'strike'}],toDOM(){return ['s',0]}})
  .addToStart('paint',{
    attrs: {font:{default:null},size:{default:null},color:{default:null},bg:{default:null}},
    parseDOM:[{tag:'span[style]',getAttrs(dom){const attrs=plainStyle(dom.getAttribute('style'));return Object.keys(attrs).length?attrs:false}}],
    toDOM(mark){return ['span',{style:styleText(mark.attrs)},0]}
  })
export const schema = new Schema({nodes,marks})
const md = new MarkdownIt({html:true, typographer:false, linkify:false})
const htmlMarks = {u:'underline',strong:'strong',b:'strong',i:'em',em:'em',s:'s',del:'s',span:'paint',mark:'paint'}
function formatTokens(tokens) {
  const stack = []
  for (const token of tokens) {
    if (token.type!=='html_inline') continue
    const raw=token.content
    token.type='text' // Unknown HTML is visible as literal text, never inserted into the DOM.
    if (/^<br\s*\/?>$/i.test(raw)) { token.type='hardbreak';continue }
    const open=/^<(u|strong|b|i|em|s|del|span|mark)(?:\s+style=(["'])(.*?)\2)?>$/i.exec(raw)
    if (open) {
      const tag=open[1].toLowerCase()
      const attrs=tag==='mark'?{bg:'#fff49c'}:plainStyle(open[3]||'')
      stack.push({tag,token,attrs,ok:tag!=='span'||Object.keys(attrs).length>0})
      continue
    }
    const close=/^<\/(\w+)>$/.exec(raw)
    if (close && stack.at(-1)?.tag===close[1].toLowerCase()) {
      const mate=stack.pop()
      if (!mate.ok) continue
      const name=htmlMarks[mate.tag]
      mate.token.type=name+'_open'
      mate.token.meta=mate.attrs
      token.type=name+'_close'
    }
  }
}

// Use one markdown-it pass for both ProseMirror and the exact source block offsets.
md.core.ruler.push('document_positions', state=>{
  const original=state.tokens, tokens=[]
  for (let i=0;i<original.length;i++) {
    const t=original[i]
    if (t.type==='inline') {
      formatTokens(t.children)
      if (original[i-1]?.type==='paragraph_open'&&original[i-2]?.type==='list_item_open') {
        const first=t.children[0]
        const task=first?.type==='text' && /^\[([ xX])\](?:\s|$)/.exec(first.content)
        if (task) {
          original[i-2].meta={checked:task[1]!==' '}
          first.content=first.content.slice(task[0].length)
        }
      }
    }
    if (t.type==='th_close'||t.type==='td_close') tokens.push(new state.Token('paragraph_close','p',-1))
    tokens.push(t)
    if (t.type==='th_open'||t.type==='td_open') tokens.push(new state.Token('paragraph_open','p',1))
  }
  state.env.positions=original.filter(t=>t.level===0&&t.map&&t.nesting>=0).map(t=>t.map)
  state.tokens=tokens
})
const cellAttrs=token=>({align:token.attrGet('style')?.split(':')[1]||null})
const parser=new MarkdownParser(schema,md,{
  ...defaultMarkdownParser.tokens,
  s:{mark:'strike'},underline:{mark:'underline'},paint:{mark:'paint',getAttrs:t=>t.meta},
  softbreak:{node:'soft_break'},
  image:{node:'image',getAttrs:t=>({src:t.attrGet('src'),alt:t.content,title:t.attrGet('title')||null})},
  list_item:{block:'list_item',getAttrs:t=>t.meta||{}},
  html_block:{block:'literal_block',noCloseToken:true},
  table:{block:'table'},thead:{ignore:true},tbody:{ignore:true},tr:{block:'table_row'},
  td:{block:'table_cell',getAttrs:cellAttrs},th:{block:'table_header',getAttrs:cellAttrs}
})
const styleMarks={
  ...defaultMarkdownSerializer.marks,
  underline:{open:'<u>',close:'</u>'},
  strike:{open:'~~',close:'~~',mixable:true,expelEnclosingWhitespace:true},
  paint:{open:(_,mark)=>'<span style="'+styleText(mark.attrs)+'">',close:'</span>'}
}
const richNodes={
  ...defaultMarkdownSerializer.nodes,
  literal_block(s,n){s.text(n.textContent,false);s.closeBlock(n)},
  soft_break(s){s.write('\n')},
  list_item(s,n) {
    if (n.attrs.checked!=null) s.write(n.attrs.checked?'[x] ':'[ ] ')
    s.renderContent(n)
  },
  bullet_list(s,n){s.renderList(n,'  ',()=>'- ')},
  table(s,n) {
    n.forEach((row,off,i)=>{
      const cells=[], dividers=[]
      row.forEach(cell=>{
        const fragment=schema.nodes.doc.create(null,cell.firstChild)
        const value=(s.marks===literalMarks?htmlCellWriter:cellWriter).serialize(fragment).replace(/\n/g,'<br>').replace(/\|/g,'\\|')
        cells.push(value)
        dividers.push(({center:':---:',left:':---',right:'---:'})[cell.attrs.align]||'---')
      })
      if (i) s.ensureNewLine()
      s.write('| '+cells.join(' | ')+' |')
      if(!i) {s.ensureNewLine();s.write('| '+dividers.join(' | ')+' |')}
    })
    s.closeBlock(n)
  }
}
const options={escapeExtraCharacters:/<|&(?=(?:[a-zA-Z][a-zA-Z\d]{1,32}|#\d+|#[xX][a-fA-F\d]+);)/g}
const cellWriter=new MarkdownSerializer({...richNodes,hard_break:s=>s.write('<br>')},styleMarks,options)
const writer = new MarkdownSerializer(richNodes,styleMarks,options)
const literalMarks={...styleMarks,
  strong:{open:'<strong>',close:'</strong>'},em:{open:'<em>',close:'</em>'},strike:{open:'<s>',close:'</s>'}
}
const htmlWriter = new MarkdownSerializer(richNodes,literalMarks,options)
const htmlCellWriter = new MarkdownSerializer({...richNodes,hard_break:s=>s.write('<br>')},literalMarks,options)

function renderBlock(node) {
  const doc=schema.nodes.doc.create(null,node)
  const output=writer.serialize(doc)
  // CommonMark punctuation rules can insert spaces next to Chinese or a style span.
  // When that changes a paragraph, prefer explicit delimiters over changing its text.
  if (!node.type.spec.code && /[*~]/.test(output) && !parser.parse(output).eq(doc)) {
    return htmlWriter.serialize(doc)
  }
  return output
}

// For edits inside an existing run, try to keep even the surrounding inline spelling.
// Only accept a splice after reparsing it and comparing the entire resulting block.
function preserveInline(part,node) {
  const old=part.node
  if (!old.sameMarkup(node) || node.type.spec.code || part.raw.length>120000) return
  const start=old.content.findDiffStart(node.content)
  const ends=old.content.findDiffEnd(node.content)
  if (start==null || !ends || start>Math.min(ends.a,ends.b)) return
  const a=old.resolve(start),b=node.resolve(start)
  if(!a.parent.inlineContent||!a.sameParent(old.resolve(ends.a))||!b.sameParent(node.resolve(ends.b))) return
  const before=a.parent.content.cut(a.parentOffset,ends.a-a.start())
  const after=b.parent.content.cut(b.parentOffset,ends.b-b.start())
  if (before.childCount>1||after.childCount>1 || (before.firstChild&&!before.firstChild.isText) ||
      (after.firstChild&&!after.firstChild.isText))return
  let left=before.firstChild?.text||'', right=after.firstChild?.text||''
  if (!left) {
    const next=a.nodeAfter?.text?.slice(0,18)
    const prev=a.nodeBefore?.text?.slice(-18)
    if(next) {left=next;right+=next}
    else if(prev){left=prev;right=prev+right}
    else return
  }
  const at=part.raw.indexOf(left)
  if(at===-1||part.raw.indexOf(left,at+1)!==-1)return
  const candidate=part.raw.slice(0,at)+right+part.raw.slice(at+left.length)
  const parsed=parser.parse(candidate)
  if(parsed.childCount===1&&parsed.firstChild.eq(node))return candidate
}

export function parseFile(text) {
  const front=/^---[ \t]*\n(?=[^\n]*:|#|---[ \t]*\n)(?:[\s\S]*?\n)?(?:---|\.\.\.)[ \t]*(?:\n|$)/.exec(text)?.[0]||''
  const body=text.slice(front.length), env={}
  const doc=parser.parse(body,env)
  const rawLines=body.split('\n'), start=[0], byNode=new WeakMap()
  for (const line of rawLines) start.push(start.at(-1)+line.length+1)
  let end=0
  const parts=[]
  if (env.positions.length===doc.childCount) {
    doc.forEach((node,offset,i)=>{
      const [a,b]=env.positions[i]
      const from=start[a], to=Math.min(body.length,start[b]-1)
      const raw=body.slice(from,to).replace(/(?:\n[ \t]*)+$/,'')
      const part={node,gap:body.slice(end,from),raw,i}
      parts.push(part)
      byNode.set(node,part)
      end=from+raw.length
    })
  } else if (env.positions.length) throw new Error('文档结构暂不支持，请在源码中编辑')
  const suffix=body.slice(end)
  function save(current) {
    if (current.eq(doc)) return text
    let out=front && !front.endsWith('\n') ? front+'\n' : front, last=-1
    current.forEach((node,off,i)=>{
      const match=byNode.get(node)
      const part=match || (parts.length===current.childCount?parts[i]:null)
      const same=part&&node.eq(part.node)
      let gap=i?'\n\n':''
      if (part && part.i>last) {
        const extras=parts.slice(last+1,part.i).map(p=>p.gap).filter(g=>g.trim()).join('')
        gap=extras+((i===0&&part.i>0&&!part.gap.trim())?'':(i>0&&!part.gap.trim()&&(part.gap.match(/\n/g)||[]).length<2&&!same)?'\n\n':part.gap)
        if (i && !gap) gap='\n\n'
        last=part.i
      } else if (!part && !i && parts.length) {
        gap=parts[0].gap; last=0
      }
      out+=gap+(same?part.raw:((part && preserveInline(part,node)) ?? renderBlock(node)))
    })
    // Keep Markdown reference definitions even if their neighboring paragraph was deleted.
    for (let i=last+1;i<parts.length;i++) if(parts[i].gap.trim()) out+=parts[i].gap
    if (out && suffix && !suffix.startsWith('\n')) out+='\n\n'
    return out+suffix
  }
  return {doc,save}
}
