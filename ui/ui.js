import { icon } from './icons.js'
import { types } from './nodeTypes.js'
export { types }

export const $ = id => document.getElementById(id)

let session = 0
export const dialogSession = () => $('dialog').open ? $('dialog').dataset.session : ''

// A late failure is still visible, but cannot replace a newer form's error or draft.
export function dialogError(owner,error) {
  if (owner && dialogSession() === owner) $('formError').textContent = error.message
  else notice('上一次操作未完成 · '+error.message,true)
}

export async function dialogTask(work,done) {
  const owner = dialogSession()
  try {
    const result = await work()
    if (owner === dialogSession() && result !== false) done?.(result)
  } catch (error) { dialogError(owner,error) }
}

export const uid = () => crypto.randomUUID()

export function el(tag, text, css) {
  const element = document.createElement(tag)
  if (text !== undefined) element.textContent = text
  if (css) element.className = css
  return element
}

export function button(label, run, css) {
  const b = el('button', label, css)
  b.type = 'button'
  b.onclick = run
  return b
}

export function tool(symbol, label, run, css) {
  const b = button('', run, css)
  b.title = label
  b.setAttribute('aria-label', label)
  b.append(icon(symbol))
  return b
}

export function typeLabel(kind) {
  return kind === '通用对象' ? '普通卡片' : kind
}

export function fillTypes(select, current) {
  const choices = new Set([...types, current || types[0]])
  select.replaceChildren(...[...choices].map(s => new Option(typeLabel(s), s)))
  select.value = current || types[0]
}

let expiry
export function notice(message, keep = false, receipt = false) {
  $('toast').classList.toggle('objectReceipt',receipt)
  clearTimeout(expiry)
  $('toast').textContent = message
  $('toast').hidden = false
  if (!keep) expiry = setTimeout(() => { $('toast').hidden = true }, 2700)
}

export function dismiss() {
  leaveDialog()
  $('dialog').close()
}

const hints = {
  '查找相似段落':'选几个词，看看其他段落有没有相似内容。左侧点结果，中间看原文，右边对照。',
  '说法与层次':'身份说明这是谁的说法。内容真值只判断说法里的内容。角色说了假话，也可以如实记录这次发言。世界时间是何时发生，首次呈现是读者在哪一章得知。',
  '说法与出处':'可先新建说法，再补出处。点编辑层次分别记录发言、认知和呈现章次。作者决定另存快照，不替换推论。',
  '记录作者决定':'采用或否决只新增一条作者记录，不会改变角色认知、原文和此前的决定。',
  '按章预览':'只展示本节点标明章次的说法原意。按首次呈现章次筛选，世界时间不影响此处排序。请将后文才会揭晓的信息另记一条。',
  '资料库':'点文件名读原文。点「整理人物与设定」做卡片，点「核对设定与关系」画人物关系图。要一起处理几篇文章，先勾选文件。点一段文字可查找相似段落。「查看引用」会告诉你哪些卡片用过这段话。',
  '出处核对':'点「选作引文」选整段，也可拖选段内文字。右栏列出已有引用。选节点、填写或选择说法，核对方向后保存。',
  '对比版本':'左边看原稿，右边看新版。选中一句话或一块图片，可以把它补充为出处。只想留下两份文件就点「仅保存新版」，原稿不变。',
  'AI 讨论 · 提案与节点':'先选画布范围，写问题并点「作为提问」。复制上下文包给外部 AI，把回复粘到同一输入框，点「解析回复」，逐项核对后再采纳。剩余提案自动保留，回画布后点带数字的「AI 讨论」即可继续。点消息上的「右栏阅读」查看连续对话，点编号返回原文。',
  '纠正误解':'写下助手哪里理解错了。原提案正文会保留，纠正说明记在注释里，状态转为已纠正，可以再决定是否采纳。',
  'AI 往返 · 选择材料':'只带出你勾选的条目，可混选节点、说法和原文摘录，一次最多 12 段。作者决定、推论过程、本机路径和历史都不会带出。同名资料用版本和指纹区分。',
  'AI 往返 · 整理提问':'下面是即将发出的全部内容，可以直接修改，也可以按勾选重新整理。SWT 只在你点「复制提问」时写剪贴板，不会自动发送，也不会读取剪贴板。请自行粘贴到常用的 AI 工具。',
  'AI 往返 · 粘贴回复':'把其他 AI 工具的回复整段粘贴进来再解析。回复只当文本处理，不会被执行。格式不完整时原文会保留，可选中一段文字转为候选。候选未经你确认不会写入世界。'
}

