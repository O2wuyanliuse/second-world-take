// World colours travel with backups. Illustrations and home colours belong to this device.
import { $, el, button, modal, dismiss, notice } from './ui.js'
import { recall, keep } from './preferences.js'

// Display names can change without rewriting format 23 worlds or local preferences.
const palettes = {
  深色模式: { key:'海湾', hue:0 },
  松林: { key:'松林', hue:-50 },
  暮色: { key:'暮色', hue:70 },
  羊皮卷: { key:'琥珀', hue:0 }
}
const defaultColor = '深色模式'
const styles = { on:'归航', orbit:'星轨', ink:'水墨', off:'简洁模式' }

function paletteName(key) {
  if (Object.hasOwn(palettes, key)) return key
  return Object.keys(palettes).find(name => palettes[name].key === key) || defaultColor
}

export function coverHue(key) {
  return palettes[paletteName(key)].hue
}

function localArt() {
  const key = recall('art')
  return Object.hasOwn(styles, key) ? key : 'on'
}

function palette(w) {
  return paletteName(w ? w.graph.studio?.theme : recall('home'))
}

function paint(name, art) {
  document.documentElement.dataset.palette = name
  $('app').dataset.art = art
  $('app').classList.toggle('plain', art === 'off')
}

export function applyAppearance(w) {
  paint(palette(w), localArt())
}

function options(title, choices, value) {
  const field = el('select')
  field.setAttribute('aria-label', title)
  for (const [key, text] of Object.entries(choices)) field.add(new Option(text, key))
  field.value = value
  if (field.selectedIndex < 0) field.selectedIndex = 0
  return field
}

function artwork(box, preview) {
  const list = el('div', '', 'artChoices')
  let current
  function choose(value) {
    current = value
    for (const item of list.children) item.setAttribute('aria-pressed', item.dataset.art === value)
  }
  for (const [value, title] of Object.entries(styles)) {
    const item = button(title, () => {
      choose(value)
      preview()
    })
    item.setAttribute('aria-label', title)
    item.dataset.art = value
    list.append(item)
  }
  choose(localArt())
  box.append(el('b', '画面风格 · 本机所有世界'), list,
    el('small', '风格决定插画和底纹，可搭配任意配色。简洁模式隐藏装饰。'))
  return { choose, get value() { return current } }
}

function worldChoices(box, graph, favs) {
  const covers = { '':'默认插画' }
  for (const n of graph.nodes) {
    if (n.images?.length) covers[n.id] = n.title + ' · ' + n.kind
  }
  const cover = options('封面对象', covers, graph.studio.cover || '')
  const fav = options('固定工具', favs, recall('fav') || 'table')
  box.append(el('b', '世界封面 · 使用对象首图'), cover, el('b', '固定工具 · 仅本机'), fav)
  return { cover, fav }
}

export function preferences(a) {
  const w = a.current()
  const box = el('div', '', 'studioPrefs')
  const name = w ? '世界配色' : '首页配色'
  const theme = options(name, Object.fromEntries(Object.keys(palettes).map(k => [k, k])), palette(w))
  const swatches = el('div', '', 'paletteChoices')
  const status = el('small')
  status.setAttribute('role', 'status')
  function preview() {
    paint(theme.value, art.value)
    for (const item of swatches.children) item.setAttribute('aria-pressed', item.dataset.palette === theme.value)
    status.textContent = '预览中 · ' + styles[art.value] + ' × ' + theme.value
  }
  for (const key of Object.keys(palettes)) {
    const item = button(key, () => {
      theme.value = key
      preview()
    })
    item.setAttribute('aria-label', key)
    item.dataset.palette = key
    swatches.append(item)
  }
  theme.onchange = preview
  const art = artwork(box, preview)
  const line = el('div', '', 'line')
  line.append(el('b', name), theme)
  box.append(line, swatches, el('small', w ? '配色和封面随当前世界备份，可撤销。' : '只改变首页配色。每个世界可单独配色。'))
  const controls = w && worldChoices(box, w.graph, a.favs)
  box.append(status)
  const reset = button('恢复默认外观', () => {
    art.choose('on')
    theme.value = defaultColor
    preview()
  })
  reset.title = '预览归航与深色模式，保留封面和固定工具'
  const submit = button('保存外观', null, 'primary')
  submit.type = 'submit'
  async function save() {
    if (a.current() !== w) throw Error('世界已变化，请重新打开外观。')
    const color = palettes[theme.value].key
    const style = art.value
    let persisted = true
    if (w) {
      const cover = controls.cover.value || null
      const fav = controls.fav.value
      const original = w.graph.studio
      if (color !== original.theme || cover !== original.cover) {
        box.inert = reset.disabled = true
        try {
          if (!await a.commit(graph => {
            graph.studio.theme = color
            graph.studio.cover = cover
          })) return false
        } finally {
          box.inert = reset.disabled = false
        }
      }
      if (fav !== recall('fav')) persisted = keep('fav', fav)
      a.refresh(a.current())
    } else if (theme.value !== palette()) persisted = keep('home', theme.value)
    if (style !== localArt()) persisted = keep('art', style) && persisted
    if (persisted) notice('已应用 · ' + theme.value, false, true)
  }
  modal('主题与外观', [box], [reset, button('取消', dismiss), submit], save, () => applyAppearance(a.current()))
  preview()
  box.querySelector('[aria-pressed=true]').focus()
}
