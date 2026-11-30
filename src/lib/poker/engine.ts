// =============================================================
//  ちょうむしポーカー（カードバトルの カードで あそぶ ポーカー）
// -------------------------------------------------------------
//  ・1人 5まい。いらない カードを えらんで こうかん（1かい か 2かい：さいしょに えらぶ）
//  ・みんな いっせいに こうかんして、ぜんいん「これで しょうぶ」したら 見せあう
//  ・目（もく）＝トランプの マーク、たいりょく＝すうじ。かけ（チップ）は なし
//  ・3ラウンド しょうぶ。いちばん かった ひとが ゆうしょう
//  ・おなじ やく どうしは たいりょくの ごうけい → レアの おおさで くらべる
// =============================================================
import type { Card, Tier } from '../cardGame/cards'

export interface PKCard extends Card {
  p?: number // しゃしんの ばんごう（つうしん よう）
}

export interface PKPlayer {
  id: string
  name: string
  cpu?: boolean
}

export type PKPhase = 'exchange' | 'show' | 'over'

export interface PKShow {
  pid: string
  hand: number[]
  rank: number
  sum: number
  rare: number
}

export interface PKState {
  players: PKPlayer[]
  hands: Record<string, number[]>
  pile: number[]
  discard: number[]
  exchanges: number // 1ラウンドで こうかん できる かいすう（1 か 2）
  used: Record<string, number> // この ラウンドで こうかんした かいすう
  done: Record<string, boolean> // 「これで しょうぶ」した
  round: number
  rounds: number
  wins: Record<string, number>
  phase: PKPhase
  show?: PKShow[] // 見せあい（つよい じゅん）
  roundWinners?: string[]
  champions?: string[]
  order?: string[] // この デッキでの やくの つよさ（よわい → つよい）
  seq: number
  seed: number
}

export type PKAction =
  | { type: 'swap'; cards: number[] } // えらんだ カードを こうかん
  | { type: 'stay' } // これで いく（しょうぶ）
  | { type: 'next' } // つぎの ラウンドへ（見せあいの あと）

export const HAND_SIZE = 5
export const ROUNDS = 3
export const MAX_PLAYERS = 4

// -------------------------------------------------------------
//  やく（よわい → つよい）
// -------------------------------------------------------------
export interface Role {
  rank: number
  key: string
  emoji: string
  name: string
  how: string
}
// つよさは「くばった 5まいで その やくに なる かくりつ」の ひくい じゅん（でにくい ほど つよい）
export const ROLES: Role[] = [
  { rank: 1, key: 'nashi', emoji: '🍃', name: 'やくなし', how: 'なにも そろっていない' },
  { rank: 2, key: 'futago', emoji: '👫', name: 'ふたご', how: 'おなじ たいりょくが 2まい' },
  { rank: 3, key: 'futago2', emoji: '👯', name: 'ふたご×2', how: 'おなじ たいりょくの 2まいくみが 2つ' },
  { rank: 4, key: 'mitsugo', emoji: '💪', name: 'みつご', how: 'おなじ たいりょくが 3まい' },
  { rank: 5, key: 'ouchi', emoji: '🏠', name: 'おうち', how: 'おなじ 目 3まい ＋ べつの おなじ 目 2まい' },
  { rank: 6, key: 'otomodachi', emoji: '🤝', name: 'おともだち', how: '5まいが ぜんぶ ちがう 目' },
  { rank: 7, key: 'kaidan', emoji: '🪜', name: 'たいりょくかいだん', how: 'たいりょくが 5だんの かいだん（れい：60・65・70・75・80）' },
  { rank: 8, key: 'mitsugoFutago', emoji: '🎎', name: 'みつご×ふたご', how: 'おなじ たいりょく 3まい ＋ べつの おなじ たいりょく 2まい' },
  { rank: 9, key: 'yotsugo', emoji: '🍀', name: 'よつご', how: 'おなじ たいりょくが 4まい' },
  { rank: 10, key: 'gokyoudai', emoji: '🌈', name: 'ごきょうだい', how: 'おなじ 目が 5まい' },
  { rank: 11, key: 'hp400', emoji: '💯', name: 'たいりょく400', how: '5まいの たいりょくを たすと ちょうど 400' },
  { rank: 12, key: 'royal', emoji: '👑', name: 'ちょうむしロイヤル', how: 'おなじ 目 5まいで、たいりょくが かいだん' },
  { rank: 13, key: 'shijimiAwase', emoji: '🦋', name: 'シジミあわせ', how: 'シジミチョウを 5まい（おなじ しゅるいでも いい）' },
  {
    rank: 14,
    key: 'koganeAwase',
    emoji: '🪲',
    name: 'コガネあわせ',
    how: 'コガネムシの なかま（コガネムシ科）を 5まい（おなじ しゅるいでも いい）',
  },
  { rank: 15, key: 'hp300', emoji: '🎯', name: 'たいりょく300', how: '5まいの たいりょくを たすと ちょうど 300' },
  { rank: 16, key: 'shijimiKyoudai', emoji: '💙', name: 'シジミきょうだい', how: 'ちがう しゅるいの シジミチョウを 5まい' },
  { rank: 17, key: 'koganeKyoudai', emoji: '✨', name: 'コガネきょうだい', how: 'ちがう しゅるいの コガネムシの なかまを 5まい' },
  // とくべつ：この 1まいが あれば それだけで あがり。いつでも いちばん つよい
  {
    rank: 18,
    key: 'choumushiOne',
    emoji: '🐝',
    name: 'ちょうむしワン',
    how: 'かふんだんごミツバチが てふだに いたら、その 1まい だけで あがり！',
  },
]
export const DEFAULT_ORDER: string[] = ROLES.map((r) => r.key)
const ROLE_BY_KEY = new Map(ROLES.map((r) => [r.key, r]))
// デッキに あわせた やくの じゅん（order：よわい → つよい）で つよさを つけなおす
export function rolesFor(order: string[] = DEFAULT_ORDER): Role[] {
  const keys = order.length === ROLES.length ? order : DEFAULT_ORDER
  return keys.map((k, i) => ({ ...(ROLE_BY_KEY.get(k) ?? ROLES[0]), rank: i + 1 }))
}
export const roleOf = (rank: number, order?: string[]): Role => {
  const rs = rolesFor(order)
  return rs[rank - 1] ?? rs[0]
}

