// T18 纯规则回归：解析提案、圈选消息、纠正误解、转节点、侧挂记录、迟到不抢焦点。只用虚构材料。
import assert from 'node:assert/strict'
import { parseProposals, excerptMessage, correct, annotation, toNode, toRecord, fromRecord,
  shouldFocus, MARK, MAX_TITLE, MAX_TEXT, MAX_NOTE, MAX_MESSAGE, MAX_PROPOSALS, DISCUSS_FORMAT } from '../ui/discussion.js'

// 每组独立包裹：组尾标记与下一组组首标记相邻，与 T17 往返的格式约定一致。
const good = [
  MARK, '标题：守夜人换成了简禾', '内容：潮台守夜人由简禾接任。', '依据：两段称呼一致', '注释：仅第一卷', MARK,
  MARK, '标题：鹤纹灯只在封港夜点亮', '内容：鹤纹灯只在封港夜点亮。', '依据：第二段直述', MARK
].join('\n')

// 有效结构化消息：每组一条提案，字段齐全，状态一律待确认。
const parsed = parseProposals(good, 'msg-1')
assert.equal(parsed.ok, true)
assert.equal(parsed.reason, 'structured')
assert.equal(parsed.proposals.length, 2)
assert.equal(parsed.complete, true)
assert.equal(parsed.proposals[0].title, '守夜人换成了简禾')
assert.equal(parsed.proposals[0].text, '潮台守夜人由简禾接任。')
assert.equal(parsed.proposals[0].basis, '两段称呼一致')
assert.equal(parsed.proposals[0].note, '仅第一卷')
assert.equal(parsed.proposals[0].messageId, 'msg-1')
assert.equal(parsed.proposals[0].state, '待确认', '未经作者处置不得自动采纳')
assert.equal(parsed.proposals[1].note, '')
assert.deepEqual(parsed.problems, [])

// 解析不得改动输入，也不产生任何世界写入。
const snapshot = JSON.stringify(good)
parseProposals(good, 'msg-1')
assert.equal(JSON.stringify(good), snapshot)

// 字段内容可跨行，读取到下一个已知字段为止。
const multiline = [MARK, '标题：跨行', '内容：第一行\n第二行', '依据：应在此处停止\n标题：不应被读入', MARK].join('\n')
const multi = parseProposals(multiline, 'msg-2')
assert.equal(multi.proposals[0].text, '第一行\n第二行')
assert.equal(multi.proposals[0].basis, '应在此处停止')

// 格式损坏：缺结束标记、缺字段、超长字段都跳过并说明，不生成半条提案。
const unterminated = parseProposals(MARK + '\n标题：半截\n内容：没有结束标记', 'm')
assert.equal(unterminated.ok, false)
assert.equal(unterminated.reason, 'damaged')
assert.match(unterminated.problems[0], /缺少结束标记/)
const damaged = parseProposals([MARK, '标题：只有标题', MARK].join('\n'), 'm')
assert.equal(damaged.ok, false)
assert.equal(damaged.reason, 'damaged')
assert.match(damaged.problems[0], /缺少标题或内容/)
const oversize = parseProposals([MARK, '标题：超长', '内容：' + '字'.repeat(MAX_TEXT + 1), MARK].join('\n'), 'm')
assert.equal(oversize.ok, false)
assert.match(oversize.problems[0], /内容超过/)

// 空消息与普通中文自由消息：保留原文，不猜提案。
assert.equal(parseProposals('   ', 'm').reason, 'empty')
const free = '我觉得这两段说的应该是同一个人。\n不过第二段的灯没有提到时间。'
const freeResult = parseProposals(free, 'm')
assert.equal(freeResult.ok, false)
assert.equal(freeResult.reason, 'free')
assert.match(freeResult.problems[0], /未找到提案标记/)

// 重复提案只留一条，并说明原因。
const dup = parseProposals([MARK, '标题：同', '内容：同', MARK, MARK, '标题：同', '内容：同', MARK].join('\n'), 'm')
assert.equal(dup.proposals.length, 1)
assert.match(dup.problems[0], /重复/)

// 超长消息整体拒绝，不解析。
assert.equal(parseProposals('字'.repeat(MAX_MESSAGE + 1), 'm').reason, 'oversize')

// 提案条数有上限，超出部分说明原因。
const many = Array.from({ length: MAX_PROPOSALS + 5 }, (_, i) =>
  [MARK, '标题：第' + i + '条', '内容：内容' + i, MARK].join('\n')).join('\n')
const capped = parseProposals(many, 'm')
assert.equal(capped.proposals.length, MAX_PROPOSALS)
assert.match(capped.problems.at(-1), /超过 50 条/)

// 含命令、脚本和路径的恶意文本只当文本，不执行也不改写。
const hostile = [MARK, '标题：<img src=x onerror=alert(1)>', '内容：powershell -Command "Remove-Item C:\\" && ../../etc/passwd',
  '依据：<script>fetch("//evil")</script>', MARK].join('\n')
