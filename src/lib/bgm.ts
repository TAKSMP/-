// =============================================================
//  BGM（ちょうむしポイントと おなじ しくみ）
// -------------------------------------------------------------
//  ・Web Audio で つなぎめなく くりかえす（mp3 の まえと うしろの むおんは けずって ループ）
//  ・ブラウザの きまりで、さいしょに 画面を タップしてから ながれる
//  ・きりかえは ふわっと フェード／アプリが うしろに いく あいだは とめる
//  ・おとの オン／オフは きかいごとに おぼえる
// =============================================================
export type Bgm = 'sugoroku' | null

const FILES: Record<Exclude<Bgm, null>, string> = {
  sugoroku: 'audio/sugoroku-bgm.mp3', // Counting Stars Together（すごろくの マップを すすむ あいだ）
}
const BGM_VOLUME = 0.45
const FADE = 0.35
const MUTE_KEY = 'chomushi.bgm.muted'

let ctx: AudioContext | null = null
let master: GainNode | null = null
const buffers = new Map<string, AudioBuffer>()
const loading = new Map<string, Promise<AudioBuffer | null>>()
let wanted: Bgm = null
let current: { name: Bgm; src: AudioBufferSourceNode; gain: GainNode; at: number; from: number; ls: number; le: number } | null = null
// とめた ところから つづきを ながす（きょくごとに おぼえる）
const resumeAt = new Map<string, number>()
let muted = (() => {
  try {
    return localStorage.getItem(MUTE_KEY) === '1'
  } catch {
    return false
  }
})()
const listeners = new Set<(m: boolean) => void>()
const url = (p: string) => new URL(p, new URL(import.meta.env.BASE_URL, document.baseURI)).href

function ensureCtx(): AudioContext | null {
  if (ctx) return ctx
  const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  if (!AC) return null
  ctx = new AC()
  master = ctx.createGain()
  master.gain.value = muted ? 0 : 1
  master.connect(ctx.destination)
  return ctx
}

function load(name: Exclude<Bgm, null>): Promise<AudioBuffer | null> {
  const c = ensureCtx()
  if (!c) return Promise.resolve(null)
  const hit = buffers.get(name)
  if (hit) return Promise.resolve(hit)
  let p = loading.get(name)
  if (!p) {
    p = fetch(url(FILES[name]))
      .then((r) => r.arrayBuffer())
      .then((ab) => new Promise<AudioBuffer>((res, rej) => c.decodeAudioData(ab, res, rej)))
      .then((b) => {
        buffers.set(name, b)
        return b
      })
      .catch(() => {
        loading.delete(name)
        return null
      })
    loading.set(name, p)
  }
  return p
}

// mp3 の まえと うしろの むおんを けずって、つなぎめを なくす
function loopPoints(b: AudioBuffer): [number, number] {
  const d = b.getChannelData(0)
  const th = 1e-4
  let s = 0
  while (s < d.length && Math.abs(d[s]) < th) s++
  let e = d.length - 1
  while (e > s && Math.abs(d[e]) < th) e--
  if (e - s < b.sampleRate) return [0, b.duration]
  return [s / b.sampleRate, (e + 1) / b.sampleRate]
}

let unlocked = false
function unlock() {
  const c = ensureCtx()
  if (!c) return
  if (c.state === 'suspended' && document.visibilityState === 'visible') void c.resume()
  if (!unlocked) {
    unlocked = true
    // iOS：むおんを 1かい ならして ロックを はずす
    const s = c.createBufferSource()
    s.buffer = c.createBuffer(1, 1, 22050)
    s.connect(c.destination)
    s.start(0)
    void apply()
  }
}

async function apply() {
  const c = ensureCtx()
  if (!c || !master || !unlocked) return
  const name = wanted
  if (current?.name === name) return
  if (current) {
    const old = current
    current = null
    const t = c.currentTime
    const len = old.le - old.ls
    if (old.name && len > 0) resumeAt.set(old.name, (old.from - old.ls + (t - old.at)) % len)
    old.gain.gain.cancelScheduledValues(t)
    old.gain.gain.setValueAtTime(old.gain.gain.value, t)
    old.gain.gain.linearRampToValueAtTime(0, t + FADE)
    old.src.stop(t + FADE + 0.05)
  }
  if (!name) return
  const buf = await load(name)
  if (!buf || wanted !== name || (current as { name: Bgm } | null)?.name === name) return
  const src = c.createBufferSource()
  src.buffer = buf
  src.loop = true
  const [ls, le] = loopPoints(buf)
  src.loopStart = ls
  src.loopEnd = le
  const gain = c.createGain()
  const t = c.currentTime
  gain.gain.setValueAtTime(0, t)
  gain.gain.linearRampToValueAtTime(BGM_VOLUME, t + FADE)
  src.connect(gain).connect(master)
  const from = ls + (resumeAt.get(name) ?? 0)
  src.start(t, from)
  current = { name, src, gain, at: t, from, ls, le }
}

export function setBgm(name: Bgm) {
  wanted = name
  // さきに よみこんで おく（タップの まえでも ダウンロードだけ はじめる）
  if (name && unlocked) void load(name)
  void apply()
}
export function isBgmMuted() {
  return muted
}
export function setBgmMuted(m: boolean) {
  muted = m
  try {
    localStorage.setItem(MUTE_KEY, m ? '1' : '0')
  } catch {
    // ほぞん できなくても あそべる
  }
  if (ctx && master) master.gain.setTargetAtTime(m ? 0 : 1, ctx.currentTime, 0.05)
  listeners.forEach((f) => f(m))
}
export function onBgmMutedChange(f: (m: boolean) => void) {
  listeners.add(f)
  return () => {
    listeners.delete(f)
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('pointerdown', unlock, { capture: true })
  window.addEventListener('keydown', unlock, { capture: true })
  document.addEventListener('visibilitychange', () => {
    if (!ctx) return
    if (document.visibilityState === 'hidden') void ctx.suspend()
    else if (unlocked) void ctx.resume()
  })
  ;(window as unknown as Record<string, unknown>).__chomushiBgm = () => ({
    state: ctx?.state,
    bgm: current?.name ?? null,
    wanted,
    muted,
    loaded: [...buffers.keys()],
  })
}
