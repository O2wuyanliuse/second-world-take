// Owns the world list, open tabs and their active selection. Writes go through worldSession.
import { $, el, button, tool, notice, edit, modal, ask, dialogSession, dialogTask } from './ui.js'
import { normalizeView, localHeader } from './local.js'
import { createWorldSession, key } from './worldSession.js'
import { refreshBadge } from './discussionReview.js'
import { watchQueue } from './queueRunner.js'
import { fusion, lineage } from './fusion.js'
import { independence } from './independent.js'

function inventory(row) {
  const counts = [row.nodes+' 张卡片',row.links+' 条关系']
  if (row.sources || !row.nodes) counts.push(row.sources ? row.sources+' 份资料' : '未导入资料')
  if (row.works) counts.push(row.works+' 部作品')
  return counts.join('　')
}

export class Workspace {
  constructor({rpc,warn,render,fit,onboarding}) {
    this.rpc = rpc
    this.warn = warn
    this.render = render
    this.fit = fit
    this.onboarding = onboarding
    this.tabs = new Map()
    this.active = null
    this.archived = false
    this.catalog = []
    this.session = createWorldSession({
      current:() => this.active,tabs:this.tabs,rpc,warn,render,
      openWorld:w => this.openWorld(w),drawTabs:() => this.drawTabs()
    })
  }

  bind() {
    this.showUpgrade().catch(this.warn)
    $('fusion').onclick=()=>fusion(this)
    $('lineage').onclick=()=>lineage(this)
    for (const id of ['recent','archived']) $(id).onclick = () => {
      this.archived = id === 'archived'
      $('findWorld').value = ''
      this.drawCards()
    }
    $('home').onclick = () => { this.archived = false; this.home() }
    $('saved').onclick = this.session.retry
    $('quickClock').onclick = () => this.newWorld(undefined,'从年表新建世界','time')
    $('startManuscript').onclick = () => this.newWorld(undefined,'从文稿开始','manuscript')
    $('emptyWork').onclick = () => $('workHub').click()
    $('emptyLibrary').onclick = () => $('materials').click()
    for (const id of ['emptyWork','emptyLibrary']) {
      for (const event of ['pointerdown','dblclick','click']) $(id).addEventListener(event,e=>e.stopPropagation())
    }
    $('findWorld').oninput = () => this.drawCards()
    $('worldName').onclick = () => this.manage(this.active)
    document.querySelectorAll('.create').forEach(b => b.onclick = () => this.newWorld())
    $('draft').oninput = () => {
      this.active.view.draft = $('draft').value
      this.sizeDraft()
      this.session.dirty()
    }
    setInterval(() => {
      if (!this.session.writing) for (const w of this.tabs.values()) this.rpc('tick',key(w)).catch(this.warn)
    },30000)
  }

  async showUpgrade() {
    const info=await this.rpc('upgradeInfo')
    if (!info) return
    const panel=$('upgradeNotice')
    const title=el('strong','资料库已升级 · 格式 '+info.from+' → '+info.to)
    const summary=el('small',info.worlds+' 个世界已保留，升级前备份已校验。')
    const details=el('details')
    details.append(el('summary','查看备份信息'),el('code',info.backup),
      el('p','备份在资料库同一目录。回退时先退出 SWT，用备份的副本在单独的空目录中恢复。请保留现在的资料库。'))
    panel.replaceChildren(title,button('知道了',()=>{panel.hidden=true}),summary,details)
    panel.hidden=false
  }

  async flushClose(reply) {
    if (this.session.writing || $('dialog').open) {
      reply('keepOpen')
      if ($('dialog').open) $('formError').textContent = '请先确认或取消本次编辑，再关闭窗口。'
      else notice('正在写入，请稍后关闭。')
      return
    }
    try {
      await this.session.flushViews()
      reply(this.session.unsaved || this.session.writing || $('dialog').open ? 'keepOpen' : 'flushed')
    } catch (error) {
      reply('keepOpen')
      this.warn(error)
    }
  }

  drawTabs() {
    $('home').classList.toggle('active', !this.active)
    $('tabs').replaceChildren()
    for (const w of this.tabs.values()) {
      const tab = el('div', undefined, w === this.active ? 'tab active' : 'tab')
      const title = button(w.graph.name, () => this.openWorld(w))
      title.title = w.graph.name
      tab.append(title, tool('close', '关闭标签', () => this.closeTab(w)))
      $('tabs').append(tab)
    }
    $('tabs').querySelector('.active')?.scrollIntoView({ block:'nearest', inline:'nearest' })
  }

