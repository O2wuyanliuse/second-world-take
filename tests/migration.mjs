import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {drop} from './exchange.mjs'

export async function checkMigration(p,calls,replies) {
  await p.setViewportSize({width:840,height:560})
  await p.waitForSelector('#upgradeNotice')
  assert.match(await p.innerText('#upgradeNotice'),/19 → 23/)
  await p.click('#upgradeNotice summary')
  const file=await p.innerText('#upgradeNotice code')
  assert.match(file,/^[\da-f-]+\.sqlite\.v19-[\da-f]+\.bak$/)
  await p.screenshot({path:'build/migration-notice.png'})
  await p.click('#upgradeNotice button')
  assert.ok(await p.isHidden('#upgradeNotice'))
  await p.locator('.tile .open').filter({hasText:'虚构双港'}).click()
  await p.waitForSelector('#editor')
  const w=replies.get('open')
  assert.ok(w.graph.works[1].pins[0].follow)
  await p.fill('#draft','不能丢失的草稿')
  for (const format of [24,23.1,'23']) {
    const data=Buffer.from(JSON.stringify({format,view:w.view,cursor:0,packedStates:[JSON.stringify(w.graph)],
      packedPoints:[],images:[],documents:[]}))
    const bytes=Buffer.concat([createHash('sha256').update(data).digest(),data])
    const n=calls.filter(op=>op==='dropBackup').length
    await drop(p,bytes.toString('base64'))
    await p.waitForSelector('#toast:text("备份格式")')
    assert.equal(calls.filter(op=>op==='dropBackup').length,n+1)
    assert.equal(await p.locator('.tab').count(),1)
    assert.equal(await p.inputValue('#draft'),'不能丢失的草稿')
  }
  await p.click('#home')
  await p.waitForSelector('.tile')
  assert.equal(await p.locator('.tile').count(),1)
  assert.equal(await p.isVisible('#upgradeNotice'),false)
  console.log('PASS T46 real v19 fixture, receipt, backup info, future and malformed .swt, unrelated draft preserved')
}
