// Shared form for creating, editing and drawing connections to all node types.
import { $, el, button, typeLabel } from './ui.js'
import { nodePictures } from './nodePictures.js'
import { definition, types } from './nodeTypes.js'

export function nodeRows(initial = {}) {
  return [
    ['title','标题',initial.title],
    ['kind','类型',initial.kind,'select'],
    ['body','正文',initial.body,'textarea']
  ]
}

function detailField([key, label, hint, layout], values) {
  const wrapper = el('label', label, layout || '')
  const options = Array.isArray(hint)
  const multiline = layout === 'wide' || layout === 'half'
  const input = el(options ? 'select' : multiline ? 'textarea' : 'input')
  input.name = key
  if (options) {
    const choices = new Set(hint)
    if (values[key]) choices.add(values[key])
    input.append(new Option('未选择', ''), ...[...choices].map(value => new Option(value, value)))
  } else {
    input.placeholder = hint
    input.maxLength = 12000
    input.autocomplete = 'off'
  }
  input.value = values[key] || ''
  input.oninput = () => {
    if (input.value.trim()) values[key] = input.value
    else delete values[key]
  }
  wrapper.append(input)
  return wrapper
}

function detailsPanel(kind, values) {
  const grid = el('div', '', 'nodeDetails')
  grid.append(...definition(kind).fields.map(field => detailField(field, values)))
  if (kind !== '人物') return grid
  const group = el('details', '', 'identityFields')
  group.open = !!(values.identity || values.affiliation || values.aliases)
  group.append(el('summary', '身份、所属势力与别名'), grid)
  return group
}

function retainedKinds(kind, values, traits) {
  return types.filter(other => other !== kind && (
    (other === '人物' && traits.trim()) || definition(other).fields.some(([key]) => values[key])))
}

export function nodeEditor(initial = {}, compact = false) {
  const pictures = nodePictures(initial.images)
  const fields = $('fields')
  const { title, kind, body } = $('form').elements
  const name = title.closest('label')
  const type = kind.closest('label')
  const content = body.closest('label')
  const upload = fields.querySelector('.imageUpload')
  const extras = el('section', '', 'typeFields')
  const values = { ...initial.details }
  const traits = el('textarea')
  traits.name = 'traits'
  traits.maxLength = 12000
  traits.value = initial.traits || ''
  traits.placeholder = '外貌、性格、习惯或其他备注'
  const notes = el('label', '人物特征与备注', 'characterNotes')
  notes.append(traits)
  const heading = $('heading').textContent
  type.classList.add('nodeType')
  content.classList.add('nodeBody')
  upload.after(name, extras, content)

  const more = el('details','','objectMore')
  const toggle = el('summary')
  if (compact) {
    if (!Array.from(kind.options).some(o=>o.value==='通用对象')) kind.add(new Option(typeLabel('通用对象'),'通用对象'))
    more.open = kind.value === '图片'
    more.append(toggle,upload,extras)
    fields.append(more)
    name.className = 'objectName'
    name.firstChild.textContent = '卡片名称'
    title.placeholder = '给它起个名字'
    title.oninput = () => {
      if ($('formError').textContent === '请填写卡片名称。' && title.value.trim()) $('formError').textContent = ''
    }
    body.placeholder = '可以先留空'
  }

  function arrange() {
    const person = kind.value === '人物'
    const spec = definition(kind.value)
    if (compact) {
      toggle.textContent = spec.fields.length ? '更多资料 · 图片与'+kind.value+'信息' : '更多资料 · 添加图片'
      if (kind.value === '图片') more.open = true
    } else $('heading').textContent = heading.replace('节点', kind.value)
    content.classList.toggle('biography', person)
    if (!compact) {
      name.firstChild.textContent = spec.title
      if (title.required) title.placeholder = '输入' + spec.title
    }
    content.firstChild.textContent = compact && kind.value==='通用对象' ? '内容（选填）' : spec.body
    body.placeholder = spec.hint || '可以先留空'
    extras.replaceChildren(detailsPanel(kind.value, values))
    if (person) extras.append(notes)
    if (values['来源']) extras.append(el('small','讨论来源 · ' + values['来源']))
    const stored = retainedKinds(kind.value, values, traits.value)
    if (stored.length) {
      const hint = el('small', '已保留其他类型的资料，切回原类型即可编辑。')
      hint.title = stored.join('、')
      const summary = extras.querySelector('.identityFields summary')
      if (summary) summary.append('　', hint)
      else extras.append(hint)
    }
    fields.scrollTop = 0
  }

  kind.addEventListener('change', arrange)
  arrange()
  title.focus({ preventScroll:true })
  return () => ({ ...pictures(), traits:traits.value, details:values })
}

