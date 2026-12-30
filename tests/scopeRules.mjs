import assert from 'node:assert/strict'
import {compareScopes,reviewScopes} from '../ui/scopeRules.js'

const nodes=new Map([['1',{title:'岚'}],['2',{title:'岚'}],['3',{title:'灯塔'}]])
const a={subject:'1',attribute:'职务',value:'领航',exclusive:true,place:'北港',
  branch:'主线',calendar:'潮历',start:-3,end:2,requires:'3'}
const b={...a,value:'守塔'}
for (const [kind,examples] of Object.entries({
  conflict:[{}, {start:0}, {allTime:true,start:null,end:null}],
  separate:[{subject:'2'},{place:'南港'},{attribute:'称谓'},{branch:'支线'},{exclusive:false},
    {value:'领航'},{start:2,end:5},{start:-8,end:-3}],
  unknown:[{calendar:'王历'},{start:null},{branch:''},{subject:''},{place:''},{requires:'失联'},{calendar:''}]
})) {
  for(const extra of examples){
    const c={...b,...extra}
    assert.equal(compareScopes(a,c,nodes).kind,kind,JSON.stringify(extra))
    assert.equal(compareScopes(c,a,nodes).kind,kind)
  }
}
const row=(n,scope)=>({setting:n,content:{title:'守望',scope},active:true})
const rows=[row('a',a),row('b',b),{...row('c',a),active:false},{...row('d',a),mode:'inspiration'}]
assert.equal(reviewScopes(rows,nodes).issues.length,1)
assert.equal(reviewScopes(rows,nodes).issues[0].kind,'conflict')
nodes.delete('3')
assert.ok(reviewScopes(rows,nodes).issues.every(i=>i.kind==='unknown'))
assert.equal(reviewScopes([row('a',null)],nodes).unscoped,1)
console.log('PASS T44 identity, place, exclusive values, branch, calendar, missing reference, overlap, excluded inspiration and unread entries')