function addHelp(text) {
  const tip = el('span',text,'helpTip')
  tip.popover = 'manual'
  tip.id = uid()
  tip.setAttribute('role','tooltip')
  function show() {
    if (!tip.isConnected || tip.matches(':popover-open')) return
    tip.showPopover()
    const r = trigger.getBoundingClientRect()
    tip.style.left = Math.min(innerWidth-tip.offsetWidth-8,r.left)+'px'
    tip.style.top = r.bottom+6+'px'
  }
  const trigger = button('?',show,'helpCircle')
  trigger.setAttribute('aria-label','操作帮助')
  trigger.setAttribute('aria-describedby',tip.id)
  trigger.onmouseenter = trigger.onfocus = show
  trigger.onmouseleave = trigger.onblur = () => tip.hidePopover()
  $('dialog').addEventListener('close',() => {
    if (tip.matches(':popover-open')) tip.hidePopover()
  },{once:true})
  trigger.onkeydown = e => {
    if (e.key==='Escape' && tip.matches(':popover-open')) {
      e.preventDefault()
      tip.hidePopover()
    }
  }
  $('heading').after(trigger,tip)
}

let onLeave

// Use the same guard for the dialog X, Esc, and explicit navigation. Release on replacement.
export function guardExit(canLeave,buttons=[]) {
  const dialog = $('dialog')
  const controls = [$('dismiss'),...buttons]
  function guard(event) {
    if (canLeave()) return
    event.preventDefault()
    event.stopImmediatePropagation()
  }
  dialog.addEventListener('cancel',guard)
  for (const control of controls) control.addEventListener('click',guard,true)
  return () => {
    dialog.removeEventListener('cancel',guard)
    for (const control of controls) control.removeEventListener('click',guard,true)
  }
}

export function guardDraft(box,description,actions,extra) {
  const read = () => JSON.stringify([
    ...Array.from(box.querySelectorAll('input,select,textarea'),item =>
      item.type === 'checkbox' ? item.checked : item.value),
    extra?.()
  ])
  const start = read()
  const canLeave = () => {
    if (actions.some(b => b.getAttribute('aria-busy') === 'true')) return false
    return start === read() || window.confirm('放弃还没保存的'+description+'？点「取消」可以继续编辑。')
  }
  return guardExit(canLeave,actions.filter(b => b.type !== 'submit'))
}

// Some editors append their custom fields only after edit() has mounted the form.
export function guardMountedDraft(description) {
  const previous = onLeave
  const release = guardDraft($('fields'),description,[...$('buttons').children])
  onLeave = () => { release(); previous?.() }
}

function leaveDialog() {
  const cleanup = onLeave
  onLeave = null
  cleanup?.()
}

