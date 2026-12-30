// Read Git objects from a trusted local repository. Never check out or run an incoming change.
// Review signals are not an authorization decision. Use full commit IDs, not remote refs.
import {execFileSync} from 'node:child_process'

function git(...args) {
  return execFileSync('git',['--no-pager','--no-replace-objects','-c','core.fsmonitor=false',
    '-c','core.hooksPath=NUL',...args],{
    env:{...process.env,GIT_NO_LAZY_FETCH:'1',GIT_TERMINAL_PROMPT:'0',GIT_OPTIONAL_LOCKS:'0'},
    stdio:['ignore','pipe','pipe'],windowsHide:true,maxBuffer:16*1024*1024
  }).toString('utf8')
}

function entries(base,head) {
  if(process.argv.length!==4||![base,head].every(v=>/^[a-f0-9]{40}$/.test(v)))
    throw Error('请输入基线、目标两个完整的 Git SHA。')
  for(const id of [base,head])if(git('cat-file','-t',id).trim()!=='commit')throw Error('目标必须是提交。')
  const args=['--no-ext-diff','--no-textconv','--no-renames','-z',base,head,'--']
  const raw=git('diff','--raw','--no-abbrev',...args).split('\0')
  const sizes=git('diff','--numstat',...args).split('\0')
  if(raw.length!==sizes.length*2-1)throw Error('文件顺序不匹配。')
  return sizes.slice(0,-1).map((line,i)=>{
    const [a,b,...rest]=line.split('\t')
    const path=raw[2*i+1]
    if(rest.join('\t')!==path||path.includes('\uFFFD'))throw Error('文件名需手工核对。')
    const [from,to,,,status]=raw[i*2].slice(1).split(' ')
    return {path,from,to,status,count:a==='-'||b==='-'?null:Number(a)+Number(b)}
  })
}

const focus=[
  [/^(\.github\/workflows\/|scripts\/|release\/|build\.ps1|check\.ps1|package\.ps1|AGENTS\.md)/i,'构建、自动化或交接'],
  [/^(src|tests)\/|^ui\/.*\.(js|html)$/i,'程序或测试'],
  [/(^|\/)(license|notice|security|contributing|.*\.swt|.*\.sqlite|.*\.pem|.*\.pfx|\.env)/i,'权属、资料或隐私'],
  [/\.(exe|dll|zip|cmd|ps1|sh|mjs|yml|yaml|b64|sql|json|svg)$/i,'需核对执行、依赖或数据范围']
]

function review(item) {
  const tags=focus.filter(([pattern])=>pattern.test(item.path)).map(([,label])=>label)
  if(!['100644','000000'].includes(item.to)||!['100644','000000'].includes(item.from))tags.push('特殊文件或模式')
  if(item.status==='D')tags.push('移除文件')
  if(item.count===null)tags.push('二进制')
  if(item.count>50)tags.push('超过 50 行，建议分段复核')
  const safe=item.path.replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g,'?')
  if(safe!==item.path)tags.push('特殊文件名')
  console.log(item.status,safe,item.count??'—',tags.join('、')||'常规核对')
  return tags.length>0
}

try{
  const items=entries(...process.argv.slice(2))
  const flagged=items.filter(review)
  console.log('总计',items.length,'项，重点复核',flagged.length,'项。不自动合并。')
  if(flagged.length)process.exitCode=2
}catch(e){
  console.error(e.stderr?'Git 对象不完整或不可读，请停止并检查仓库与提交。':e.message)
  process.exitCode=1
}