  async closeTab(w) {
    if (this.session.writing) return
    try {
      await this.session.flushViews()
      if (this.session.writing || this.tabs.get(w.id) !== w || this.session.hasDraft(w.id)) return
      this.tabs.delete(w.id)
      if (this.active === w) {
        const last = [...this.tabs.values()].at(-1)
        if (last) this.openWorld(last)
        else this.home()
      } else this.drawTabs()
    } catch (error) { this.warn(error) }
  }

  sizeDraft() {
    const draft = $('draft')
    draft.style.height = 'auto'
    draft.style.height = draft.scrollHeight + 'px'
  }

  openWorld(w) {
    if (this.session.writing && w.id !== this.active?.id) return
    const changed = this.active?.id !== w.id
    if (changed) this.onSyncWorldChanged?.(w.id)
    this.active = w
    this.tabs.set(w.id, w)
    $('library').hidden = true
    $('editor').hidden = false
    normalizeView(w)
    localHeader(w)
    $('context').hidden = true
    $('undo').disabled = !w.canUndo
    $('redo').disabled = !w.canRedo
    $('draft').value = w.view.draft
    this.session.showCurrent()
    if (changed) {
      refreshBadge(this.rpc,w)
      watchQueue(w.id,this.rpc)
      $('search').value = ''
      $('scope').value = 'all'
    }
    this.sizeDraft()
    this.drawTabs()
    this.render(w)
    this.onboarding?.openWorld(w)
  }

  async home() {
    if (this.session.writing) return
    if (this.active) this.onSyncWorldChanged?.(null)
    this.active = null
    this.studio?.leave()
    this.onboarding?.home()
    // A returning author must not open an obsolete tile while the catalog refreshes.
    $('cards').replaceChildren()
    $('fusion').hidden=$('lineage').hidden=true
    $('empty').hidden = true
    $('editor').hidden = true
    $('library').hidden = false
    this.drawTabs()
    try {
      await this.session.flushViews()
      this.catalog = await this.rpc('catalog')
      this.drawCards()
    } catch (error) { this.warn(error) }
  }

  drawCards() {
    $('recent').classList.toggle('active', !this.archived)
    $('archived').classList.toggle('active', this.archived)
    $('hero').hidden = this.archived
    $('hero').querySelector('.dropHint').textContent = this.catalog.some(w => !w.archived)
      ? '从下方打开已有的世界，也可以把 .swt 备份拖到这里。'
      : '一个世界可以放下整部小说的人物、地点和时间线。内容保存在本机。'
    $('fusion').hidden=this.archived || this.catalog.filter(w=>!w.archived && w.nodes).length<2
    $('lineage').hidden=!this.catalog.some(w=>w.origins?.length)
    $('listTitle').textContent = this.archived ? '已归档' : '我的世界'
    const query = $('findWorld').value.trim().toLowerCase()
    const visible = this.catalog.filter(w => w.archived === this.archived && w.name.toLowerCase().includes(query))
    $('cards').replaceChildren(...visible.map(row => this.tile(row)))
    this.studio?.home(visible)
    $('empty').hidden = visible.length > 0
    const elsewhere = this.catalog.filter(w => w.archived !== this.archived && w.name.toLowerCase().includes(query))
    if (!visible.length && elsewhere.length && (query || !this.archived)) {
      const target = this.archived ? '我的世界' : '已归档'
      const hint = this.archived ? '在「我的世界」里还有匹配的世界。' :
        '世界仍保存在本机。点「已归档」，再点世界封面就能恢复。'
      $('empty').replaceChildren(el('p',hint),button('查看'+target+' · '+elsewhere.length,() => {
        this.archived = !this.archived
        this.drawCards()
      }))
    } else $('empty').textContent = query ? '没有找到匹配的世界' : this.archived
      ? '暂无归档。归档的世界可以随时恢复。' : '还没有故事。新建一个空白世界，或点「从文稿开始」整理已有小说。'
  }

  tile(row) {
    const card = el('div', undefined, 'tile')
    const open = button('', async () => {
      if (this.archived) return this.manage(row)
      try { this.openWorld(this.tabs.get(row.id) || await this.rpc('open', { id:row.id })) }
      catch (error) { this.warn(error) }
    }, 'open')
    const cover = el('span', undefined, 'cover')
    cover.style.filter = 'hue-rotate(' + (parseInt(row.id.slice(0, 2), 16) % 6) * 36 + 'deg)'
    this.studio?.cover(row,cover)
    open.append(cover, el('b', row.name), el('small', inventory(row)))
    open.title = row.name
    card.append(open, tool('more', '管理 ' + row.name, () => this.manage(row), 'more'))
    return card
  }