export function modal(heading, items, actions = [], submit = null, cleanup = null) {
  leaveDialog()
  onLeave = cleanup
  const currentSession = String(++session)
  $('dialog').dataset.session = currentSession
  $('dialog').querySelectorAll('.helpCircle,.helpTip').forEach(n=>n.remove())
  const hint = hints[heading] || (heading.endsWith(' · 说法与出处') && hints['说法与出处'])
  $('heading').textContent = heading
  $('formError').textContent = ''
  $('fields').replaceChildren(...items)
  $('fields').scrollTop = 0
  $('buttons').replaceChildren(...actions)
  $('form').onsubmit = async event => {
    event.preventDefault()
    if (!submit || event.isComposing) return
    const primary = $('buttons').querySelector('.primary')
    if (primary.disabled) return
    primary.disabled = true
    primary.setAttribute('aria-busy','true')
    $('formError').textContent = ''
    const values = Object.fromEntries(new FormData($('form')))
    await dialogTask(() => submit(values),dismiss)
    if (dialogSession() === currentSession) {
      primary.disabled = false
      primary.removeAttribute('aria-busy')
    }
  }
  if (!$('dialog').open) $('dialog').showModal()
  const first = $('fields').querySelector('.dsCompose textarea') || $('fields').querySelector('input,textarea')
  if (first?.getClientRects().length) first.focus()
  else $('heading').focus()
  // Do not let showModal's initial focus open a help popover over the first row.
  if (hint) addHelp(hint)
}

const relationGroups = {
  通用:['关联', '属于', '包含', '来源于', '指向'],
  人物:['亲属', '朋友', '恋人', '师徒', '同事', '对手'],
  组织与地点:['隶属', '管辖', '位于', '来自', '合作', '同盟', '敌对'],
  事件与线索:['参与', '发生于', '先于', '导致', '影响', '阻止', '揭示']
}
const builtins = new Set(Object.values(relationGroups).flat())
const savedKey = 'swt.favoriteRelations.v1'

function relationField(label, input) {
  const box = el('div', '', 'relationField')
  const caption = el('label', label)
  caption.htmlFor = input.id = 'relationName'
  input.placeholder = '输入自定义关系'
  const choices = el('select')
  choices.setAttribute('aria-label', '常用关系')
  const save = button('', toggle, 'favorite')
  const status = el('small')
  status.setAttribute('role', 'status')
  let favorites = new Set()
  let unavailable = false
  try {
    const stored = JSON.parse(localStorage.getItem(savedKey) || '[]')
    if (!Array.isArray(stored)) throw new Error('无效的关系列表')
    for (const name of stored) {
      if (typeof name === 'string' && name.trim() && !builtins.has(name)) favorites.add(name)
    }
  } catch {
    unavailable = true
    status.textContent = '无法读取本机常用关系，仍可输入或选择系统关系。'
  }
  function refresh() {
    choices.replaceChildren(new Option('常用关系', ''))
    const groups = { 我的常用:[...favorites], ...relationGroups }
    for (const [label, names] of Object.entries(groups)) {
      if (!names.length) continue
      const group = el('optgroup')
      group.label = label
      group.append(...names.map(name => new Option(name, name)))
      choices.append(group)
    }
    sync()
  }
  function sync() {
    const name = input.value.trim()
    const system = builtins.has(name)
    save.textContent = favorites.has(name) ? '移出常用' : '保存为常用'
    save.disabled = unavailable || !name || system
    save.title = favorites.has(name) ? '仅移出列表，保留已有连线' : '保存在本机，所有世界均可使用'
    if (system) save.title = '系统已内置此关系'
    if (!unavailable) status.textContent = ''
  }
  function toggle() {
    const name = input.value.trim()
    const removing = favorites.has(name)
    const next = new Set(favorites)
    if (removing) next.delete(name)
    else next.add(name)
    try {
      localStorage.setItem(savedKey, JSON.stringify([...next]))
    } catch {
      status.textContent = '常用关系保存失败，请检查本机存储空间。'
      return
    }
    favorites = next
    refresh()
    status.textContent = removing ? '已移出常用，已有连线保持不变。' : '已保存到「我的常用」，本机所有世界可用。'
  }
  choices.onchange = () => {
    if (!choices.value) return
    input.value = choices.value
    choices.value = ''
    sync()
    input.select()
  }
  input.oninput = sync
  refresh()
  box.append(caption, input, choices, save, status)
  return box
}

function field([key, label, value, kind]) {
  const box = el('label', label)
  const input = el(kind || 'input')
  input.name = key
  if (kind === 'select') fillTypes(input, value)
  else {
    input.value = value || ''
    input.maxLength = kind === 'textarea' ? 12000 : 100
    input.required = kind !== 'textarea'
    input.autocomplete = 'off'
  }
  if (key === 'label') return relationField(label, input)
  box.append(input)
  return box
}

