// =============================================================
//  いんさつした カード（紙の カード）の デッキ
// -------------------------------------------------------------
//  ・しんバージョン（うらめん あり）… 100まい
//  ・まえの カード（うらめん まっしろ）… 64ひき × ノーマル／レア ＝ 128まい
//  ・りょうほう … 228まい
//  ・中身（なまえ・目・たいりょく・わざ）は PDF から とりだした もの
//  ・わざは アプリの わざ図鑑から おなじ なまえの わざを さがして つかう
//    （みつからない わざは 紙に かいてある かずで つくる）
//  ・しゃしんは 図鑑に おなじ なまえの 虫が いれば その しゃしん
// =============================================================
import type { CaughtBug, SpecialMoveV2 } from '../../types'
import RAW from '../../data/printedCards.json'
import { MOVE_LIBRARY, SUPREME_MOVES, ULTIMATE_MOVES } from '../moveLibrary'
import { availableCards, buildCard, convertMove, TIERS, type Card, type CardMove, type MoveKind, type Tier } from './cards'
import { loadStory } from '../story'
import { WORLD, worldPhotoUrl } from '../world'

// zukan＝ずかんの 虫で つくる カード（ストーリーモードで そだてると R／SR／UR も つかえる）
export type DeckChoice = 'shin' | 'world' | 'mae' | 'both' | 'zukan'
export const DECK_CHOICES: DeckChoice[] = ['shin', 'world', 'mae', 'both', 'zukan']

interface RawMove {
  n: string // なまえ
  u: number // ●の かず（つかえる かいすう）
  k: MoveKind | 'ult'
  num: string // かみに かいてある かず（"20" "10×3" "+45" など）
  e: string
  t: string
}
interface RawCard {
  id: string
  set: 'shin' | 'mae'
  no: number
  of: number
  name: string
  order: string
  tier: Tier
  hp: number
  speed: number
  attack: number
  moves: RawMove[]
  photo: string // public/ からの ばしょ（紙の カードの しゃしん）
  stars: number
  hab: string
}
const PRINTED = RAW as RawCard[]

export const DECK_INFO: Record<DeckChoice, { emoji: string; name: string; sub: string; count: number }> = {
  shin: {
    emoji: '✨',
    name: 'しんバージョン',
    sub: 'うらめん あり',
    count: PRINTED.filter((c) => c.set === 'shin').length,
  },
  world: {
    emoji: '🌍',
    name: 'せかいの こんちゅう',
    sub: 'あたらしい シリーズ',
    count: WORLD.length,
  },
  mae: {
    emoji: '📦',
    name: 'まえの カード',
    sub: 'うらめんが まっしろ',
    count: PRINTED.filter((c) => c.set === 'mae').length,
  },
  both: {
    emoji: '🎁',
    name: 'りょうほう',
    sub: 'ぜんぶ まぜる',
    count: PRINTED.length,
  },
  zukan: {
    emoji: '📖',
    name: 'ずかんの カード',
    sub: 'じぶんで しらべた 虫の カード',
    count: 0,
  },
}

const DECK_KEY = 'chomushi.cardDeck.v1'
export function loadDeckChoice(): DeckChoice {
  try {
    const v = localStorage.getItem(DECK_KEY)
    return v === 'shin' || v === 'world' || v === 'mae' || v === 'both' || v === 'zukan' ? v : 'shin'
  } catch {
    return 'shin'
  }
}
export function saveDeckChoice(d: DeckChoice) {
  try {
    localStorage.setItem(DECK_KEY, d)
  } catch {
    // ほぞん できなくても あそべる
  }
}

const LIB = new Map<string, SpecialMoveV2>()
for (const m of [...SUPREME_MOVES, ...ULTIMATE_MOVES, ...MOVE_LIBRARY]) LIB.set(m.name, m)

const norm = (s: string) => s.replace(/[\s　]/g, '')

// 紙の かずから わざを つくる（わざ図鑑に ない わざ）
function paperMove(r: RawMove, i: number): CardMove {
  const kind: MoveKind = r.k === 'ult' ? 'attack' : r.k
  const m = r.num.match(/^\+?(\d+)(?:×(\d+))?$/)
  const n = m ? Number(m[1]) : 0
  const hits = m?.[2] ? Number(m[2]) : 0
  const text = r.t.replace(/[^\p{L}\p{N}ー。、（）【】・％]/gu, '')
  const cm: CardMove = {
    id: `paper-${i}-${r.n}`,
    name: r.n,
    emoji: r.e || '✨',
    kind,
    ultimate: r.k === 'ult',
    uses: Math.max(1, r.u || 1),
    target: 'oneFoe',
    priority: 0,
    text,
    big: '',
    bigUnit: '',
  }
  if (kind === 'attack') {
    cm.dmg = n || 20
    if (hits > 1) cm.hits = [hits, hits]
    cm.big = hits > 1 ? `${cm.dmg}×${hits}` : String(cm.dmg)
  } else if (kind === 'heal') {
    cm.target = 'self'
    cm.heal = n || 20
    cm.big = `+${cm.heal}`
  } else if (kind === 'status') {
    const st = text.includes('どく') ? 'poison' : text.includes('まひ') ? 'paralysis' : 'sleep'
    cm.inflict = { status: st, need: 2 }
  } else {
    cm.target = 'self'
    cm.chips = [
      {
        who: 'self',
        stat: text.includes('すばや') ? 'speed' : text.includes('まも') ? 'defense' : 'attack',
        n: 1,
        need: 1,
      },
    ]
  }
  return cm
}