const TIER_POINT: Record<Tier, number> = { N: 0, R: 1, SR: 2, UR: 3 }

// シジミチョウ（シジミチョウ科）か：チョウ目で なまえに「シジミ」（シジミタテハは べつの なかま）
// ちょうむしワンの カード（かふんだんごミツバチ）
export const isChoumushiOne = (c: { name: string }): boolean => c.name.replace(/\s/g, '').includes('かふんだんごミツバチ')

export function isShijimi(c: { name: string; order: string }): boolean {
  return c.order.includes('チョウ') && (c.name.includes('シジミ') || c.name.includes('ムラサキツバメ')) && !c.name.includes('シジミタテハ')
}
// コガネムシの なかま（コガネムシ科）か：カブトムシ・カナブン・ハナムグリ・ドウガネ・〇〇コガネ など（センチコガネは べつの なかま）
export function isKogane(c: { name: string; order: string }): boolean {
  if (!c.order.includes('コウチュウ')) return false
  if (/カナブン|ハナムグリ|カブト|ブイブイ|ドウガネ/.test(c.name)) return true
  return c.name.includes('コガネ') && !c.name.includes('センチコガネ')
}

// 5まいの やくを しらべる（4まい いかでも つかえる：とちゅうの「いまの やく」）
export function evaluate(cards: PKCard[], hand: number[], order?: string[]): { rank: number; sum: number; rare: number } {
  const cs = hand.map((i) => cards[i]).filter(Boolean)
  const { got, sum, rare } = rolesIn(cs)
  const keys = order && order.length === ROLES.length ? order : DEFAULT_ORDER
  const rank = Math.max(...got.map((k) => keys.indexOf(k) + 1), 1)
  return { rank, sum, rare }
}