export function edit(heading, rows, submit, remove, removeLabel = '删除') {
  const confirm = el('button', '确定', 'primary')
  confirm.type = 'submit'
  const actions = [button('取消', dismiss), confirm]
  if (remove) actions.unshift(button(removeLabel, remove, 'danger'))
  modal(heading, rows.map(field), actions, submit)
}

export function ask(heading, message, action, accept) {
  const confirm = el('button', action, 'primary')
  confirm.type = 'submit'
  modal(heading, [el('p', message)], [button('取消', dismiss), confirm], accept)
}

export function initUI() {
  document.querySelectorAll('[data-icon]').forEach(b => {
    b.prepend(icon(b.dataset.icon))
    if (!b.textContent && b.title && !b.hasAttribute('aria-label')) b.setAttribute('aria-label', b.title)
  })
  $('dialog').onclose = () => {
    if (!$('dialog').open) {
      leaveDialog()
      $('dialog').dataset.session = ''
      $('form').onsubmit = null
      $('fields').replaceChildren()
      $('buttons').replaceChildren()
    }
  }
  $('dismiss').onclick = dismiss
  fillTypes($('quickType'),'通用对象')
  $('guide').onclick = () => showGuide([
    el('p', '在「资料库」点「分批导入」，选择一批文件后开始处理。可先读已完成章节，或返回画布继续创作。暂停会等当前文件结束。点「入库」保存可读项，失败时可单独重试或补选同名修复件。重启后在原世界的「导入任务」继续，未入库内容只留在本机。'),
    el('p', '拖入一个 .swt 备份，直接打开保存时的画布副本。原文件和已打开的世界保留。点「更多 → 导出与分享」另存当前画布、选中节点或整个世界的 Markdown 文档。需要保留完整图片、历史和草稿时，请点「备份」。'),
    el('p', '画布顶部点「资料库」，选择文件或文件夹，核对编码和分类后导入。导入时在本机保存副本，之后修改原文件不会改变这份副本。可直接拖文件夹或文档到画布。单张图片请拖进资料库，拖到画布仍是图片卡片或附件。'),
    el('p', '单击节点文字区，在节点旁看图片和资料。展开编组后，点哪一项就预览或编辑哪一项，仍可拖动整组。详情跟随节点移动。时间轴收起后可用底部输入栏。点「展开阅读」看长文，Esc 收起。双击文字节点编辑，点缩略图看原图。'),
    el('p', '双击空白处创建节点，双击节点修改。拖动两侧的加号到另一节点，可选常用关系或直接输入。点「保存为常用」后，可在本机其他世界的「我的常用」中复用。右键节点可结束存在期。在根画布可将节点或关系移入左侧回收站，稍后单独恢复。局部画布可移除此处引用。'),
    el('p', '空白处左键拖动框选，中键拖动或按住空格用左键拖动平移，滚轮缩放，F 适应画布。Ctrl + F 搜索。底部输入框按 Enter 添加，Shift + Enter 换行。'),
    el('p', '点画布左上角的目录按钮查看编组和各类节点。搜索可选本世界或仅本图。同名时按画布、编号和摘要辨认，点结果定位。跨图后点「返回」回到来处。定位折叠成员会临时展开。'),
    el('p', '低于 35% 时精简连线，左下角「回到近景」恢复细节。缩放始终停在本图。框架目录底部可勾选「减弱动画」，系统已减弱动画时自动生效。'),
    el('p', '单击线条选中关系，点名称编辑。按住 Shift 点节点、线条或关系名称可增减选择。框选也包含框内的关系名称。拖动选中项可一起移动。点「编组」后，单击成员可选中整组。解组保留节点和关系。'),
    el('p', '多选后拖动工具条两侧的加号到空白或已有节点，逐项选择输入角色。点加号可直接新建。选中目标后点「输入记录」回看。金色虚线标示输入来源。留未知、共同推演、探索和质疑只在本地记录。'),
    el('p', '组框可折叠。拖动成员右上角的「拖出」或 Alt 拖动可脱组。单选后进入局部，点引用卡片的「更多」可固定版本或在根画布定位。'),
    el('p', '各类型有专属资料栏，均可选填。切换类型会保留原类型的资料，切回即可编辑。底部输入框留空点创建可直接打开表单。时间、地点与成员等文字不会自动新建连线。'),
    el('p', '选「人物」可上传立绘与参考图、指定封面，分栏填写名称、特征与备注、小传。卡片优先显示特征与备注，双击卡片编辑完整小传。'),
    el('p', '选择「图片」类型即显示图片列表，可多选或拖入，确定后一起保存。把 PNG、JPG、WebP 拖到空白处创建图片卡片，拖到卡片上添加附件。多张图片时点「×N」旁的箭头展开列表，点缩略图查看原图，点「设为封面」置顶。图片卡片按原比例完整显示。拖动图片可移动节点，点图查看原图、挂到其他节点或提升为节点。'),
    el('p', '在画布右上角或右键菜单点「撤销」（Ctrl+Z）。想恢复刚撤销的操作，点「重做」（Ctrl+Y 或 Ctrl+Shift+Z）。撤销后做了新编辑，就不能再重做原来的操作。'),
    el('p', '每个世界自动保存在本机。通过「更多 → 备份整个世界」另存 .swt 文件，在首页恢复为独立副本。恢复点和归档均保留在本机。')
  ])
}


