function smallPdf() {
  const content = 'BT /F 18 Tf 24 120 Td (Fog Harbor) Tj ET\n'
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Count 1 /Kids [3 0 R] >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 300] /Resources << /Font << /F 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Length ' + content.length + ' >>\nstream\n' + content + 'endstream'
  ]
  let data = '%PDF-1.4\n'
  let xref = 'xref\n0 6\n0000000000 65535 f \n'
  objects.forEach((obj,i) => {
    xref += String(data.length).padStart(10,'0') + ' 00000 n \n'
    data += (i+1) + ' 0 obj\n' + obj + '\nendobj\n'
  })
  return data + xref + 'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n' + data.length + '\n%%EOF\n'
}

async function checkTask(get,wait) {
  document.querySelector('.queueEntry').click()
  await wait(() => document.querySelector('.taskStart'),'queue dialog')
  const data = new DataTransfer()
  data.items.add(new File(['# 航线日志\n北岬向东'], '日志.md'))
  data.items.add(new File(['海风'], '补记.txt'))
  const input = document.querySelector('.taskStart input')
  input.files = data.files
  input.dispatchEvent(new Event('change'))
  const save = () => get('buttons').querySelector('.primary:not([hidden])')
  await wait(() => save()?.textContent.includes('开始处理'),'queue selection')
  save().click()
  await wait(() => !save()?.disabled && save()?.textContent.includes('入库 2 份'),'ready')
  const log = [...document.querySelectorAll('.taskRow')].find(b => b.textContent.includes('日志.md'))
  log.click()
  await wait(() => document.querySelector('.sourceText')?.textContent.includes('北岬向东'),'queue reader')
  save().click()
  await wait(() => document.querySelectorAll('.taskRow[data-state=published]').length === 2,'publish')
  document.querySelector('.taskEnd').click()
  await wait(() => document.querySelectorAll('.sourceRow').length === 5,'after publish')
  const copies = [...document.querySelectorAll('.sourceRow span')].filter(n=>n.textContent === '2.md')
  if (copies.length !== 2) throw new Error('missing old version')
  for (const label of copies) label.closest('.sourceRow').querySelector('input').click()
  await wait(() => document.querySelector('.revOpen'),'compare selected')
  document.querySelector('.revOpen').click()
  await wait(() => document.querySelectorAll('.revPanel mark').length === 2,'direct comparison')
  if (document.querySelector('.revBar input')) throw new Error('unexpected file picker')
}

async function checkMaterials(get,wait) {
  const count = document.querySelectorAll('.node').length
  get('materials').click()
  const data = new DataTransfer()
  data.items.add(new File([smallPdf()], '1.pdf',{type:'application/pdf'}))
  data.items.add(new File(['# 灯塔\n北岬'], '2.md'))
  const input = document.querySelector('.materials-bar input')
  input.files = data.files
  input.dispatchEvent(new Event('change'))
  await wait(() => document.querySelector('.sourceRow'),'materials')
  if (!document.querySelector('.sourceText').textContent.includes('Fog Harbor'))
    throw new Error('PDF ' + get('fields').textContent)
  get('buttons').querySelector('.primary').click()
  await wait(() => !get('dialog').open,'import')
  get('materials').click()
  document.querySelectorAll('.sourceRow button')[1].click()
  await wait(() => document.querySelector('.sourceText')?.textContent.includes('北岬'),'snapshot')
  if (document.querySelectorAll('.node').length !== count) throw new Error('unexpected nodes')
  document.querySelector('.evOpen').click()
  await wait(() => document.querySelector('.evBlock button'),'citation reader')
  document.querySelectorAll('.evBlock button')[1].click()
  const claim = document.querySelector('.evSide textarea')
  claim.value = '北岬有灯塔'
  document.querySelector('.evSide .primary').click()
  await wait(() => document.querySelector('.evJump'),'claim')
  const edit = [...document.querySelectorAll('.evCard button')].find(b=>b.textContent==='编辑层次')
  edit.click()
  document.querySelector('[aria-label="说法身份"]').value = '推论'
  document.querySelector('[aria-label="首次呈现章次"]').value = '6'
  get('buttons').querySelector('.primary').click()
  await wait(() => document.querySelector('.layerTags')?.textContent.includes('第 6 章'),'layer')
  if (!document.querySelector('.layerTags').textContent.includes('推论')) throw new Error('lost identity')
  document.querySelector('.evJump').click()
  await wait(() => document.querySelector('.evLine mark')?.textContent === '北岬','source jump')
  if (!document.querySelector('.evBacklinks').textContent.includes('北岬有灯塔')) throw new Error('reverse')
  get('dismiss').click()
  get('materials').click()
  document.querySelectorAll('.sourceRow button')[1].click()
  await wait(() => document.querySelector('.sourceText')?.textContent.includes('北岬'),'old version')
  document.querySelector('.revOpen').click()
  const newer = new DataTransfer()
  newer.items.add(new File(['# 灯塔\n涨潮\n北岬'], '2.md'))
  const picker = document.querySelector('.revBar input')
  picker.files = newer.files
  picker.dispatchEvent(new Event('change'))
  await wait(() => document.querySelector('.revHint')?.textContent.includes('行 3'),'relocate')
  get('buttons').querySelector('.primary').click()
  await wait(() => document.querySelector('.revHint')?.textContent.includes('已追加'),'append evidence')
  if (document.querySelectorAll('.revPanel mark').length !== 2) throw new Error('comparison')
  get('dismiss').click()
  get('materials').click()
}

