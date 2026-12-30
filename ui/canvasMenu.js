// Context menu and keyboard shortcuts use the same editor commands.
import { $, button, notice } from './ui.js'
import { editLifetime } from './removalView.js'
import { openWorks } from './works.js'
import { attach, viewer } from './images.js'
import { branchOf, lastVersion, rejectionView } from './branches.js'
import { openBranch, rejectBranch, restoreBranch, retainBranch } from './branchView.js'
import { select, beginLink, centerOn, render, panel, fit, dropTarget } from './canvas.js'

export function bindMenu(editor,ws) {
  document.addEventListener('keydown',e => shortcuts(e,editor,ws))
  document.addEventListener('pointerdown',e => {
    if (!e.target.closest('#context')) $('context').hidden = true
  })
  $('context').onclick = () => { $('context').hidden = true }
}

export function context(e, node, editor, branchApi) {
  const current = branchApi.current()
  const menu = $('context')
  menu.replaceChildren(button('新建卡片', () => editor.editNode(null)))
  if(!node){
    const point=dropTarget(e).point
    menu.append(button('在此放置面板',()=>editor.ws.studio.homePanel(point)),
      button('在此放置年表',()=>editor.ws.studio.pin('time',null,point)))
  }
  if (node?.groupId) menu.prepend(button(node.members ? '展开编组' : '折叠编组',
    () => editor.fold(node.groupId, !node.members)))
  if (node && !node.members) {
    if (!node.pinned) {
      menu.append(button('查看档案',()=>editor.ws.studio.card(node.id)),
        button('放置档案',()=>editor.ws.studio.pin('card',node.id)))
      if(node.kind==='事件')menu.append(button('从这里建年代',()=>editor.time.era([node.id])))
      menu.append(button('建立关系',()=>beginLink(node)),
        button('添加事件',()=>editor.time.add(node.id)),
        button('在地图上定位',()=>editor.time.map(node.id)))
    }
    const branch = branchOf(current.graph,node.id)
    if (branch && !node.pinned) {
      const state = lastVersion(branch)
      menu.append(button('推演与修订',() => openBranch(branchApi,node.id)))
      menu.append(button(state.status === '已否决' ? '撤回否决' : '否决当前方向', () =>
        state.status === '已否决' ? restoreBranch(branchApi,node.id) : rejectBranch(branchApi,node.id)))
      const impact = rejectionView(current.graph).get(node.id)
      if (impact && !impact.soft && !impact.independent)
        menu.append(button('独立保留下游', () => retainBranch(branchApi,node.id)))
    }
    menu.prepend(button(node.pinned ? '查看固定版本' : '编辑卡片', () => editor.editNode(node)))
    if (node.images?.length) menu.append(button('查看图片', () => viewer(node)))
    if (!node.pinned) menu.append(button('添加图片附件', () => attach(node)))
    if (!node.pinned) menu.append(button('写入作品设定',()=>openWorks(editor.ws,node)))
    if (!node.pinned) menu.append(button('AI 助手',()=>{
      select(node.id)
      $('assistMenu').showPopover()
      $('askDsh').focus()
    }))
    if (!node.pinned) menu.append(button(node.life?.end == null ? '结束存在期' : '调整存在期',
      () => editLifetime(editor.ws,node)))
    if (node.id !== current.view.canvasId) menu.append(button('进入局部画布', () => editor.enter(node.id)))
    if (current.view.canvasId !== 'root' && node.id !== current.view.canvasId) {
      if (node.suggested) menu.append(button('保留在本图', () => editor.pin(node, false)))
      menu.append(button('在根画布定位', () => {
        editor.enter('root')
        if (current.view.canvasId === 'root') centerOn(node.id)
      }))
      menu.append(button(node.pinned ? '恢复同步' : '固定当前版本', () => editor.pin(node, !node.pinned)))
    }
  }
  for (const [id, shortcut] of [['undo','Ctrl+Z'], ['redo','Ctrl+Y']]) {
    const action = $(id)
    const item = button(action.textContent + '　' + shortcut, () => action.click())
    item.disabled = action.disabled
    item.title = action.title
    menu.append(item)
  }
  if (node && !node.members && node.id !== current.view.canvasId) {
    const label = current.view.canvasId === 'root' ? '移入回收站' : '移除此处引用'
    menu.append(button(label, () => editor.removeNodes(new Set([node.id])), 'danger'))
  }
  if (node && !node.members) {
    groupMenu(menu)
    editor.ws.onboarding?.menu(menu)
  }
  menu.classList.remove('twoColumns')
  menu.hidden = false
  if (menu.scrollHeight > menu.clientHeight+1) menu.classList.add('twoColumns')
  menu.scrollTop=0
  menu.style.left = Math.max(4,Math.min(e.clientX, innerWidth-menu.offsetWidth-10)) + 'px'
  menu.style.top = Math.max(4, Math.min(e.clientY-48, innerHeight-menu.offsetHeight-56)) + 'px'
}

function groupMenu(menu) {
  const priority = label => {
    if (/^移入回收站|^移除此处引用/.test(label)) return 5
    if (/撤销|重做/.test(label)) return 4
    if (/AI 助手|推演|否决|影响范围|独立保留/.test(label)) return 3
    if (/事件|地图|存在期|作品设定/.test(label)) return 2
    if (/编组|画布|关系|版本|同步|保留在本图/.test(label) && !label.startsWith('查看固定')) return 1
    return 0
  }
  const items = [...menu.children].map(item=>({item,order:priority(item.textContent)}))
  let previous
  for (const {item,order} of items.sort((a,b)=>a.order-b.order)) {
    if (previous!=null && previous!==order && order!==5) item.classList.add('menuBreak')
    menu.append(item)
    previous=order
  }
}

function shortcuts(e,editor,ws) {
  const {active:current,session} = ws
  if (!current || session.writing || e.isComposing || e.keyCode === 229 || $('dialog').open) return
  if (document.querySelector('[popover=auto]:popover-open')) return
  if (e.key === 'Escape') {
    $('context').hidden = true
    ws.studio.unfocus()
    panel(false)
    render(current)
    return
  }
  if (e.target.matches('input,textarea,select')) return
  if(e.altKey&&e.key==='ArrowUp'&&current.view.trail.length){e.preventDefault();editor.enter();return}
  if(e.ctrlKey&&e.key==='Enter'&&!$('inside').hidden){e.preventDefault();$('inside').click();return}
  const k = e.key.toLowerCase()
  if (e.ctrlKey && ['z','y','f'].includes(k)) {
    e.preventDefault()
    if (k === 'f') panel(true)
    else $(k === 'z' && !e.shiftKey ? 'undo' : 'redo').click()
  } else if (!e.ctrlKey && k === 'f') fit()
  else if (e.key === 'Delete') {
    if ([current.view.selected, ...current.view.others].some(id => id.startsWith('group:')))
      return notice('请先展开编组，再选择要移除的节点')
    const ids = new Set([current.view.selected, ...current.view.others])
    const nodes = new Set(current.graph.nodes.filter(n => ids.has(n.id)).map(n => n.id))
    const edges = new Set(current.graph.links.filter(l => ids.has(l.id)).map(l => l.id))
    if (nodes.size || edges.size) editor.removeNodes(nodes, edges)
  }
}