function showGuide(paragraphs) {
  const body=el('section','','guideIndex')
  const sections=[
    ['第一次用，从哪里开始？','已经写了小说？在首页点「从文稿开始」，给故事起名，再选文件。已有世界可以直接点「资料库」。','想从零开始？在画布底部填一个名字，点「添加卡片」。有两张卡后，点第一张的「添加关系」，再点另一张。点「取消连线」可随时退出。','想先排时间？点「时间轴 → 年表」，可以先写一个事件或一段年代。','「世界」是一个单独保存的故事空间。同一世界可以有多部作品。卡片放在画布上，文稿留在资料库，作品设定单独保存。','随时点左下角「… 更多」找操作指南、备份、导出、主题和作品设定。'],
    ['从两张卡片开始',4,5,3],
    ['查找、关系与编组',6,7,8,9,10],
    ['人物与图片',11,12,13],
    ['导入正文与核对出处',2,0,'在资料库选择文件，点「查看引用」。选中原文，把它作为一条说法的出处。以后点这条说法就能回到原文。'],
    ['地图与时间轴','在「地图」选择「种子生成地图」或导入底图。点位可关联画布对象。拓扑布局与地图坐标分开保存。',
      '点「时间轴」查看某一年。点左侧纪年名称，可命名世界历或更正关系交接。时间轴的「世界推演」提供离线假设，存入待审候选后仍需审核。'],
    ['作品与世界','在「更多 → 作品设定」创建作品，选择设定的查阅范围。「放置作品面板」用于查看，设定下的「添加到画布」会新建可导出的卡片。首页可从两个有内容的世界选择对象进行融合，原世界不会改变。'],
    ['助手与候选','打开「AI 助手」先核对当前对象。手动往返可以自己粘贴文字，勾选并确认后才写入。隔离版的直接提问只返回模拟结果。'],
    ['撤销、导出与恢复',14,15,1,'完整备份和个人 JSON 未加密。对外分享前选中对象，点「更多 → 导出与分享 → 分享选中内容」，核对全文后保存。']
  ]
  for (const [heading,...parts] of sections) {
    const row=el('details')
    row.name='guide'
    row.open=!body.children.length
    row.append(el('summary',heading),...parts.map(part=>typeof part==='string'?el('p',part):paragraphs[part]))
    body.append(row)
  }
  modal('操作指南',[body],[button('知道了',dismiss,'primary')])
}
