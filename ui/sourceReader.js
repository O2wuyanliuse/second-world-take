// Parse user-selected bytes only. Markup, embedded actions and instructions are never executed.
import { fileSnapshot, readImage } from './images.js'

export const encodings = ['utf-8','gb18030','big5','utf-16le','utf-16be','windows-1252']
export const categories = ['正文','资料','作者口述','讨论','草案','封版','对外稿','旧稿','图片']
const numeral = '[〇零一二三四五六七八九十百千万两0-9]+'
const chapter = new RegExp('第' + numeral + '[章回节幕篇]|序章|楔子|尾声|番外')
const volume = new RegExp('第' + numeral + '卷')

export function suggest(path) {
  const parts = path.split('/')
  const name = parts.pop().replace(/\.[^.]+$/,'')
  const edition = name.match(/v\d+(?:\.\d+)*|第[一二三四五六七八九十0-9]+版|初稿|修订稿|定稿|旧稿|草案|封版/i)
  const category = categories.slice(2).find(c => path.includes(c))
  const fallback = /\.(jpg|jpeg|png|webp)$/i.test(path) ? '图片' : '正文'
  return {
    work:(parts[0] || '').slice(0,160), volume:path.match(volume)?.[0] || '',
    chapter:(name.match(chapter)?.[0] || name).slice(0,160),
    category:category || (/资料|设定|笔记/.test(path) ? '资料' : fallback), edition:edition?.[0] || ''
  }
}

function guess(bytes) {
  if (bytes[0] === 255 && bytes[1] === 254) return 'utf-16le'
  if (bytes[0] === 254 && bytes[1] === 255) return 'utf-16be'
  try {
    new TextDecoder('utf-8',{ fatal:true }).decode(bytes)
    return 'utf-8'
  } catch {
    // Chinese legacy files are common. Display the guess and always allow manual correction.
    return 'gb18030'
  }
}

function lines(bytes, encoding, format) {
  const text = new TextDecoder(encoding).decode(bytes)
  if (text.length > 2000000) throw new Error('正文超过 200 万字符。')
  if (text.includes('\u0000')) throw new Error('可能是二进制或编码不符，请更换编码。')
  const blocks = []
  let fence = ''
  for (const [i, line] of text.split(/\r\n?|\n/).entries()) {
    if (!line.trim()) continue
    let kind = '正文'
    if (format === 'MD') {
      const marker = line.match(/^\s{0,3}(\x60{3,}|~{3,})/)?.[1]
      if (marker || fence) {
        kind = '代码'
        if (!fence) fence = marker
        else if (marker?.startsWith(fence)) fence = ''
      } else {
        const level = line.match(/^ {0,3}(#{1,6})(?:\s|$)/)?.[1].length
        if (level) kind = '标题 ' + level
        else if (/^\s*>\s?/.test(line)) kind = '引用'
        else if (/^\s*(?:[-*+]|\d+\.)\s/.test(line)) kind = '列表'
      }
    } else if (line.length < 80 && (line.trim().search(chapter) === 0 || line.trim().search(volume) === 0)) {
      kind = '章节'
    }
    blocks.push({ at:'行 ' + (i+1), kind, text:line })
    if (blocks.length > 50000) throw new Error('正文超过 5 万段。')
  }
  return blocks
}

function pageLines(items) {
  const rows = []
  let line = '', y
  for (const item of items) {
    if (typeof item.str !== 'string') continue
    const next = item.transform[5]
    if (line && Math.abs(next-y) > Math.max(2,item.height/2)) {
      rows.push(line)
      line = ''
    }
    y = next
    line += item.str
    if (item.hasEOL) {
      rows.push(line)
      line = ''
    }
  }
  if (line) rows.push(line)
  return rows.filter(s => s.trim())
}

async function pdfBlocks(bytes) {
  const pdf = await import('./pdfjs/build/pdf.min.js')
  pdf.GlobalWorkerOptions.workerSrc = new URL('./pdfjs/build/pdf.worker.min.js',import.meta.url).href
  const task = pdf.getDocument({
    data:bytes, isEvalSupported:false, useWasm:false, disableFontFace:true, useWorkerFetch:true,
    standardFontDataUrl:new URL('./pdfjs/standard_fonts/',import.meta.url).href,
    cMapUrl:new URL('./pdfjs/cmaps/',import.meta.url).href, cMapPacked:true, verbosity:0
  })
  const blocks = []
  let total = 0
  try {
    const doc = await task.promise
    for (let n=1; n<=doc.numPages; n++) {
      const page = await doc.getPage(n)
      const rows = pageLines((await page.getTextContent()).items)
      if (!rows.length) blocks.push({ at:'页 ' + n, kind:'待提取', text:'本页未检测到可提取文字，可能是扫描页或空白页。' })
      rows.forEach((text,i) => {
        total += text.length
        blocks.push({ at:'页 ' + n + ' · 段 ' + (i+1), kind:'正文', text })
      })
      page.cleanup()
      if (blocks.length > 50000 || total > 2000000) throw new Error('PDF 超过 5 万段或 200 万字符。')
    }
    return blocks
  } catch (e) {
    if (e.name === 'PasswordException') throw new Error('PDF 需要密码，请提供可直接阅读的副本。')
    if (e.name === 'InvalidPDFException') throw new Error('PDF 损坏或格式无效。')
    throw e
  } finally { await task.destroy() }
}

export function isText(format) {
  return format === 'TXT' || format === 'MD'
}

export async function extract(row, rpc) {
  const { file } = row
  if (!file.size || file.size > 12*1024*1024) throw new Error('空文件或单份超过 12 MiB。')
  const ext = file.name.split('.').pop().toUpperCase()
  const format = ({ JPG:'JPEG', MARKDOWN:'MD' })[ext] || ext
  row.format = format
  const image = ['JPEG','PNG','WEBP'].includes(format)
  if (!image && !isText(format) && !['DOCX','PDF'].includes(format))
    throw new Error('暂不支持此类型。')
  const bytes = image ? null : new Uint8Array(await file.arrayBuffer())
  const { asset } = image ? await readImage(file) : await fileSnapshot(bytes)
  const encoding = isText(format) ? row.encoding || guess(bytes) : '原件'
  row.encoding = encoding
  let blocks = []
  if (isText(format)) blocks = lines(bytes,encoding,format)
  if (format === 'DOCX') {
    try { blocks = await rpc('docx',{ content:asset.content }) }
    catch (e) { throw new Error('DOCX 无法读取，请检查文件或另存副本。' + e.message) }
  }
  if (format === 'PDF') blocks = await pdfBlocks(bytes)
  if (!blocks.length && !image) throw new Error('没有找到可读正文。')
  return { ...asset, format, encoding, blocks, key:asset.hash + '/' + format + '/' + encoding }
}

export function status(asset) {
  if (!asset.blocks.length) return '图片原件'
  const pending = asset.blocks.filter(b => b.kind === '待提取').length
  if (pending) return pending + ' 页待提取'
  if (asset.blocks.some(b => b.text.includes('\ufffd'))) return '请核对编码'
  return asset.blocks.length + ' 段'
}