export function textDetails(node) {
  const fields = []
  const spec = definition(node.kind)
  for (const [key,label] of spec.fields) {
    if (node.details?.[key]) fields.push(el('small', label), el('p', node.details[key]))
  }
  if (node.kind === '人物' && node.traits) fields.push(el('small', '人物特征与备注'), el('p', node.traits))
  if (node.details?.['来源']) fields.push(el('small', '讨论来源'), el('p',node.details['来源']))
  for(const [key,value] of Object.entries(node.details||{}))
    if(key.startsWith('自定·')&&value)fields.push(el('small',key.slice(3)),el('p',value))
  if (node.body) fields.push(el('small', spec.body), el('p', node.body))
  return fields
}

// Keep the form mounted so cancelling the discard prompt also preserves unsaved files.
export function guardObjectForm(initial,readEditor) {
  const dialog = $('dialog')
  const form = $('form')
  const cancel = $('buttons').querySelector('button:not(.primary,.danger)')
  const session = dialog.dataset.session
  const primary = $('buttons').querySelector('.primary')
  const original = () => {
    const {images,traits,details} = readEditor()
    return JSON.stringify([Array.from(new FormData(form)),images,traits,details])
  }
  const start = original()
  const discard = el('div','','discardQuestion')
  const back = () => {
    discard.remove()
    $('buttons').hidden = false
    if (!primary.disabled) form.elements.title.focus()
    else cancel.focus()
  }
  const cancelEdit = e => {
    if (!dialog.open || session !== dialog.dataset.session) return
    e.preventDefault()
    e.stopImmediatePropagation()
    if (discard.isConnected) return back()
    const pending = primary.disabled
    try {
      if (!pending && start === original()) return dialog.close()
    } catch (error) {
      $('formError').textContent = error.message
      return
    }
    const name = form.elements.title.value.trim() || initial.title || '新对象'
    const stay = button(pending ? '等待结果' : '继续编辑',back,'primary')
    const question = pending ? '保存中，关闭后仍会继续。' : '放弃「'+name+'」未保存的修改？'
    discard.replaceChildren(el('span',question),stay,
      button(pending ? '关闭表单' : '放弃修改',() => dialog.close(),'danger'))
    $('buttons').hidden = true
    form.append(discard)
    stay.focus()
  }
  cancel.textContent = initial.id ? '取消修改' : '取消'
  cancel.onclick = cancelEdit
  const remove = $('buttons').querySelector('.danger')
  if (remove) {
    const proceed = remove.onclick
    remove.onclick = () => {
      if (session !== dialog.dataset.session || primary.disabled) return
      if (start !== original() && !confirm('移除前会放弃本次未保存的卡片修改。点「取消」保留修改并继续编辑。')) return
      proceed()
    }
  }
  $('dismiss').addEventListener('click',cancelEdit,true)
  dialog.addEventListener('cancel',cancelEdit)
  const stopSubmit = e => {
    if (!discard.isConnected) return
    e.preventDefault()
    e.stopImmediatePropagation()
  }
  form.addEventListener('submit',stopSubmit,true)
  const submit = form.onsubmit
  form.onsubmit = async event => {
    if (primary.disabled) return event.preventDefault()
    const locked = [...$('fields').children,...$('buttons').querySelectorAll('.danger')]
    for (const item of locked) item.inert = true
    try { await submit(event) }
    finally {
      for (const item of locked) item.inert = false
      if (dialog.open && session === dialog.dataset.session && discard.isConnected) back()
    }
  }
  const cleanup = () => {
    if (session === dialog.dataset.session && dialog.open) return
    dialog.removeEventListener('close',cleanup)
    if (discard.isConnected) { discard.remove(); $('buttons').hidden = false }
    $('dismiss').removeEventListener('click',cancelEdit,true)
    dialog.removeEventListener('cancel',cancelEdit)
    form.removeEventListener('submit',stopSubmit,true)
  }
  dialog.addEventListener('close',cleanup)
}
