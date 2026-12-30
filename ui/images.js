// Decode locally before submitting a single transaction for the original and its first reference.
import { $, el, button, tool, modal, ask, dismiss, uid, notice, dialogTask, dialogSession, dialogError } from './ui.js'
import { icon } from './icons.js'

let api
const maxBytes = 12 * 1024 * 1024
const thumbs = new Map()
const dimensions = new Map()

export function imageSize(hash) {
  return dimensions.get(hash) || { w:344, h:336 }
}

function rememberSize(hash, width, height) {
  const scale = Math.min(1, 320/width, 264/height)
  dimensions.set(hash, {
    ratio:width/height,
    w:Math.max(192, Math.ceil(width*scale)+24),
    h:Math.max(116, Math.ceil(height*scale)+72)
  })
}

export async function readImage(file) {
  if (!file || !file.size || file.size > maxBytes) throw new Error('请选择 12 MiB 以内的 PNG、JPG 或 WebP。')
  const data = await file.arrayBuffer()
  const bytes = new Uint8Array(data)
  const type = bytes[0] === 137 ? 'png' : bytes[0] === 255 ? 'jpeg' : 'webp'
  if (type === 'webp' && String.fromCharCode(...bytes.slice(8, 12)) !== 'WEBP')
    throw new Error('无法读取图片，请使用 PNG、JPG 或 WebP。')
  const { asset, url } = await fileSnapshot(data, 'image/' + type)
  return { asset, thumb:await thumbnail(url, asset.hash) }
}

export async function fileSnapshot(data, type = 'application/octet-stream') {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', data))
  const hash = Array.from(digest, b => b.toString(16).padStart(2, '0')).join('')
  const url = await new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result)
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(new Blob([data], { type }))
  })
  const asset = { hash, content:url.slice(url.indexOf(',')+1) }
  return { asset, url }
}

async function thumbnail(url, hash) {
  const img = new Image()
  img.src = url
  try { await img.decode() }
  catch { throw new Error('无法读取图片，请检查文件是否完整，支持 PNG、JPG 和 WebP。') }
  const { naturalWidth, naturalHeight } = img
  if (!dimensions.has(hash)) rememberSize(hash, naturalWidth, naturalHeight)
  if (Math.max(naturalWidth, naturalHeight) <= 640 && url.startsWith('data:image/png;base64,') &&
      url.length < 2400000) return url
  const canvas = el('canvas')
  const scale = Math.min(1, 640/Math.max(naturalWidth, naturalHeight))
  canvas.width = Math.max(1, Math.round(img.naturalWidth*scale))
  canvas.height = Math.max(1, Math.round(img.naturalHeight*scale))
  canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height)
  return canvas.toDataURL()
}

function picker(run) {
  const input = el('input')
  input.type = 'file'
  input.accept = 'image/png,image/jpeg,image/webp'
  input.onchange = () => {
    if (input.files.length) run(input.files[0])
  }
  input.click()
}

function nodeFor(hash, title) {
  return { id:uid(), title:title.slice(0, 90) || '图片', kind:'图片', body:'', images:[hash] }
}

function sameWorld(w, canvasId) {
  if (api.current() !== w || w.view.canvasId !== canvasId)
    throw new Error('画布已切换，请重新选择图片。')
}

async function insert(file, target, point) {
  const w = api.current()
  const canvasId = w.view.canvasId
  try {
    if (target?.members || target?.pinned) throw new Error('请先展开编组或恢复引用同步。')
    const payload = await readImage(file)
    sameWorld(w, canvasId)
    const hash = payload.asset.hash
    if (target?.images?.includes(hash)) throw new Error('此节点已有该图片。')
    const node = nodeFor(hash, file.name.replace(/\.[^.]+$/, ''))
    await api.commit(g => {
      if (target) g.nodes.find(n => n.id === target.id).images.push(hash)
      else api.addNode(g, node, point || api.freeSpot(hash))
    }, 'change', { selected:target?.id || node.id }, { uploads:[payload] })
    notice(target ? '已添加图片附件' : '已添加图片卡片')
  } catch (e) { notice(e.message, true) }
}

export function attach(node) {
  picker(file => insert(file, node))
}

export function initImages(callbacks) {
  api = callbacks
  initList()
  $('picture').onclick = () => picker(file => insert(file, null))
  document.addEventListener('dragover', e => e.preventDefault())
  document.addEventListener('drop', e => {
    e.preventDefault()
    if (!$('dialog').open && e.target.closest('#stage')) {
      const files = e.dataTransfer.files
      if (files.length !== 1) return notice('请一次拖入一张本地图片。')
      const { node, point } = api.target(e)
      insert(files[0], node, point)
    }
  })
}

