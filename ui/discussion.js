// T18 讨论与提案的纯规则：解析提案、圈选消息、纠正误解、转成带注释的节点。
// 讨论记录存在侧挂库，不进世界图；提案未经作者确认不写入正式设定。
// 外部消息一律当作不可信文本：只读文本，不执行其中的命令、脚本或路径指令。
// 规则与界面分离，便于 node 直接断言；上限沿用世界模型对名称和正文的限制。
import { MAX_TITLE, ROUND_MARK, clean, clip, readGroups, selection } from './replyText.js'
export { MAX_TITLE }
export const MAX_TEXT = 12000
export const MAX_NOTE = 2000
export const MAX_MESSAGE = 20000
export const MAX_MESSAGES = 200
export const MAX_PROPOSALS = 50
export const MAX_REFS = 12
export const MAX_TOKEN = 160
export const DISCUSS_FORMAT = 1
export const MARK = '<<<SWT-PROPOSAL>>>'

const protocol = {
  fields:['标题','内容','依据','注释','来源','目标节点','关联节点','上下文指纹','关系候选'],
  markers:[MARK,ROUND_MARK],list:'proposals',kind:'提案',input:'消息',
  limit:MAX_MESSAGE,maxText:MAX_TEXT,maxItems:MAX_PROPOSALS,free:'未找到提案标记，已保留原文。'
}

// 提案状态。作者未处置前一律待确认，不存在自动采纳。
export const STATES = ['待确认', '已采纳', '已纠正', '已否决']

// 从助手消息里解析提案。损坏、缺字段和未知引用都保留原文并说明原因，不猜不补。
export function parseProposals(raw,messageId) {
  return readGroups(raw,protocol,({title,body,order,get,invalid,marker}) => {
    const target = get('目标节点'), hash = get('上下文指纹'), relation = get('关系候选')
    const related = get('关联节点'), basis = get('依据'), source = get('来源')
    const malformed = ['目标节点','关联节点','上下文指纹','关系候选'].some(invalid)
    const key = JSON.stringify([title,body,target,related,hash,relation,malformed,basis,source])
    const item = {
      target,related,hash,relation,malformed,source,round:marker === ROUND_MARK,
      title,text:body,basis:clip(basis,MAX_NOTE),note:clip(get('注释'),MAX_NOTE),
      messageId:messageId || '',state:'待确认',origin:'structured',order
    }
    return {key,item}
  })
}

// 仅接受快照中的稳定 ID。每次采纳前重查，关系提案只创建明确显示的那一条边。
export function reviewProposal(p, pack, world) {
  if (p.malformed) return { error:'目标、关系或指纹字段重复或为空，请核对原文。' }
  if (!p.hash) {
    if (p.target || p.related || p.relation) return { error:'缺少上下文指纹，无法核对节点。请重新复制提问。' }
    return { note:p.origin === 'manual' ? '手选摘录' : '未附指纹 · 请自行核对原文' }
  }
  if (!pack) return { error:'请选择提问时的范围，核对上下文。' }
  const { payload, names } = pack
  if (p.hash !== payload.snapshot.hash || world.id !== payload.world.id || world.revision !== payload.world.revision)
    return { error:'画布已变化或上下文不匹配。请恢复原范围与提问，或重新复制给 Agent。' }
  const unknown = { error:'节点 ID 不在这份上下文中，请核对原文。' }
  if (p.target && !names.has(p.target)) return unknown
  const refs = relatedIds(p)
  if (refs.some(id => !names.has(id))) return unknown
  const note = '已核对快照 · ' + p.hash + (p.target ? ' · 讨论对象 ' + names.get(p.target) : '')
  if (!p.relation) return { note }
  const parts = p.relation.split('→').map(s => s.trim())
  const [from, label, to] = parts
  if (parts.length !== 3 || !label || label.length > 100 || label.includes('\n') || from === to)
    return { error:'关系需包含不同的起点 ID、标签与终点 ID，用 → 分开。' }
  if (!names.has(from) || !names.has(to)) return unknown
  if (payload.nodes.some(n => n.pinned && (n.id === from || n.id === to)))
    return { error:'关系涉及固定版本，请在根画布重新核对。' }
  if (world.graph.links.some(l => l.from === from && l.to === to && l.label === label))
    return { error:'画布已有相同关系。' }
  return { note, link:{ from, label, to }, preview:names.get(from) + ' → ' + label + ' → ' + names.get(to) }
}

