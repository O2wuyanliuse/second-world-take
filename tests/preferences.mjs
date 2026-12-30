import assert from 'node:assert/strict'
import { readPref, remember, keep, recall } from '../ui/preferences.js'

const storage = new Map([['swt:desk:v2:art','off'],['swt.reduceMotion','true']])
const toast = {classList:{toggle(){}},hidden:true}
globalThis.document = {getElementById:() => toast}
globalThis.localStorage = {
  getItem:key => storage.get(key) ?? null,
  setItem:() => { throw Error('No capacity') }
}
assert.equal(recall('art'),'off')
assert.equal(readPref('swt.reduceMotion'),'true')
assert.equal(keep('art','ink'),false)
assert.equal(recall('art'),'ink')
assert.match(toast.textContent,/本次运行/)
assert.equal(storage.get('swt:desk:v2:art'),'off')
localStorage.setItem = (k,v) => storage.set(k,v)
assert.equal(keep('art','orbit'),true)
assert.equal(recall('art'),'orbit')
assert.equal(remember('swt.reduceMotion','false'),true)
assert.equal(readPref('swt.reduceMotion'),'false')
assert.equal(storage.size,2)
console.log('PASS local preferences, existing keys, quota warning, temporary fallback and recovery')
