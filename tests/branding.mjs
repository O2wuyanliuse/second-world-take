// Inspect the icon resources in the build directory. No desktop client is launched.
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'

const icon=readFileSync('assets/swt.ico')
const mark=readFileSync('ui/swt-brand.png')
assert.equal(icon.readUInt16LE(2),1)
assert.equal(mark.readUInt32BE(16),128)
assert.equal(mark.readUInt32BE(20),128)
assert.equal(mark[25],6)
const sizes=[]
for(let i=0;i<icon.readUInt16LE(4);i++){
  const dir=6+16*i,side=icon[dir]||256
  assert.equal(icon[dir+1]||256,side)
  assert.equal(icon.readUInt16LE(dir+6),32)
  const length=icon.readUInt32LE(dir+8),offset=icon.readUInt32LE(dir+12)
  assert.ok(offset+length<=icon.length && length>40)
  const frame=icon.subarray(offset,offset+length)
  sizes.push(side)
  if(side<256){
    assert.equal(frame.readUInt32LE(4),side)
    assert.equal(frame.readUInt32LE(8),side*2)
  }else assert.equal(frame.readUInt32BE(16),side)
  for(const file of process.argv.slice(2))assert.ok(readFileSync(file).includes(frame),file+' missing '+side)
}
assert.deepEqual(sizes,[16,20,24,32,40,48,64,96,128,256])
console.log('PASS multi-size clapperboard, executable resources and RGBA UI artwork')
