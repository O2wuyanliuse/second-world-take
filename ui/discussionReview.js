// 本地讨论进度，保存原提案和选择，不复制画布正文。只有同一条回复自己的采纳可推进核对版本。
import { $ } from './ui.js'
import { layoutFor } from './local.js'
import { reviewProposal } from './discussion.js'

export const pending = s => s.proposals.filter(p => p.state === '待确认' || p.state === '已纠正')

export function badge(count) {
  const b = $('discussion')
  b.dataset.pending = count || ''
  b.title = count ? '继续处理 ' + count + ' 条讨论提案' : 'AI 讨论 · 复制画布资料、阅读回复、确认提案'
}

let badgeTicket = 0
export async function refreshBadge(rpc,world) {
  const ticket = ++badgeTicket
  badge(0)
  try {
    const text = await rpc('discussionReview',{id:world.id})
    if (text && ticket === badgeTicket) badge(pending(JSON.parse(text)).length)
  } catch { /* 读取失败由讨论窗口显示，不阻止画布打开。 */ }
}

export function snapshot(pack) {
  if (!pack?.payload.nodes.length) return
  const {snapshot,world,scope} = pack.payload
  return { hash:snapshot.hash, revision:world.revision, original:world.revision,
    canvas:scope.canvas, ids:scope.nodeIds }
}

// 打开讨论时恢复原批范围。不能把后来点选的单个节点当作上次提问的范围。
export function reviewItem(s,p) {
  const world = s.api.current()
  const saved = s.batches.get(p.reviewKey || p.messageId)
  let pack = s.pack
  if (saved && (!p.hash || p.hash === saved.hash)) {
    if (saved.revision !== world.revision)
      return {changed:true,error:'画布已变化。保留原提案，请对照当前范围重新核对。'}
    if (saved.canvas !== 'root' && saved.canvas !== world.view.canvasId)
      return {error:'这条提案来自其他局部画布，请返回原画布处理。'}
    if (!s.scoped.has(saved)) {
      const layout = new Map(layoutFor(world.graph,saved.canvas).map(n => [n.id,n]))
      const nodes = saved.ids.map(id => layout.get(id))
      if (nodes.some(n => !n)) return {error:'原节点已不可用，请重新核对。'}
      const names = new Map(nodes.map((n,i) => [n.id,'N'+(i+1)+' '+n.title]))
      s.scoped.set(saved,{names,payload:{nodes,snapshot:{hash:saved.hash},
        world:{id:world.id,revision:saved.revision}}})
    }
    pack = s.scoped.get(saved)
  }
  if (p.restored && !saved) return {changed:true,error:'旧版只保存了原文。请先在右侧选范围，核对后再采纳。'}
  const result = reviewProposal(p,pack,world)
  if (p.hash && (!pack || p.hash !== pack.payload.snapshot.hash) && !p.malformed) result.changed = true
  if (saved && pack !== s.pack && !result.error && saved.revision !== saved.original)
    result.note = '同一回复 · 已核对原修订 ' + saved.original + ' 的节点'
  if (p.rechecked && !result.error) result.note = '作者已重新核对范围 · ' + result.note
  return {...result,pack}
}

export function encode(s, {adopt, id, incoming, batch} = {}) {
  const batches = new Map(s.batches)
  if (incoming?.length && batch) batches.set(incoming[0].messageId,batch)
  if (adopt) {
    const old = batches.get(adopt.reviewKey || adopt.messageId)
    if (old && old.revision === s.world.revision && (!adopt.hash || old.hash === adopt.hash))
      batches.set(adopt.reviewKey || adopt.messageId,{...old,revision:old.revision+1})
  }
  const proposals = [...s.proposals,...(incoming || [])].map(p => {
    if (p === adopt) return {...p,state:'已采纳',written:id}
    return p
  })
  const open = new Set(pending({proposals}).map(p => p.reviewKey || p.messageId))
  const data = {version:1,world:s.world.id,proposals,batches:[...batches].filter(([id]) => open.has(id)),
    question:s.question,scope:s.scope}
  return JSON.stringify(data,(_,v) => v instanceof Set ? [...v] : v)
}

export function loadReview(s,text) {
  const data = text ? JSON.parse(text) : {version:1,world:s.world.id,proposals:[],batches:[]}
  if (data.version !== 1 || data.world !== s.world.id) throw new Error('讨论进度版本不匹配。')
  const known = new Set(s.messages.map(m => m.id))
  s.proposals = data.proposals.filter(p => known.has(p.messageId))
  for (const p of s.proposals) if (p.picks) p.picks = new Set(p.picks)
  s.batches = new Map(data.batches.filter(([id]) => known.has(id) || s.proposals.some(p => p.reviewKey === id)))
  s.scoped = new Map()
  if (pending(s).length) {
    s.tab = 'thread'
    s.focusIndex = s.messages.findIndex(m => m.id === pending(s)[0].messageId)
    s.question = data.question || ''
    if (s.world.view.selected && (data.scope === 'selection' || data.scope === 'nearby')) s.scope = data.scope
  }
  badge(pending(s).length)
}

// 勾选、纠正和否决串行保存。失败后保留现场，避免关闭时丢失尚未写入的选择。
export function saveReview(s) {
  badge(pending(s).length)
  if (!s.persist) return
  const request = {id:s.world.id,revision:s.world.revision,review:encode(s)}
  s.writes = (s.writes || Promise.resolve()).then(async () => {
    try {
      await s.api.rpc('saveReview',request)
      s.failed = false
      if (s.box.isConnected) $('formError').textContent = ''
    } catch (e) {
      s.failed = true
      if (s.box.isConnected) $('formError').textContent = '讨论进度未保存，请重试 · '+e.message
    }
  })
  return s.writes
}

export async function drain(s) {
  if (s.failed) saveReview(s)
  await s.writes
  return !s.failed
}
