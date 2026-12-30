import assert from 'node:assert/strict'
import { createDesktopBridge } from '../ui/desktopBridge.js'

let reply
const sent = []
const host = {
  addEventListener(type,fn) { assert.equal(type,'message'); reply = data => fn({data}) },
  postMessage(message) { sent.push(message) },
  postMessageWithAdditionalObjects(message,files) { sent.push({...message,files}) }
}
const {rpc,ready} = createDesktopBridge(host,ack => ack('keepOpen'))
ready()
assert.deepEqual(sent.shift(),{op:'ready'})
const first = rpc('open',{id:'a'})
const second = rpc('open',{id:'b'})
const [a,b] = sent.splice(0)
assert.notEqual(a.token,b.token)
reply({token:b.token,result:'乙'})
reply({token:b.token,error:'重复'})
reply({token:-1234,result:'未匹配'})
reply('flush')
assert.deepEqual(sent.shift(),{op:'keepOpen'})
reply({token:a.token,result:'甲'})
assert.deepEqual(await Promise.all([first,second]),['甲','乙'])
const file = {name:'虚构样本.swt'}
const restoring = rpc('dropBackup',{},file)
const transfer = sent.shift()
assert.equal(transfer.files[0],file)
reply({token:transfer.token,error:'无效备份'})
await assert.rejects(restoring,/无效备份/)
delete host.postMessageWithAdditionalObjects
await assert.rejects(rpc('dropBackup',{},file),/不支持拖放/)
assert.deepEqual(sent,[])
console.log('PASS desktop bridge: out-of-order, duplicate, unmatched, flush and file messages')
