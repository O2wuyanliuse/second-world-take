// Only explicit clicks perform metadata discovery. The saved choice carries no launch permission.
import {button,el,dialogSession} from './ui.js'
import {clients} from './setup.js'

const found=new Map()
export const detected=id=>found.get(id)
const description = entry=>{
  if(entry.id==='qwenGo') return '找到千问宿主，Go 模式请在千问中开启'
  if(entry.id==='harness' && entry.executable) return 'DSH · 可核对模型和工具连接'
  if(entry.id==='codex' && entry.executable) return '已验证 Codex CLI 签名 · 可发起任务'
  return '已找到程序 · 文件夹或复制往返'
}

function rememberEntry(entry) {
  if(!entry || !Object.hasOwn(clients,entry.id))return
  const version=/^[\d.]{1,24}(-[\w.]{1,16})?$/.test(entry.version||'')?entry.version:''
  found.set(entry.id,{id:entry.id,source:entry.source,version,executable:entry.executable===true})
}

export function discover(api,select,update) {
  const panel=el('div','','agentDiscovery')
  const info=el('small','','agentStatus')
  const status=el('small','','agentSummary')
  status.setAttribute('role','status')
  const buttons=el('div','','agentActions')
  let seq=0
  const render=()=>{
    const id=select.value
    for(const opt of select.options) {
      if(opt.value==='lab')continue
      const entry=found.get(opt.value)
      opt.textContent=clients[opt.value]+(entry?' · 已找到'+(entry.version?' '+entry.version:''):'')
    }
    info.textContent=id==='lab'?'固定示例回复，不会调用外部模型。':
      found.has(id)?description(found.get(id)):'未核实安装。可检测、手选程序，或用文件夹和复制往返。'
  }
  async function run(manual) {
    const owner=dialogSession(), ticket=++seq
    const selected=select.value
    scan.disabled=pick.disabled=true
    status.textContent=manual?'选择本机程序，不启动。':'正在核对安装入口…'
    try {
      const data=await api.rpc(manual?'agentPick':'agentList')
      if(owner!==dialogSession()||!panel.isConnected||ticket!==seq)return
      if(manual) {
        if(!data){status.textContent='已取消，原选择保留。';return}
        rememberEntry(data)
        if(found.has(data.id)&&selected===select.value)select.value=data.id
      } else {
        found.clear()
        for(const entry of data)rememberEntry(entry)
        scan.textContent='重新检测'
      }
      render()
      status.textContent=found.size?'已找到 '+found.size+' 项 · '+[...found.keys()].map(k=>clients[k]).join('、')+
        '。请在列表中选择。':'未找到已知入口，可手动选择程序。'
      update()
    } catch {
      if(panel.isConnected && owner===dialogSession())status.textContent='检测未完成，请重新检测或手动选择本机程序。'
    } finally {scan.disabled=pick.disabled=false}
  }
  const scan=button('检测本机助手',()=>run(false))
  scan.title='仅查看已知安装入口与版本，不启动程序，不读取账号或对话。'
  const pick=button('手选程序',()=>run(true))
  buttons.append(scan,pick)
  panel.append(buttons,status,info)
  select.addEventListener('change',render)
  render()
  return panel
}

export function installedApi(api){
  return {...api,rpc:(op,data={})=>api.rpc(op,{...data,installedAgent:true})}
}
