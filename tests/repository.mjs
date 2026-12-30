// Check the working copy, including untracked files. Never derive the allowlist from a release folder.
import assert from 'node:assert/strict'
import { readFileSync, readdirSync, lstatSync } from 'node:fs'
import { posix } from 'node:path'

const read = path => readFileSync(path,'utf8').replace(/^\uFEFF/,'')
const lines = file => read(file).trimEnd().split(/\r?\n/)
const bundled = new Set(lines('docs/pdfjs.sha256').map(line => 'ui/pdfjs/' + line.split(' ')[1].replace('.mjs','.js')))
const manifest = lines('release/source-files.txt')
const source = new Set(manifest)
const ui = lines('release/ui-files.txt')
const listed = paths => [...paths].sort()
assert.equal(source.size,manifest.length,'Duplicate source entry')
assert.equal(new Set(manifest.map(p => p.toLowerCase())).size,manifest.length,'Case collision')
assert.deepEqual(listed(ui), listed(readdirSync('ui')), 'UI files must exactly match the build list')
assert.deepEqual(listed(ui.map(p => 'ui/'+p)), listed(manifest.filter(p => p.startsWith('ui/'))))
const root = /^(\.editorconfig|\.gitattributes|\.gitignore|README\.md|AGENTS\.md|CONTRIBUTING\.md|SECURITY\.md|(?:check|build|package)\.ps1)$/
const folders = /^(src|tests|ui|scripts|release|\.github)\/[\p{L}\d._/-]+\.(?:cs|ps1|m?js|css|html|svg|png|md|txt|yml|sql|b64|json)$/u
const extra = new Set(['COPYING','LICENSE.md','BRAND.md','GOVERNANCE.md','ASSETS.md','assets/swt.ico','docs/maintain.md','docs/pdfjs.sha256','docs/YamlDotNet-LICENSE.txt'])
const privateMarker = /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|gh[pousr]_[a-zA-Z0-9]{32,}|github_pat_[\w]{30,}|https?:\/\/[^/\s:]+:[^\s/@]+@/i
const homePath = /[a-z]:[\\/]+Users[\\/]+/i

function checkFile(file) {
  assert.ok(root.test(file) || folders.test(file) || extra.has(file), 'Unapproved category '+file)
  assert.equal(posix.normalize(file),file)
  assert.doesNotMatch(file, /(?:^|\/)(?:private|\.git|deps|build|node_modules|dist|WebView|首用试用数据)(?:\/|$)/i)
  let path = ''
  for (const part of file.split('/')) {
    path = path ? path+'/'+part : part
    assert.ok(!lstatSync(path).isSymbolicLink(), 'Link in source '+path)
  }
  assert.ok(lstatSync(file).isFile(),file)
  if (/\.(?:png|ico|b64)$/.test(file)) return
  const text = read(file)
  if (privateMarker.test(text)) throw Error('Review sensitive marker in '+file)
  const synthetic = ['C:', 'Users', 'fake', 'private'].join('\\'.repeat(2))
  const checked = file === 'tests/privacy.mjs' ? text.replace(synthetic, '') : text
  if (homePath.test(checked)) throw Error('Review user path in '+file)
  if (!/\.(?:cs|m?js|ps1|css)$/.test(file)) return
  const header = text.split(/\r?\n/).findIndex(s => !/^\s*(?:\/\/|# |\/\*|\* |$)/.test(s))
  assert.ok(header <= 15, 'Opening comment too long in '+file)
  if (/^ui\/.*\.js$/.test(file)) {
    for (const [,name] of text.matchAll(/(?:from |import\()['"](\.\/[^'"]+)['"]/g)) {
      const target = posix.join('ui',name)
      assert.ok(source.has(target) || bundled.has(target), 'Unlisted dependency ' + name + ' in ' + file)
    }
  }
}

for (const file of manifest) checkFile(file)
for (const file of ["COPYING","LICENSE.md","BRAND.md","GOVERNANCE.md","ASSETS.md"]) assert.ok(source.has(file))
assert.match(read('COPYING'),/Version 3, 29 June 2007/)
assert.match(read('LICENSE.md'),/GPL-3.0-only/)
for (const f of ['BRAND.md','GOVERNANCE.md','ASSETS.md']) assert.doesNotMatch(read(f),/未生效|审阅稿/)
for (const dir of ['ui','src','tests','scripts','release','assets','.github']) {
  for (const file of readdirSync(dir,{recursive:true,withFileTypes:true})) {
    if (file.isDirectory()) continue
    const path = file.parentPath.replaceAll('\\','/') + '/' + file.name
    assert.ok(source.has(path),'Review new source path '+path)
  }
}
console.log('PASS source paths, UI imports, private markers and module headers',source.size,ui.length)
