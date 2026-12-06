// =============================================================
//  ちょうむしソリティア（ひとりで あそぶ）
// -------------------------------------------------------------
//  ・ゴルフ      … 7れつ×5まい。だいふだと「目」か「たいりょく」が おなじなら とれる
//  ・クロンダイク … ふつうの ソリティア。れつは「ちがう目」で「たいりょくが おなじか 小さい」
//                   くみふだは 目ごとに「たいりょくが 小さい じゅん」
//  ・ピラミッド  … あわせて ちょうど「もくひょう（2つ）」の どちらかに なる 2まいを とる
//  カードは cards[] の ばんごう（number）で もつ
// =============================================================

export interface SoCard {
  key: string
  name: string
  order: string
  hp: number
}

export type Mode = 'golf' | 'klon' | 'pyr'
export const DEAL_SIZE = 52

export const last = <T>(xs: T[]): T | undefined => xs[xs.length - 1]

function shuffle<T>(xs: T[]): T[] {
  const a = [...xs]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

// -------------------------------------------------------------
//  ゴルフ
// -------------------------------------------------------------
export interface GolfState {
  mode: 'golf'
  cols: number[][]
  stock: number[]
  waste: number[]
}
export function dealGolf(n: number): GolfState {
  const ids = shuffle([...Array(n).keys()])
  const cols: number[][] = Array.from({ length: 7 }, () => [])
  const inCols = Math.min(35, Math.max(0, n - 6))
  for (let i = 0; i < inCols; i++) cols[i % 7].push(ids[i])
  const stock = ids.slice(inCols)
  const waste = stock.length ? [stock.pop() as number] : []
  return { mode: 'golf', cols, stock, waste }
}
export const golfMatch = (a: SoCard, b: SoCard) => a.order === b.order || a.hp === b.hp
export function golfCanTake(st: GolfState, cards: SoCard[], col: number): boolean {
  const c = last(st.cols[col])
  const top = last(st.waste)
  return c !== undefined && top !== undefined && golfMatch(cards[c], cards[top])
}
export function golfTake(st: GolfState, col: number): GolfState {
  const cols = st.cols.map((c) => [...c])
  const c = cols[col].pop() as number
  return { ...st, cols, waste: [...st.waste, c] }
}
export function golfFlip(st: GolfState): GolfState {
  if (!st.stock.length) return st
  const stock = [...st.stock]
  const c = stock.pop() as number
  return { ...st, stock, waste: [...st.waste, c] }
}
export const golfLeft = (st: GolfState) => st.cols.reduce((n, c) => n + c.length, 0)
export function golfStuck(st: GolfState, cards: SoCard[]): boolean {
  return !st.stock.length && st.cols.every((_, i) => !golfCanTake(st, cards, i))
}

// -------------------------------------------------------------
//  クロンダイク
// -------------------------------------------------------------
export const FOUND_GROUPS = ['チョウ目', 'コウチュウ目', 'トンボ目', 'バッタ目', 'その他'] as const
export const foundOf = (c: SoCard): number => {
  const i = FOUND_GROUPS.indexOf(c.order as (typeof FOUND_GROUPS)[number])
  return i >= 0 && i < 4 ? i : 4
}
export interface KCell {
  id: number
  up: boolean
}
export interface KlonState {
  mode: 'klon'
  cols: KCell[][]
  stock: number[]
  waste: number[]
  found: number[][]
}
export function dealKlon(n: number): KlonState {
  const ids = shuffle([...Array(n).keys()])
  const cols: KCell[][] = Array.from({ length: 7 }, () => [])
  let k = 0
  for (let r = 0; r < 7; r++)
    for (let c = r; c < 7; c++) {
      if (k >= ids.length) break
      cols[c].push({ id: ids[k++], up: false })
    }
  for (const col of cols) if (col.length) col[col.length - 1].up = true
  return { mode: 'klon', cols, stock: ids.slice(k), waste: [], found: FOUND_GROUPS.map(() => []) }
}
// a（うごかす カード）を b（れつの いちばん した）の したに おけるか
export const klonFits = (a: SoCard, b: SoCard) => a.order !== b.order && a.hp <= b.hp
// くみふだに あげられるのは、その なかまで まだ のこっている いちばん 小さい たいりょくの カード
export function klonFoundOk(st: KlonState, cards: SoCard[], id: number): boolean {
  const g = foundOf(cards[id])
  const up = new Set(st.found[g])
  let min = Infinity
  for (let i = 0; i < cards.length; i++) if (!up.has(i) && foundOf(cards[i]) === g) min = Math.min(min, cards[i].hp)
  return !up.has(id) && cards[id].hp <= min
}
// うごかせる ばしょ
export type KFrom = { kind: 'waste' } | { kind: 'col'; col: number; row: number } | { kind: 'found'; f: number }
function takeRun(st: KlonState, from: KFrom): number[] {
  if (from.kind === 'waste') return st.waste.length ? [st.waste[st.waste.length - 1]] : []
  if (from.kind === 'found') return st.found[from.f].length ? [st.found[from.f][st.found[from.f].length - 1]] : []
  const col = st.cols[from.col]
  if (!col[from.row]?.up) return []
  return col.slice(from.row).map((x) => x.id)
}
function removeFrom(st: KlonState, from: KFrom): KlonState {
  const s: KlonState = { ...st, cols: st.cols.map((c) => c.map((x) => ({ ...x }))), waste: [...st.waste], found: st.found.map((f) => [...f]) }
  if (from.kind === 'waste') s.waste.pop()
  else if (from.kind === 'found') s.found[from.f].pop()
  else {
    s.cols[from.col] = s.cols[from.col].slice(0, from.row)
    const end = last(s.cols[from.col])
    if (end) end.up = true // うらの カードを めくる
  }
  return s
}
export function klonToFound(st: KlonState, cards: SoCard[], from: KFrom): KlonState | null {
  const run = takeRun(st, from)
  if (run.length !== 1 || from.kind === 'found' || !klonFoundOk(st, cards, run[0])) return null
  const s = removeFrom(st, from)
  s.found[foundOf(cards[run[0]])].push(run[0])
  return s
}
export function klonCanToCol(st: KlonState, cards: SoCard[], from: KFrom, to: number): boolean {
  const run = takeRun(st, from)
  if (!run.length || (from.kind === 'col' && from.col === to)) return false
  const end = last(st.cols[to])
  return !end || klonFits(cards[run[0]], cards[end.id])
}
export function klonToCol(st: KlonState, cards: SoCard[], from: KFrom, to: number): KlonState | null {
  if (!klonCanToCol(st, cards, from, to)) return null
  const run = takeRun(st, from)
  const s = removeFrom(st, from)
  s.cols[to] = [...s.cols[to], ...run.map((id) => ({ id, up: true }))]
  return s
}
// タップ：くみふだ → カードの ある れつ → からの れつ の じゅんに さがす
export function klonAuto(st: KlonState, cards: SoCard[], from: KFrom): KlonState | null {
  const run = takeRun(st, from)
  if (!run.length) return null
  if (run.length === 1 && from.kind !== 'found') {
    const s = klonToFound(st, cards, from)
    if (s) return s
  }
  const order = [...Array(7).keys()].sort((a, b) => Number(!st.cols[a].length) - Number(!st.cols[b].length))
  for (const to of order) {
    // まるごと からの れつに うごかすだけ（いみが ない）は しない
    if (!st.cols[to].length && from.kind === 'col' && from.row === 0) continue
    const s = klonToCol(st, cards, from, to)
    if (s) return s
  }
  return null
}
export function klonFlip(st: KlonState): KlonState {
  if (st.stock.length) {
    const stock = [...st.stock]
    const c = stock.pop() as number
    return { ...st, stock, waste: [...st.waste, c] }
  }
  // やまふだが なくなったら すてふだを もどす
  return { ...st, stock: [...st.waste].reverse(), waste: [] }
}
export const klonDone = (st: KlonState) => st.cols.every((c) => !c.length) && !st.stock.length && !st.waste.length
export const klonInFound = (st: KlonState) => st.found.reduce((n, f) => n + f.length, 0)
// もう やくに たつ うごきが なさそう（めくっても むだ）。めやすの おしらせ だけに つかう
export function klonStuck(st: KlonState, cards: SoCard[]): boolean {
  for (let c = 0; c < 7; c++) {
    const col = st.cols[c]
    for (let r = 0; r < col.length; r++) {
      if (!col[r].up) continue
      const from: KFrom = { kind: 'col', col: c, row: r }
      if (r === col.length - 1 && klonFoundOk(st, cards, col[r].id)) return false
      const opens = r > 0 && !col[r - 1].up // うらの カードが めくれる
      for (let to = 0; to < 7; to++) {
        if (to === c) continue
        const empty = !st.cols[to].length
        if (r === 0 && empty) continue
        if ((opens || (r === 0 && !empty)) && klonCanToCol(st, cards, from, to)) return false
      }
    }
  }
  for (const id of [...st.stock, ...st.waste]) {
    if (klonFoundOk(st, cards, id)) return false
    for (let to = 0; to < 7; to++) {
      const end = last(st.cols[to])
      if (!end || klonFits(cards[id], cards[end.id])) return false
    }
  }
  return true
}

// -------------------------------------------------------------
//  ピラミッド
// -------------------------------------------------------------
export const PYR_ROWS = 7
export const PYR_SIZE = (PYR_ROWS * (PYR_ROWS + 1)) / 2 // 28
export const PYR_PASSES = 3 // やまふだを まわせる かいすう
export const pyrIndex = (r: number, i: number) => (r * (r + 1)) / 2 + i
export interface PyrState {
  mode: 'pyr'
  pyr: (number | null)[]
  stock: number[]
  waste: number[]
  pass: number // いま なんかいめ（1から）
  targets: number[] // あわせて この かず（どれか）なら とれる
  solo: number // この たいりょくは 1まいで とれる
}
// デッキで くみに なりやすい ごうけい 2つを もくひょうに する
export function pyrRule(cards: SoCard[]): { targets: number[]; solo: number } {
  const cnt = new Map<number, number>()
  for (const c of cards) cnt.set(c.hp, (cnt.get(c.hp) ?? 0) + 1)
  const hps = [...cnt.keys()].sort((a, b) => a - b)
  const solo = last(hps) ?? 100
  const pairs = new Map<number, number>()
  for (let i = 0; i < hps.length; i++)
    for (let j = i; j < hps.length; j++) {
      const a = hps[i]
      const b = hps[j]
      if (a === solo || b === solo) continue
      const n = a === b ? ((cnt.get(a) ?? 0) * ((cnt.get(a) ?? 0) - 1)) / 2 : (cnt.get(a) ?? 0) * (cnt.get(b) ?? 0)
      pairs.set(a + b, (pairs.get(a + b) ?? 0) + n)
    }
  const targets = [...pairs.entries()]
    .sort((a, b) => b[1] - a[1] || a[0] - b[0])
    .slice(0, 2)
    .map(([s]) => s)
    .sort((a, b) => a - b)
  return { targets: targets.length ? targets : [160], solo }
}
export function dealPyr(cards: SoCard[]): PyrState {
  const ids = shuffle([...Array(cards.length).keys()])
  const { targets, solo } = pyrRule(cards)
  const pyr: (number | null)[] = ids.slice(0, PYR_SIZE)
  while (pyr.length < PYR_SIZE) pyr.push(null)
  return { mode: 'pyr', pyr, stock: ids.slice(PYR_SIZE), waste: [], pass: 1, targets, solo }
}
export function pyrFree(st: PyrState, k: number): boolean {
  if (st.pyr[k] === null) return false
  let r = 0
  while (pyrIndex(r + 1, 0) <= k) r++
  if (r === PYR_ROWS - 1) return true
  const i = k - pyrIndex(r, 0)
  return st.pyr[pyrIndex(r + 1, i)] === null && st.pyr[pyrIndex(r + 1, i + 1)] === null
}
// えらべる カード：'p:ばんごう'（ピラミッド） か 'w'（すてふだの うえ）
export type PSel = { kind: 'p'; k: number } | { kind: 'w' }
export const pyrCardOf = (st: PyrState, s: PSel): number | undefined => (s.kind === 'p' ? (st.pyr[s.k] ?? undefined) : last(st.waste))
export function pyrRemove(st: PyrState, sels: PSel[]): PyrState {
  const pyr = [...st.pyr]
  const waste = [...st.waste]
  // すてふだは うえから 1まいだけ
  for (const s of sels) if (s.kind === 'p') pyr[s.k] = null
  if (sels.some((s) => s.kind === 'w')) waste.pop()
  return { ...st, pyr, waste }
}
export function pyrFlip(st: PyrState): PyrState {
  if (st.stock.length) {
    const stock = [...st.stock]
    const c = stock.pop() as number
    return { ...st, stock, waste: [...st.waste, c] }
  }
  if (st.pass >= PYR_PASSES || !st.waste.length) return st
  return { ...st, stock: [...st.waste].reverse(), waste: [], pass: st.pass + 1 }
}
export const pyrLeft = (st: PyrState) => st.pyr.filter((x) => x !== null).length
export function pyrStuck(st: PyrState, cards: SoCard[]): boolean {
  if (st.stock.length || (st.pass < PYR_PASSES && st.waste.length)) return false
  const free: number[] = []
  st.pyr.forEach((x, k) => x !== null && pyrFree(st, k) && free.push(x))
  const w = last(st.waste)
  if (w !== undefined) free.push(w)
  if (free.some((x) => cards[x].hp === st.solo)) return false
  for (let i = 0; i < free.length; i++)
    for (let j = i + 1; j < free.length; j++) if (st.targets.includes(cards[free[i]].hp + cards[free[j]].hp)) return false
  // ピラミッドの したの 2まいが かさなっている ときも（したが とれれば うえが あく）
  return true
}

export type SolState = GolfState | KlonState | PyrState
