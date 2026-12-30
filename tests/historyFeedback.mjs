import assert from 'node:assert/strict'
import { historyAction } from '../ui/historyFeedback.js'

const empty = {name:'群岛',nodes:[],links:[],placements:[],bin:{nodes:[]}}
const a = {id:'a',title:'镜湖',body:'',kind:'地点',details:{},images:[]}
const b = {...a,id:'b',title:'舟'}
const base = {...empty,nodes:[a,b],placements:[a,b].map(n=>({nodeId:n.id,canvasId:'root',x:0,y:0}))}
const change = properties => historyAction(base,{...base,...properties})
assert.match(historyAction(empty,{...empty,nodes:[a]}).label,/创建卡片「镜湖」/)
assert.match(change({nodes:[a]}).label,/移除对象「舟」/)
assert.match(change({nodes:[{...a,title:'湖心'},b]}).label,/重命名.*镜湖.*湖心/)
assert.match(change({nodes:[{...a,body:'雾气'},b]}).label,/编辑卡片「镜湖」/)
assert.match(change({nodes:[{...a,images:['x']},b]}).label,/调整图片/)
assert.match(change({name:'山脉'}).label,/重命名世界/)
const move = change({placements:base.placements.map(p=>({...p,x:5}))})
assert.match(move.label,/移动对象.*2 个对象/)
assert.deepEqual(move.ids,['a','b'])
const linked = {...base,links:[{id:'edge',from:'b',to:'a',label:'停靠'}]}
assert.match(historyAction(base,linked).label,/建立关系.*舟 → 停靠 → 镜湖/)
assert.match(historyAction(linked,base).label,/移除关系/)
assert.match(historyAction(linked,{...linked,links:[{...linked.links[0],label:'驶过'}]}).label,/修改关系.*驶过/)
assert.match(change({placements:base.placements.map(p=>({...p,groupId:1}))}).label,/编组/)
assert.match(change({nodes:[{...a,details:{b:1,a:2}},b]}).label,/编辑卡片/)
console.log('PASS history wording and affected objects for changes, movement, groups, images and relationships')