async function checkCover(wait) {
  const card = document.querySelector('.pictureCard')
  const first = card.querySelector('img').dataset.hash
  const c = document.createElement('canvas')
  c.width = 80
  c.height = 200
  const files = new DataTransfer()
  files.items.add(new File([await new Promise(done => c.toBlob(done))], '第二张.png', { type:'image/png' }))
  card.dispatchEvent(new DragEvent('drop', { bubbles:true, dataTransfer:files }))
  await wait(() => document.querySelector('.attachmentToggle'), 'attachment count')
  document.querySelector('.attachmentToggle').click()
  await wait(() => document.querySelectorAll('.attachmentRow').length === 2, 'list')
  document.querySelector('.setCover').click()
  await wait(() => document.querySelector('.pictureCard img')?.naturalHeight === 200, 'cover')
  document.getElementById('undo').click()
  await wait(() => document.querySelector('.pictureCard img')?.dataset.hash === first, 'undo cover')
}

async function checkEditors(get, wait) {
  const edge = document.querySelector('.tag')
  edge.dispatchEvent(new MouseEvent('click', { bubbles:true }))
  const choices = get('fields').querySelector('select')
  choices.value = '位于'
  choices.dispatchEvent(new Event('change'))
  const input = get('relationName')
  if (input.value !== '位于') throw new Error('preset')
  input.value = '守望'
  input.dispatchEvent(new Event('input'))
  get('fields').querySelector('.favorite').click()
  get('dismiss').click()
  if (!get('dialog').open || get('relationName').value !== '守望') throw Error('lost unsaved relation')
  get('dismiss').click()
  if (get('dialog').open) throw Error('relation discard failed')
  edge.dispatchEvent(new MouseEvent('click', { bubbles:true }))
  if (!get('fields').querySelector('option[value="守望"]')) throw new Error('save favorite')
  get('dismiss').click()
  const card = document.querySelector('.pictureCard')
  card.dispatchEvent(new MouseEvent('contextmenu', { bubbles:true, clientX:350, clientY:300 }))
  get('context').querySelector('button').click()
  await wait(() => document.querySelectorAll('.uploadRow').length === 2, 'upload list')
  const files = new DataTransfer()
  for (const size of [120, 180]) {
    const canvas = document.createElement('canvas')
    canvas.width = size
    const blob = await new Promise(done => canvas.toBlob(done))
    files.items.add(new File([blob], size + '.png', { type:'image/png' }))
  }
  document.querySelector('.uploadZone').dispatchEvent(new DragEvent('drop', { bubbles:true, dataTransfer:files }))
  await wait(() => document.querySelectorAll('.uploadRow').length === 4, 'batch')
  get('form').requestSubmit()
  await wait(() => document.querySelector('.attachmentToggle')?.textContent === '×4', 'submit batch')
  get('undo').click()
  await wait(() => document.querySelector('.attachmentToggle')?.textContent === '×2', 'undo batch')
}