// その 5まいで なりたつ やく ぜんぶ
function rolesIn(cs: PKCard[]): { got: string[]; sum: number; rare: number } {
  const hp = new Map<number, number>()
  const od = new Map<string, number>()
  let sum = 0
  let rare = 0
  for (const c of cs) {
    hp.set(c.hp, (hp.get(c.hp) ?? 0) + 1)
    od.set(c.order, (od.get(c.order) ?? 0) + 1)
    sum += c.hp
    rare += TIER_POINT[c.tier] ?? 0
  }
  const hc = [...hp.values()].sort((a, b) => b - a)
  const oc = [...od.values()].sort((a, b) => b - a)
  const vs = [...hp.keys()].sort((a, b) => a - b)
  const five = cs.length === HAND_SIZE
  const straight = five && vs.length === 5 && vs.every((v, i) => i === 0 || v - vs[i - 1] === 5)
  const flush = five && oc[0] === 5
  const got: string[] = ['nashi']
  if (hc[0] >= 2) got.push('futago')
  if (hc[0] === 2 && hc[1] === 2) got.push('futago2')
  if (hc[0] >= 3) got.push('mitsugo')
  if (oc[0] === 3 && oc[1] === 2) got.push('ouchi')
  if (five && oc.length === 5) got.push('otomodachi')
  if (straight) got.push('kaidan')
  if (hc[0] === 3 && hc[1] === 2) got.push('mitsugoFutago')
  if (hc[0] >= 4) got.push('yotsugo')
  if (flush) got.push('gokyoudai')
  if (five && sum === 400) got.push('hp400')
  if (flush && straight) got.push('royal')
  if (five) {
    const sj = cs.filter(isShijimi)
    const kg = cs.filter(isKogane)
    if (sj.length === 5) got.push('shijimiAwase')
    if (kg.length === 5) got.push('koganeAwase')
    if (sj.length === 5 && new Set(sj.map((c) => c.name)).size === 5) got.push('shijimiKyoudai')
    if (kg.length === 5 && new Set(kg.map((c) => c.name)).size === 5) got.push('koganeKyoudai')
  }
  if (five && sum === 300) got.push('hp300')
  if (cs.some(isChoumushiOne)) got.push('choumushiOne')
  return { got, sum, rare }
}

// -------------------------------------------------------------
//  デッキごとの やくの でやすさ（くばった 5まいで その やくが なりたつ かくりつ）
//  ・おなじ デッキなら いつも おなじ けっか（seed きまり）
//  ・でにくい やくほど つよい。やくなしは いつも いちばん よわい
// -------------------------------------------------------------
export interface RoleStats {
  order: string[] // よわい → つよい
  prob: Record<string, number> // 0〜1
}
function choose(n: number, k: number): number {
  if (k < 0 || k > n) return 0
  let x = 1
  for (let i = 0; i < k; i++) x = (x * (n - i)) / (i + 1)
  return x
}
// ちがう なまえ 5まいの くみあわせの かず
function distinct5(cs: { name: string }[]): number {
  const cnt = new Map<string, number>()
  for (const c of cs) cnt.set(c.name, (cnt.get(c.name) ?? 0) + 1)
  const dp = [1, 0, 0, 0, 0, 0]
  for (const n of cnt.values()) for (let k = HAND_SIZE; k >= 1; k--) dp[k] += dp[k - 1] * n
  return dp[HAND_SIZE]
}
// たいりょくの ごうけいが ちょうど s に なる 5まいの くみあわせの かず
function sumIs(cs: { hp: number }[], s: number): number {
  const dp: Map<number, number>[] = Array.from({ length: HAND_SIZE + 1 }, () => new Map())
  dp[0].set(0, 1)
  for (const c of cs)
    for (let k = HAND_SIZE; k >= 1; k--)
      for (const [v, n] of dp[k - 1]) if (v + c.hp <= s) dp[k].set(v + c.hp, (dp[k].get(v + c.hp) ?? 0) + n)
  return dp[HAND_SIZE].get(s) ?? 0
}
const statsCache = new Map<string, RoleStats>()
export function roleStats(cards: PKCard[], tries = 40000): RoleStats {
  const id = cards.map((c) => c.key).join(',')
  const hit = statsCache.get(id)
  if (hit) return hit
  const count: Record<string, number> = Object.fromEntries(ROLES.map((r) => [r.key, 0]))
  if (cards.length >= HAND_SIZE) {
    const r = rng(12345)
    const idx = cards.map((_, i) => i)
    for (let t = 0; t < tries; t++) {
      // 5まいだけ まぜて とりだす
      for (let i = 0; i < HAND_SIZE; i++) {
        const j = i + Math.floor(r.next() * (idx.length - i))
        ;[idx[i], idx[j]] = [idx[j], idx[i]]
      }
      for (const k of rolesIn(idx.slice(0, HAND_SIZE).map((i) => cards[i])).got) count[k] += 1
    }
  }
  const prob = Object.fromEntries(ROLES.map((x) => [x.key, count[x.key] / tries]))
  // とても でにくい やくは ちゃんと けいさん する
  const all = choose(cards.length, HAND_SIZE)
  if (all > 0) {
    const sj = cards.filter(isShijimi)
    const kg = cards.filter(isKogane)
    prob.shijimiAwase = choose(sj.length, HAND_SIZE) / all
    prob.koganeAwase = choose(kg.length, HAND_SIZE) / all
    prob.shijimiKyoudai = distinct5(sj) / all
    prob.koganeKyoudai = distinct5(kg) / all
    prob.hp300 = sumIs(cards, 300) / all
    prob.hp400 = sumIs(cards, 400) / all
  }
  const rest = DEFAULT_ORDER.filter((k) => k !== 'nashi' && k !== 'choumushiOne')
  // でやすい じゅん（おなじ なら もとの じゅん）。ちょうむしワンは いつも いちばん うえ
  rest.sort((a, b) => prob[b] - prob[a] || DEFAULT_ORDER.indexOf(a) - DEFAULT_ORDER.indexOf(b))
  const one = cards.filter(isChoumushiOne).length
  prob.choumushiOne = all > 0 ? 1 - choose(cards.length - one, HAND_SIZE) / all : 0
  const out = { order: ['nashi', ...rest, 'choumushiOne'], prob }
  statsCache.set(id, out)
  return out
}

