// =============================================================
//  すごろく：きせつ・虫さがし・クイズ・とくいわざ・てんすう
// =============================================================
import { KENTEI } from '../../data/kentei'
import type { Card } from '../cardGame/cards'
import type { Area } from './board'

export type Season = 'spring' | 'summer' | 'autumn' | 'winter'
export const SEASONS: Season[] = ['spring', 'summer', 'autumn', 'winter']
export const SEASON_NAME: Record<Season, string> = { spring: 'はる', summer: 'なつ', autumn: 'あき', winter: 'ふゆ' }
export const SEASON_COLOR: Record<Season, string> = { spring: '#d9779a', summer: '#e0742e', autumn: '#b8661f', winter: '#6f8fb0' }
export const SEASON_HINT: Record<Season, string> = {
  spring: 'チョウ・ハチが でやすい',
  summer: 'カブトムシ・セミ・トンボが でやすい',
  autumn: 'バッタ・コオロギ・トンボが でやすい',
  winter: '虫は ふゆごもり。なかなか みつからない',
}
export const ROUNDS_PER_SEASON = 3

export const rand = (n: number) => Math.floor(Math.random() * n)
export const pick = <T>(xs: T[]): T => xs[rand(xs.length)]
export const dice = () => 1 + rand(6)

// ---------- エリアに すむ 虫 ----------
const AREA_RE: Record<Area, RegExp> = {
  hana: /はな|かだん|こうえん|まち|しがい|いけがき|にわ/,
  kusa: /くさ|のはら|はら|はたけ|くさち/,
  mizu: /みず|かわ|いけ|ぬま|た(ん|ぼ)/,
  mori: /ばやし|もり|やま|じゅもく|き/,
  yoru: /ばやし|もり|やま|じゅもく|き|くさ/,
  taiboku: /ばやし|もり|き|じゅもく/,
}
const AREA_ORDER: Record<Area, string[]> = {
  hana: ['チョウ目', 'ハチ目'],
  kusa: ['バッタ目', 'カマキリ目', 'コウチュウ目'],
  mizu: ['トンボ目', 'カゲロウ目'],
  mori: ['コウチュウ目', 'カメムシ目'],
  yoru: ['バッタ目', 'コウチュウ目'],
  taiboku: ['コウチュウ目', 'チョウ目'],
}
const SEASON_ORDER: Record<Season, string[]> = {
  spring: ['チョウ目', 'ハチ目', 'ハエ目'],
  summer: ['コウチュウ目', 'カメムシ目', 'トンボ目'],
  autumn: ['バッタ目', 'トンボ目', 'カマキリ目'],
  winter: [],
}
export function spawnBug(deck: Card[], area: Area, season: Season): Card | null {
  if (!deck.length) return null
  if (season === 'winter' && Math.random() < 0.45) return null // ふゆごもり
  const w = deck.map((c) => {
    let s = 1
    if (AREA_RE[area].test(c.habitat ?? '')) s += 3
    if (AREA_ORDER[area].includes(c.order)) s += 2
    if (SEASON_ORDER[season].includes(c.order)) s += 3
    if (area === 'yoru' && /ガ$|コオロギ|スズムシ|ホタル|カブト|クワガタ/.test(c.name)) s += 3
    if (c.tier !== 'N') s *= 0.5
    return s
  })
  let r = Math.random() * w.reduce((a, b) => a + b, 0)
  for (let i = 0; i < deck.length; i++) {
    r -= w[i]
    if (r <= 0) return deck[i]
  }
  return deck[deck.length - 1]
}
export const tierBonus = (c: Card) => (c.tier === 'N' ? 0 : c.tier === 'R' ? 1 : 2)

// ---------- クイズ ----------
export interface Quiz {
  q: string
  cards: Card[]
  choices: string[]
  answer: number
  ruby?: boolean // {漢字|よみ} の ふりがな つき（昆虫検定）
  tag?: string
}

