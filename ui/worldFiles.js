// File exchange and recovery points. Keep the originating world for asynchronous actions.
import { $, el, button, modal, ask, dismiss, notice, dialogSession, dialogTask } from './ui.js'
import { scopeOf } from './contextPack.js'
import { share, diagnostics } from './privacy.js'
import { exportMarkdown } from './markdown.js'
import { key } from './worldSession.js'
import { chooseExchange } from './exchange.js'

export class WorldFiles {
  constructor(ws) {
    this.ws = ws
  }

  bind() {
    document.addEventListener('drop',event => this.backupDrop(event),true)
    $('diagnostics').onclick = () => diagnostics(this.ws.rpc)
    $('import').onclick = () => this.restoreBackup()
    $('importJson').onclick = () => chooseExchange(this.ws)
    $('markdown').onclick = () => {
      if (!this.ws.session.writing) exportMarkdown(this.ws.active,this.ws.rpc,this.ws.studio.edition)
    }
    $('shareCards').onclick = () => {
      const w = this.ws.active
      if (!w || this.ws.session.writing) return
      const picked = scopeOf(w,'selection')
      if (!picked.nodes.length) return notice('请选择要分享的卡片。')
      share(w,this.ws.rpc,picked)
    }
    $('backup').onclick = () => this.backupWorld().catch(this.ws.warn)
    $('history').onclick = () => this.history().catch(this.ws.warn)
  }

  async history() {
    const w = this.ws.active, owner = dialogSession()
    await this.ws.session.flushViews()
    const points = await this.ws.rpc('points',key(w))
    if (this.ws.active !== w || owner !== dialogSession()) return
    const make = button('＋ 创建恢复点',() => dialogTask(
      () => this.ws.session.exclusive(() => this.ws.rpc('checkpoint',key(w)),true),
      () => this.history().catch(this.ws.warn)))
    const list = points.map(p => button(p.label, () => ask(
      '恢复到新副本', p.label + '。当前世界保持不变。', '创建副本',
      async () => this.ws.openWorld(await this.ws.session.exclusive(() => this.ws.rpc('recover',{id:w.id,seq:p.seq}),true)))
    ))
    modal('保存或恢复进度', [make, el('small',points.length ? '选择一个时间点，会另外打开一份世界，当前进度不变。' : '还没有恢复点。大改前先记下当前进度，以后可以从这里另开一份副本。'), ...list])
  }

  async restoreBackup(file = null) {
    if ($('dialog').open) {
      $('formError').textContent = '请先完成或取消当前操作，再拖入 .swt 备份。'
      return
    }
    if (this.ws.session.writing) return notice('正在保存，请稍后再打开备份。')
    try {
      const world = await this.ws.session.exclusive(async () => {
        await this.ws.session.flushViews()
        if (file) notice('正在校验并打开备份…',true)
        return file ? this.ws.rpc('dropBackup',{},file) : this.ws.rpc('import')
      },true)
      if (!world) return
      this.ws.archived = false
      this.ws.openWorld(world)
      notice('已打开恢复副本，原文件保持不变。')
    } catch (e) { this.ws.warn(e) }
  }

  async backupWorld() {
    const w = this.ws.active
    const save = async currentOnly => {
      if (w !== this.ws.active) throw Error('世界已变化，请重新备份。')
      const saved = await this.ws.session.exclusive(async () => {
        await this.ws.session.flushViews()
        return this.ws.rpc(currentOnly ? 'snapshotBackup' : 'backup',key(w))
      },true)
      if (saved) notice(currentOnly ? '当前状态副本已保存并校验，不含撤销历史和恢复点。' : '完整备份已保存并校验。')
      return !!saved
    }
    const {bytes,limit,expanded,historyLimit} = await this.ws.session.exclusive(() => this.ws.rpc('backupEstimate',key(w)),true)
    if (this.ws.active !== w || $('dialog').open) return
    const largeHistory = expanded >= historyLimit * .8
    if (bytes < limit * .8 && !largeHistory) return save(false)
    const choice = button('另存当前状态副本',() => dialogTask(() => save(true),dismiss))
    const full = button('继续完整备份',() => dialogTask(() => save(false),dismiss),'primary')
    modal('备份容量提醒',[
      el('p','历史与资料估算约 '+Math.ceil(bytes/1000000)+' MB。完整备份正文上限为 '+
        limit/1000000+' MB，实际大小以写入校验为准。'+
        (largeHistory ? ' 历史展开约 '+Math.ceil(expanded/1000000)+' MB，限制为 '+historyLimit/1000000+' MB。' : '')),
      el('p','当前状态副本保留当前画布、草稿、推演记录和引用的资料图片，不含撤销历史、重做和恢复点。原库不变。')
    ],[button('取消',dismiss),choice,full])
  }

  backupDrop(event) {
    const files = Array.from(event.dataTransfer.files)
    if (!files.some(f => /\.swt$/i.test(f.name))) return
    if (files.length === 1 && event.dataTransfer.items[0]?.webkitGetAsEntry?.()?.isDirectory) return
    event.stopImmediatePropagation()
    event.preventDefault()
    if (files.length !== 1) return notice('请单独拖入一个 .swt 备份。')
    this.restoreBackup(files[0])
  }
}
