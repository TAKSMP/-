// =============================================================
//  ちょうむしスピード（トランプの スピードの ちょうむしカード ばん）
// -------------------------------------------------------------
//  ・カードを はんぶんずつ わけて、じぶんの 山（やまふだ）に する
//  ・山から 4まいを おもてで ならべる（ばふだ）
//  ・まんなかの だいふだ 2つの どちらかと「おなじ 目」か「おなじ たいりょく」の
//    ばふだを どんどん だす。あいた ところは じぶんの 山から おぎなう
//  ・ふたりとも だせなく なったら「スピー…ド！」で 山の いちばん うえを だいふだに だす
//    （山が ない ひとは ばふだから 1まい えらんで だす）
//  ・さきに カードが ぜんぶ なくなった ひとの かち
// =============================================================
import type { Card } from '../cardGame/cards'

export type SpCard = Card
export type Side = 'me' | 'cpu'
export const SIDES: Side[] = ['me', 'cpu']
export const SLOTS = 4

export interface SpState {
  piles: Record<Side, number[]> // やまふだ（さいごが いちばん うえ）
  field: Record<Side, (number | null)[]> // ばふだ 4まい
  center: [number[], number[]] // だいふだ（さいごが いちばん うえ）
  // ready … スピー…ド！ まち／play … あそんでいる／choose … 山が ない ひとが ばふだから えらぶ／over … おわり
  phase: 'ready' | 'play' | 'choose' | 'over'
  choosing: Side[] // choose の とき、まだ えらんでいない ひと
  chosen: Partial<Record<Side, number>> // choose で えらんだ カード
  winner?: Side
  // がめんの まんなかに だす かけごえ（つうしんでも おなじ タイミングで でる ように state に いれる）
  call?: 'spee' | 'do'
  seq: number
}

// かけごえを かえる
export function setCall(input: SpState, call: SpState['call']): SpState {
  if (input.call === call) return input
  return { ...input, call, seq: input.seq + 1 }
}

// つうしんで とどいた じょうたいを なおす（からの はいれつ・null は とどかない）
export function hydrateSp(raw: SpState): SpState {
  const s = raw as Partial<SpState> & { field?: Record<Side, unknown>; center?: unknown }
  const arr = (v: unknown): number[] => (Array.isArray(v) ? v.filter((x) => typeof x === 'number') : v && typeof v === 'object' ? Object.values(v as object).filter((x) => typeof x === 'number') : [])
  const slots = (v: unknown): (number | null)[] => {
    const o = (v ?? {}) as Record<string, unknown>
    return Array.from({ length: SLOTS }, (_, i) => (typeof o[i] === 'number' ? (o[i] as number) : null))
  }
  const c = (s.center ?? []) as unknown as Record<string, unknown>
  return {
    piles: { me: arr(s.piles?.me), cpu: arr(s.piles?.cpu) },
    field: { me: slots(s.field?.me), cpu: slots(s.field?.cpu) },
    center: [arr(c[0]), arr(c[1])],
    phase: s.phase ?? 'ready',
    choosing: Array.isArray(s.choosing) ? s.choosing : s.choosing ? (Object.values(s.choosing) as Side[]) : [],
    chosen: s.chosen ?? {},
    winner: s.winner,
    call: s.call,
    seq: s.seq ?? 0,
  }
}

export function canPlay(cards: SpCard[], c: number, top: number | undefined): boolean {
  if (top === undefined) return true
  const a = cards[c]
  const b = cards[top]
  return !!a && !!b && (a.order === b.order || a.hp === b.hp)
}
const topOf = (pile: number[]) => pile[pile.length - 1]

// この カードを どの だいふだに だせるか（だせなければ -1）
export function targetFor(st: SpState, cards: SpCard[], c: number, prefer?: number): number {
  const ok = [0, 1].filter((i) => canPlay(cards, c, topOf(st.center[i])))
  if (!ok.length) return -1
  if (prefer !== undefined && ok.includes(prefer)) return prefer
  return ok[0]
}

export function canMove(st: SpState, cards: SpCard[], side: Side): boolean {
  return st.field[side].some((c) => c !== null && targetFor(st, cards, c) >= 0)
}

