// Both reply panels share the native dialog. Each panel keeps its own draft and save policy.
import { $, uid } from './ui.js'

export const live = s => s.box?.isConnected && $('dialog').open && s.api.current()?.id === s.world.id

let releaseGuard = null

export function batchId(prefix) {
  return prefix+'-'+new Date().toISOString().replace(/[-:T]/g,'').slice(0,14)+'-'+uid().slice(0,4)
}

export function guardClose(s,requestClose) {
  if (s.guarded) return
  // Restore the original button before the next panel captures its handler.
  releaseGuard?.()
  s.guarded = true
  const dialog = $('dialog'), close = $('dismiss')
  const previous = close.onclick
  const request = () => requestClose(s)
  const cancel = e => { e.preventDefault(); request() }
  close.onclick = request
  dialog.addEventListener('cancel',cancel)
  const release = () => {
    if (releaseGuard !== release) return
    releaseGuard = null
    if (close.onclick === request) close.onclick = previous
    dialog.removeEventListener('cancel',cancel)
    s.guarded = false
    dialog.removeEventListener('beforetoggle',release)
    dialog.removeEventListener('close',closed)
  }
  // Native close is queued. Ignore it if another dialog has already opened.
  const closed = () => { if (!dialog.open) release() }
  releaseGuard = release
  dialog.addEventListener('beforetoggle',release)
  dialog.addEventListener('close',closed)
  return release
}
