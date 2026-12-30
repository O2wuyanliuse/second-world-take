// Node 24 bundles Acorn. Parse methods, closures and nested arrows, including browser tests.
import {createRequire} from 'node:module'
import {readFileSync,readdirSync} from 'node:fs'
const {parse}=createRequire(import.meta.url)('internal/deps/acorn/acorn/dist/acorn')
let max=0,count=0
function check(file,node) {
  if(!node||typeof node!=='object') return
  if (/^(ArrowFunctionExpression|FunctionExpression|FunctionDeclaration)$/.test(node.type)) {
    const length=node.loc.end.line-node.loc.start.line+1
    count++
    max=Math.max(max,length)
    if(length>80) {
      console.error(file,node.loc.start.line,length)
      process.exitCode=1
    }
  }
  for (const [key,item] of Object.entries(node)) if (key!=='loc') check(file,item)
}
for (const dir of ['ui','tests']) for (const file of readdirSync(dir).filter(f=>/\.m?js$/.test(f))) {
  const path=dir+'/'+file
  check(path,parse(readFileSync(path,'utf8'),{sourceType:'module',locations:true,ecmaVersion:'latest'}))
}
console.log('JS AST functions',count,'maximum',max)