function shuffle<T>(xs: T[]): T[] {
  const a = [...xs]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}
const clone = (st: SpState): SpState => JSON.parse(JSON.stringify(st))

export function createSpeed(cardCount: number): SpState {
  const deck = shuffle(Array.from({ length: cardCount }, (_, i) => i))
  const half = Math.floor(deck.length / 2)
  const st: SpState = {
    piles: { me: deck.slice(0, half), cpu: deck.slice(half, half * 2) },
    field: { me: [null, null, null, null], cpu: [null, null, null, null] },
    center: [[], []],
    phase: 'ready',
    choosing: [],
    chosen: {},
    seq: 1,
  }
  for (const s of SIDES) refill(st, s)
  return st
}

// あいた ばふだを 山から おぎなう
function refill(st: SpState, side: Side) {
  st.field[side] = st.field[side].map((c) => (c === null ? (st.piles[side].pop() ?? null) : c))
}

const cardsLeft = (st: SpState, side: Side) => st.piles[side].length + st.field[side].filter((c) => c !== null).length

function checkWin(st: SpState) {
  for (const s of SIDES)
    if (cardsLeft(st, s) === 0) {
      st.winner = s
      st.phase = 'over'
      return
    }
}

// ばふだを だす（slot の カードを だせる だいふだへ）
export function play(input: SpState, cards: SpCard[], side: Side, slot: number, prefer?: number): SpState {
  if (input.phase !== 'play') return input
  const c = input.field[side][slot]
  if (c === null || c === undefined) return input
  const to = targetFor(input, cards, c, prefer)
  if (to < 0) return input
  const st = clone(input)
  st.field[side][slot] = null
  st.center[to].push(c)
  refill(st, side)
  checkWin(st)
  st.seq += 1
  return st
}

// スピー…ド！：ふたりとも 山の いちばん うえを だいふだに だす。
// 山が ない ひとは ばふだから えらぶ（choose）
export function startFlip(input: SpState): SpState {
  if (input.phase === 'over') return input
  const st = clone(input)
  const need = SIDES.filter((s) => !st.piles[s].length)
  if (need.length) {
    st.phase = 'choose'
    st.choosing = need
    st.chosen = {}
  } else st.phase = 'ready'
  st.seq += 1
  return st
}

// choose：ばふだから だす カードを えらぶ
export function choose(input: SpState, side: Side, slot: number): SpState {
  if (input.phase !== 'choose' || !input.choosing.includes(side)) return input
  const c = input.field[side][slot]
  if (c === null || c === undefined) return input
  const st = clone(input)
  st.chosen[side] = c
  st.choosing = st.choosing.filter((s) => s !== side)
  if (!st.choosing.length) st.phase = 'ready'
  st.seq += 1
  return st
}

// 「ド！」：だいふだに だす（me → ひだり、cpu → みぎ）
export function flip(input: SpState): SpState {
  if (input.phase !== 'ready') return input
  const st = clone(input)
  SIDES.forEach((s, i) => {
    const picked = st.chosen[s]
    let c: number | undefined
    if (picked !== undefined) {
      c = picked
      st.field[s] = st.field[s].map((x) => (x === picked ? null : x))
    } else c = st.piles[s].pop()
    if (c !== undefined) st.center[i].push(c)
  })
  st.chosen = {}
  st.choosing = []
  for (const s of SIDES) refill(st, s)
  st.phase = 'play'
  checkWin(st)
  st.seq += 1
  return st
}

// コンピューター：だせる カードを 1まい えらぶ（なければ null）
export function cpuPick(st: SpState, cards: SpCard[]): { slot: number; to: number } | null {
  const opts: { slot: number; to: number }[] = []
  st.field.cpu.forEach((c, slot) => {
    if (c === null) return
    const to = targetFor(st, cards, c)
    if (to >= 0) opts.push({ slot, to })
  })
  if (!opts.length) return null
  return opts[Math.floor(Math.random() * opts.length)]
}

// あいてが ぬけたら のこった ほうの かち
export function forfeit(input: SpState, loser: Side): SpState {
  if (input.phase === 'over') return input
  return { ...clone(input), phase: 'over', winner: loser === 'me' ? 'cpu' : 'me', call: undefined, seq: input.seq + 1 }
}
