// Import progress and the reader share a dialog. Refreshing another row never resets
// the reading position. The only operation that changes the world is explicit publication.
import { $, el, button, modal, dismiss } from './ui.js'
import { choose, dropped, showBlocks } from './materialFiles.js'
import { encodings, status } from './sourceReader.js'
import { watchQueue, counts, pulse, work, prepare, run, retry, publish, clear } from './queueRunner.js'

const labels = { missing:'待补文件',pending:'待处理',ready:'可读',failed:'失败',published:'已入库',skipped:'已跳过' }

function missingFromWorld(s,r) {
  return !s.saved.has(r.source.key + '/' + r.source.path.toLowerCase())
}

function description(s,r) {
  const phase = s.job.active === r ? s.job.phase : labels[r.state]
  const detail = r.state === 'failed' || r.state === 'missing' ? r.reason :
    [r.blocks ? r.blocks + ' 段' : '',r.pages ? r.pages + ' 页待提取' : '',r.reason].filter(Boolean).join(' · ')
  const removed = ['skipped','published'].includes(r.state) && missingFromWorld(s,r)
  return [phase,detail,removed ? '已从当前版本移除' : ''].filter(Boolean).join(' · ')
}

function updateRow(s,r) {
  const b = s.lines.get(r)
  if (!b) return
  b.lastChild.textContent = description(s,r)
  b.dataset.state = r.state
  b.classList.toggle('reading',r === s.job.active)
}

function repairTools(s,r) {
  const tools = el('div','','taskRepair')
  const job = s.job
  const field = el('input')
  field.hidden = true
  field.type = 'file'
  field.className = 'repairFile'
  const encoding = el('select')
  encoding.setAttribute('aria-label','重试编码')
  encoding.append(new Option('自动识别',''),...encodings.map(v => new Option(v,v)))
  encoding.value = r.encoding || ''
  const text = /\.(txt|md|markdown)$/i.test(r.source.path)
  if (text) tools.append(encoding)
  const attempt = file => work(job,() => retry(job,r,file,encoding.value || null))
  field.onchange = () => {
    if (field.files.length) attempt(field.files[0])
    field.value = ''
  }
  if (r.state === 'failed' || (text && r.state === 'ready'))
    tools.append(button(r.state === 'failed' ? '重试此项' : '按编码重读',() => attempt(null)))
  if (r.state === 'missing' || r.state === 'failed')
    tools.append(field,button(r.state === 'missing' ? '补选文件' : '选择同名修复件',() => field.click()))
  tools.hidden = !tools.childElementCount || job.busy
  return tools
}

async function read(s,r) {
  s.lines.get(s.selected)?.classList.remove('active')
  s.selected = r
  s.lines.get(r).classList.add('active')
  const state = description(s,r)
  const tag = el('small',state)
  const body = el('div','','sourceText')
  const head = el('div','','sourceTop')
  head.append(el('b',r.source.path))
  s.pane.replaceChildren(head,tag,body)
  if (['failed','missing','ready'].includes(r.state)) s.pane.append(repairTools(s,r))
  if (r.state === 'failed' || r.state === 'missing') {
    tag.textContent = labels[r.state]
    body.append(el('div',r.reason || '此文件尚未保存到本机，可按原相对路径补选。','sourceWarning'))
    return
  }
  if (r.state === 'pending') {
    body.textContent = '此文件尚未完成。可以先打开列表中标为「可读」的章节。'
    return
  }
  body.textContent = '正在读取…'
  try {
    const asset = await s.job.rpc('queuePreview',{id:s.job.id,seq:r.source.id})
    if (!body.isConnected) return
    tag.textContent = [r.source.category,asset.format,asset.encoding,status(asset)].join(' · ')
    body.replaceChildren()
    showBlocks(body,asset)
  } catch (e) { body.textContent = e.message }
}

function rows(s) {
  const selected = s.selected?.source.id
  const scroll = s.list.scrollTop
  s.lines.clear()
  s.list.replaceChildren()
  for (const r of s.job.rows) {
    const b = button('',() => read(s,r),'taskRow')
    b.append(el('span',r.source.path),el('small'))
    s.lines.set(r,b)
    s.list.append(b)
    updateRow(s,r)
  }
  s.list.scrollTop = scroll
  const focus = s.job.rows.find(r => r.source.id === selected) || s.job.rows.find(r => r.state === 'ready') || s.job.rows[0]
  if (focus) read(s,focus)
}

