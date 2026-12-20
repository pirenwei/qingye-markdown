import assert from 'node:assert/strict'
import test from 'node:test'
import { EditorState } from 'prosemirror-state'
import { parseFile, schema } from '../src/markdown.js'

// Exercise a real ProseMirror edit and compare the entire reopened tree, including marks.
function edit(source, needle, change) {
  const { doc, save } = parseFile(source)
  assert.equal(save(doc), source)
  let from
  doc.descendants((node, pos) => {
    if (node.isText && node.text.includes(needle)) {
      assert.equal(from, undefined, '测试选区必须唯一')
      from = pos + node.text.indexOf(needle)
    }
  })
  assert.notEqual(from, undefined, '在正文中找不到 ' + needle)
  const tr = EditorState.create({ doc }).tr
  change(tr, from, from + needle.length)
  assert.ok(tr.docChanged)
  tr.doc.check()
  const text = save(tr.doc)
  const reopened = parseFile(text)
  assert.deepEqual(reopened.doc.toJSON(), tr.doc.toJSON(), '回读变化\n' + text)
  assert.equal(reopened.save(reopened.doc), text)
  return { text, doc: reopened.doc }
}
const replace = value => (tr, from, to) => tr.insertText(value, from, to)
const mark = (name, attrs) => (tr, from, to) => tr.addMark(from, to, schema.mark(name, attrs))

test('纯浏览不重排原文', () => {
  for (const source of [
    '', '\n\n', '标题\n====\n\n\t一段代码\n', '# 中文\r\n\r\n内容\r\n',
    '---\ntitle: 写作\n---\n\n<div>原始内容</div>\n\n<!-- 注释 -->\n',
    '[入口][1]\n\n[1]: <./资料 文档.md> "说明"\n\n',
    '* [X] 已完成\n* [ ] 待办\n\n\n> 引用\n> 续行'
  ]) {
    const { doc, save } = parseFile(source)
    assert.equal(save(doc), source)
    assert.equal(save(schema.nodeFromJSON(doc.toJSON())), source)
  }
})

test('中文中改字，不重排相邻标题、缩进、注释或空行', () => {
  const source = '游记\n====\n\n\n湖边🌿写下一句话。\n\n\n* 列表\n    * 下一层\n\n<!-- 留下 -->\n'
  const { text } = edit(source, '一句话', replace('今天的想法'))
  assert.equal(text, source.replace('一句话', '今天的想法'))
})

const appearance = { font: 'Songti SC', size: 24, color: '#267371', bg: '#fff49c' }
test('局部字体、字号、字色、底色，前后文字保持默认', () => {
  const { doc } = edit('记下这件要紧事。', '要紧', mark('paint', appearance))
  const line = doc.firstChild
  assert.equal(line.childCount, 3)
  assert.equal(line.firstChild.marks.length, 0)
  assert.equal(line.lastChild.marks.length, 0)
  assert.equal(line.child(1).text, '要紧')
  assert.deepEqual({ ...line.child(1).marks[0].attrs }, appearance)
})

test('常规加粗使用 Markdown，局部下划线和字号可与粗体叠加', () => {
  const first = edit('等会儿开会。', '开会', mark('strong'))
  assert.equal(first.text, '等会儿**开会**。')
  const second = edit(first.text, '开会', (tr, a, b) => {
    mark('underline')(tr, a, b)
    mark('paint', appearance)(tr, a, b)
  })
  const marked = second.doc.firstChild.child(1)
  assert.deepEqual(marked.marks.map(m => m.type.name).sort(), ['paint', 'strong', 'underline'])
  assert.equal(second.doc.textContent, '等会儿开会。')
})

test('引用保留软换行、硬换行、第二段与行内代码', () => {
  const source = '> 第一行\n> 第二行  \n> 第三行\n>\n> 输入 `a < b`。\n'
  const { doc } = edit(source, '第二行', replace('在这里改字'))
  assert.equal(doc.firstChild.type.name, 'blockquote')
  assert.equal(doc.firstChild.childCount, 2)
  assert.equal(doc.firstChild.firstChild.child(1).type.name, 'soft_break')
  assert.equal(doc.firstChild.firstChild.child(3).type.name, 'hard_break')
  assert.equal(doc.firstChild.lastChild.child(1).marks[0].type.name, 'code')
})