async function checkMixed(get, wait) {
  get('clearSelection').click()
  document.querySelector('.pictureCard').dispatchEvent(new PointerEvent('pointerdown', { bubbles:true, shiftKey:true }))
  document.querySelector('.tag').dispatchEvent(new MouseEvent('click', { bubbles:true, shiftKey:true }))
  if (get('count').textContent !== '1 张卡片 · 1 条关系') throw new Error('mixed selection')
  document.querySelector('.sharedPin').click()
  const fields = get('form').elements
  fields.intent.value = '留未知'
  fields.intent.dispatchEvent(new Event('change'))
  fields.role1.value = '限制'
  get('form').requestSubmit()
  await wait(() => !get('dialog').open && !get('inputHistory').hidden, 'save inputs')
  get('inputHistory').click()
  if (!get('fields').textContent.includes('限制')) throw new Error('input role')
  get('dismiss').click()
  get('undo').click()
  await wait(() => !get('redo').disabled && get('inputHistory').hidden, 'undo inputs')
}

async function checkCharacter(get, wait) {
  get('quickType').value = '人物'
  get('submit').click()
  const fields = get('form').elements
  if (!document.querySelector('.characterUpload') || !fields.traits) throw new Error('character fields')
  fields.title.value = '巡灯人'
  fields.traits.value = '左撇子'
  fields.body.value = '在码头长大。'
  const files = new DataTransfer()
  const canvas = document.createElement('canvas')
  canvas.height = 480
  files.items.add(new File([await new Promise(done => canvas.toBlob(done))], '立绘.png', { type:'image/png' }))
  document.querySelector('.characterUpload').dispatchEvent(new DragEvent('drop', { bubbles:true, dataTransfer:files }))
  await wait(() => document.querySelector('.uploadRow'), 'character portrait')
  get('form').requestSubmit()
  await wait(() => document.querySelector('.character img')?.naturalHeight === 480, 'character card')
  const person = document.querySelector('.character')
  if (person.querySelector('p').textContent !== '左撇子') throw new Error('character traits')
  person.dispatchEvent(new MouseEvent('click', { bubbles:true, detail:1 }))
  if (get('inspector').hidden || !get('inspector').textContent.includes('在码头长大。'))
    throw new Error('single-click biography')
  const rect = get('inspector').getBoundingClientRect()
  const input = get('compose').getBoundingClientRect()
  if (getComputedStyle(get('compose')).visibility !== 'visible' || rect.bottom > input.top)
    throw new Error('preview covers composer')
  if (Math.abs(input.left + input.width/2 - innerWidth/2) > 1) throw new Error('composer moved')
  get('inspector').querySelector('[aria-label="关闭详情"]').click()
  if (!get('inspector').hidden) throw new Error('close biography')
  person.dispatchEvent(new MouseEvent('dblclick', { bubbles:true }))
  if (get('form').elements.body.value !== '在码头长大。') throw new Error('character biography')
  get('dismiss').click()
}

async function checkEvent(get, wait) {
  get('addNode').click()
  const fields = get('form').elements
  fields.kind.value = '事件'
  fields.kind.dispatchEvent(new Event('change'))
  fields.title.value = '试航'
  fields.when.value = '潮历三年'
  fields.where.value = '东岸'
  fields.cause.value = '海雾消散'
  fields.impact.value = '航线恢复'
  for (const input of [fields.when, fields.where, fields.cause, fields.impact])
    input.dispatchEvent(new Event('input'))
  get('form').requestSubmit()
  await wait(() => document.querySelector('.node.chosen p')?.textContent === '潮历三年 · 东岸', 'event fields')
  document.querySelector('.node.chosen').dispatchEvent(new MouseEvent('dblclick', { bubbles:true }))
  if (get('form').elements.impact.value !== '航线恢复') throw new Error('event impact')
  get('dismiss').click()
}

async function checkDirectory(get) {
  get('drawer').click()
  if (!get('results').querySelector('details[open]')) throw new Error('directory')
  get('search').value = '试航'
  get('search').dispatchEvent(new Event('input'))
  const result = get('results').querySelector('button')
  if (!result?.textContent.includes('根画布')) throw new Error('location')
  get('reduceMotion').click()
  result.click()
  if (document.querySelector('.node.chosen b')?.textContent !== '试航') throw new Error('focus event')
  for (let i=0; i<7; i++) get('minus').click()
  if (get('near').hidden || !get('back').hidden) throw new Error('overview')
  get('near').click()
  if (!get('near').hidden || !get('back').hidden || get('plane').getAnimations().length)
    throw new Error('return near')
}