const printedBig = (r: RawMove) => r.num.replace(/^\+/, '')
const sameBig = (cm: CardMove, r: RawMove) => !r.num || String(cm.big).replace(/^\+/, '') === printedBig(r)

// 紙の かずに いちばん あう「こうげき」の つよさを さがして、わざを つくる
function makeMoves(c: RawCard): CardMove[] {
  const libs = c.moves.map((r) => LIB.get(r.n))
  let best = 10
  let bestMiss = Infinity
  for (let a = 1; a <= 40; a++) {
    let miss = 0
    c.moves.forEach((r, i) => {
      const lib = libs[i]
      if (lib && !sameBig(convertMove(lib, a, c.hp, c.tier), r)) miss++
    })
    if (miss < bestMiss) {
      bestMiss = miss
      best = a
    }
    if (!miss) break
  }
  return c.moves.map((r, i) => {
    const lib = libs[i]
    if (!lib) return paperMove(r, i)
    const cm = convertMove(lib, best, c.hp, c.tier)
    cm.uses = Math.max(1, r.u || cm.uses) // つかえる かいすうは 紙と おなじ
    // それでも かずが ちがう ときは 紙に あわせる
    const m = r.num.match(/^\+?(\d+)(?:×(\d+))?$/)
    if (m && !sameBig(cm, r)) {
      const n = Number(m[1])
      if (cm.kind === 'attack' && cm.dmg !== undefined) {
        cm.dmg = n
        if (m[2]) cm.hits = [Number(m[2]), Number(m[2])]
        cm.big = r.num
      } else if (cm.heal !== undefined) {
        cm.heal = n
        cm.big = r.num
      }
    }
    return cm
  })
}

export interface PrintedCard extends Card {
  photo: string // 紙の カードの しゃしん（URL）
  no: number // 紙の ばんごう
  of: number
  set: 'shin' | 'mae' | 'world'
}

function photoUrl(path: string): string {
  try {
    return new URL(path, new URL(import.meta.env.BASE_URL, document.baseURI)).href
  } catch {
    return path
  }
}

// 紙の カードなら その しゃしん（ずかんの しゃしんより さき）
export const printedPhoto = (c: Card): string | undefined => (c as Partial<PrintedCard>).photo || undefined

// えらんだ デッキの カード ぜんぶ（図鑑に おなじ なまえの 虫が いれば bugId は その 虫＝しゃしんが でる）
export function printedDeck(choice: DeckChoice, bugs: CaughtBug[]): PrintedCard[] {
  if (choice === 'zukan') return []
  if (choice === 'world') return worldDeck()
  const byName = new Map<string, CaughtBug>()
  for (const b of bugs) if (!byName.has(norm(b.name))) byName.set(norm(b.name), b)
  return PRINTED.filter((c) => choice === 'both' || c.set === choice).map((c) => {
    const bug = byName.get(norm(c.name))
    return {
      key: `pc:${c.id}`,
      bugId: bug?.id ?? `pc:${norm(c.name)}`,
      name: c.name,
      order: c.order,
      tier: c.tier,
      hp: c.hp,
      speed: c.speed,
      basic: c.attack,
      moves: makeMoves(c),
      rarity: c.stars || bug?.rarity,
      habitat: c.hab || bug?.habitat,
      photo: photoUrl(c.photo),
      no: c.no,
      of: c.of,
      set: c.set,
    }
  })
}

// せかいの こんちゅう シリーズ（121まい）。わざは カードと おなじ（すうじも そのまま）
export function worldDeck(): PrintedCard[] {
  return WORLD.map((w) => ({
    key: `wc:${w.no}`,
    bugId: w.id,
    name: w.name,
    order: w.order,
    tier: w.tier,
    hp: w.card.hp,
    speed: w.card.speed,
    basic: w.card.basic,
    moves: w.card.moves.map((m) => ({ ...m })),
    rarity: w.rarity,
    habitat: w.habitat,
    photo: worldPhotoUrl(w.photo),
    no: w.rank,
    of: WORLD.length,
    set: 'world' as const,
  }))
}

export const footNoOf = (c: Card): string | undefined => {
  const p = c as Partial<PrintedCard>
  return p.no ? `${String(p.no).padStart(3, '0')}/${String(p.of).padStart(3, '0')}` : undefined
}

// ずかんの 虫で つくる カード（たりなければ まだ もっていない レア度も つかって need まいまで ふやす）
export function zukanDeck(bugs: CaughtBug[], need = 0): Card[] {
  const save = loadStory()
  const out: Card[] = availableCards(bugs, save)
  if (out.length < need) {
    const have = new Set(out.map((c) => c.key))
    for (const b of bugs)
      for (const t of TIERS) {
        if (out.length >= need) break
        if (!have.has(`${b.id}:${t}`)) out.push(buildCard(b, save, t))
      }
  }
  return out
}

// えらんだ カードの 山（ずかんの ときは need まいまで ふやす）
export function deckCards(choice: DeckChoice, bugs: CaughtBug[], need = 0): Card[] {
  return choice === 'zukan' ? zukanDeck(bugs, need) : printedDeck(choice, bugs)
}
