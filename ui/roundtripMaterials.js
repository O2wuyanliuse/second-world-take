// T17 材料选择视图。只负责节点、说法和原文段落的展示与勾选。
// 候选状态机和写入流程仍由 roundtripView.js 持有。
import { live } from './replySession.js'
import { isImage } from './versionReview.js'
import { claimNodes } from './claimNodes.js'
import { $, el, button } from './ui.js'
import { MAX_EXCERPT, MAX_MATERIALS } from './roundtrip.js'

const PAGE = 200

export function hasManualInput(graph) {
  return graph.nodes.length > 0 || graph.claims.length > 0 || graph.sources.some(ref => !isImage(ref))
}

function nodeMaterial(n) {
  return { key:'n:'+n.id, kind:'节点', title:n.title, at:'节点 · '+n.kind, text:n.body || '' }
}

// 只带出说法原意和身份。作者决定、推论过程、真值与呈现章次都不外发。
function claimMaterial(c,nodes) {
  const owner = claimNodes(c).map(id => nodes.get(id)?.title || '未知节点').join('、')
  return { key:'c:'+c.id, kind:'说法', title:owner+' · '+c.layer.kind,
    at:'说法 · '+c.evidence.length+' 处出处', text:c.text }
}

function blockMaterial(ref,block,index) {
  return { key:'s:'+ref.id+':'+index, kind:'原文摘录', title:block.kind, at:block.at,
    text:block.text, ref }
}

// 读回候选时按指针解析来源。解析不到的记为失效，候选仍可处置。
export function resolveKey(key,world) {
  const [kind,id,block] = String(key).split(':')
  if (kind === 'n') {
    const n = world.graph.nodes.find(x => x.id === id)
    return n ? nodeMaterial(n) : null
  }
  if (kind === 'c') {
    const c = world.graph.claims.find(x => x.id === id)
    return c ? claimMaterial(c,new Map(world.graph.nodes.map(n => [n.id,n]))) : null
  }
  if (kind === 's') {
    const ref = world.graph.sources.find(x => x.id === id)
    return ref ? { key,kind:'原文摘录',title:'摘录',at:'第 '+(Number(block)+1)+' 段',text:'',ref } : null
  }
  return null
}

function checkRow(s,m) {
  const box = el('label','','rtRow')
  const input = el('input')
  input.type = 'checkbox'
  input.checked = s.picked.has(m.key)
  input.setAttribute('aria-label',m.kind+' '+m.title+' '+m.at)
  input.onchange = () => {
    if (input.checked) {
      if (s.picked.size >= MAX_MATERIALS) {
        input.checked = false
        $('formError').textContent = '一次最多带出 '+MAX_MATERIALS+' 段材料，请减少勾选。'
        return
      }
      s.picked.set(m.key,m)
    } else s.picked.delete(m.key)
    $('formError').textContent = ''
    s.count.textContent = '已选 '+s.picked.size+' 段'
  }
  box.append(input,el('b',m.title),el('small',m.ref ? m.kind+' · '+m.at : m.at),el('span',m.text.slice(0,90)))
  return box
}

// 不可带出的段落照样列出并说明原因，避免作者以为漏了内容。
function blockRow(s,ref,block,index) {
  const reason = block.kind === '待提取' ? '尚未提取文字'
    : !block.text.trim() ? '空段'
    : block.text.length > MAX_EXCERPT ? '超过 '+MAX_EXCERPT+' 字，未带出；可换一段，或回复后用「把选中文字转为候选」' : ''
  if (!reason) return checkRow(s,blockMaterial(ref,block,index))
  const row = el('label','','rtRow rtOff')
  const input = el('input')
  input.type = 'checkbox'
  input.disabled = true
  input.setAttribute('aria-label','不可带出 '+block.at)
  row.append(input,el('b',block.kind),el('small',block.at+' · '+reason),el('span',block.text.slice(0,90)))
  return row
}

// 分页读取，跨页保留勾选与原始段号。
function blockPage(s,ref,blocks,list,cursor) {
  const page = blocks.slice(cursor,cursor+PAGE)
  list.append(...page.map((b,i) => blockRow(s,ref,b,cursor+i)))
  const more = blocks.length-cursor-page.length
  if (more <= 0) return
  const next = button('继续读取（还有 '+more+' 段）',() => {
    next.remove()
    blockPage(s,ref,blocks,list,cursor+PAGE)
  })
  list.append(next)
}

function sourceRow(s,ref) {
  const row = el('div','','rtSource')
  const list = el('div','','rtBlocks')
  const load = button('读取段落',async () => {
    load.disabled = true
    try {
      const blocks = await s.api.rpc('sourceBlocks',{id:s.world.id,hash:ref.key})
      if (!live(s) || !list.isConnected) return
      list.replaceChildren()
      if (!blocks.length) list.append(el('small','这份资料没有段落。'))
      else blockPage(s,ref,blocks,list,0)
      load.remove()
    } catch (e) {
      if (list.isConnected) $('formError').textContent = e.message
    } finally { load.disabled = false }
  })
  const name = [ref.work,ref.chapter,ref.edition].filter(Boolean).join(' · ') || '资料'
  row.append(el('b',name),el('small','指纹 '+ref.key.slice(0,8)),load,list)
  return row
}

export function materialGroups(s) {
  const groups = el('div','','rtGroups')
  const nodes = new Map(s.world.graph.nodes.map(n => [n.id,n]))
  const nodeGroup = el('section','','rtGroup')
  nodeGroup.append(el('h3','节点'),...s.world.graph.nodes.map(n => checkRow(s,nodeMaterial(n))))
  if (!s.world.graph.nodes.length) nodeGroup.append(el('small','本世界还没有节点。'))
  const claimGroup = el('section','','rtGroup')
  claimGroup.append(el('h3','说法'),...s.world.graph.claims.map(c => checkRow(s,claimMaterial(c,nodes))))
  if (!s.world.graph.claims.length) claimGroup.append(el('small','本世界还没有说法。'))
  const sourceGroup = el('section','','rtGroup')
  sourceGroup.append(el('h3','原文摘录'),...s.world.graph.sources.map(ref => sourceRow(s,ref)))
  if (!s.world.graph.sources.length) sourceGroup.append(el('small','本世界还没有入库资料。'))
  groups.append(nodeGroup,claimGroup,sourceGroup)
  return groups
}
