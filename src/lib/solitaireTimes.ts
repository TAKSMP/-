// =============================================================
//  ちょうむしソリティアの タイムアタック きろく
//  ・ゲーム（ゴルフ／クロンダイク／ピラミッド）ごとに はやい じゅんで 10こ まで のこす
//  ・この たんまつの localStorage に ほぞん
// =============================================================
export const SOLITAIRE_TIMES_KEY = 'chomushi.solitaire-times.v1'
export const RANK_MAX = 10

export interface TimeRecord {
  ms: number
  at: number // クリアした ひ（Date.now）
}

type Saved = Record<string, TimeRecord[]>

function load(): Saved {
  try {
    const raw = localStorage.getItem(SOLITAIRE_TIMES_KEY)
    const d = raw ? JSON.parse(raw) : {}
    return d && typeof d === 'object' ? (d as Saved) : {}
  } catch {
    return {}
  }
}

export function loadTimes(mode: string): TimeRecord[] {
  const list = load()[mode]
  return Array.isArray(list)
    ? list.filter((r) => r && typeof r.ms === 'number' && r.ms > 0).sort((a, b) => a.ms - b.ms).slice(0, RANK_MAX)
    : []
}

// きろくを たして、ランキングと この かいの じゅんい（0 から。10いない に はいらなければ -1）を かえす
export function addTime(mode: string, ms: number): { list: TimeRecord[]; rank: number; rec: TimeRecord } {
  const rec: TimeRecord = { ms, at: Date.now() }
  const list = [...loadTimes(mode), rec].sort((a, b) => a.ms - b.ms).slice(0, RANK_MAX)
  const all = load()
  all[mode] = list
  try {
    localStorage.setItem(SOLITAIRE_TIMES_KEY, JSON.stringify(all))
  } catch (e) {
    console.warn('ソリティアの きろくの ほぞんに しっぱい', e)
  }
  return { list, rank: list.indexOf(rec), rec }
}

// 1:23.4 の かたち
export function fmtTime(ms: number): string {
  const t = Math.floor(ms / 100)
  const m = Math.floor(t / 600)
  const s = Math.floor((t % 600) / 10)
  return `${m}:${String(s).padStart(2, '0')}.${t % 10}`
}