async function checkDeleteMenu(get, wait) {
  const card = document.querySelector('.pictureCard')
  card.dispatchEvent(new MouseEvent('contextmenu', { bubbles:true, clientX:350, clientY:300 }))
  const item = get('context').lastElementChild
  if (item.textContent !== '移入回收站' || getComputedStyle(item).color !== 'rgb(255, 139, 135)')
    throw new Error('recycle menu')
  item.click()
  get('form').requestSubmit()
  await wait(() => !document.querySelector('.pictureCard'), 'recycle')
  if (!get('recycleBin').classList.contains('occupied')) throw new Error('empty bin after removal')
  get('undo').click()
  await wait(() => document.querySelector('.pictureCard img')?.naturalWidth === 300, 'restore image')
  await checkCover(wait)
  await checkEditors(get, wait)
  await checkMixed(get, wait)
  await checkCharacter(get, wait)
  await checkEvent(get, wait)
  await checkDirectory(get)
}

async function checkCanvasHistory(get,click,wait) {
  const cards = document.querySelectorAll('.node')
  for (const card of [cards[0], cards[1]])
    card.dispatchEvent(new PointerEvent('pointerdown', { bubbles:true, shiftKey:true }))
  if (get('groupAction').textContent !== '编组') throw new Error('selection')
  click('groupAction')
  await wait(() => document.querySelector('.group'), 'group')
  click('undo')
  await wait(() => !document.querySelector('.group'), 'undo group')
  click('redo')
  await wait(() => document.querySelector('.group'), 'redo group')
  await wait(() => get('saved').textContent === '已保存', 'group save')
  click('fold')
  await wait(() => document.querySelector('.folded'), 'collapse')
  document.querySelector('.folded .foldButton').click()
  await wait(() => document.querySelector('.group'), 'expand')
  document.querySelector('.node').dispatchEvent(new PointerEvent('pointerdown', { bubbles:true, shiftKey:true }))
  click('inside')
  await wait(() => !get('back').hidden, 'local')
  click('back')
}

async function checkDroppedImage(get,click,wait) {
  const c = document.createElement('canvas')
  const ctx = c.getContext('2d')
  ctx.fillStyle = '#417e95'
  ctx.fillRect(0, 0, 300, 150)
  ctx.fillStyle = '#b5cc8e'
  ctx.beginPath()
  ctx.ellipse(145, 78, 96, 41, -0.35, 0, Math.PI*2)
  ctx.fill()
  const files = new DataTransfer()
  const blob = await new Promise(done => c.toBlob(done, 'image/png'))
  files.items.add(new File([blob], '试验.png', { type:'image/png' }))
  get('stage').dispatchEvent(new DragEvent('drop', {
    bubbles:true, dataTransfer:files, clientX:innerWidth/2-330, clientY:innerHeight/2+160
  }))
  await wait(() => document.querySelector('.preview img')?.naturalWidth, 'image')
  if (document.querySelector('.pictureCard img')?.clientWidth !== 300) throw new Error('image fit')
  document.querySelector('.preview').click()
  await wait(() => document.querySelector('.photo img')?.naturalWidth === 300, 'original')
  click('dismiss')
  await wait(() => get('toast').hidden, 'toast')
}

async function checkReplyDialogs(get,click,wait) {
  const composer = () => document.querySelector('.dsCompose textarea')
  const closed = () => !get('dialog').open && !get('fields').childElementCount
  click('assistHub')
  click('discussion')
  await wait(composer,'open discussion')
  composer().value = '讨论未发送草稿'
  composer().dispatchEvent(new InputEvent('input'))
  click('dismiss')
  await wait(closed,'close discussion')
  click('assistHub')
  click('roundtrip')
  await wait(() => document.querySelector('.rtGroup'),'open round trip')
  click('dismiss')
  await wait(closed,'close round trip')
  click('assistHub')
  click('discussion')
  await wait(composer,'reopen discussion')
  if (composer().value !== '讨论未发送草稿') throw new Error('lost discussion draft')
  click('dismiss')
  await wait(closed,'release dialog')
}

