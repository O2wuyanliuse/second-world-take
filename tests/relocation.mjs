import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { changes, headings, locate } from '../ui/relocation.js'

const {quote} = JSON.parse(readFileSync('tests/t14.json','utf8'))
function book(rows) {
  const blocks = rows.map(text => ({kind:text.startsWith('#') ? '标题 1' : '正文',text}))
  return {blocks,titles:headings(blocks)}
}

const passage = '迟雨：「'+quote+'」'
const old = book(['# 月港','潮涨',passage,'起锚'])
const a = Object.freeze({block:2,start:4,excerpt:quote})
const inserted = book(['早春',...old.blocks.map(b=>b.text)])
assert.deepEqual(changes(old.blocks,inserted.blocks),{same:4,added:1,removed:0,hunks:[{old:0,next:0,removed:0,added:1}]})
assert.equal(locate(old,inserted,a).hits[0].block,3)
const twice = book(['# 东湾',passage,'# 月港','潮涨',passage,'起锚'])
const hits = locate(old,twice,a).hits
assert.equal(changes(old.blocks,twice.blocks).removed,0)
assert.deepEqual(hits.map(h=>h.block),[4,1])
assert.deepEqual(hits[0].reasons,['同段','左文','右文','前段','后段','同章节'])
assert.deepEqual(locate(old,book(['🛶'+quote+quote]),a).hits.map(h=>h.start),[2,2+quote.length])
assert.equal(locate(old,book(['改走陆路。']),a).hits.length,0)
const scan = book([quote])
scan.blocks[0].kind = '待提取'
assert.equal(locate(old,scan,a).hits.length,0)
assert.equal(locate(old,twice,{block:-1}).hits.length,0)
const repeated = locate(old,book([quote.repeat(250)]),a)
assert.equal(repeated.truncated,true)
assert.equal(repeated.hits.length,100)
assert.equal(changes([],[]).hunks.length,0)
assert.equal(changes(old.blocks,[]).removed,4)
const large = book(Array.from({length:49999},(_,i)=>'段 '+i)).blocks
assert.equal(changes(large,[...large.slice(0,70),{text:'补充'},...large.slice(70)]).same,49999)
console.log('PASS T14 excerpt context, overlapping duplicates, removed text, scan, image, bounded repeats and 50k rows')
