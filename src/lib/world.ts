// =============================================================
//  しらべた ずかん（せかいの こんちゅう シリーズ・121ぴき）
// -------------------------------------------------------------
//  ・しゃしんは Wikimedia Commons などの じゆうに つかえる 写真（public/world/）
//  ・ストーリーでは さいしょは つかえない。つるせ などの あるく マップで であって、
//    なかまに すると（むしかごに はいると）つかえる ように なる
//  ・わざは ちょうむしカード「せかいの こんちゅう シリーズ」と おなじ（ぜんぶ あたらしい わざ）
// =============================================================
import type { CaughtBug, SpecialMoveV2 } from '../types'
import RAW from '../data/worldBugs.json'
import { defaultMovesV2, usesFor } from './battleSetup'
import type { CardMove, Tier } from './cardGame/cards'
import type { LibraryMove } from './moveLibrary'

export interface WorldBug {
  no: number // カードの ばんごう（もとの せんてい No.）
  rank: number // レア順（1〜121）
  id: string // 'world:001'
  name: string
  sci: string // 学名
  order: string
  tier: Tier
  rarity: number
  habitat: string
  fact: string
  photo: string // public/ からの ばしょ
  credit: { author: string; license: string; file: string }
  stats: { hp: number; attack: number; defense: number; speed: number }
  moves: (Omit<SpecialMoveV2, 'id'> & { id: string })[]
  card: { hp: number; speed: number; basic: number; moves: CardMove[] }
}

export const WORLD: WorldBug[] = (RAW as unknown as WorldBug[]).slice().sort((a, b) => a.rank - b.rank)
export const WORLD_COUNT = WORLD.length

export const isWorldId = (id: string | undefined): boolean => !!id && id.startsWith('world:')

export function worldPhotoUrl(path: string): string {
  try {
    return new URL(path, new URL(import.meta.env.BASE_URL, document.baseURI)).href
  } catch {
    return path
  }
}

// アプリで つかう かたちの わざ（つかえる かいすうは アプリの きまりで）
function appMove(m: WorldBug['moves'][number]): SpecialMoveV2 {
  const mv = { ...m } as SpecialMoveV2
  mv.uses = mv.ultimate ? Math.min(2, usesFor(mv)) : usesFor(mv)
  return mv
}

const byId = new Map<string, WorldBug>(WORLD.map((w) => [w.id, w]))
export const worldById = (id: string): WorldBug | undefined => byId.get(id)

// ずかん・ストーリーで つかう 虫の データ（CaughtBug と おなじ かたち）
let cache: CaughtBug[] | null = null
export function worldCaught(): CaughtBug[] {
  if (cache) return cache
  cache = WORLD.map((w) => {
    const base: CaughtBug = {
      id: w.id,
      name: w.name,
      order: w.order,
      rarity: w.rarity,
      habitat: w.habitat,
      fact: w.fact,
      captures: [{ id: 'photo', photo: worldPhotoUrl(w.photo), caughtAt: 0 }],
      mainCaptureId: 'photo',
      corrected: false,
      world: true,
    }
    // ふつうの わざ 3つ（R・SR・UR は さいきょうわざが ある ぶん たりないので、にあう わざで うめる）
    const normals = w.moves.filter((m) => !m.ultimate).map(appMove)
    if (normals.length < 3) {
      for (const m of defaultMovesV2(base)) {
        if (normals.length >= 3) break
        if (!normals.some((x) => x.id === m.id || x.name === m.name)) normals.push(m)
      }
    }
    base.battle = {
      hp: w.stats.hp,
      attack: w.stats.attack,
      defense: w.stats.defense,
      speed: w.stats.speed,
      moves: normals.slice(0, 3),
    } as unknown as CaughtBug['battle']
    return base
  })
  return cache
}

// その虫の ための さいきょうわざ（Lv30 こうげき／Lv40 へんか／Lv50 かいふく）。なければ null
export function worldUltimate(bugId: string, group: 'attack' | 'status' | 'heal'): SpecialMoveV2 | null {
  const w = byId.get(bugId)
  const m = w?.moves.find((x) => x.ultimate === group)
  return m ? appMove(m) : null
}

// わざ図鑑・わざ道場・ショップに のせる ための 一らん（せかいの こんちゅうの わざ）
export const WORLD_MOVES: LibraryMove[] = WORLD.flatMap((w) =>
  w.moves.map(
    (m) =>
      ({
        ...appMove(m),
        pattern: 'bigHit',
        tags: [],
        typeLabel: m.desc,
      }) as unknown as LibraryMove,
  ),
)

// でる かくりつ（レア度ごと）。N がいちばん よく でて、UR は めったに でない
const TIER_WEIGHT: Record<Tier, number> = { N: 62, R: 25, SR: 10, UR: 3 }

// つるせ などで であう 虫を 1ぴき えらぶ
export function randomWorldBug(): CaughtBug {
  const all = worldCaught()
  const total = WORLD.reduce((s, w) => s + TIER_WEIGHT[w.tier] / WORLD.filter((x) => x.tier === w.tier).length, 0)
  let r = Math.random() * total
  for (let i = 0; i < WORLD.length; i++) {
    const w = WORLD[i]
    r -= TIER_WEIGHT[w.tier] / WORLD.filter((x) => x.tier === w.tier).length
    if (r <= 0) return all[i]
  }
  return all[all.length - 1]
}

// つかまえた 虫 ＋ ストーリーで なかまに した せかいの こんちゅう（わざ道場・ショップ・バトル などで つかう）
export function withWorldFriends(bugs: CaughtBug[], cage: string[]): CaughtBug[] {
  const set = new Set(cage)
  return [...bugs, ...worldCaught().filter((b) => set.has(b.id))]
}
