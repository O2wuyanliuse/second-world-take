// Load the exact unzipped bundle. Reject unexplained files and private data in all historical states.
import assert from 'node:assert/strict'
import {readdirSync,readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {createHash} from 'node:crypto'
import {drop} from './exchange.mjs'
import {indexTime,slice} from '../ui/timeModel.js'

const base='build/unpacked/'
const sha=b=>createHash('sha256').update(b).digest('hex').toUpperCase()
function audit() {
  const listing=readFileSync('build/manifest.sha256','utf8').trim().split(/\r?\n/).map(s=>s.split('  '))
  const expected=new Map(listing.map(([digest,file])=>[file,digest]))
  const entries=readdirSync(base,{recursive:true,withFileTypes:true}).filter(e=>e.isFile())
  assert.equal(entries.length,expected.size)
  for (const doc of ['COPYING','LICENSE.md','ASSETS.md','BRAND.md','GOVERNANCE.md']){
    assert.equal(expected.get('SWT/'+doc),sha(readFileSync(doc)),doc)
  }
  let bytes=0
  for(const item of entries) {
    const path=(item.parentPath+'/'+item.name).replaceAll('\\','/').replace(/^\.\//,'')
    const rel=path.slice(base.length),data=readFileSync(path)
    assert.equal(sha(data),expected.get(rel),rel)
    const pdfModule=/^SWT\/ui\/pdfjs\/build\/pdf(?:\.worker)?\.min\.js$/.test(rel)
    if(!pdfModule) assert.doesNotMatch(rel,/\.(sqlite|log|bak|pdb|config|partial)$|\/(build|WebView|首用试用数据|\.git)\//i)
    if(/\.exe$/i.test(rel)) assert.equal(rel,'SWT/SWT.exe')
    if(!rel.includes('/pdfjs/') && !rel.endsWith('.dll')) {
      for(const encoding of ['utf8','utf16le'])
        assert.ok(!/(?:[a-z]:[\\/]Users[\\/]|\\AppData\\|BEGIN .*PRIVATE KEY|sk-[a-z0-9_-]{24,})/i.test(data.toString(encoding)),rel)
    }
    bytes+=data.length
  }
  console.log('PASS T48 exact unpacked bytes, allowlist, forbidden artifacts and markers',entries.length,bytes)
}

function sample(name) {
  const file=readFileSync(base+'SWT/样本/'+name+'.swt'),raw=file.subarray(32)
  assert.equal(sha(raw),file.subarray(0,32).toString('hex').toUpperCase())
  const a=JSON.parse(raw)
  const inspect=value=>{
    const decoded=value.startsWith('SWTZ1:')?gunzipSync(Buffer.from(value.slice(6),'base64')).toString():value
    assert.ok(!/Users[\\/]|AppData|file:|Bearer |sk-|sessionId|api[_-]?key|dsh-location|私人|助手授权/i.test(decoded))
    return JSON.parse(decoded)
  }
  const states=a.packedStates.map(inspect)
  for(const s of states) assert.equal(s.name,name)
  assert.equal(a.view.draft,'')
  assert.equal(a.images.length,name==='松岬半岛'?1:0)
  if(name==='松岬半岛'){
    assert.equal(sha(Buffer.from(a.images[0].content,'base64')),a.images[0].hash.toUpperCase())
    assert.equal(states[a.cursor].studio.sheets.length,3)
    assert.ok(states[a.cursor].maps[0].features.some(f=>f.generated==='roads'&&f.period?.start===400))
  }
  assert.equal(a.documents.length,name==='鸣潮港'?1:0)
  if(a.documents.length) {
    const text=Buffer.from(a.documents[0].content,'base64').toString()
    assert.equal(text,'白帆历四百年，东湾。\n灯手说，船没有沉。\n引水人却在礁滩捡到了一面破帆。')
  }
  return file.toString('base64')
}

export async function verifyRelease(p,calls,replies) {
  audit()
  for (const name of ['鸣潮港','群岛夜航','松岬半岛']) {
    await drop(p,sample(name),'#hero')
    await p.waitForSelector('.node')
    const w=replies.get('dropBackup')
    assert.equal(w.graph.name,name+' · 恢复副本')
    if(name==='松岬半岛'){
      await p.waitForSelector('.atlasSheet')
      await p.click('.timeSheet .sheetLine:text("北隘封山")')
      assert.equal(await p.getByLabel('查看年份',{exact:true}).inputValue(),'400')
      await p.click('.atlasSheet button:text-is("打开地图")')
      await p.click('.mapSettings summary')
      const choices=await p.locator('[aria-label="当前地物"] option').allTextContents()
      assert.ok(choices.some(x=>x.includes('金原 → 镜湖驿')))
      assert.ok(!choices.some(x=>x.includes('北隘直道')))
      await p.getByRole('button',{name:'关闭',exact:true}).click()
    }
    if(name==='鸣潮港') {
      const g=w.graph,index=indexTime(g)
      await p.click('#timeline')
      await p.waitForSelector('.clockName:text("白帆历")')
      const year=p.getByLabel('查看年份',{exact:true})
      for(const n of [99,100,299,300,399,400,599,600]) {
        await year.fill(String(n))
        await year.press('Enter')
        const result=slice(g,index,n)
        assert.equal(await p.locator('.tag:visible').count(),n<100||n>=600?0:1)
        if(result.links.length) assert.equal(index.nodes.get(result.links[0].from).title,n<400?'白帆议会':'引潮社')
        assert.equal(result.features.length,1)
        assert.deepEqual(result.features[0].points,g.maps[0].features[n<300?0:1].points)
      }
      await p.click('#timeline')
      await p.click('#undo')
      await p.waitForSelector('#redo:enabled')
      await p.click('#redo')
      await p.waitForSelector('#redo:disabled')
      assert.deepEqual(replies.get('redo').graph.claims,g.claims)
    }
    await p.click('#home')
  }
  await p.reload()
  await p.waitForSelector('#fusion:visible')
  assert.equal(await p.locator('.tile').count(),3)
  assert.ok(!calls.some(op=>/assistant|dsh|geography|tool/i.test(op)))
  await (await import('./placed.mjs')).verifyPlaced(p,calls,replies)
  console.log('PASS T51 packaged samples, original text, eight times, placement, handover, undo/redo, reload, fusion entry')
}
