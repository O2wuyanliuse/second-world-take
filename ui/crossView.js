// Load only the snapshots in this selection. The comparison runs against one world revision.
import { $, button, el, modal, dialogSession, dialogError, notice } from './ui.js'
import { limits, crossCheck } from './crossCheck.js'
import { isImage } from './versionReview.js'
import { showComparison } from './crossReview.js'

function rangeChoice(refs, config) {
  const fields = el('div','','crossPair')
  const base = el('select')
  base.setAttribute('aria-label','用哪份设定稿对照')
  base.add(new Option('只看正文，不对照设定稿',''))
  for (const [i,r] of refs.filter(r => !isImage(r)).entries()) {
    base.add(new Option(r.path + (r.edition ? ' · ' + r.edition : ' · 第 '+(i+1)+' 份'),r.id))
  }
  base.value = config.baseline
  const extent = el('select')
  extent.setAttribute('aria-label','资料范围')
  for (const text of ['选段或部分章节','已选完整稿件']) extent.add(new Option(text,text))
  extent.value = config.extent
  const baseline = el('label','用哪份设定稿对照')
  const coverage = el('label','本次资料范围')
  baseline.append(base)
  coverage.append(extent)
  if (base.options.length > 2) fields.append(baseline)
  fields.append(coverage)
  return {fields,base,extent}
}

async function readSelection(s, owner, message) {
  const docs = []
  let count = 0
  let units = 0
  const baseline = s.config?.baseline
  const refs = [...s.refs].sort((a,b) => Number(b.id === baseline)-Number(a.id === baseline))
  for (const ref of refs) {
    if (dialogSession() !== owner) return
    message.textContent = '本机读取 ' + (docs.length+1) + ' / ' + s.refs.length + ' · ' + ref.path
    let blocks = []
    if (!isImage(ref) && count < limits.blocks && units < limits.units) {
      blocks = await s.api.rpc('sourceBlocks',{id:s.world.id,hash:ref.key})
      if (dialogSession() !== owner) return
      count += blocks.length
      for (const block of blocks) units += block.text.length
    }
    docs.push({ref,blocks})
  }
  return docs
}

function runLocal(data, task) {
  return new Promise((resolve,reject) => {
    let worker
    task.cancel = () => {
      worker?.terminate()
      task.closed = true
      resolve(null)
    }
    function fallback() {
      worker?.terminate()
      setTimeout(() => {
        if (task.closed) return
        try {
          resolve(crossCheck(data.docs,data.graph,data.baseline))
        } catch (error) { reject(error) }
      },0)
    }
    try {
      worker = new Worker(new URL('./crossCheck.js',import.meta.url),{type:'module'})
      worker.onmessage = ({data}) => {
        worker.terminate()
        if (data.error) reject(Error(data.error))
        else resolve(data)
      }
      worker.onerror = event => {
        event.preventDefault()
        fallback()
      }
      worker.postMessage(data)
    } catch { fallback() }
  })
}

export async function analyzeSelection(s, task, status) {
  const baseline = s.config?.baseline || ''
  const owner = dialogSession()
  const docs = await readSelection(s,owner,status)
  if (!docs || owner !== dialogSession()) return
  if (baseline && !docs.find(d => d.ref.id === baseline)?.blocks.length) {
    throw Error('这份设定稿没有读到文字，请换一份再试。')
  }
  status.textContent = '正在整理人物、地点和关系…'
  const nodes = s.world.graph.nodes.map(({id,title,kind,details}) => ({
    id,title,kind,details:{aliases:details?.aliases}
  }))
  const data = await runLocal({docs,graph:{nodes},baseline},task)
  if (!data || owner !== dialogSession()) return
  if (s.world !== s.api.current()) throw Error('原世界已变化，请回到资料库重新选择。')
  return data
}

async function scan(s,task,status) {
  const data = await analyzeSelection(s,task,status)
  if (!data) return
  if (!data.nodes.length) {
    const hint = data.stats.partial ? '含不能提取的内容或已达到上限。' : ''
    throw Error(hint+'没找到明确的人物或设定。试试在「整理人物与设定」里搜索人名或地名。')
  }
  showComparison(s,data)
}

export function startComparison(api, refs, back, config = {baseline:'',extent:'选段或部分章节'},draft) {
  const world = api.current()
  if (!world || !refs.length) return notice('请先选择本世界的文字资料。')
  const s = {api,refs,world,back,config,draft}
  const box = el('section','','crossStart')
  const status = el('small','只在本机分析。确认前不会改动画布。')
  status.setAttribute('role','status')
  const list = el('div','','crossFiles')
  const {fields,base,extent} = rangeChoice(refs,config)
  const task = {}
  for (const ref of refs) {
    const row = el('div')
    row.append(el('span',ref.path),el('small',isImage(ref) ? '图片 · 跳过' :
      [ref.category,ref.edition].filter(Boolean).join(' · ')))
    list.append(row)
  }
  box.append(el('b','已选资料 · ' + refs.length + ' 份'),list,fields,
    el('p',refs.length > 1 ? '选一份设定稿，就能与正文对照。不选也可以直接整理关系。' :
      '从这篇文章里找出谁和谁有关系。要和设定稿对照，先回到资料库，同时勾选两份文件。'),
    el('small','按本机规则提取。图片、代码和待识别页跳过。'))
  const limitsInfo = el('details')
  limitsInfo.append(el('summary','查看本轮处理范围'),
    el('small','一次最多 '+limits.blocks+' 段、'+limits.units+' 个文字单位（表情可能占两个），最多列出 '+limits.nodes+
      ' 个对象、'+limits.links+' 条关系，每项最多 '+limits.perItem+' 处依据。累计 '+limits.hits+
      ' 处线索后请分批。每次可写入 100 个对象、200 条关系。'))
  box.append(limitsInfo)
  if (draft) box.append(el('small','重新开始核对将重建列表。手动摘录要回到整理页单独添加。'))
  const run = button('开始核对',async () => {
    const owner = dialogSession()
    if (world !== api.current()) return dialogError(owner,Error('世界已切换，请重新选择。'))
    config.baseline = base.value
    config.extent = extent.value
    $('formError').textContent = ''
    box.inert = run.disabled = true
    run.setAttribute('aria-busy','true')
    try {
      await scan(s,task,status)
    } catch (error) {
      if (owner === dialogSession()) {
        status.textContent = '还没有改动画布，调整范围后可以重试。'
        dialogError(owner,error)
      }
    } finally {
      box.inert = run.disabled = false
      run.removeAttribute('aria-busy')
    }
  },'primary')
  s.restart = () => startComparison(api,refs,back,config,draft)
  modal('核对设定与关系',[box],[status,button('返回',back),run],null,() => task.cancel?.())
}