function filter(s) {
  const query = s.search.value.trim().toLowerCase()
  const scope = s.filter.value
  let first
  for (const [row,button] of s.lines) {
    const include = !scope || scope.split(',').includes(row.state)
    button.hidden = !include || !row.source.path.toLowerCase().includes(query)
    if (!button.hidden && !first) first = row
  }
  s.empty.hidden = !!first
  return first
}

function taskDirectory(s) {
  const left = el('div','','materials-index')
  const bar = el('div','','taskSearch')
  s.search = el('input')
  s.search.type = 'search'
  s.search.placeholder = '查找文件或章节'
  s.search.setAttribute('aria-label',s.search.placeholder)
  s.filter = el('select')
  s.filter.setAttribute('aria-label','处理状态')
  s.filter.append(new Option('全部',''),new Option('待入库','ready'),new Option('待处理','pending'),
    new Option('待修复','failed,missing'),new Option('已入库','published'),new Option('已跳过','skipped'))
  s.search.oninput = s.filter.onchange = () => {
    const first = filter(s)
    if (first && s.lines.get(s.selected)?.hidden) read(s,first)
  }
  s.empty = el('small','未找到匹配文件','taskEmpty')
  bar.append(s.search,s.filter)
  left.append(bar,s.list,s.empty)
  return left
}

function paint(s,row) {
  const job = s.job
  const c = counts(job)
  const exists = c.total > 0
  const busy = job.busy
  const live = busy && ['保存快照','解析中'].includes(job.phase)
  const waiting = !busy && c.pending > 0
  const removed = job.rows.filter(r => r.state === 'published' && missingFromWorld(s,r)).length
  const detail = ['待入库 ' + c.ready,'已入库 ' + (c.published-removed),removed && '已移除 ' + removed,'待处理 ' + c.pending,
    '失败 ' + c.failed,c.missing && '待补 ' + c.missing,c.skipped && '跳过 ' + c.skipped,
    c.pages && '待提取 ' + c.pages + ' 页'].filter(Boolean)
  const phase = busy ? (job.stop ? '准备暂停' : job.phase || '处理中') :
    waiting ? '已暂停' : c.failed || c.missing ? '待修复' : c.ready ? '待入库' : '已完成'
  s.title.textContent = phase + '　' + c.done + ' / ' + c.total
  s.count.textContent = detail.join('　')
  s.progress.max = c.total || 1
  s.progress.value = c.done
  s.top.hidden = s.split.hidden = !exists
  s.start.hidden = exists
  s.start.inert = busy
  s.go.hidden = exists || !s.files?.length
  s.go.disabled = busy
  s.pause.hidden = !live && !waiting
  s.pause.disabled = job.stop
  s.pause.textContent = live ? (job.phase === '保存快照' ? '暂存后暂停' : '暂停') : '继续处理'
  s.fill.hidden = busy || !c.missing
  s.save.hidden = !exists
  s.save.disabled = busy || !c.ready
  s.save.textContent = c.ready ? '入库 ' + c.ready + ' 份' : '暂无待入库项'
  s.end.hidden = !exists
  s.end.disabled = busy
  s.end.textContent = c.ready || c.pending || c.missing || c.failed ? '放弃任务' : '结束任务'
  s.back.textContent = busy ? '后台处理' : '返回资料库'
  s.note.textContent = !exists ? '任务仅保存在本机，不随备份转移。' :
    busy ? (job.phase === '保存快照' ? '快照完成后可离开软件。' : '可先阅读，暂停后可入库或重试。') :
    c.ready ? '入库后可在资料库修改分类。' : '仅已入库的资料随世界备份。'
  if (s.box.isConnected) $('formError').textContent = job.error
  if (s.bound !== job.rows) {
    s.bound = job.rows
    rows(s)
  } else if (row) {
    updateRow(s,row)
    if (s.selected === row) read(s,row)
  }
  filter(s)
  const tools = s.pane.querySelector('.taskRepair')
  if (tools) tools.hidden = busy || !tools.childElementCount
}

async function select(s,files) {
  if (s.job.busy) return
  try {
    const items = await files
    if (!s.box.isConnected || s.job.busy) return
    if (!items.length) throw new Error('未找到文件。')
    const size = items.reduce((n,f) => n + (f.file?.size || 0),0)
    if (items.length > 500 || size > 32*1024*1024) throw new Error('每次最多 500 份、合计 32 MiB，请分批选择。')
    if (s.job.rows.length) {
      await work(s.job,() => prepare(s.job,items))
      return
    }
    s.files = items.sort((a,b) => a.path.localeCompare(b.path,'zh-CN',{numeric:true}))
    s.plan.replaceChildren(...items.map(f => el('div',f.path)))
    s.plan.hidden = s.go.hidden = false
    s.go.textContent = '开始处理 ' + items.length + ' 份'
    $('formError').textContent = ''
  } catch (e) { if (s.box.isConnected) $('formError').textContent = e.message }
}

