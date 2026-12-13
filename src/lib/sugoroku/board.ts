// =============================================================
//  ちょうむしの森 だいぼうけん すごろく：ボード（マスの ばしょと つながり）
// -------------------------------------------------------------
//  ・絵（1281×1227）の うえの マスの まんなかの ざひょう（4きせつ きょうつう）
//  ・0 = スタート（かんばん）、41 = ゴール（大木の とびら）
//  ・16 で わかれみち：17〜22 もり（あぶない ちかみち）／23〜29 みずべ（あんぜんな とおまわり）
//  ・22 と 29 の つぎは 30（ごうりゅう）
// =============================================================

export const BOARD_W = 1281
export const BOARD_H = 1227
export const SQ_D = 62 // マスの わくの おおきさ（絵の うえで）

export type SqType = 'sagasu' | 'quiz' | 'battle' | 'teki' | 'ame' | 'mitsu' | 'okuru' | 'kaze' | 'kisetsu' | 'plain' | 'start' | 'goal'
export type Area = 'hana' | 'kusa' | 'mizu' | 'mori' | 'yoru' | 'taiboku'

export const AREA_NAME: Record<Area, string> = {
  hana: 'はなばたけ',
  kusa: 'くさむら',
  mizu: 'みずべ',
  mori: 'もり',
  yoru: 'よるの もり',
  taiboku: 'ちょうむしの 大木',
}

export interface Square {
  i: number
  x: number
  y: number
  type: SqType
  area: Area
  next: number[]
}

// [x, y, しゅるい, エリア]
const RAW: [number, number, SqType, Area][] = [
  [128, 1082, 'start', 'hana'], // 0
  // はなばたけ → くさむら（したの みち）
  [273, 1087, 'plain', 'hana'],
  [385, 1101, 'sagasu', 'hana'],
  [495, 1110, 'quiz', 'hana'],
  [600, 1120, 'sagasu', 'hana'],
  [699, 1112, 'mitsu', 'kusa'],
  [795, 1099, 'kaze', 'kusa'],
  [909, 1113, 'sagasu', 'kusa'],
  [1020, 1097, 'ame', 'kusa'],
  [1129, 1083, 'sagasu', 'kusa'],
  // みぎの のぼり
  [1192, 1002, 'battle', 'kusa'], // 10
  [1178, 894, 'sagasu', 'kusa'],
  [1185, 789, 'kisetsu', 'kusa'],
  [1194, 685, 'sagasu', 'kusa'],
  // ピンクの みち
  [1091, 673, 'okuru', 'hana'],
  [988, 708, 'sagasu', 'hana'],
  [871, 724, 'plain', 'hana'], // 16 わかれみち
  // もり（あぶない ちかみち）
  [766, 648, 'teki', 'mori'], // 17
  [676, 597, 'sagasu', 'mori'],
  [550, 571, 'battle', 'mori'],
  [450, 557, 'teki', 'mori'],
  [354, 566, 'sagasu', 'mori'],
  [256, 554, 'mitsu', 'mori'], // 22
  // みずべ（あんぜんな とおまわり）
  [786, 758, 'sagasu', 'mizu'], // 23
  [686, 790, 'quiz', 'mizu'],
  [567, 792, 'sagasu', 'mizu'],
  [458, 807, 'ame', 'mizu'],
  [354, 806, 'sagasu', 'mizu'],
  [253, 798, 'okuru', 'mizu'],
  [148, 788, 'sagasu', 'mizu'], // 29
  // ごうりゅう → よるの もり
  [146, 517, 'kisetsu', 'mori'], // 30
  [102, 409, 'sagasu', 'yoru'],
  [100, 297, 'teki', 'yoru'],
  [185, 249, 'sagasu', 'yoru'],
  [292, 261, 'quiz', 'yoru'],
  [388, 222, 'ame', 'yoru'],
  [489, 203, 'sagasu', 'yoru'],
  [593, 204, 'battle', 'yoru'],
  // 大木へ
  [687, 228, 'sagasu', 'taiboku'],
  [780, 278, 'okuru', 'taiboku'],
  [936, 270, 'quiz', 'taiboku'], // 40
  [1012, 215, 'goal', 'taiboku'], // 41
]

export const BRANCH = 16
export const FOREST_FIRST = 17
export const WATER_FIRST = 23
export const MERGE = 30
export const GOAL = 41

export const SQUARES: Square[] = RAW.map(([x, y, type, area], i) => {
  let next: number[] = i < GOAL ? [i + 1] : []
  if (i === BRANCH) next = [FOREST_FIRST, WATER_FIRST]
  if (i === 22 || i === 29) next = [MERGE]
  return { i, x, y, type, area, next }
})

// ゴールまでの のこり マス（みじかい みち）
export const DIST: number[] = (() => {
  const d = SQUARES.map(() => Infinity)
  d[GOAL] = 0
  for (let k = 0; k < 60; k++)
    for (const s of SQUARES) for (const n of s.next) d[s.i] = Math.min(d[s.i], d[n] + 1)
  return d
})()

// ゴールに ちかい ほど 大きい（じゅんいの めやす）
export const progressOf = (sq: number) => 100 - DIST[sq]