  manage(row) {
    const name = row.name || row.graph.name
    const rename = button('重命名', () => edit('重命名世界', [['name','世界名称',name]], async data => {
      const name = data.name.trim()
      if (this.active?.id === row.id) return this.session.commit(g => { g.name = name })
      const updated = await this.session.exclusive(async () => {
        const w = this.tabs.get(row.id) || await this.rpc('open',{id:row.id})
        return this.rpc('change',{...key(w),graph:{...w.graph,name},view:w.view})
      },true)
      if (this.tabs.has(row.id)) this.tabs.set(row.id,updated)
      if (!this.active) await this.home()
    }))
    const archive = button(this.archived && !this.active ? '恢复到我的世界' : '归档世界', () => {
      const restore = row.archived
      ask(restore ? '恢复归档' : '归档世界', restore ? '把「'+name+'」放回首页的「我的世界」。' :
        '「'+name+'」会从首页移到「已归档」。卡片、资料和草稿都保留。点已归档的封面可恢复。', restore ? '恢复' : '归档',
        async () => {
          await this.session.exclusive(async () => {
            await this.session.flushViews()
            await this.rpc('archive', { ...key(row), archived:!restore })
          },true)
          this.tabs.delete(row.id)
          this.archived = false
          if (restore) $('findWorld').value = ''
          await this.home()
          notice(restore ? '已恢复「'+name+'」。' : '已归档「'+name+'」。从左侧「已归档」可找回。')
        })
    })
    const actions=row.archived ? [archive] : [rename,archive]
    if (row===this.active && !row.archived) actions.splice(1,0,button('转为独立世界',()=>independence(this)))
    if (row.graph?.origins?.length) actions.unshift(button('查看来源与对象',()=>lineage(this,row)))
    modal(row.name || row.graph.name,actions)
    const target=$('fields').firstChild
    this.rpc('exchangeSource',{id:row.id}).then(source=>{
      if (source && target?.isConnected && $('dialog').open)
        target.after(el('small','导入来源 · '+source.source+' · 修订 '+source.revision))
    }).catch(this.warn)
  }

  chooseManuscript(name, matches) {
    const options = matches.map(row => button('继续导入 · '+inventory(row),async () => {
      if (this.session.writing) return
      await dialogTask(() => this.tabs.get(row.id) || this.rpc('open',{id:row.id}),w => {
        if (this.session.writing) return notice('请等当前操作完成后重试。')
        this.openWorld(w)
        $('materials').click()
      })
    }))
    const again = () => this.newWorld({name,nodes:[],placements:[],links:[]},'从文稿开始','manuscript')
    if (options.length === 1) options[0].classList.add('primary')
    const create = button('另建同名世界',() => dialogTask(
      () => this.createWorld({name,nodes:[],placements:[],links:[]},'manuscript')))
    modal('已有「'+name+'」',[el('p','继续导入会打开已有资料库。另建一份会得到独立的空世界。'),...options],
      [button('返回改名',again),create])
  }

  async createWorld(graph,start) {
    const world = await this.session.exclusive(() => this.rpc('create',{graph}),true)
    this.archived = false
    this.openWorld(world)
    if (graph.nodes.length) this.fit()
    if (start === 'manuscript') {
      $('materials').click()
      return false
    }
    if (start === 'time') {
      this.studio.time.open()
      this.studio.time.book()
      return false
    }
  }

  newWorld(graph = { name:'', nodes:[], placements:[], links:[] }, heading = '新建世界',start = 'canvas') {
    edit(heading, [['name','世界名称',graph.name]], async data => {
      graph.name = data.name.trim()
      if (start === 'manuscript') {
        const owner = dialogSession()
        const rows = await this.rpc('catalog')
        if (dialogSession() !== owner) return false
        const matches = rows.filter(r => !r.archived && r.name === graph.name)
        if (matches.length) return this.chooseManuscript(graph.name,matches)
      }
      return this.createWorld(graph,start)
    })
    if (!graph.nodes.length) {
      const manuscript = start === 'manuscript'
      const message = manuscript
        ? '先建一个世界，再选择小说或笔记。取消选文件会保留这个世界，原文件不会改动。'
        : '把同一个故事的人物、地点和资料放在一个世界里。名字以后可以改。'
      $('fields').prepend(el('small',message))
      const name = $('fields').querySelector('[name=name]')
      name.placeholder = '例如，雾港来信'
      if (manuscript) $('buttons').querySelector('.primary').textContent = '创建并打开资料库'
      name.focus()
    }
  }
}
