// The launcher owns navigation only. Existing controllers still perform all permission checks.
import { $ } from './ui.js'
import {readSettings,clients} from './setup.js'
import { recall, keep } from './preferences.js'
import { hasManualInput } from './roundtripMaterials.js'

// Set by the offline desktop build. Changes labels only, never grants access.
export const offlineTrial = () => !!document.querySelector('.offlineMark:not([hidden])')

function scopeLabel(world, selected) {
  if (!world) return '打开或新建世界后，可提问和讨论。'
  if (selected) return '当前对象 · ' + selected.title
  if (world.graph.nodes.length) return '当前世界 · ' + world.graph.name
  if (world.graph.candidates?.length) return '打开「手动往返与待审候选」继续核对。'
  if (hasManualInput(world.graph)) return '「手动往返」可选取已入库的文字段落。'
  return '先添加对象或导入文字资料，再选择材料。'
}

export function initAssistantMenu(current) {
  const menu=$('assistMenu'),trigger=$('assistHub')
  const tasks=menu.querySelector('.aiTasks')
  function counts() {
    const w=current()
    const saved=w?.graph.candidates?.length || 0
    $('roundtrip').dataset.pending=saved || ''
    const total=w ? saved+Number($('discussion').dataset.pending || 0) : 0
    $('aiCount').hidden=!total
    $('aiCount').textContent=total || ''
    trigger.dataset.pending=total || ''
    trigger.title=total ? '待审候选与讨论提案 · '+total : '提问、讨论、候选与接入设置'
  }
  function refresh() {
    const w=current()
    const n=w?.graph.nodes.find(n=>n.id===w.view.selected)
    const fixed=w?.graph.placements.some(p=>p.canvasId===w.view.canvasId && p.nodeId===n?.id && p.pinned)
    tasks.hidden=!w
    const selected = n && !fixed && !w.view.others.length ? n : null
    const target = selected ? '就「' + selected.title.slice(0,20) + '」' : '选择一个对象，'
    const saved=readSettings().preferred
    const configured=offlineTrial() && saved && saved.mode!=='manual'
    $('askDsh').querySelector('small').textContent = configured ? '选用 '+clients[saved.client]+'，发送前核对' :
      target+(offlineTrial() ? '模拟提问或查看记录' : '向本地 Agent 提问或查看记录')
    $('roundtrip').querySelector('b').textContent = w?.graph.candidates?.length ? '手动往返与待审候选' : '手动往返'
    $('aiScope').textContent = scopeLabel(w,selected)
    for (const id of ['askDsh','assistantLab']) $(id).disabled=!w?.graph.nodes.length
    counts()
  }
  bindMenu(trigger,menu,refresh,'.aiTasks button:enabled')
  bindMenu($('moreHub'), $('moreMenu'), () => { $('updates').open = false })
  bindUpdatePreference()
  new MutationObserver(counts).observe($('discussion'),{attributes:true,attributeFilter:['data-pending']})
  new MutationObserver(counts).observe($('tabs'),{childList:true})
  counts()
}

function bindMenu(trigger, menu, refresh, preferred) {
  const isOpen = () => menu.matches(':popover-open')
  const available = () => [...menu.querySelectorAll('button:enabled,summary,input:enabled')]
    .filter(item => item.offsetWidth && item.checkVisibility())
  menu.addEventListener('beforetoggle', event => {
    const opening = event.newState === 'open'
    trigger.setAttribute('aria-expanded', opening)
    if (opening) refresh?.()
  })
  menu.addEventListener('click', event => {
    if (event.target.closest('button') && isOpen()) menu.hidePopover()
  }, true)
  menu.addEventListener('keydown', event => {
    if (event.isComposing || event.keyCode === 229) return
    if (!['ArrowDown','ArrowUp','Home','End'].includes(event.key)) return
    event.preventDefault()
    const items = available()
    const index = items.indexOf(document.activeElement)
    if (event.key === 'Home') return items[0]?.focus()
    if (event.key === 'End') return items.at(-1)?.focus()
    const next = index + (event.key === 'ArrowUp' ? -1 : 1)
    items[(next + items.length) % items.length]?.focus()
  })
  trigger.addEventListener('keydown', event => {
    if (!['ArrowDown','ArrowUp'].includes(event.key) || event.isComposing || event.keyCode === 229) return
    event.preventDefault()
    if (!isOpen()) menu.showPopover()
    const items = available()
    const first = preferred && items.find(item => item.matches(preferred))
    const target = event.key === 'ArrowUp' ? items.at(-1) : first || items[0]
    target?.focus()
  })
}

// This switch is local only. No version source or network check in the offline candidate.
function bindUpdatePreference() {
  const control = $('offlineUpdates')
  control.checked = recall('offlineUpdates') !== 'off'
  control.onchange = () => {
    const saved = keep('offlineUpdates', control.checked ? 'on' : 'off')
    $('updateStatus').textContent = saved
      ? '本机偏好已保存。更新服务尚未接入，本版不会检测更新。'
      : '本机偏好无法保存。更新服务尚未接入，本版不会检测更新。'
  }
}
