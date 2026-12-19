// =============================================================
//  ☁️ クラウドに あずける（あいことばで どの スマホ・パソコンにも もどせる）
// -------------------------------------------------------------
//  ・図鑑・ストーリー（レベル・わざ・なかま）・ポイントなどを まるごと
//    バックアップと おなじ かたち（createBackupJson）で Firebase に あずける
//  ・あいことば（8もじ）を しっている 人だけが よみこめる
//  ・いちど あいことばを つくると、データが かわったら じどうで あずけなおす
//  ・あたらしい データ（latest）と、ようびごとの 7つの コピー（days）を のこすので、
//    まちがえて からっぽで うわがき しても 1しゅうかん ぶんは もどせる
// =============================================================
import { get, ref, update } from 'firebase/database'
import { db, ensureSignedIn } from './firebase'
import { createBackupJson, loadZukan, restoreBackupJson } from './storage'
import type { CaughtBug } from '../types'

const KEY = 'chomushi.cloud.v1'
const ALPHA = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789' // まぎらわしい 0/O・1/I/L は つかわない
const AUTO_MS = 3 * 60 * 1000

export interface CloudInfo {
  code: string // XXXX-XXXX
  lastHash?: string
  lastAt?: number
}

export interface CloudVersion {
  slot: string // 'latest' | 'd0'〜'd6'
  at: number
  count: number
}

export function loadCloud(): CloudInfo | null {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return null
    const v = JSON.parse(raw)
    return v && typeof v.code === 'string' ? v : null
  } catch {
    return null
  }
}
function saveCloud(v: CloudInfo | null) {
  try {
    if (v) localStorage.setItem(KEY, JSON.stringify(v))
    else localStorage.removeItem(KEY)
  } catch {
    /* ほぞん できなくても OK */
  }
}

export function normalizeCode(s: string): string {
  const c = s.toUpperCase().replace(/[^A-Z0-9]/g, '')
  return c.length === 8 ? `${c.slice(0, 4)}-${c.slice(4)}` : ''
}
function newCode(): string {
  const a = new Uint32Array(8)
  crypto.getRandomValues(a)
  const s = Array.from(a, (n) => ALPHA[n % ALPHA.length]).join('')
  return `${s.slice(0, 4)}-${s.slice(4)}`
}
const saveRef = (code: string) => ref(db, `rooms/SAVE-${code.replace('-', '')}`)

function hashText(s: string): string {
  let h = 5381
  for (let i = 0; i < s.length; i += 7) h = ((h << 5) + h + s.charCodeAt(i)) | 0
  return `${s.length}:${h >>> 0}`
}

// いまの データを あずける。かわって いなければ なにも しない（force で かならず）
export async function uploadNow(force = false): Promise<'saved' | 'same' | 'empty' | 'off'> {
  const info = loadCloud()
  if (!info) return 'off'
  const count = loadZukan().length
  // からっぽの 図鑑で うわがき しない（データが きえた スマホから まちがえて あずけない ため）
  if (count === 0) return 'empty'
  const text = createBackupJson()
  const hash = hashText(text)
  if (!force && hash === info.lastHash) return 'same'
  await ensureSignedIn()
  const now = Date.now()
  const day = `d${new Date().getDay()}`
  const entry = { at: now, count, data: text }
  await update(saveRef(info.code), {
    kind: 'save',
    createdAt: now,
    latest: entry,
    [`days/${day}`]: entry,
  })
  saveCloud({ ...info, lastHash: hash, lastAt: now })
  return 'saved'
}

// あいことばを つくって、すぐに あずける
export async function startCloud(): Promise<string> {
  const code = newCode()
  saveCloud({ code })
  await uploadNow(true)
  return code
}

// あずけるのを やめる（クラウドの データは のこる。あいことばを わすれないで）
export function stopCloud() {
  saveCloud(null)
}

// あいことばの クラウドに ある データの いちらん（あたらしい じゅん）
export async function listCloud(codeIn: string): Promise<CloudVersion[]> {
  const code = normalizeCode(codeIn)
  if (!code) throw new Error('あいことばは 8もじ です。')
  await ensureSignedIn()
  const snap = await get(saveRef(code))
  if (!snap.exists()) throw new Error('この あいことばの データは みつかりませんでした。')
  const v = snap.val() as {
    latest?: { at: number; count: number }
    days?: Record<string, { at: number; count: number }>
  }
  const out: CloudVersion[] = []
  if (v.latest) out.push({ slot: 'latest', at: v.latest.at, count: v.latest.count })
  for (const [k, d] of Object.entries(v.days ?? {})) {
    if (v.latest && d.at === v.latest.at) continue
    out.push({ slot: `days/${k}`, at: d.at, count: d.count })
  }
  return out.sort((a, b) => b.at - a.at)
}

// クラウドの データで もどす。そのあとは この あいことばで あずけつづける
export async function restoreFromCloud(codeIn: string, slot = 'latest'): Promise<CaughtBug[]> {
  const code = normalizeCode(codeIn)
  if (!code) throw new Error('あいことばは 8もじ です。')
  await ensureSignedIn()
  const snap = await get(ref(db, `rooms/SAVE-${code.replace('-', '')}/${slot}/data`))
  if (!snap.exists()) throw new Error('この あいことばの データは みつかりませんでした。')
  const text = String(snap.val())
  const bugs = restoreBackupJson(text)
  saveCloud({ code, lastHash: hashText(createBackupJson()), lastAt: Date.now() })
  return bugs
}

// ブラウザに「この データは けさないで」と おねがいする（iPhone の じどう さくじょ たいさく）
export async function askPersist(): Promise<boolean> {
  try {
    if (!navigator.storage?.persist) return false
    if (await navigator.storage.persisted()) return true
    return await navigator.storage.persist()
  } catch {
    return false
  }
}

// アプリを ひらいている あいだ、ときどき（と とじる とき）じどうで あずける
let started = false
export function startAutoCloudSave() {
  if (started) return
  started = true
  const tick = () => {
    uploadNow().catch((e) => console.warn('クラウドに あずけられませんでした', e))
  }
  window.setTimeout(tick, 15000)
  window.setInterval(tick, AUTO_MS)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') tick()
  })
}