const visible = new IntersectionObserver(entries => {
  for (const entry of entries) {
    if (!entry.isIntersecting) continue
    visible.unobserve(entry.target)
    loadPreview(entry.target)
  }
}, { rootMargin:'200px' })

let opener

function closeList() {
  if (!opener) return
  opener.setAttribute('aria-expanded', 'false')
  opener = null
  const list = $('attachments')
  for (const img of list.querySelectorAll('img')) visible.unobserve(img)
  list.hidden = true
  list.replaceChildren()
}

function initList() {
  window.addEventListener('resize', closeList)
  document.addEventListener('pointerdown', e => {
    if (!e.target.closest('#attachments,.attachmentToggle')) closeList()
  })
  document.addEventListener('wheel', e => {
    if (!e.target.closest('#attachments')) closeList()
  }, { passive:true })
  document.addEventListener('keydown', e => {
    if (!opener) return
    if (e.key === 'Escape') {
      opener.focus({ preventScroll:true })
      closeList()
      e.stopImmediatePropagation()
    } else if (e.key === 'Delete') {
      e.stopImmediatePropagation()
    }
  })
}

export function resetPreviews() {
  closeList()
  visible.disconnect()
}

export function previewImage(hash, label, immediate = false) {
  const img = el('img')
  img.alt = label
  img.draggable = false
  img.dataset.world = api.current().id
  img.dataset.hash = hash
  if (immediate) loadPreview(img)
  else visible.observe(img)
  return img
}

async function setCover(node, hash) {
  if (node.pinned || node.images[0] === hash) return
  const session = dialogSession()
  try {
    // Format 3 uses the first image for the cover. Preserve the order of the other attachments.
    const owned = await api.commit(g => {
      const owner = g.nodes.find(n => n.id === node.id)
      if (!owner?.images.includes(hash)) throw new Error('附件已变化，请重新打开列表。')
      owner.images = [hash, ...owner.images.filter(h => h !== hash)]
    })
    if (!owned) return
    if ($('dialog').open) dismiss()
    notice('已设为封面')
  } catch (error) {
    dialogError(session,error)
  }
}

function attachmentRow(node, hash, i) {
  const row = el('div', undefined, 'attachmentRow')
  const open = button('', () => {
    closeList()
    viewer(node, i)
  }, 'openPicture')
  const title = '图片 ' + String(i+1).padStart(2, '0')
  const image = previewImage(hash, '')
  open.title = '查看原图'
  open.append(image, el('span', title))
  row.append(open)
  if (!i) row.append(el('span', '当前封面', 'currentCover'))
  else if (!node.pinned) row.append(button('设为封面', () => setCover(node, hash), 'setCover'))
  return row
}

function toggleList(node, trigger) {
  const wasOpen = opener === trigger
  closeList()
  if (wasOpen) return
  opener = trigger
  opener.setAttribute('aria-expanded', 'true')
  const list = $('attachments')
  const heading = el('div', undefined, 'line')
  heading.append(el('b', '图片附件'), el('small', node.pinned ? '固定版本' : node.images.length + ' 张'),
    tool('close', '收起图片列表', closeList))
  const rows = el('div', undefined, 'attachmentRows')
  rows.append(...node.images.map((hash, i) => attachmentRow(node, hash, i)))
  list.append(heading, rows)
  list.hidden = false
  const r = trigger.getBoundingClientRect()
  const x = Math.max(10, Math.min(r.right-list.offsetWidth, innerWidth-list.offsetWidth-10))
  const card = trigger.closest('.node').getBoundingClientRect()
  const below = card.bottom+8
  const above = card.top-list.offsetHeight-8
  let left = x, top = below
  if (below + list.offsetHeight > innerHeight-10) {
    if (above >= 10) top = above
    else if (card.right+list.offsetWidth+18 <= innerWidth) left = card.right+8
    else if (card.left >= list.offsetWidth+18) left = card.left-list.offsetWidth-8
    else top = r.top-list.offsetHeight-8
  }
  list.style.left = left + 'px'
  list.style.top = Math.max(10, Math.min(top, innerHeight-list.offsetHeight-10)) + 'px'
  rows.querySelector('button').focus({ preventScroll:true })
}

function countButton(node) {
  const toggle = button('×' + node.images.length, () => toggleList(node, toggle), 'attachmentToggle')
  toggle.append(icon('chevron'))
  toggle.title = '查看图片列表和封面'
  toggle.setAttribute('aria-label', node.images.length + ' 张图片，查看附件列表')
  toggle.setAttribute('aria-expanded', 'false')
  toggle.setAttribute('aria-controls', 'attachments')
  return toggle
}

