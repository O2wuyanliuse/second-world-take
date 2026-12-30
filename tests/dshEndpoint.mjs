// Explicit compatibility check with a signed installed DSH and a synthetic, loopback-only model.
// Does not start a local LLM, load the user's provider file or use account credentials.
import {createServer} from 'node:http'
import {spawn} from 'node:child_process'
import {mkdirSync,mkdtempSync,writeFileSync} from 'node:fs'
import {resolve} from 'node:path'
import assert from 'node:assert/strict'

const profile=mkdtempSync(resolve('build','t25d-'))
const dir=resolve(profile,'profiles','desktop')
mkdirSync(dir,{recursive:true})
let received=0
const tools=process.argv.includes('--tools')
const geo=process.argv.includes('--geo')
const script=[['list_nodes',{}],['read_node',{node:'N2'}],['list_relations',{}],
  ['read_node',{node:'N3'}],['request_edit',{node:'N2'}],
  ['submit_candidate',{proposalId:'same-proposal',title:'岚港',text:'岚港于世界历 100 年建港，受北境议会管辖。'}]]
script.push(script.at(-1))

function toolTurn(q,res) {
  const previous=JSON.stringify(q.messages)
  assert.doesNotMatch(previous,/港口迁址|迁移地点|草稿仅在此处/)
  if (received===1) assert.doesNotMatch(previous,/北境议会|100 年建港/)
  if (received===3) assert.match(previous,/100 年建港/)
  if (received===5 || received===6) assert.match(previous,/Denied/)
  if (received===8) assert.match(JSON.stringify(q.messages.at(-1)),/received.*true/)
  const step=script[received-1]
  const name=step && 'mcp__swt__'+step[0]
  if (name) assert.ok(q.tools?.some(t=>t.function.name===name),'Missing '+name)
  const delta=step ? {role:'assistant',tool_calls:[{index:0,id:'call_'+received,type:'function',
    function:{name,arguments:JSON.stringify(step[1])}}]} : {role:'assistant',content:'已提交'}
  res.writeHead(200,{'Content-Type':'text/event-stream'})
  const base={id:'chatcmpl-'+received,created:1234567,model:q.model,object:'chat.completion.chunk'}
  for (const [part,finish_reason] of [[delta,null],[{},step?'tool_calls':'stop']])
    res.write('data: '+JSON.stringify({...base,choices:[{index:0,delta:part,finish_reason}]})+'\n\n')
  res.end('data: [DONE]\n\n')
}
const server=createServer(async(req,res)=>{
  if(req.url==='/v1/models') {
    res.writeHead(200,{'content-type':'application/json'})
    res.end(JSON.stringify({object:'list',data:[{id:'swt-tiny',object:'model'}]}))
    return
  }
  if(req.method!=='POST'||req.url!=='/v1/chat/completions') {
    res.writeHead(404);res.end();return
  }
  let data=''
  for await (const part of req) data+=part
  const q=JSON.parse(data)
  assert.equal(q.model,'swt-tiny')
  received++
  if (tools) return toolTurn(q,res)
  let content='SWT-LOCAL-OK'
  if (geo) {
    assert.doesNotMatch(data,/北境议会|100 年建港|港口迁址|本机私稿/)
    const texts=q.messages.flatMap(m=>Array.isArray(m.content)?m.content.map(x=>x.text):[m.content])
    const raw=texts.find(x=>x?.includes('SWT-GEO/1'))
    const spec=JSON.parse(raw.split('SWT-GEO/1\n')[1].split('\n')[0])
    assert.equal(spec.mode,'vector')
    assert.match(spec.text,/浅滩/)
    content=JSON.stringify({map:spec.map,revision:spec.revision,unit:'normalized',items:[
      {id:'shore',name:'回环浅滩',type:'line',layer:'沙洲',why:'沿岸泥沙沉积',risk:'潮差未知',points:[[.2,.4],[.5,.6]]}
    ]})
  } else assert.ok(data.includes('Fictional localhost test'))
  const base={id:'chatcmpl-demo',created:1234567,model:q.model}
  if (q.stream) {
    res.writeHead(200,{'Content-Type':'text/event-stream'})
    for(const [delta,finish_reason] of [[{role:'assistant',content},null],[{},'stop']])
      res.write('data: '+JSON.stringify({...base,object:'chat.completion.chunk',choices:[{index:0,delta,finish_reason}]})+'\n\n')
    res.end('data: [DONE]\n\n')
  } else {
    res.writeHead(200,{'Content-Type':'application/json'})
    res.end(JSON.stringify({...base,object:'chat.completion',choices:[{index:0,finish_reason:'stop',
      message:{role:'assistant',content}}]}))
  }
})
await new Promise(ok=>server.listen(0,'127.0.0.1',ok))
try {
  writeFileSync(resolve(dir,'cordis.patch.yml'),`- id: agent-default-model
  config:
    provider: swt-fixture
    model: swt-tiny
- id: llm-pi-ai
  config:
    providers:
      swt-fixture:
        api: openai-completions
        baseURL: http://127.0.0.1:${server.address().port}/v1
        models:
          - id: swt-tiny
            contextWindow: 32768
            maxTokens: 1024
`)
  const child=tools||geo ? spawn(process.execPath,['tests/browser.mjs',geo?'--fixture-map':'--fixture-tools',profile],{stdio:'inherit',windowsHide:true})
    : spawn('build/DshLive.exe',['--fixture',profile],{stdio:'inherit',windowsHide:true})
  const code=await new Promise((ok,fail)=>{child.on('error',fail);child.on('close',ok)})
  console.log('Local fixture requests:',received)
  assert.equal(code,0)
  assert.equal(received,tools?8:1)
  console.log('PASS installed DSH -> temporary OpenAI-compatible localhost server -> SWT')
} finally {server.close()}

