// The editor records author knowledge. The chapter preview builds a separate, limited DOM.
import { $, button, el, modal, uid } from './ui.js'

export const kinds = ['未分类','叙述','角色发言','角色认知','转述','作者设定','推论']

function input(box,label,value='',options=null,hint='',max=160) {
  const wrap = el('label',label)
  const field = el(options ? 'select' : max>160 ? 'textarea' : 'input')
  field.setAttribute('aria-label',label)
  if (options) field.append(...options.map(t=>new Option(t,t)))
  else {
    field.placeholder = hint
    field.maxLength = max
  }
  field.value = value ?? ''
  wrap.append(field)
  box.append(wrap)
  return field
}

function group(box,title) {
  const part = el('section','','layerGroup')
  part.append(el('strong',title))
  box.append(part)
  return part
}

function attribution(box,old) {
  const actors = group(box,'归属与认知')
  const fields = {
    kind:input(actors,'说法身份',old.kind || kinds[0],kinds),
    actor:input(actors,'发言或感知者',old.actor,null,'谁说的，或谁看到的'),
    listener:input(actors,'听者',old.listener),
    perspective:input(actors,'认知主体',old.perspective,null,'以下理解与信念属于谁'),
    understanding:input(actors,'理解程度',old.understanding || '未记录',['未记录','未听懂','部分理解','理解']),
    belief:input(actors,'信念',old.belief || '未记录',['未记录','相信','怀疑','不信'])
  }
  const limits = group(box,'依据与适用范围')
  return {...fields,
    truth:input(limits,'内容真值',old.truth || '未知',['未知','明确为真','明确为假']),
    basis:input(limits,'依据',old.basis || '未说明',['未说明','明示','猜测','隐瞒','跨段推断']),
    scope:input(limits,'作品、分支或地点',old.scope,null,'留空表示未知'),
    worldTime:input(limits,'世界时间',old.worldTime,null,'如 灯历十二年春'),
    reveal:input(limits,'首次呈现章次',old.reveal || '',null,'正整数，未知留空'),
    recorder:input(limits,'记录方式',old.recorder || '作者填写',['未记录','作者填写','助手提取','人工校订']),
    batch:input(limits,'记录批次',old.batch),
    reasoning:input(limits,'依据与推论过程',old.reasoning,null,'仅供作者核对，不进入按章预览',2000)}
}

export function editLayer(c,node,submit,back) {
  const box = el('div','','layerEditor')
  const text = input(box,'说法原意',c?.text,null,'只写一条可以独立核对的说法',1000)
  const fields = attribution(box,c?.layer || {})
  fields.reveal.inputMode = 'numeric'
  const toggle = el('label','待复核','layerReview')
  const check = el('input')
  check.type = 'checkbox'
  check.checked = !!c?.layer.review
  toggle.prepend(check)
  box.append(toggle,el('small','说过一句话，不代表内容为真。首次呈现指读者在第几章看到这条说法。'))
  const save = () => {
    const layer = Object.fromEntries(Object.entries(fields).map(([k,f])=>[k,f.value.trim()]))
    if (!text.value.trim() || (layer.reveal && !/^[1-9]\d{0,5}$/.test(layer.reveal))) {
      $('formError').textContent = '请填写说法，首次呈现章次可留空或填 1 至 999999。'
      return
    }
    layer.reveal = Number(layer.reveal)
    layer.review = check.checked
    const id = c?.id || uid()
    submit(g => {
      if (!c) g.claims.push({id,node,evidence:[],decisions:[],layer,text:text.value.trim()})
      else Object.assign(g.claims.find(item=>item.id===id),{layer,text:text.value.trim()})
    },id)
  }
  modal('说法与层次',[box],[button('取消',back),button('保存说法',save,'primary')])
}