// 昆虫検定（初級・中級）から 1もん
export function makeKenteiQuiz(): Quiz {
  const level = Math.random() < 0.5 ? 'beginner' : 'intermediate'
  const q = pick(KENTEI[level])
  return {
    q: q.q,
    cards: [],
    choices: [...q.choices],
    answer: q.answer,
    ruby: true,
    tag: level === 'beginner' ? '昆虫検定 初級' : '昆虫検定 中級',
  }
}
export function makeQuiz(deck: Card[], about?: Card): Quiz {
  const c = about ?? pick(deck)
  const orders = Array.from(new Set(deck.map((x) => x.order))).filter((o) => o !== c.order && o !== 'ふめい')
  if (!about && Math.random() < 0.4) {
    // たいりょくくらべ
    const others = deck.filter((x) => x.hp !== c.hp)
    if (others.length) {
      const d = pick(others)
      return { q: 'たいりょくが 大きいのは どっち？', cards: [c, d], choices: [c.name, d.name], answer: c.hp > d.hp ? 0 : 1 }
    }
  }
  const wrong = orders.sort(() => Math.random() - 0.5).slice(0, 2)
  const choices = [c.order, ...wrong].sort(() => Math.random() - 0.5)
  return { q: `「${c.name}」は なに目？`, cards: [c], choices, answer: choices.indexOf(c.order) }
}

// ---------- とくいわざ（あいぼうの 目で きまる） ----------
export type SkillId = 'hirahira' | 'suisui' | 'jump' | 'katai' | 'chikutto' | 'kama' | 'nebari'
export interface Skill {
  id: SkillId
  name: string
  desc: string
  uses: number // 0 = いつでも きく（じどう）
}
export function skillOf(order: string): Skill {
  switch (order) {
    case 'チョウ目':
      return { id: 'hirahira', name: 'ひらひら', desc: 'てき・あめの マスに とまっても 1マス すすんで かわす', uses: 0 }
    case 'トンボ目':
      return { id: 'suisui', name: 'すいすい', desc: 'つかうと サイコロの め＋2（2かい）', uses: 2 }
    case 'バッタ目':
      return { id: 'jump', name: 'ジャンプ', desc: 'つかうと すすむ かずが 2ばい（1かい）', uses: 1 }
    case 'コウチュウ目':
      return { id: 'katai', name: 'かたいからだ', desc: 'てきの マスが きかない', uses: 0 }
    case 'ハチ目':
      return { id: 'chikutto', name: 'ちくっ', desc: 'つかうと いちばん まえの 人を 1かい やすみ（1かい）', uses: 1 }
    case 'カマキリ目':
      return { id: 'kama', name: 'かま', desc: 'ひとを おいこすと 1人に つき ＋1てん', uses: 0 }
    default:
      return { id: 'nebari', name: 'ねばり', desc: 'つかまえる・バトルの サイコロ ＋1', uses: 0 }
  }
}

// ---------- てんすう ----------
export interface ScoreLine {
  label: string
  pts: number
}
const bugPts = (c: Card) => (c.tier === 'N' ? 1 : c.tier === 'R' ? 2 : 3)
export function scoreOf(cage: Card[], place: number, extra: number): { total: number; lines: ScoreLine[] } {
  const lines: ScoreLine[] = []
  const bp = cage.reduce((a, c) => a + bugPts(c), 0)
  lines.push({ label: `つかまえた虫 ${cage.length}ぴき`, pts: bp })
  const byOrder = new Map<string, number>()
  for (const c of cage) byOrder.set(c.order, (byOrder.get(c.order) ?? 0) + 1)
  for (const [o, n] of byOrder) {
    if (n >= 5) lines.push({ label: `おなじ目 5ひき（${o.replace('目', '')}）`, pts: 6 })
    else if (n >= 3) lines.push({ label: `おなじ目 3びき（${o.replace('目', '')}）`, pts: 3 })
  }
  if (byOrder.size >= 4) lines.push({ label: `いろいろな 目 ${byOrder.size}しゅるい`, pts: byOrder.size >= 6 ? 6 : 4 })
  if (cage.some((c) => c.name.includes('かふんだんごミツバチ'))) lines.push({ label: 'ちょうむしワン（かふんだんごミツバチ）', pts: 5 })
  const pb = [5, 3, 1, 0][place] ?? 0
  if (pb) lines.push({ label: `ゴール ${place + 1}ばん`, pts: pb })
  if (extra) lines.push({ label: 'クイズ・バトル・おくる など', pts: extra })
  return { total: lines.reduce((a, l) => a + l.pts, 0), lines }
}
