// Only the current file crosses the desktop bridge. Durable state lives in the queue,
// never in a DOM element. Reloading a world doesn't start work without an explicit click.
import { $ } from './ui.js'
import { fileSnapshot } from './images.js'
import { extract, suggest } from './sourceReader.js'

const jobs = new Map()
let currentId

export function counts(job) {
  const c = { total:job.rows.length,pending:0,missing:0,ready:0,published:0,failed:0,skipped:0,pages:0 }
  for (const row of job.rows) {
    c[row.state]++
    c.pages += row.pages
  }
  c.done = c.total - c.pending - c.missing
  return c
}

export function pulse(job,row) {
  if (job.id === currentId) {
    const c = counts(job)
    const suffix = c.total ? ' · ' + c.done + '/' + c.total : ''
    const library = $('materials')
    library.classList.toggle('hasTask',!!c.total)
    library.title = c.total ? '资料库 · 分批导入' + suffix : '资料库 · 导入文件或文件夹'
    const button = document.querySelector('.queueEntry')
    if (button) button.textContent = c.total ? '导入任务' + suffix : '分批导入'
  }
  if (job.panel?.box.isConnected) job.panel.paint(row)
  else job.panel = null
}

export function watchQueue(id,rpc) {
  currentId = id
  if (!jobs.has(id)) {
    const job = { id,rpc,rows:[],busy:false,phase:'',error:'' }
    jobs.set(id,job)
    job.loaded = reload(job)
  }
  const job = jobs.get(id)
  pulse(job)
  return job
}

async function reload(job) {
  try {
    job.rows = await job.rpc('queue',{id:job.id})
    job.error = ''
  } catch (e) { job.error = e.message }
  pulse(job)
}

export async function work(job,fn) {
  if (job.busy) return
  job.busy = true
  job.error = ''
  job.stop = false
  pulse(job)
  try { await fn() }
  catch (e) {
    await reload(job)
    job.error = e.message
  } finally {
    job.busy = false
    job.phase = ''
    job.active = null
    job.stop = false
    pulse(job)
  }
}

function payload(job,row) {
  return { id:job.id,seq:row.source.id }
}

async function stage(job,row,file,encoding) {
  let content,error
  if (file) {
    try {
      if (file.size > 12*1024*1024) throw new Error('单份资料上限为 12 MiB。')
      content = (await fileSnapshot(await file.arrayBuffer())).asset.content
    } catch (e) { error = e.message }
  }
  if (!file && row.state === 'missing') error = '原文件不可读，请补选文件。'
  const next = await job.rpc('queueStage',{...payload(job,row),content,encoding,error})
  Object.assign(row,next)
  job.active = null
  pulse(job,row)
}

async function processFile(job,row) {
  job.active = row
  pulse(job,row)
  const key = { ...payload(job,row),hash:row.attempt }
  const data = await job.rpc('queueBytes',key)
  let document,error
  try {
    const bytes = Uint8Array.fromBase64 ? Uint8Array.fromBase64(data) : Uint8Array.from(atob(data),c => c.charCodeAt(0))
    const file = new File([bytes],row.source.path.split('/').at(-1))
    document = await extract({file,encoding:row.encoding},job.rpc)
  } catch (e) { error = e.message || '文件无法读取。' }
  const next = await job.rpc('queueFinish',{...key,document,error})
  Object.assign(row,next)
  job.active = null
  pulse(job,row)
}

export async function run(job) {
  job.phase = '解析中'
  for (const row of job.rows) {
    if (job.stop) break
    if (row.state !== 'pending') continue
    await processFile(job,row)
    // Return to the event loop between files so readers and the pause button stay responsive.
    await new Promise(done => setTimeout(done,24))
  }
}

export async function prepare(job,files) {
  job.phase = '保存快照'
  const starting = !job.rows.length
  const byPath = new Map(files.map(f => [f.path,f.file]))
  if (starting) {
    const refs = files.map(({path}) => ({path,...suggest(path)}))
    job.rows = await job.rpc('queueStart',{id:job.id,refs})
    pulse(job)
  } else if (!job.rows.some(r => r.state === 'missing' && byPath.has(r.source.path))) {
    throw new Error('没有匹配的待补文件，请选择原来的上层文件夹。')
  }
  for (const [index,row] of job.rows.entries()) {
    if (row.state !== 'missing' || !byPath.has(row.source.path)) continue
    job.active = row
    pulse(job,row)
    await stage(job,row,starting ? files[index].file : byPath.get(row.source.path))
  }
  job.active = null
  await run(job)
}

export async function retry(job,row,file,encoding) {
  if (file && file.name !== row.source.path.split('/').at(-1))
    throw new Error('请选择同名修复文件，以免混淆来源。')
  job.phase = '单项重试'
  await stage(job,row,file,encoding)
  if (row.state === 'pending') await processFile(job,row)
}

export async function publish(job,api) {
  if (api.current()?.id !== job.id) throw new Error('请回到原世界后保存。')
  job.phase = '正在入库'
  pulse(job)
  await api.commit(null,'queuePublish',{}, {hash:job.rows[0].task})
  await reload(job)
}

export async function clear(job) {
  await job.rpc('queueClear',{id:job.id,hash:job.rows[0].task})
  job.rows = []
}