// つよい ほうが プラス
export function compareShow(a: { rank: number; sum: number; rare: number }, b: { rank: number; sum: number; rare: number }): number {
  return a.rank - b.rank || a.sum - b.sum || a.rare - b.rare
}

// -------------------------------------------------------------
//  らんすう（つうしんでも おなじ けっかに なる ように seed つき）
// -------------------------------------------------------------
function rng(seed: number) {
  let s = seed >>> 0 || 1
  return {
    next(): number {
      s = (s + 0x6d2b79f5) >>> 0
      let t = s
      t = Math.imul(t ^ (t >>> 15), t | 1)
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    },
    get seed() {
      return s
    },
  }
}
function shuffle<T>(xs: T[], r: { next(): number }): T[] {
  const a = [...xs]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(r.next() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}
const clone = (st: PKState): PKState => JSON.parse(JSON.stringify(st))

// ラウンドの はじめ：カードを ぜんぶ あつめて まぜて 5まいずつ くばる
function deal(st: PKState, cardCount: number, r: { next(): number }) {
  const deck = shuffle(
    Array.from({ length: cardCount }, (_, i) => i),
    r,
  )
  st.hands = {}
  for (const p of st.players) st.hands[p.id] = deck.splice(0, HAND_SIZE)
  st.pile = deck
  st.discard = []
  st.used = {}
  st.done = {}
  for (const p of st.players) {
    st.used[p.id] = 0
    st.done[p.id] = false
  }
  st.show = undefined
  st.roundWinners = undefined
  st.phase = 'exchange'
}

export function createPoker(
  cardCount: number,
  players: PKPlayer[],
  exchanges: number,
  seed = Date.now() & 0x7fffffff,
  order?: string[],
): PKState {
  const r = rng(seed)
  const st: PKState = {
    players,
    hands: {},
    pile: [],
    discard: [],
    exchanges: exchanges === 2 ? 2 : 1,
    used: {},
    done: {},
    round: 1,
    rounds: ROUNDS,
    wins: Object.fromEntries(players.map((p) => [p.id, 0])),
    phase: 'exchange',
    order,
    seq: 1,
    seed: 0,
  }
  deal(st, cardCount, r)
  st.seed = r.seed
  return st
}

// つうしんで とどいた じょうたいを なおす（からの はいれつ・false は とどかない）
export function hydratePK(raw: PKState): PKState {
  const s = raw as Partial<PKState>
  const players = s.players ?? []
  const hands: Record<string, number[]> = {}
  const used: Record<string, number> = {}
  const done: Record<string, boolean> = {}
  const wins: Record<string, number> = {}
  for (const p of players) {
    hands[p.id] = s.hands?.[p.id] ?? []
    used[p.id] = s.used?.[p.id] ?? 0
    done[p.id] = s.done?.[p.id] ?? false
    wins[p.id] = s.wins?.[p.id] ?? 0
  }
  return {
    players,
    hands,
    pile: s.pile ?? [],
    discard: s.discard ?? [],
    exchanges: s.exchanges ?? 1,
    used,
    done,
    round: s.round ?? 1,
    rounds: s.rounds ?? ROUNDS,
    wins,
    phase: s.phase ?? 'exchange',
    show: s.show?.map((x) => ({ ...x, hand: x.hand ?? [] })),
    roundWinners: s.roundWinners,
    champions: s.champions,
    order: s.order,
    seq: s.seq ?? 0,
    seed: s.seed ?? 1,
  }
}

// 山が たりなければ、すてた カードを まぜて 山に もどす
function drawOne(st: PKState, r: { next(): number }): number | undefined {
  if (!st.pile.length && st.discard.length) {
    st.pile = shuffle(st.discard, r)
    st.discard = []
  }
  return st.pile.shift()
}

// ぜんいん そろったら 見せあい
function maybeShow(st: PKState, cards: PKCard[]) {
  if (st.phase !== 'exchange' || !st.players.every((p) => st.done[p.id])) return
  const show = st.players
    .map((p) => ({ pid: p.id, hand: st.hands[p.id] ?? [], ...evaluate(cards, st.hands[p.id] ?? [], st.order) }))
    .sort((a, b) => -compareShow(a, b))
  st.show = show
  const best = show[0]
  st.roundWinners = show.filter((x) => compareShow(x, best) === 0).map((x) => x.pid)
  for (const w of st.roundWinners) st.wins[w] = (st.wins[w] ?? 0) + 1
  st.phase = 'show'
}

export function applyAction(input: PKState, cards: PKCard[], pid: string, act: PKAction): PKState {
  if (!input.players.some((p) => p.id === pid)) return input
  const st = clone(input)
  const r = rng(st.seed)
  if (act.type === 'next') {
    if (st.phase !== 'show') return input
    if (st.round >= st.rounds) {
      const max = Math.max(...st.players.map((p) => st.wins[p.id] ?? 0))
      st.champions = st.players.filter((p) => (st.wins[p.id] ?? 0) === max).map((p) => p.id)
      st.phase = 'over'
    } else {
      st.round += 1
      deal(st, cards.length, r)
    }
  } else {
    if (st.phase !== 'exchange' || st.done[pid]) return input
    if (act.type === 'swap') {
      const hand = st.hands[pid] ?? []
      const pick = [...new Set(act.cards)].filter((c) => hand.includes(c))
      if (!pick.length || (st.used[pid] ?? 0) >= st.exchanges) return input
      // あたらしい カードは もとの ばしょに いれる（山が たりない ときは そのまま）
      st.hands[pid] = hand.map((c) => {
        if (!pick.includes(c)) return c
        const n = drawOne(st, r)
        if (n === undefined) return c
        st.discard.push(c)
        return n
      })
      // こうかんが おわっても、てふだを たしかめて「これで いく」を おすまで まつ
      st.used[pid] = (st.used[pid] ?? 0) + 1
    } else {
      st.done[pid] = true
    }
    maybeShow(st, cards)
  }
  st.seq += 1
  st.seed = r.seed
  return st
}

// とちゅうで ぬけた ひと
export function removePlayer(input: PKState, cards: PKCard[], pid: string): PKState {
  if (!input.players.some((p) => p.id === pid) || input.phase === 'over') return input
  const st = clone(input)
  st.players = st.players.filter((p) => p.id !== pid)
  st.pile.push(...(st.hands[pid] ?? []))
  delete st.hands[pid]
  if (st.players.length <= 1) {
    st.champions = st.players.map((p) => p.id)
    st.phase = 'over'
  } else maybeShow(st, cards)
  st.seq += 1
  return st
}

// -------------------------------------------------------------
//  コンピューター：やくに なっている カードを のこして、のこりを こうかん
// -------------------------------------------------------------
export function cpuChoice(st: PKState, cards: PKCard[], pid: string): PKAction {
  const hand = st.hands[pid] ?? []
  const now = evaluate(cards, hand, st.order)
  if (now.rank >= 3 || (st.used[pid] ?? 0) >= st.exchanges) return { type: 'stay' }
  const byHp = new Map<number, number[]>()
  const byOrder = new Map<string, number[]>()
  for (const c of hand) {
    const k = cards[c]
    byHp.set(k.hp, [...(byHp.get(k.hp) ?? []), c])
    byOrder.set(k.order, [...(byOrder.get(k.order) ?? []), c])
  }
  const sameOrder = [...byOrder.values()].sort((a, b) => b.length - a.length)[0] ?? []
  const shijimi = hand.filter((c) => isShijimi(cards[c]))
  const kogane = hand.filter((c) => isKogane(cards[c]))
  let keep: number[]
  if (shijimi.length >= 4)
    keep = shijimi // あと 1まいで シジミあわせ
  else if (kogane.length >= 4)
    keep = kogane // あと 1まいで コガネあわせ
  else if (sameOrder.length === 4)
    keep = sameOrder // あと 1まいで ごきょうだい
  else {
    keep = [...byHp.values()].filter((g) => g.length >= 2).flat()
    // なにも なければ たいりょくの たかい 2まいを のこす
    if (!keep.length) keep = [...hand].sort((a, b) => cards[b].hp - cards[a].hp).slice(0, 2)
  }
  const swap = hand.filter((c) => !keep.includes(c))
  return swap.length ? { type: 'swap', cards: swap } : { type: 'stay' }
}