export function decide(c,submit,back) {
  const box = el('div','','decisionBox')
  box.append(el('small',c.layer.kind+' · '+c.evidence.length+' 处出处'),el('p',c.text))
  const action = input(box,'作者决定','保留待议',['临时','已采用','否决','保留待议'])
  const note = input(box,'决定说明','',null,'可写下理由或采用范围',1000)
  box.append(el('small','追加一条作者决定，保留此刻的说法和依据。不改变说法身份、内容真值或呈现章次。'))
  const save = () => submit(g=>{
    const item = g.claims.find(t=>t.id===c.id)
    item.decisions.push({action:action.value,note:note.value.trim(),text:item.text,
      layer:structuredClone(item.layer),evidence:structuredClone(item.evidence)})
  },c.id)
  modal('记录作者决定',[box],[button('取消',back),button('记录决定',save,'primary')])
}

function facts(l) {
  const entries = [['发言或感知者',l.actor],['听者',l.listener],['认知主体',l.perspective],
    ['理解程度',l.understanding],['信念',l.belief],['内容真值',l.truth],['依据',l.basis],
    ['范围',l.scope],['世界时间',l.worldTime],['首次呈现',l.reveal ? '第 '+l.reveal+' 章' : '未知'],
    ['记录方式',l.recorder],['批次',l.batch],['推论过程',l.reasoning]]
  const grid = el('div','','layerFacts')
  for (const [name,value] of entries) {
    if (!value || value==='未记录') continue
    const field = el('div')
    field.append(el('small',name),el('span',value))
    if (name==='推论过程') field.style.gridColumn='1/-1'
    grid.append(field)
  }
  return grid
}

export function summary(c,source) {
  const l = c.layer
  const tag = el('div','','layerTags')
  tag.append(el('b',l.kind),el('span',c.evidence.length ? '出处 '+c.evidence.length : '暂无证据'),
    el('span','内容'+l.truth),el('span',l.reveal ? '第 '+l.reveal+' 章呈现' : '呈现未知'))
  if (l.review) tag.append(el('em','待复核'))
  const detail = el('details','','layerDetails')
  const last = c.decisions.at(-1)
  const changed = last && (last.text!==c.text || JSON.stringify(last.layer)!==JSON.stringify(l) ||
    JSON.stringify(last.evidence)!==JSON.stringify(c.evidence))
  const decision = last ? ' · '+(changed ? '旧稿' : '作者')+'决定 '+last.action : ''
  detail.append(el('summary','层次与决定记录'+decision),facts(l))
  for (const d of [...c.decisions].reverse()) {
    const row = el('div','','decisionRecord')
    row.append(el('strong',d.action+' · '+d.layer.kind),el('p',d.text),facts(d.layer))
    if (d.note) row.append(el('p','决定说明 · '+d.note))
    for (const a of d.evidence) row.append(button(a.direction+' · '+(a.excerpt || '图片选区'),()=>source(a)))
    detail.append(row)
  }
  return {tag,detail}
}

export function chapterPreview(list,back) {
  const box = el('div','','evClaims chapterView')
  const chapter = input(box,'截至第几章','1')
  chapter.inputMode = 'numeric'
  const body = el('div')
  box.append(el('small','仅预览本节点已呈现的说法。未填章次、作者备注、真值和决定不展示。'),body)
  chapter.oninput = () => {
    body.replaceChildren()
    if (!/^[1-9]\d{0,5}$/.test(chapter.value)) return body.append(el('p','请输入 1 至 999999。'))
    const items = list.filter(c=>c.layer.reveal>0 && c.layer.reveal<=Number(chapter.value))
      .sort((a,b)=>a.layer.reveal-b.layer.reveal)
    if (!items.length) body.append(el('p','截至本章还没有已呈现的说法。'))
    for (const {text,layer} of items) {
      const row = el('section','','evCard')
      row.append(el('small','第 '+layer.reveal+' 章 · '+layer.kind),el('p',text))
      body.append(row)
    }
  }
  chapter.oninput()
  modal('按章预览',[box],[button('返回说法',back)])
}