test('代码围栏内保留原文字面量和语言标记', () => {
  const source = '开头\n\n~~~js\n// **不要加粗**\nconst a = "<u>中文</u>"\n~~~\n\n尾声\n'
  const { doc } = edit(source, '中文', replace('原样写入'))
  const block = doc.child(1)
  assert.equal(block.type.name, 'code_block')
  assert.equal(block.attrs.params, 'js')
  assert.equal(block.textContent, '// **不要加粗**\nconst a = "<u>原样写入</u>"')
})

test('嵌套任务文字和完成状态，不影响普通列表项', () => {
  const source = '- [ ] 整理\n- [X] 发布\n  - 记录版本\n- 普通事项\n'
  const { doc } = edit(source, '版本', (tr, a, b) => {
    tr.insertText('日期', a, b)
    tr.setNodeMarkup(1, null, { checked: true })
  })
  const list = doc.firstChild
  assert.deepEqual([0, 1, 2].map(i => list.child(i).attrs.checked), [true, true, null])
  assert.equal(list.child(1).child(1).firstChild.textContent, '记录日期')
})

test('表格列对齐、竖线、单元格换行和字色', () => {
  const source = '| 名称 | 说明 | 金额 |\n|:--|:--:|--:|\n| 茶杯 | A\\|B<br>第二行 | 42 |\n'
  const { doc } = edit(source, '茶杯', mark('paint', { color: '#227744' }))
  const table = doc.firstChild
  assert.equal(table.type.name, 'table')
  assert.deepEqual([0, 1, 2].map(i => table.firstChild.child(i).attrs.align), ['left', 'center', 'right'])
  assert.equal(table.lastChild.child(1).textContent, 'A|B第二行')
  assert.equal(table.lastChild.child(1).firstChild.child(1).type.name, 'hard_break')
})

test('链接文字局部编辑，保留 URL、标题、引用定义、相对图片路径', () => {
  const defs = '\n\n[ref]: https://example.org/a?q=1&b=2 "参考"\n'
  const source = '参考[本月总结][ref]和[说明](./guide.md)，见![配图](img/map.png "路线图")。' + defs
  const { doc, text } = edit(source, '月总', replace('季小'))
  assert.ok(text.endsWith(defs))
  assert.equal(doc.firstChild.child(1).text, '本季小结')
  assert.equal(doc.firstChild.child(1).marks[0].attrs.href, 'https://example.org/a?q=1&b=2')
  assert.equal(doc.firstChild.child(1).marks[0].attrs.title, '参考')
  assert.equal(doc.firstChild.child(5).attrs.src, 'img/map.png')
})

test('YAML 元数据保持原样，正文单独编辑', () => {
  const head = '---\ntitle: "一篇短文"\ntags: [春, 夏]\n---\n\n'
  const { doc, text } = edit(head + '今天有雨。\n', '有雨', replace('放晴'))
  assert.equal(text, head + '今天放晴。\n')
  assert.equal(doc.textContent, '今天放晴。')
})

test('仅有 YAML 且末尾无换行时，首段与结束标记分行', () => {
  const source = '---\ntitle: 仅元数据\n---'
  const { doc, save } = parseFile(source)
  const next = EditorState.create({ doc }).tr.insertText('新增', 1).doc
  const output = save(next)
  assert.ok(output.startsWith(source + '\n'), output)
  assert.ok(parseFile(output).doc.eq(next))
})

for (const [name, source] of [
  ['正文', '说你好！呀'],
  ['引用', '> 说你好！呀'],
  ['列表', '- 说你好！呀\n- 其他'],
  ['表格', '| 例子 |\n| --- |\n| 说你好！呀 |']
]) {
  test(name + '里带中文标点的词加粗，不能增加空格', () => {
    edit(source, '你好！', mark('strong'))
  })
}

test('输入 HTML 实体字面量仍显示原文字', () => {
  edit('显示示例。', '示例', replace('&amp;'))
})
