// One writer for graph/history and world management. Keep drafts and view receipts per world.
// A graph receipt updates the world even if the originating dialog has since been closed.
import { $, notice, dialogSession } from './ui.js'
import { changesForEras } from './eraRules.js'
import { trackChanges } from './branches.js'

export const key = w => ({id:w.id,revision:w.revision})

function showStatus(state, message, retry = false) {
  const control = $('saved')
  control.dataset.state = state
  control.textContent = message
  control.disabled = !retry
  control.title = retry ? '重试保存当前草稿和画布位置' : message
}

export function createWorldSession(api) {
  const pendingViews = new Set()
  const failed = new WeakSet()
  function showCurrent() {
    const w = api.current()
    if (!w) return
    if (failed.has(w)) showStatus('failed', '保存失败 · 点击重试', true)
    else if (pendingViews.has(w.id)) showStatus('pending', '保存中…')
    else showStatus('saved', '已保存')
  }
  let active = false, timer, flushing
  const schedule = () => {
    clearTimeout(timer)
    if (!active && pendingViews.size) timer = setTimeout(() => flushViews().catch(api.warn),800)
  }
  function dirty() {
    const w = api.current()
    if (!w) return
    pendingViews.add(w.id)
    failed.delete(w)
    showCurrent()
    schedule()
  }
  async function saveViews() {
    let failure
    for (const id of [...pendingViews]) {
      const w = api.tabs.get(id)
      if (!w) { pendingViews.delete(id); continue }
      const snapshot = JSON.stringify(w.view)
      try {
        await api.rpc('view',{...key(w),view:w.view})
      } catch (error) {
        if (api.tabs.get(id) !== w) continue
        failed.add(w)
        failure ??= Error('「' + w.graph.name + '」保存失败 · ' + error.message)
        continue
      }
      if (api.tabs.get(id) === w && JSON.stringify(w.view) === snapshot) {
        pendingViews.delete(id)
        failed.delete(w)
      }
    }
    if (!active) showCurrent()
    if (failure) throw failure
  }
  async function flushViews() {
    if (flushing) await flushing
    if (!pendingViews.size) return
    if (!flushing) flushing = saveViews().finally(() => { flushing = null })
    await flushing
  }
  async function retry() {
    const owner = api.current()
    if (!owner || active || !failed.has(owner)) return
    showStatus('pending', '重试中…')
    try {
      await flushViews()
    } catch (error) {
      api.warn(error)
      return
    }
    if (owner === api.current() && !pendingViews.has(owner.id)) notice('草稿已重新保存')
  }
  async function exclusive(work,blockApp = false) {
    if (active) throw Error('请等待上一次保存。')
    const target = $(blockApp ? 'app' : 'stage')
    active = target.inert = true
    clearTimeout(timer)
    try {
      return await work()
    } finally {
      active = target.inert = false
      schedule()
    }
  }
  const commit = (mutate,op='change',update={},payload={}) => exclusive(() =>
    saveGraph({...api,showCurrent},pendingViews,dirty,mutate,op,update,payload))
  return {commit,dirty,flushViews,exclusive,showCurrent,retry,hasDraft:id => pendingViews.has(id),
    get writing() { return active },get unsaved() { return pendingViews.size > 0 }}
}

async function saveGraph(api,pendingViews,dirty,mutate,op,update,payload) {
  const w = api.current()
  if (!w) throw Error('请先打开世界。')
  const owner = dialogSession()
  const originalDraft = w.view.draft
  const view = {...w.view,...update}
  if ('selected' in update) view.others = []
  showStatus('pending', '保存中…')
  let next
  try {
    const graph = op === 'change' ? structuredClone(w.graph) : undefined
    if (mutate) mutate(graph)
    if (graph) {
      const changes=changesForEras(w.graph,graph)
      if(changes.length&&!confirm('请核对关联年代的变化。\n\n'+changes.join('\n')+'\n\n确认同时保存？')){
        api.showCurrent()
        return false
      }
      trackChanges(graph,w.revision)
    }
    next = await api.rpc(op,{...key(w),...payload,graph,view})
    if (op==='moveRoot') {
      if (!Array.isArray(next?.placements) || next.placements.length!==w.graph.placements.length)
        throw Error('画布位置回执不完整，请重新打开核对。')
      next.graph={...w.graph,placements:next.placements}
      delete next.placements
    }
    if (next?.id !== w.id || api.tabs.get(w.id) !== w || !Number.isInteger(next.revision) ||
        (next.revision !== w.revision+1 && !(op === 'queuePublish' && next.revision === w.revision)))
      throw Error('世界或回执版本已变化，请重新打开核对。')
  } catch (error) {
    if (api.current() === w) {
      showStatus('failed', '修改未提交')
      api.render(w)
    }
    throw error
  }
  const newerDraft = w.view.draft !== originalDraft
  if (newerDraft) next.view.draft = w.view.draft
  pendingViews.delete(w.id)
  api.tabs.set(w.id,next)
  if (api.current() !== w) {
    if (newerDraft) pendingViews.add(w.id)
    api.drawTabs()
    return false
  }
  api.openWorld(next)
  if (newerDraft) dirty()
  if (owner !== dialogSession()) {
    notice('上一次修改已保存，当前编辑保留。')
    return false
  }
  return true
}
