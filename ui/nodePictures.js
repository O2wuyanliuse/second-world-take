// Keep attachments in the form until the node and any new link can be committed together.
import { $, el, button } from './ui.js'
import { readImage, previewImage } from './images.js'
import { definition } from './nodeTypes.js'

function pictureRow(item, index, change, person) {
  const { name, hash, upload } = item
  const row = el('div', '', 'uploadRow')
  const image = upload ? el('img') : previewImage(hash, name, true)
  if (upload) image.src = upload.thumb
  image.alt = name
  const title = el('span', name)
  title.title = name
  const cover = index ? button('设为封面', () => change(index, true)) : el('small', person ? '人物封面' : '当前封面')
  const remove = button('移除', () => change(index, false), 'danger')
  remove.setAttribute('aria-label', '移除 ' + name)
  row.append(image, title, cover, remove)
  return row
}

function uploadPicker(add, box) {
  const file = el('input')
  file.type = 'file'
  file.multiple = true
  file.accept = 'image/png,image/jpeg,image/webp'
  file.hidden = true
  file.onchange = () => {
    const files = Array.from(file.files)
    file.value = ''
    add(files)
  }
  const zone = el('div', '', 'uploadZone')
  zone.append(file, button('＋ 选择图片', () => file.click()), el('small', '可多选或拖入 · PNG / JPG / WebP · 每张 ≤ 12 MiB'))
  const highlight = on => (box.classList.contains('gallery') ? box : zone).classList.toggle('over', on)
  box.ondragover = e => {
    e.preventDefault()
    highlight(true)
  }
  box.ondragleave = e => {
    if (!box.contains(e.relatedTarget)) highlight(false)
  }
  box.ondrop = e => {
    e.preventDefault()
    highlight(false)
    add(Array.from(e.dataTransfer.files))
  }
  return zone
}

function uploadSize(item) {
  return item.upload ? item.upload.asset.content.length + item.upload.thumb.length : 0
}

export function nodePictures(images = []) {
  const { kind, title } = $('form').elements
  const items = images.map((hash, i) => ({ hash, name:'图片 ' + (i+1) }))
  const box = el('section', '', 'imageUpload')
  const heading = el('div')
  const list = el('div', '', 'uploadRows')
  const status = el('small')
  status.setAttribute('role', 'status')
  const picker = uploadPicker(add, box)
  box.append(heading, picker, list, status)
  kind.closest('label').after(box)
  let busy = false

  function change(index, cover) {
    const [item] = items.splice(index, 1)
    if (cover) items.unshift(item)
    render()
  }

  function render() {
    const person = kind.value === '人物'
    box.classList.toggle('gallery', kind.value !== '图片')
    box.classList.toggle('characterUpload', person)
    heading.textContent = definition(kind.value).art + ' · ' + items.length + ' 张'
    picker.querySelector('button').textContent = kind.value === '图片' ? '＋ 选择图片' : '＋ 上传图片'
    list.replaceChildren(...items.map((item, i) => pictureRow(item, i, change, person)))
    list.scrollLeft = 0
    list.scrollTop = 0
  }

  async function add(files) {
    if (busy || !files.length) return
    busy = true
    picker.inert = list.inert = true
    const errors = []
    let size = items.reduce((total, item) => total + uploadSize(item), 0)
    try {
      for (const [i, file] of files.entries()) {
        if (!box.isConnected || !$('dialog').open) return
        status.textContent = '正在读取 ' + (i+1) + ' / ' + files.length
        try {
          const upload = await readImage(file)
          if (!box.isConnected || !$('dialog').open) return
          const hash = upload.asset.hash
          if (items.some(item => item.hash === hash)) throw new Error('已在列表中。')
          const item = { name:file.name, hash, upload }
          if (size + uploadSize(item) > 56000000) throw new Error('本次图片数据过大，请分次添加。')
          size += uploadSize(item)
          items.push(item)
          if (kind.value === '图片' && !title.value.trim()) title.value = file.name.replace(/\.[^.]+$/, '').slice(0, 90)
        } catch (e) {
          errors.push(file.name + ' · ' + e.message)
        }
      }
      status.textContent = errors.length ? '未添加 ' + errors.length + ' 张。' + errors[0] : ''
    } finally {
      busy = false
      picker.inert = list.inert = false
      if (box.isConnected && $('dialog').open) render()
    }
  }

  kind.addEventListener('change', render)
  render()
  return () => {
    if (busy) throw new Error('图片仍在读取，请稍后再确定。')
    return { images:items.map(item => item.hash), uploads:items.filter(item => item.upload).map(item => item.upload) }
  }
}
