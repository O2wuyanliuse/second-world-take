// Only local UI settings use this fallback. Never use it for edits, authorizations or drafts.
import { notice } from './ui.js'

const deskPrefix = 'swt:desk:v2:'
const temporary = new Map()

export function readPref(key) {
  if (temporary.has(key)) return temporary.get(key)
  try {
    return localStorage.getItem(key)
  } catch {
    return null // Unavailable preferences can't prevent opening a world.
  }
}

export function remember(key, value) {
  try {
    localStorage.setItem(key, value)
    temporary.delete(key)
    return true
  } catch {
    temporary.set(key, value)
    notice('无法写入本机偏好，本次运行仍可使用。', true)
    return false
  }
}

export const recall = key => readPref(deskPrefix + key)
export const keep = (key, value) => remember(deskPrefix + key, value)
