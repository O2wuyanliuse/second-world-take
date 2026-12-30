// Cross-protocol behavior frozen before extracting the shared text reader.
import assert from 'node:assert/strict'
import {parse,excerpt,MARK as rt} from '../ui/roundtrip.js'
import {parseProposals,excerptMessage,MARK as ds} from '../ui/discussion.js'

const block = (mark,lines) => [mark,...lines,mark].join('\r\n')
const shared = [' 标题 : 岚港','内容：第一行','第二\u0000行','依据：口述','补充']
for (const [mark,read,items,limit] of [[rt,parse,'candidates',1000],[ds,parseProposals,'proposals',12000]]) {
  const valid = block(mark,shared)
  const input = [block(mark,['标题：缺正文']),valid,valid,mark,'未结束'].join('\r')
  const result = read(input)
  assert.equal(result.complete,false)
  assert.equal(result[items].length,1)
  const [item] = result[items]
  assert.deepEqual([item.title,item.text,item.basis,item.order],['岚港','第一行\n第二行','口述\n补充',2])
  assert.deepEqual(result.problems.map(p=>p.slice(0,5)),['第 1 组','第 3 组','第 4 组'])
  const long = n => read(block(mark,['标题：上限','内容：'+'海'.repeat(n)]))
  assert.equal(long(limit).ok,true)
  assert.equal(long(limit+1).reason,'damaged')
  const many = read(Array.from({length:51},(_,i)=>block(mark,['标题：'+i,'内容：正文'])).join('\n'))
  assert.equal(many[items].length,50)
  assert.equal(many.complete,false)
}
const extra = block(rt,['标题：区别','内容：保留','注释：讨论专用','关联节点：A','关联节点：B'])
assert.equal(parse(extra).candidates[0].text,'保留\n注释：讨论专用\n关联节点：A\n关联节点：B')
const proposal = parseProposals(extra,'消息甲').proposals[0]
assert.deepEqual([proposal.text,proposal.note,proposal.malformed,proposal.round,proposal.messageId],
  ['保留','讨论专用',true,true,'消息甲'])
assert.equal(parseProposals(extra+ds).reason,'damaged')
assert.equal(parse(block(ds,shared)).reason,'free')
const body = '甲'.repeat(99)+'🌊'+'\r\n尾声'
const a = excerpt(body,body.length,0).candidates[0]
const b = excerptMessage(body,body.length,0,'甲').proposals[0]
assert.equal(a.title,'甲'.repeat(99))
assert.equal(b.title,a.title)
assert.equal(b.text,a.text)
assert.equal(b.state,'待确认')
assert.deepEqual(a.refs,[])
console.log('PASS shared reply contracts: multiline, partial, duplicates, limits, distinct fields, markers, UTF-16')
