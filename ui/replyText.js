// Shared plain-text operations only. Each caller defines its own fields, limits and duplicate key.
export const MAX_TITLE = 100
export const ROUND_MARK = '<<<SWT-ROUNDTRIP>>>'

const normalize = text => String(text ?? '').replace(/\r\n?/g,'\n')
export const clean = text => normalize(String(text ?? '').replace(/\u0000/g,'')).trim()

// The desktop store measures UTF-16 units. Keep both halves of a surrogate pair together.
export function clip(text,max) {
  const s = String(text ?? '')
  if (s.length <= max) return s
  return s.slice(0,/[\uD800-\uDBFF]/.test(s[max-1]) ? max-1 : max)
}

export function selection(raw,start,end,maxText) {
  const text = String(raw ?? '')
  const from = Math.max(0,Math.min(start,end))
  const to = Math.min(text.length,Math.max(start,end))
  const body = clean(text.slice(from,to))
  if (!body) return {ok:false,reason:'empty',problems:['选区为空。']}
  if (body.length > maxText) return {ok:false,reason:'oversize',problems:['选区超过 '+maxText+' 字。']}
  return {ok:true,body,title:clip(body.split('\n')[0],MAX_TITLE) || '手选摘录'}
}

// A field continues until another known header. Keep the first occurrence and count repeats.
function readFields(block,header) {
  const values = new Map()
  const counts = new Map()
  let lines
  for (const line of block.split('\n')) {
    const match = header.exec(line)
    if (match) {
      const key = match[1]
      counts.set(key,(counts.get(key) || 0)+1)
      lines = [line.slice(match[0].length)]
      if (!values.has(key)) values.set(key,lines)
    } else if (lines) lines.push(line)
  }
  const get = key => clean(values.get(key)?.join('\n'))
  const invalid = key => counts.get(key)>1 || (counts.has(key) && !get(key))
  return {get,invalid}
}

export function readGroups(raw,spec,build) {
  const text = normalize(raw)
  const items = [], problems = [], seen = new Set()
  function fail(reason,message) {
    if (message) problems.push(message)
    return {ok:false,reason,[spec.list]:items,problems}
  }
  if (!text.trim()) return fail('empty',spec.input+'为空。')
  if (text.length > spec.limit) return fail('oversize',spec.input+'超过 '+spec.limit+' 字符，未解析。')
  const markers = spec.markers.filter(m => text.includes(m))
  if (markers.length > 1) return fail('damaged','两种提案标记混用，请分次粘贴。')
  if (!markers.length) return fail('free',spec.free)
  const [marker] = markers
  const parts = text.split(marker)
  const header = new RegExp('^\\s*('+spec.fields.join('|')+')\\s*[：:]')
  let duplicates = 0
  for (let i=1; i<parts.length; i+=2) {
    const order = (i+1)/2
    const prefix = '第 '+order+' 组'
    if (i+1 >= parts.length) { problems.push(prefix+'缺少结束标记，已跳过。'); break }
    const {get,invalid} = readFields(parts[i],header)
    const title = get('标题'), body = get('内容')
    if (!title || !body) { problems.push(prefix+'缺少标题或内容，已跳过。'); continue }
    if (title.length > MAX_TITLE) { problems.push(prefix+'标题超过 '+MAX_TITLE+' 字，已跳过。'); continue }
    if (body.length > spec.maxText) { problems.push(prefix+'内容超过 '+spec.maxText+' 字，已跳过。'); continue }
    const {key,item,warnings=[]} = build({title,body,order,get,invalid,marker})
    if (seen.has(key)) {
      duplicates++
      problems.push(prefix+'与前面的'+spec.kind+'重复，已跳过。')
      continue
    }
    seen.add(key)
    items.push(item)
    problems.push(...warnings)
    if (items.length >= spec.maxItems && i+2 < parts.length) {
      problems.push(spec.kind+'超过 '+spec.maxItems+' 条，其余未生成。')
      break
    }
  }
  if (!items.length) return fail('damaged')
  const complete = items.length+duplicates === Math.floor(parts.length/2)
  return {ok:true,reason:'structured',[spec.list]:items,problems,complete}
}