async function checkSetup(get,click,wait) {
  if (get('dialog').open) throw Error('unexpected notice at startup')
  click('assistHub')
  click('assistantSetup')
  if (!document.querySelector('.setupCheck') || !get('buttons').querySelector('.primary').disabled)
    throw Error('setup disclosure')
  get('buttons').firstElementChild.click()
  await wait(() => !get('dialog').open,'cancel setup')
  click('assistHub')
  click('assistantSetup')
  document.querySelector('.setupCheck input').click()
  get('buttons').querySelector('.primary').click()
  await wait(() => document.querySelector('.setupHost')?.textContent.includes('Windows x64'),'setup local probe')
  if (!document.querySelector('.setupHost').textContent.includes('已找到手动往返')) throw Error('setup modules')
  get('buttons').querySelector('.primary').click()
  const text = document.querySelector('.setupPreview textarea').value
  if (!text.includes('手动复制粘贴') || !text.includes('还原') || /[a-z]:[\\/]/i.test(text))
    throw Error('setup preview')
  click('dismiss')
  await wait(() => !get('dialog').open,'leave setup')
}

async function checkLocalAgent(get,click,wait) {
  const primary = () => get('buttons').querySelector('.primary').click()
  click('assistHub')
  click('assistantLab')
  await wait(() => document.querySelector('.labGrant'),'local grant')
  const node = document.querySelector('.labNodes input')
  if (!node.checked) node.click()
  primary()
  primary()
  await wait(() => document.querySelector('.labExtras'),'local task')
  const target = document.querySelector('[aria-label="发起节点"]')
  target.selectedIndex = 1
  get('fields').querySelector('textarea').value = '练习世界，核对港口'
  primary()
  await wait(() => document.querySelector('[aria-label="模拟发送原文"]'),'local preview')
  primary()
  await wait(() => document.querySelector('.labAnswer'),'ACP connection')
  await wait(() => get('buttons').textContent.includes('存入待审候选'),'ACP response')
  if (!document.querySelector('.labAnswer').textContent.includes('未调用模型')) throw Error('missing simulated reply')
  Array.from(get('buttons').children).find(n=>n.textContent==='放弃回复').click()
  await wait(() => !get('dialog').open,'leave local task')
}

async function checkDshPreview(get,click,wait) {
  click('assistHub')
  click('askDsh')
  await wait(()=>document.querySelector('.dshPanel textarea'),'DSH entry')
  const input=document.querySelector('.dshPanel textarea')
  input.value='只检查预览，不发送提问'
  input.dispatchEvent(new InputEvent('input'))
  get('buttons').querySelector('.primary').click()
  await wait(()=>document.querySelector('.dshText'),'DSH preview')
  const preview=document.querySelector('.dshText').textContent
  if (!preview.includes(input.value) || preview.includes('正文：')) throw Error('DSH scope')
  click('dismiss')
  await wait(()=>!get('dialog').open,'leave DSH')
}

async function checkToolPreview(get,click,wait) {
  click('assistHub')
  click('toolLab')
  const boxes=document.querySelectorAll('.toolNodes input')
  if (boxes.length!==3) throw Error('tool nodes')
  for (const box of boxes) box.checked=false
  for (const box of boxes) {
    box.checked=true
    box.dispatchEvent(new Event('change'))
  }
  get('buttons').querySelector('.primary').click()
  await wait(()=>document.querySelector('.toolPreview'),'tool preview')
  const preview=document.querySelector('.toolPreview').textContent
  if (!preview.includes('管辖') || preview.includes('100 年建港')) throw Error('tool scope')
  click('dismiss')
  await wait(()=>!get('dialog').open,'exit tool preview')
}

