import {test} from 'node:test'
import assert from 'node:assert/strict'
import {EditorState} from 'prosemirror-state'
import {parseFile,schema} from '../src/markdown.js'
import {readFileSync} from 'node:fs'

function make(source) {
  const file=parseFile(source)
  file.doc.check()
  assert.equal(file.save(file.doc),source)
  return {file,state:EditorState.create({doc:file.doc})}
}
function range(doc,word) {
  let from
  doc.descendants((node,p)=>{if(node.text?.includes(word))from=p+node.text.indexOf(word)})
  assert.notEqual(from,undefined)
  return [from,from+word.length]
}
for (const example of ['说你好！呀','> 说你好！呀','- [ ] 说你好！呀','| 题目 |\n| :---: |\n|说你好！呀|','## 说你好！呀']) {
  test('保持中文标点相邻 '+example.slice(0,6),()=>{
    const {file,state}=make(example)
    const edited=state.tr.addMark(...range(file.doc,'你好！'),schema.marks.strong.create()).doc
    const md=file.save(edited)
    assert(parseFile(md).doc.eq(edited),md)
  })
}
test('欢迎页原文及字体组合回读',()=>{
  const {file,state}=make(readFileSync('src/welcome.md','utf8'))
  const target=range(file.doc,'今天')
  const {paint,strong,underline}=schema.marks
  const changed=state.tr.addMark(...target,paint.create({font:'Songti SC',size:24,color:'#ba3031',bg:'#fff49c'}))
    .addMark(...target,strong.create()).addMark(...target,underline.create()).doc
  const md=file.save(changed)
  assert.match(md,/Songti SC/)
  assert.match(md,/24px/)
  assert(parseFile(md).doc.eq(changed),md)
})
test('修改一处文字保留其他内容和链接拼写',()=>{
  const before='---\nproject: 例子\n---\n\n## 试试\n\n今天的[文档](附件/一.md)\n\n\n* 列表\n\n[ref]: https://example.org\n'
  const {file,state}=make(before)
  const doc=state.tr.insertText('明天',...range(file.doc,'今天')).doc
  assert.equal(file.save(doc),before.replace('今天','明天'))
})
test('只有元数据时首次输入与末行分开',()=>{
  const {file,state}=make('---\nname: 本地\n---')
  const doc=state.tr.insertText('新增&amp;').doc
  const md=file.save(doc)
  assert(md.includes('---\n新增'))
  assert(parseFile(md).doc.eq(doc))
})
test('原始代码和混合换行标记不受旁段编辑影响',()=>{
  const before='正文\n\n~~~js\nconst n = 1\n~~~\n\n下段  \n更多\n'
  const {file,state}=make(before)
  assert.equal(file.save(state.tr.insertText('改').doc),'改'+before)
})