const hostileResult = parseProposals(hostile, 'm')
assert.equal(hostileResult.ok, true)
assert.equal(hostileResult.proposals[0].title, '<img src=x onerror=alert(1)>')
assert.ok(hostileResult.proposals[0].text.includes('Remove-Item'))
assert.equal(typeof hostileResult.proposals[0].basis, 'string')

// 圈选消息成提案：只取选区，去掉无关内容。
const picked = excerptMessage(free, 0, free.indexOf('\n'), 'msg-3')
assert.equal(picked.ok, true)
assert.equal(picked.reason, 'manual')
assert.equal(picked.proposals[0].text, '我觉得这两段说的应该是同一个人。')
assert.equal(picked.proposals[0].origin, 'manual')
assert.equal(picked.proposals[0].state, '待确认')
assert.equal(picked.proposals[0].messageId, 'msg-3')
assert.match(picked.proposals[0].basis, /手选/)
// 选区为空与超长都要拒绝。
assert.equal(excerptMessage(free, 5, 5, 'm').ok, false)
assert.equal(excerptMessage(free, 5, 5, 'm').reason, 'empty')
assert.equal(excerptMessage('字'.repeat(MAX_TEXT + 10), 0, MAX_TEXT + 5, 'm').reason, 'oversize')

// 纠正误解：保留原提案内容，只记下纠正说明，状态转为已纠正。
const corrected = correct(parsed.proposals[0], '助手把「守夜人」和「掌灯人」混为一谈了。')
assert.equal(corrected.ok, true)
assert.equal(corrected.proposal.state, '已纠正')
assert.equal(corrected.proposal.corrected, true)
assert.equal(corrected.proposal.text, parsed.proposals[0].text, '纠正不得覆盖原提案正文')
assert.match(corrected.proposal.note, /混为一谈/)
assert.equal(correct(parsed.proposals[0], '   ').ok, false, '空纠正说明要拒绝')
assert.equal(parsed.proposals[0].state, '待确认', '纠正不得改动原对象')

// 注释可追：回到讨论批次、消息和依据；缺失字段写未知。
const note = annotation(parsed.proposals[0], { batch: 'B20261223-1' })
assert.match(note, /T18 讨论 · 批次 B20261223-1/)
assert.match(note, /消息 msg-1/)
assert.match(note, /讨论提案/)
assert.match(note, /依据 两段称呼一致/)
assert.match(note, /注释 仅第一卷/)
assert.ok(note.length <= MAX_NOTE)
const bare = annotation({ ...parsed.proposals[0], messageId: '', basis: '', note: '' }, {})
assert.match(bare, /批次 未知/, '缺失批次必须写未知，不得用当次内容顶替')
assert.match(bare, /消息 未知/)
assert.match(bare, /依据 未知/)
assert.match(annotation(picked.proposals[0], { batch: 'B2' }), /手选消息/)

// 提案转节点：正文进 body，来源与批次进资料栏，注释可追。
const node = toNode(parsed.proposals[0], 'node-1', '设定', { batch: 'B20261223-1' })
assert.equal(node.id, 'node-1')
assert.equal(node.kind, '设定')
assert.equal(node.title, '守夜人换成了简禾')
assert.equal(node.body, '潮台守夜人由简禾接任。')
assert.deepEqual(node.images, [])
assert.match(node.details['来源'], /T18 讨论 · 批次 B20261223-1/)
assert.match(node.details['来源'], /消息 msg-1/)
assert.ok(node.details['来源'].length <= MAX_NOTE)
assert.ok(node.title.length <= MAX_TITLE)
assert.ok(node.body.length <= MAX_TEXT)
const defaulted = toNode(parsed.proposals[0], 'node-2')
assert.equal(defaulted.kind, '设定', '未指定类别时用设定')
assert.match(defaulted.details['来源'], /批次 未知/)

// 侧挂记录往返：角色只认作者与助手，其余一律按作者处理。
const record = toRecord({ id: 'm1', role: '助手', text: '消息正文', at: '10:00', batch: 'B1', node: 'n1' })
assert.equal(record.id, 'm1')
assert.equal(record.role, '助手')
const back = fromRecord(record)
assert.equal(back.text, '消息正文')
assert.equal(back.batch, 'B1')
assert.equal(fromRecord({ ...record, role: '系统' }).role, '作者', '未知角色不得冒充助手')
assert.equal(fromRecord({ ...record, text: undefined }).text, '')
const long = toRecord({ id: 'm2', role: '作者', text: '字'.repeat(MAX_MESSAGE + 100) })
assert.equal(long.text.length, MAX_MESSAGE, '入库文本按上限截断')

// 迟到的消息不抢焦点：世界不同或窗口占用时一律不聚焦。
assert.equal(shouldFocus('w1', 'w1', false), true)
assert.equal(shouldFocus('w1', 'w2', false), false, '别的世界的消息不得抢焦点')
assert.equal(shouldFocus('w1', 'w1', true), false, '窗口占用时不得抢焦点')

assert.equal(DISCUSS_FORMAT, 1)

console.log('PASS T18 proposals, excerpt, correction, annotation, node, sidecar record, late message and hostile text')