async function checkIndependentWorld(get,click,wait) {
  const one=sel=>document.querySelector(sel)
  const press=name=>{
    const action=[...get('dialog').querySelectorAll('button')].find(b=>b.textContent===name)
    if (!action || action.disabled) throw Error('Missing action '+name)
    action.click()
  }
  const tabs=document.querySelectorAll('.tab').length
  click('workHub')
  await wait(()=>one('.workEdit input'),'work name')
  one('.workEdit input').value='桌面核对'
  press('创建作品')
  await wait(()=>one('.workList'),'work created')
  press('＋ 添加设定')
  await wait(()=>one('.scopeEditor'),'scope fields')
  one('.workEdit input').value='灯号'
  one('.workEdit textarea').value='赤灯'
  one('.scopeEditor summary').click()
  one('[aria-label="适用对象"]').selectedIndex=1
  one('[aria-label="属性"]').value='灯色'
  one('[aria-label="属性值"]').value='赤灯'
  press('保存设定')
  await wait(()=>one('.scopeSummary')?.textContent.includes('赤灯'),'scope saved')
  one('.scopeCheck').click()
  await wait(()=>one('.scopeReport'),'scope review')
  press('返回作品')
  await wait(()=>one('.workList'),'back to work')
  press('转为独立世界')
  await wait(()=>one('.portableStat') && !one('#buttons .primary')?.disabled,'independent preview')
  if (!one('.portableChange').textContent.includes('桌面核对')) throw Error('Missing work in inventory')
  press('创建独立副本')
  await wait(()=>!get('dialog').open && document.querySelectorAll('.tab').length===tabs+1,'independent copy')
  click('workHub')
  await wait(()=>one('.scopeSummary')?.textContent.includes('赤灯'),'independent scope')
  press('返回画布')
  await wait(()=>!get('dialog').open,'exit independent world')
}

;(async function runSmoke() {
  const get = id => document.getElementById(id)
  const click = id => get(id).click()
  async function wait(ok, message) {
    for (let i = 0; i < 80; i++) {
      if (ok()) return
      await new Promise(resolve => setTimeout(resolve, 50))
    }
    throw new Error(message + get('formError').textContent + get('toast').textContent)
  }
  const send = () => get('form').requestSubmit()
  const start = performance.now()
  await checkSetup(get,click,wait)
  await wait(() => get('demo'), 'Load test world')
  click('demo')
  send()
  await wait(() => document.querySelectorAll('.node').length === 3, 'create')
  await checkLocalAgent(get,click,wait)
  await checkDshPreview(get,click,wait)
  await checkToolPreview(get,click,wait)
  const draft = get('draft')
  draft.value = '城防队'
  draft.dispatchEvent(new InputEvent('input'))
  draft.dispatchEvent(new KeyboardEvent('keydown', { key:'Enter', isComposing:true }))
  if (document.querySelectorAll('.node').length !== 3) throw new Error('composition')
  click('submit')
  await wait(() => document.querySelectorAll('.node').length === 4, 'add')
  if (get('undo').textContent !== '撤销' || get('redo').textContent !== '重做') throw new Error('labels')
  click('undo')
  await wait(() => document.querySelectorAll('.node').length === 3, 'undo')
  click('redo')
  await wait(() => document.querySelectorAll('.node').length === 4, 'redo')
  click('history')
  await wait(() => get('dialog').open, 'history')
  get('fields').querySelector('button').click()
  await wait(() => get('fields').children.length > 2, 'checkpoint')
  click('dismiss')
  click('home')
  await wait(() => document.querySelector('.tile'), 'home')
  document.querySelector('.tile .open').click()
  await wait(() => !get('editor').hidden, 'reopen')
  click('focus')
  await wait(() => get('saved').textContent === '已保存', 'view save')
  await checkCanvasHistory(get,click,wait)
  await checkDroppedImage(get,click,wait)
  await checkDeleteMenu(get, wait)
  await checkReplyDialogs(get,click,wait)
  await checkMaterials(get, wait)
  await checkTask(get, wait)
  click('dismiss')
  window.smokeResult = 'DROP'
  await wait(() => get('worldName').textContent === '云渡测试 · 恢复副本','drop')
  if (get('draft').value !== '潮汐待查' || document.querySelectorAll('.tab').length < 2)
    throw new Error('drop state')
  click('markdown')
  if (!document.querySelector('.mdBox pre').textContent.includes('北岸商会')) throw new Error('markdown')
  click('dismiss')
  await wait(()=>!get('dialog').open,'exit markdown')
  await checkIndependentWorld(get,click,wait)
  return 'PASS ' + Math.round(performance.now() - start) + 'ms T44 T45'
})().then(value => { window.smokeResult = value }, e => { window.smokeResult = e.stack || e.message })