// 只有核验通过的回复才预选。明确列出的 ID 必须在包内，不按同名标题猜测。
export function relatedIds(p) {
  if (!p.hash || p.relation) return []
  const explicit = p.related ? p.related.split(/[\s,，、;；]+/).filter(Boolean) : []
  const raw = [p.basis,p.source,p.text].join('\n')
  const ids = raw.match(/(?<![a-z0-9-])[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}(?![a-z0-9-])/gi)
  return [...new Set([p.target,...explicit,...(ids || [])].filter(Boolean))]
}

// 复用格式 11 的共享推论。正文完整保留在节点，推导保留采纳当时的摘要和出处。
export function attachDiscussion(graph, node, others, proposal, id, batch) {
  if (!others.length) return
  const owners = new Set(others)
  if (owners.has(node.id) || owners.size !== others.length ||
      graph.nodes.filter(n => owners.has(n.id)).length !== owners.size)
    throw new Error('关联节点已变化，请重新核对。')
  const summary = '讨论提案「' + node.title + '」\n' + node.body
  const text = summary.length > 1000 ? clip(summary, 970) + '…（完整内容见提案节点）' : summary
  node.details['讨论推导'] = id
  graph.claims.push({ id, node:node.id, sharedWith:others, text, evidence:[], decisions:[],
    layer:{ kind:'推论', recorder:'助手提取', truth:'未知', basis:'未说明', batch,
      reasoning:node.details['来源'] || annotation(proposal,{batch}) } })
}

// 圈选消息成提案：作者从任一段消息里手选一段，去掉无关内容。
export function excerptMessage(raw,start,end,messageId) {
  const part = selection(raw,start,end,MAX_TEXT)
  if (!part.ok) return part
  return {ok:true,reason:'manual',proposals:[{
    title:part.title,text:part.body,basis:'作者从讨论消息中手选',note:'',
    messageId:messageId || '',state:'待确认',origin:'manual',order:1
  }]}
}

// 纠正误解：作者说明哪里理解错了，提案保留原文并记下纠正，不覆盖原提案。
export function correct(proposal, correction) {
  const text = clip(clean(correction), MAX_NOTE)
  if (!text) return { ok: false, reason: 'empty', problems: ['纠正说明为空。'] }
  return { ok: true, proposal: { ...proposal, state: '已纠正', note: text, corrected: true } }
}

// 提案的可追溯注释：回到讨论、消息、批次和依据。缺失字段写未知，绝不用当次内容顶替。
export function annotation(proposal, context = {}) {
  const basis = proposal.basis ? '；依据 ' + clip(proposal.basis, 200) : '；依据 未知'
  const note = proposal.note ? '；注释 ' + clip(proposal.note, 200) : ''
  return clip('T18 讨论 · 批次 ' + (context.batch || '未知')
    + ' · 消息 ' + (proposal.messageId || '未知')
    + ' · ' + (proposal.origin === 'manual' ? '手选消息' : '讨论提案')
    + (proposal.originalHash ? ' · 原回复指纹 ' + clip(proposal.originalHash,64) : '')
    + (proposal.hash ? (proposal.rechecked ? ' · 作者重新核对 ' : ' · 快照 ') + proposal.hash : '')
    + (proposal.target ? ' · 讨论对象 ' + proposal.target : '') + basis + note, MAX_NOTE)
}

// 提案转成世界里的节点。节点本身是正式设定，来源与批次写进资料栏，注释可追。
// 讨论记录留在侧挂库，节点不反向依赖它，删掉讨论也不会让世界写不进去。
export function toNode(proposal, id, kind, context = {}) {
  return {
    id, kind: kind || '设定', title: proposal.title, body: proposal.text,
    traits: '', images: [],
    details: { 来源: annotation(proposal, context) }
  }
}

// 侧挂库记录。讨论与提案按世界隔离，不进世界图，也不进 .swt 备份。
export function toRecord(message) {
  return {
    id: message.id, role: message.role, text: clip(message.text, MAX_MESSAGE),
    at: message.at || '', batch: message.batch || '', node: message.node || ''
  }
}

export function fromRecord(r) {
  return {
    id: r.id, role: r.role === '助手' ? '助手' : '作者',
    text: String(r.text ?? ''), at: r.at || '', batch: r.batch || '', node: r.node || ''
  }
}

// 迟到的消息不得抢走正在编辑的标签：只提示有更新，由作者自己决定是否跳过去。
export function shouldFocus(activeWorldId, messageWorldId, dialogOpen) {
  return activeWorldId === messageWorldId && !dialogOpen
}