function setup(s) {
  const job = s.job
  s.start = el('div','','taskStart')
  const bar = el('div','','materials-bar')
  choose(bar,false,items => select(s,items))
  choose(bar,true,items => select(s,items))
  s.plan = el('div','','taskPlan')
  s.go = button('开始处理',() => work(job,async () => {
    const files = s.files
    await prepare(job,files)
    s.files = null
    s.go.hidden = s.plan.hidden = true
  }),'primary')
  s.plan.hidden = s.go.hidden = true
  s.start.append(el('b','拖入文件或文件夹，分批整理'),el('span','先保存本地快照，再逐份解析。可先读已完成章节，暂停后分批入库。'),
    el('small','单份最多 12 MiB，每次最多 500 份、合计 32 MiB。重启后回到本世界的资料库继续。'),bar,s.plan)
  s.start.ondrop = e => select(s,dropped(e.dataTransfer))
  s.fill = el('div','','taskFill')
  choose(s.fill,true,items => select(s,items))
  s.fill.querySelector('button').textContent = '补选原目录'
  s.pause = button('暂停',() => {
    if (job.busy) {
      job.stop = true
      pulse(job)
    } else work(job,() => run(job))
  },'taskPause')
  s.title = el('b')
  s.count = el('small')
  s.progress = el('progress')
  const bar2 = el('div','','taskStatus')
  bar2.append(s.title,s.count,s.fill,s.pause)
  s.top = el('div','','taskTop')
  s.top.append(bar2,s.progress)
}

function confirmEnd(s) {
  const job = s.job
  const c = counts(job)
  if (job.busy) return
  const discard = async () => {
    await clear(job)
    pulse(job)
  }
  if (c.ready || c.pending || c.failed || c.missing) {
    const cancel = button('返回任务',() => open(s.api,s.backTo,job))
    const remove = button('放弃未入库资料',async () => {
      remove.disabled = cancel.disabled = true
      try { await discard(); s.backTo() }
      catch (e) { $('formError').textContent = e.message }
      finally { remove.disabled = cancel.disabled = false }
    },'danger')
    modal('放弃本次导入？',[el('p','将清除未入库的快照和进度，已入库资料及原文件保持不变。')],[cancel,remove])
  } else work(job,() => clear(job)).then(() => { if (!job.error && s.box.isConnected) s.backTo() })
}

function open(api,backTo,job) {
  const s = { api,backTo,job,lines:new Map(),saved:new Set() }
  for (const name of ['box','split','list','pane']) s[name] = el('div','','materials-'+name)
  s.box.classList.add('taskBox')
  setup(s)
  s.split.append(taskDirectory(s),s.pane)
  s.box.append(s.start,s.top,s.split)
  s.note = el('small','','sourceCount')
  s.back = button('返回资料库',() => job.busy ? dismiss() : backTo())
  s.end = button('结束任务',() => confirmEnd(s),'taskEnd')
  s.save = button('入库',() => work(job,async () => {
    await publish(job,api)
    sync()
  }),'primary')
  function sync() {
    s.saved = new Set(api.current().graph.sources.map(r => r.key + '/' + r.path.toLowerCase()))
    s.bound = null
  }
  sync()
  modal('分批导入',[s.box],[s.end,s.note,s.back,s.go,s.save])
  s.paint = row => paint(s,row)
  job.panel = s
  // A queued close event can arrive after the shared dialog was reopened for this task.
  function closed() {
    if ($('dialog').open && s.box.isConnected) return
    $('dialog').removeEventListener('close',closed)
    if (job.panel === s) job.panel = null
  }
  $('dialog').addEventListener('close',closed)
  pulse(job)
}

export function queueButton(api,backTo) {
  const job = watchQueue(api.current().id,api.rpc)
  const c = counts(job)
  return button(c.total ? '导入任务 · ' + c.done + '/' + c.total : '分批导入',async () => {
    await job.loaded
    if (api.current()?.id === job.id && $('dialog').open) open(api,backTo,job)
  },'queueEntry')
}