export function decorate(card, node, resize) {
  if (!node.images?.length) return
  const preview = button('', () => viewer(node, 0), 'preview')
  preview.title = '查看封面原图'
  const img = previewImage(node.images[0], '查看图片')
  preview.append(img)
  if (node.images.length > 1) card.append(countButton(node))
  else preview.append(el('span', '×1'))
  if (node.kind === '图片') {
    card.classList.add('pictureCard')
    card.title = [node.title, card.title].filter(Boolean).join(' · ')
  } else card.classList.add('illustrated')
  img.onload = () => {
    if(!card.isConnected)return
    if(!dimensions.has(node.images[0]))rememberSize(node.images[0],img.naturalWidth,img.naturalHeight)
    resize(node)
  }
  card.append(preview)
}

function loadPreview(img) {
  const { world:id, hash } = img.dataset
  const key = id + '/' + hash
  if (!thumbs.has(key)) {
    if (thumbs.size >= 100) thumbs.delete(thumbs.keys().next().value)
    thumbs.set(key, api.rpc('thumb', { id, hash }).then(url => thumbnail(url, hash)))
  }
  thumbs.get(key).then(url => { img.src = url }).catch(() => {
    thumbs.delete(key)
    if (img.parentElement) img.replaceWith(el('span', '找回原图', 'missingImage'))
  })
}

function repair(w, hash) {
  const session = dialogSession()
  picker(async file => {
    try {
      const data = await readImage(file)
      if (w !== api.current()) throw new Error('请返回原世界，再次选择原图。')
      await api.rpc('locateImage', { id:w.id, revision:w.revision, hash, ...data })
      thumbs.delete(w.id + '/' + hash)
      if (session !== dialogSession()) return
      dismiss()
      api.refresh(w)
      notice('原件已校验并恢复')
    } catch (e) { dialogError(session,e) }
  })
}

function share(node, hash) {
  const choices = api.current().graph.nodes.filter(n => !n.images.includes(hash))
  const rows = choices.map(n => button(n.title + ' · ' + n.kind, () => dialogTask(
    () => api.commit(g => g.nodes.find(other => other.id === n.id).images.push(hash)),
    () => {
      dismiss()
      notice('已挂到「' + n.title + '」，保留原引用')
    })))
  modal('挂到其他节点', rows.length ? rows : [el('p','没有其他可挂载的节点。')])
}

function pictureActions(node, hash) {
  const promote = button('提升为节点', async () => {
    const item = nodeFor(hash, node.title + ' · 图片')
    await dialogTask(() => api.commit(g => api.addNode(g, item, api.freeSpot(hash)), 'change', { selected:item.id }),
      () => { dismiss(); api.fit() })
  })
  const remove = button('移除附件', () => ask('移除附件','将同步移除本实体的该附件，其他实体与固定版本保留。','移除',
    () => api.commit(g => {
      const item = g.nodes.find(n => n.id === node.id)
      item.images = item.images.filter(h => h !== hash)
    })), 'danger')
  const buttons = [promote, button('挂到其他节点', () => share(node, hash))]
  if (!node.pinned && hash !== node.images[0])
    buttons.push(button('设为封面', () => setCover(node, hash)))
  if (!node.pinned) buttons.push(remove)
  return buttons
}

export async function viewer(node, index = 0) {
  const w = api.current()
  const hash = node.images[index]
  const img = el('img')
  img.alt = node.title
  const area = el('div', undefined, 'photo')
  area.append(img)
  const detail = el('small', '读取原图…')
  const scale = button('原始大小', () => {
    scale.textContent = img.classList.toggle('full') ? '适应窗口' : '原始大小'
  })
  const tools = [scale]
  if (node.images.length > 1)
    tools.push(button('下一张', () => viewer(node, (index+1)%node.images.length)))
  const heading = node.title + ' · ' + (index+1) + '/' + node.images.length
  modal(heading, [area, detail], [...tools, ...pictureActions(node, hash)])
  try {
    img.src = await api.rpc('original', { id:w.id, hash })
    await img.decode()
    detail.textContent = img.naturalWidth + ' × ' + img.naturalHeight + ' px · SHA-256 ' + hash
  } catch (e) {
    if (!area.isConnected || !$('dialog').open) return
    area.replaceChildren(button('重新定位原图', () => repair(w, hash)))
    detail.textContent = '无法打开原图。请选择内容相同的原件重新校验。' + e.message
  }
}
