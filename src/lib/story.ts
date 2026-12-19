// =============================================================
//  ストーリーモード（すごろく風のマップを すすむ）
// -------------------------------------------------------------
//  ・マップ＝「みつけたばしょ」。そのばしょで みつけた虫が 敵になる
//  ・スタート（敵なし）→ 虫のマス（よわい順）→ ゴール（敵なし）
//  ・倒すと けいけんち が たまり、レベルが あがると つよくなる
//  ここは けいさんだけ。みため（絵）は StoryPage 側。
// =============================================================
import type { CaughtBug, SpecialMoveV2 } from '../types'
import { battleStatsV2, tagsOf, usesFor } from './battleSetup'
import { MOVE_LIBRARY, SUPREME_MOVES, ULTIMATE_MOVES } from './moveLibrary'
import { assignEncounters } from '../data/encounters'
import { isWorldId, worldUltimate } from './world'
import { TONE_COUNT } from '../components/ParkScene'

// 引き継ぎバックアップ（storage.ts）からも 直接 よみかきする ので export する
export const SAVE_KEY = 'chomushi.story.v1'

// 公園のイラストは 10しゅるい。ばしょの名前から いつも おなじ絵に なる。
export const SCENE_COUNT = 10

// -------------------------------------------------------------
//  マップ（ステージ）の かたち
// -------------------------------------------------------------
export type CellKind = 'start' | 'battle' | 'goal'

export interface StoryCell {
  index: number // 0 から じゅんばん
  kind: CellKind
  bugId?: string // battle のときだけ
  level?: number // 敵の レベル（10マップモードで 1より 大きくなる）
  allyBugId?: string // さきの ステージでは 敵が なかまを つれてくる
  allyLevel?: number
  moreAllies?: { bugId: string; level: number }[] // 3びきめ・4ひきめの てき（さきの ステージ）
  encounterId?: string // であいの おはなし（マップの中で かぶらない）
  encounterMode?: 'catch' // つるせMAPの「むしとりモード」で であった ときだけ 'catch'
  col: number
  row: number
}

export interface StoryStage {
  id: string // ほぞんの かぎ（'ばしょ名' または 'quest:0'）
  title: string // がめんに 出す 名前
  kind: 'place' | 'quest'
  cells: StoryCell[]
  cols: number
  rows: number
  sceneIndex: number // 0〜9：どの公園の絵か
}

function hashStr(s: string): number {
  let h = 0
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0
  return h
}

// わざ 1つの つよさ（ステータスだけ 見ても じっさいの つよさは わからない）
function moveScore(m: SpecialMoveV2): number {
  if (m.kind === 'status') {
    let v = 16
    if (m.healRatio) v += m.healRatio * 60
    if (m.restSleep) v += 30
    if (m.statChanges?.length) v += m.statChanges.length * 8
    if (m.leech) v += m.leech.ratio * 40
    if (m.inflict) v += (m.inflict.chance / 100) * 22
    return v
  }
  const acc = (m.accuracy ?? 100) / 100
  const hits = m.hits ? (m.hits[0] + m.hits[1]) / 2 : 1
  let p = (m.fixedDamage ? m.fixedDamage * 2.2 : m.power) * hits * acc
  // ためる・うごけない・おくれて あたる わざは そのぶん よわく みる
  if (m.chargeTurns) p /= 1 + m.chargeTurns
  if (m.rechargeTurns) p /= 1 + m.rechargeTurns
  if (m.delayTurns) p /= 1 + m.delayTurns
  if (m.recoilRatio) p *= 1 - Math.min(0.4, m.recoilRatio)
  if (m.hpCostRatio) p *= 1 - Math.min(0.4, m.hpCostRatio)
  if (m.drainRatio) p *= 1 + m.drainRatio * 0.5
  if (m.inflict) p += (m.inflict.chance / 100) * 14
  return p
}

// 虫の つよさ（ならべる ときの ものさし）
// ステータスだけだと「つよそうに 見えて よわい虫」が さきの ステージに
// ならんで しまうので、もっている わざの つよさも 入れる。
export function bugPower(bug: CaughtBug): number {
  const s = battleStatsV2(bug)
  const ms = s.moves.map(moveScore)
  const best = ms.length ? Math.max(...ms) : 0
  const avg = ms.length ? ms.reduce((a, b) => a + b, 0) / ms.length : 0
  return s.hp + (s.attack + s.defense + s.speed) * 3 + best * 1.6 + avg * 1.2
}

// そのばしょで みつけた虫（あたらしい順ではなく、よわい順）
export function bugsOfPlace(bugs: CaughtBug[], place: string): CaughtBug[] {
  const p = place.trim()
  return bugs
    .filter((b) => b.captures.some((c) => (c.place ?? '').trim() === p))
    .sort((a, b) => bugPower(a) - bugPower(b) || a.name.localeCompare(b.name))
}

// ばしょの いちらん（虫が 1ぴき いじょう いる ところだけ）
export function storyPlaces(bugs: CaughtBug[]): { place: string; count: number }[] {
  const counts = new Map<string, number>()
  for (const bug of bugs) {
    const seen = new Set<string>()
    for (const c of bug.captures) {
      const p = (c.place ?? '').trim()
      if (!p || seen.has(p)) continue
      seen.add(p) // おなじ虫を 2回 かぞえない
      counts.set(p, (counts.get(p) ?? 0) + 1)
    }
  }
  return Array.from(counts.entries())
    .map(([place, count]) => ({ place, count }))
    .sort((a, b) => b.count - a.count || a.place.localeCompare(b.place))
}

// マップを くみたてる。
// スタート → 虫のマス（よわい順）→ ゴール を、へびのように おりかえして ならべる。
export function buildStage(bugs: CaughtBug[], place: string): StoryStage {
  const list = bugsOfPlace(bugs, place)
  const stories = assignEncounters(list.map((b) => b.order), `place:${place}`)
  const kinds: { kind: CellKind; bugId?: string; encounterId?: string }[] = [
    { kind: 'start' },
    ...list.map((b, i) => ({
      kind: 'battle' as const,
      bugId: b.id,
      encounterId: stories[i],
    })),
    { kind: 'goal' as const },
  ]
  const total = kinds.length
  const cols = Math.min(4, Math.max(2, total))
  const rows = Math.ceil(total / cols)

  const cells: StoryCell[] = kinds.map((k, i) => {
    const row = Math.floor(i / cols)
    const inRow = i % cols
    // ぐうすうの行は みぎへ、きすうの行は ひだりへ（へび）
    const col = row % 2 === 0 ? inRow : cols - 1 - inRow
    return { index: i, kind: k.kind, bugId: k.bugId, encounterId: k.encounterId, col, row }
  })

  return {
    id: place,
    title: place,
    kind: 'place',
    cells,
    cols,
    rows,
    sceneIndex: hashStr(place) % SCENE_COUNT,
  }
}

// -------------------------------------------------------------
//  10マップモード（みつけた虫 ぜんぶが たいしょう）
// -------------------------------------------------------------
//  ・30この マップ。1マップに 5ひき
//  ・さきに すすむほど つよい虫＋レベルも あがる
//  ・ひとつ クリアすると つぎの マップが あく
//  ・絵は 10まいを「ひるま／ゆうぐれ／よる」で つかいまわす
export const QUEST_MAPS = 30
export const QUEST_PER_MAP = 5
// 10マップモードの てきは さいごに Lv25 まで あがる
export const ENEMY_MAX_LEVEL = 25
// 10マップモードで ステージごとに 1ずつ レベルが あがる はんい（ステージ1〜20）。
// むかしは MAX_LEVEL（=20）を つかっていたが、MAX_LEVEL を 100 に した ので べつに もつ
const QUEST_LEVEL_STEPS = 20
// ステージ21〜：なかまも おなじレベル、さいきょうクラスの虫が つれてこられる
const LATE_FROM = 20
const FINAL_FROM = 25

export const questId = (index: number) => `quest:${index}`

// マップが とおしで なんばんめの 敵か → レベル
function questLevel(slot: number): number {
  const index = Math.floor(slot / QUEST_PER_MAP)
  const boss = slot % QUEST_PER_MAP === QUEST_PER_MAP - 1 ? 1 : 0
  // ステージ1〜20：1ずつ あがる
  // ステージ21〜30：ゆっくり あがって さいごは 25
  const base =
    index < QUEST_LEVEL_STEPS
      ? 1 + index
      : QUEST_LEVEL_STEPS +
        Math.round(
          ((index - (QUEST_LEVEL_STEPS - 1)) * (ENEMY_MAX_LEVEL - QUEST_LEVEL_STEPS)) /
            (QUEST_MAPS - QUEST_LEVEL_STEPS),
        )
  return Math.min(ENEMY_MAX_LEVEL, base + boss)
}

export function buildQuestStage(bugs: CaughtBug[], index: number): StoryStage {
  // よわい順に ならべて、マップごとに「まど」を ずらしながら 5ひき とる。
  // （1つの マップには ちがう虫が ならぶ。さきの マップほど つよい虫に なる）
  const sorted = [...bugs].sort((a, b) => bugPower(a) - bugPower(b) || a.name.localeCompare(b.name))
  const n = sorted.length
  const start =
    n <= QUEST_PER_MAP
      ? 0
      : Math.round((index * (n - QUEST_PER_MAP)) / (QUEST_MAPS - 1))
  const picks: { bug: CaughtBug; level: number }[] = []
  for (let i = 0; i < QUEST_PER_MAP; i++) {
    const slot = index * QUEST_PER_MAP + i
    // 虫が 5ひき より すくない ときだけ、おなじ虫が くりかえし 出る
    const at = n <= QUEST_PER_MAP ? i % n : start + i
    picks.push({ bug: sorted[at], level: questLevel(slot) })
  }

  const stories = assignEncounters(picks.map((p) => p.bug.order), questId(index))
  // ステージが すすむと、敵が なかまを つれて 2ひきで かかってくる
  const hasAlly = (i: number) => {
    if (index >= 8) return true // ステージ9〜：ぜんぶ 2ひき
    if (index >= 6) return i % 2 === 1 // ステージ7〜：ひとつ おきに
    if (index >= 4) return i === QUEST_PER_MAP - 1 // ステージ5〜：ボスだけ
    return false
  }
  // なかまを どこから えらぶか（ステージ26〜は さいきょうクラスから）
  const allyAt = (i: number, leaderAt: number) => {
    const raw =
      index >= FINAL_FROM
        ? n - 1 - ((i + 1) % QUEST_PER_MAP)
        : n <= QUEST_PER_MAP
          ? (i + 2) % n
          : start + ((i + 2) % QUEST_PER_MAP)
    let at = Math.max(0, Math.min(n - 1, raw))
    // リーダーと おなじ虫に なったら となりを つかう（ボスが 1ぴきに ならないように）
    if (at === leaderAt && n > 1) at = at > 0 ? at - 1 : at + 1
    return at
  }
  // 3びきめ・4ひきめの てき（さきの ステージほど おおい。ボスは さきに ふえる）
  const extraCount = (i: number) => {
    const boss = i === QUEST_PER_MAP - 1
    const odd = i % 2 === 1
    let k = 0
    if (index >= 19 || (index >= 15 && odd) || (index >= 11 && boss)) k = 1 // 3びき
    if (index >= 25 || (index >= 21 && odd) || (index >= 15 && boss)) k = 2 // 4ひき
    return k
  }
  const kinds: {
    kind: CellKind
    bugId?: string
    level?: number
    allyBugId?: string
    allyLevel?: number
    moreAllies?: { bugId: string; level: number }[]
    encounterId?: string
  }[] = [
    { kind: 'start' },
    ...picks.map((p, i) => {
      const leaderAt = n <= QUEST_PER_MAP ? i % n : Math.max(0, Math.min(n - 1, start + i))
      const ally = hasAlly(i) ? sorted[allyAt(i, leaderAt)] : undefined
      const allyLevel = Math.max(1, p.level - (index >= LATE_FROM ? 0 : 1))
      // 3びきめ いこうは、リーダー・なかまと かぶらない 虫を となりから えらぶ（虫が すくなければ かぶっても よい）
      const used = new Set([p.bug.id, ally?.id])
      const more: { bugId: string; level: number }[] = []
      const k = ally ? extraCount(i) : 0
      const base = allyAt(i, leaderAt)
      for (let d = 1; more.length < k && d < n; d++) {
        for (const at of [base - d, base + d]) {
          if (more.length >= k || at < 0 || at >= n || used.has(sorted[at].id)) continue
          used.add(sorted[at].id)
          more.push({ bugId: sorted[at].id, level: allyLevel })
        }
      }
      // 虫が すくなくて たりない ときは、おなじ虫が もう1ぴき 出る
      while (more.length < k && n > 0) more.push({ bugId: sorted[(leaderAt + more.length + 1) % n].id, level: allyLevel })
      return {
        kind: 'battle' as const,
        bugId: p.bug.id,
        level: p.level,
        allyBugId: ally && ally.id !== p.bug.id ? ally.id : undefined,
        // ステージ21〜：なかまも リーダーと おなじ レベル
        allyLevel,
        moreAllies: more.length > 0 ? more : undefined,
        encounterId: stories[i],
      }
    }),
    { kind: 'goal' as const },
  ]
  const total = kinds.length
  const cols = Math.min(4, Math.max(2, total))
  const rows = Math.ceil(total / cols)
  const cells: StoryCell[] = kinds.map((k, i) => {
    const row = Math.floor(i / cols)
    const inRow = i % cols
    const col = row % 2 === 0 ? inRow : cols - 1 - inRow
    return {
      index: i,
      kind: k.kind,
      bugId: k.bugId,
      level: k.level,
      allyBugId: k.allyBugId,
      allyLevel: k.allyLevel,
      moreAllies: k.moreAllies,
      encounterId: k.encounterId,
      col,
      row,
    }
  })

  return {
    id: questId(index),
    title: `ステージ ${index + 1}`,
    kind: 'quest',
    cells,
    cols,
    rows,
    // 10まいの 絵 × ひるま／ゆうぐれ／よる ＝ 30とおり
    sceneIndex: index % (SCENE_COUNT * TONE_COUNT),
  }
}

// そのマップが あいているか（ひとつ まえを クリアしたか）
export function questUnlocked(save: StorySave, index: number): boolean {
  if (index === 0) return true
  return !!save.goal[questId(index - 1)]
}

// -------------------------------------------------------------
//  レベルと けいけんち
// -------------------------------------------------------------
export const MAX_LEVEL = 100

// Lv20 までは これまで どおりの のびかた。Lv21 から さきは のびかたを かえる
const EARLY_LEVEL = 20

// つぎの レベルまでに ひつような けいけんち。
// Lv20 から さきは ずっと おなじ（305）に して、Lv100 まで とどく ように している
export function expToNext(level: number): number {
  return 20 + (Math.min(level, EARLY_LEVEL) - 1) * 15
}

// 敵を たおした ときに もらえる けいけんち
export function expForWin(enemy: CaughtBug, myLevel: number, enemyLevel = 1): number {
  const base = Math.round((bugPower(enemy) / 4) * (1 + (enemyLevel - 1) * 0.18))
  // レベルが はなれている ほど もらえる量が かわる（よわい敵は すくなく）
  const gap = Math.max(0.3, 1 - (myLevel - 1) * 0.06)
  return Math.max(3, Math.round(base * gap))
}

export interface BugLevel {
  level: number
  exp: number // いまのレベルでの たまり
}

export interface StorySave {
  levels: Record<string, BugLevel> // 虫のID → レベル
  cleared: Record<string, string[]> // マップ → たおした マス
  goal: Record<string, boolean> // マップ → ゴールに ついたか
  seen: Record<string, string[]> // マップ → もう 出会った マス（しゃしんを 見せる）
  moves?: Record<string, SpecialMoveV2[]> // 虫のID → おぼえなおした わざ3つ
  ultimates?: Record<string, SpecialMoveV2[]> // 虫のID → さいきょうわざ（わざ3つとは べつわく。さいだい3つ）
  party?: Record<string, string[]> // （ふるい形）マップごとの なかま
  cage?: string[] // むしかご：なかまに した虫の ID（ずっと のこる）
  trained?: Record<string, Record<string, TrainSteps>> // 虫のID → わざのID → わざ道場で きたえた かいすう
  lastCompanionIds?: string[] // 直近 つれていった なかまたち（さいだい3びき）
  lastCompanionId?: string // 直近 バトルに つれていった なかまの ID（つれていく？ がめんの ひだり はしに 出す）
  // ショップの「さいきょうの巻物」で おぼえた さいきょうわざ（虫のID → わざのID）。
  // まきもので おぼえた ぶんは Lv30／40／50 の わくに かかわらず すぐ つかえる
  scrollUltimates?: Record<string, string[]>
  // ショップの まきもので ふやした ふつうの わざの わく（虫のID → ふえた かず）。
  // わざの わくは レベルで ふえる（Lv1:1つ・Lv2:2つ・Lv4:3つ）が、まきもので あいている わくに すぐ おぼえられる
  extraMoveSlots?: Record<string, number>
  // チョウチョちゃん道場で おぼえた アルティメットわざ（虫のID → わざのID。さいだい SUPREME_MAX こ）
  supremes?: Record<string, string[]>
}

const emptySave = (): StorySave => ({
  levels: {},
  cleared: {},
  goal: {},
  seen: {},
  moves: {},
  ultimates: {},
  cage: [],
})

// ふるい ばん（2026-10-03）では さいきょうわざが ふつうの わざの わくに はいっていた。
// よみこむ ときに べつわくへ うつす（あいた わくは allMovesOf が もとの わざで うめる）
function splitUltimates(
  moves: Record<string, SpecialMoveV2[]>,
  ultimates: Record<string, SpecialMoveV2[]>,
): { moves: Record<string, SpecialMoveV2[]>; ultimates: Record<string, SpecialMoveV2[]> } {
  const outMoves: Record<string, SpecialMoveV2[]> = {}
  const outUlt: Record<string, SpecialMoveV2[]> = { ...ultimates }
  for (const [id, list] of Object.entries(moves)) {
    const ult = list.filter((m) => m.ultimate)
    outMoves[id] = list.filter((m) => !m.ultimate)
    for (const m of ult) {
      const have = outUlt[id] ?? []
      if (!have.some((x) => x.id === m.id)) outUlt[id] = [...have, m]
    }
  }
  return { moves: outMoves, ultimates: outUlt }
}

export function loadStory(): StorySave {
  try {
    const raw = localStorage.getItem(SAVE_KEY)
    if (!raw) return emptySave()
    const d = JSON.parse(raw) as Partial<StorySave>
    const split = splitUltimates(d.moves ?? {}, d.ultimates ?? {})
    return {
      levels: d.levels ?? {},
      cleared: d.cleared ?? {},
      goal: d.goal ?? {},
      seen: d.seen ?? {},
      moves: split.moves,
      ultimates: split.ultimates,
      // ふるい形（マップごとの なかま）は むしかごに まとめて ひきつぐ
      cage:
        d.cage ??
        Array.from(new Set(Object.values(d.party ?? {}).flat())),
      trained: d.trained ?? {},
      lastCompanionId: typeof d.lastCompanionId === 'string' ? d.lastCompanionId : undefined,
      lastCompanionIds: Array.isArray(d.lastCompanionIds)
        ? d.lastCompanionIds.filter((x: unknown) => typeof x === 'string').slice(0, 3)
        : typeof d.lastCompanionId === 'string'
          ? [d.lastCompanionId]
          : undefined,
      scrollUltimates: d.scrollUltimates ?? {},
      extraMoveSlots: d.extraMoveSlots ?? {},
      supremes: d.supremes ?? {},
    }
  } catch {
    return emptySave()
  }
}

export function saveStory(s: StorySave): void {
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify(s))
  } catch (e) {
    console.warn('ストーリーの ほぞんに しっぱい', e)
  }
}

export function levelOf(save: StorySave, bugId: string): BugLevel {
  return save.levels[bugId] ?? { level: 1, exp: 0 }
}

// けいけんちを くわえて、あがった ぶんを かえす
export function addExp(
  save: StorySave,
  bugId: string,
  gained: number,
): { save: StorySave; before: BugLevel; after: BugLevel; levelUps: number } {
  const before = levelOf(save, bugId)
  let { level, exp } = before
  exp += gained
  let levelUps = 0
  while (level < MAX_LEVEL && exp >= expToNext(level)) {
    exp -= expToNext(level)
    level++
    levelUps++
  }
  if (level >= MAX_LEVEL) exp = 0
  const after = { level, exp }
  return {
    save: { ...save, levels: { ...save.levels, [bugId]: after } },
    before,
    after,
    levelUps,
  }
}

// レベルぶんの つよさを ステータスに たす
// Lv1〜20 は これまでと まったく おなじ。Lv21〜100 は まいレベル なにかが あがりつづける：
//   たいりょく ＋1／レベル、こうげき ＋1／2レベル、すばやさ ＋1／3レベル、ぼうぎょ ＋1／4レベル
// ぼうぎょと たいりょくの のびを こうげきより ゆっくり に して、
// おなじ レベルどうしの バトルの ながさが Lv20 の ときと だいたい おなじに なる ように している
// （ぜんぶ おなじ はやさで のばすと ダメージが ふえず、HPだけ ふえて おわらなく なる）。
export function statsWithLevel(bug: CaughtBug, level: number) {
  const s = battleStatsV2(bug)
  const up = Math.max(0, level - 1)
  const early = Math.min(up, EARLY_LEVEL - 1)
  const late = up - early
  return {
    ...s,
    hp: Math.min(110, s.hp + early * 4) + late,
    attack: Math.min(99, s.attack + Math.floor(up / 2)),
    defense: Math.min(99, s.defense + Math.floor(early / 2) + Math.floor(late / 4)),
    speed: Math.min(99, s.speed + Math.floor(up / 3)),
  }
}

// -------------------------------------------------------------
//  すすみぐあい
// -------------------------------------------------------------
export function isCleared(save: StorySave, stageId: string, cell: StoryCell): boolean {
  if (cell.kind === 'start') return true
  if (cell.kind === 'goal') return !!save.goal[stageId]
  return (save.cleared[stageId] ?? []).includes(cellKey(cell))
}

// おなじ虫が べつのマスに 出ることが あるので、マスの ばんごうも いれて おぼえる
export function cellKey(cell: StoryCell): string {
  return `${cell.index}:${cell.bugId ?? ''}`
}

// いま いる マス（スタートから たおしつづけた ところまで）
export function currentIndex(save: StorySave, stage: StoryStage): number {
  let i = 0
  for (const cell of stage.cells) {
    if (cell.kind === 'start') continue
    if (isCleared(save, stage.id, cell)) i = cell.index
    else break
  }
  return i
}

// いま いける いちばん さきの マス（とうたつずみ＋そのつぎ1マス）
export function reachableIndex(save: StorySave, stage: StoryStage): number {
  let i = 0
  for (const cell of stage.cells) {
    if (cell.kind === 'start') { i = cell.index; continue }
    if (isCleared(save, stage.id, cell)) i = cell.index
    else return cell.index // まだの マスまでは いける（そこで バトル）
  }
  return i
}

export function markCleared(save: StorySave, stageId: string, cell: StoryCell): StorySave {
  if (cell.kind === 'goal') return { ...save, goal: { ...save.goal, [stageId]: true } }
  if (cell.kind !== 'battle' || !cell.bugId) return save
  const list = save.cleared[stageId] ?? []
  const key = cellKey(cell)
  if (list.includes(key)) return save
  return { ...save, cleared: { ...save.cleared, [stageId]: [...list, key] } }
}

// そのマップの すすみぐあいだけを まっさらに する（おはなしも また 見られる）
export function resetStage(save: StorySave, stageId: string): StorySave {
  const cleared = { ...save.cleared }
  const goal = { ...save.goal }
  const seen = { ...save.seen }
  delete cleared[stageId]
  delete goal[stageId]
  delete seen[stageId]
  // むしかごの なかまは のこる（マップの すすみぐあいだけ もどす）
  return { ...save, cleared, goal, seen }
}

// 虫の レベルを 1に もどす（すすみぐあいは そのまま）
export function resetLevel(save: StorySave, bugId: string): StorySave {
  const levels = { ...save.levels }
  const moves = { ...(save.moves ?? {}) }
  const ultimates = { ...(save.ultimates ?? {}) }
  delete levels[bugId]
  delete moves[bugId] // おぼえた わざも もとに もどす
  delete ultimates[bugId]
  const trained = { ...(save.trained ?? {}) }
  delete trained[bugId]
  const scrollUltimates = { ...(save.scrollUltimates ?? {}) }
  delete scrollUltimates[bugId]
  const extraMoveSlots = { ...(save.extraMoveSlots ?? {}) }
  delete extraMoveSlots[bugId]
  return { ...save, levels, moves, ultimates, trained, scrollUltimates, extraMoveSlots }
}

// ぜんぶの虫の レベルを 1に もどす
export function resetAllLevels(save: StorySave): StorySave {
  return { ...save, levels: {}, moves: {}, ultimates: {}, trained: {}, scrollUltimates: {}, extraMoveSlots: {} }
}

// -------------------------------------------------------------
//  わざを おぼえる（レベルが 2あがるごとに 1つ）
// -------------------------------------------------------------
export const LEARN_EVERY = 2

export const MAX_MOVES = 3

// レベルで つかえる わざの かず（Lv1は 1つ、2レベルごとに ふえる）
export function moveSlots(level: number): number {
  return Math.min(MAX_MOVES, 1 + Math.floor(level / LEARN_EVERY))
}

// いま つかえる ふつうの わざの かず（レベルの わく ＋ まきもので ふやした わく。さいだい 3）
export function moveSlotsOf(save: StorySave, bugId: string, level: number): number {
  return Math.min(MAX_MOVES, moveSlots(level) + (save.extraMoveSlots?.[bugId] ?? 0))
}

// まきもので、あいている わくに わざを おぼえる（とりかえ なし）。
// まだ つかえない わざ（レベルが あがると つかえる もの）は ひとつ うしろへ ずれる
export function addMoveToEmptySlot(
  save: StorySave,
  bug: CaughtBug,
  level: number,
  move: SpecialMoveV2,
): StorySave {
  const n = moveSlotsOf(save, bug.id, level)
  if (n >= MAX_MOVES) return save
  const rest = allMovesOf(save, bug).filter((m) => m.id !== move.id && m.name !== move.name)
  const list = [...rest.slice(0, n), move, ...rest.slice(n)].slice(0, MAX_MOVES)
  const next = setMoves(save, bug.id, list)
  return {
    ...next,
    extraMoveSlots: { ...(next.extraMoveSlots ?? {}), [bug.id]: (next.extraMoveSlots?.[bug.id] ?? 0) + 1 },
  }
}

// もっている ふつうの わざ ぜんぶ（おぼえなおして いれば そっち）。さいきょうわざは ふくまない。
// わくが へっていたら（さいきょうわざを べつわくに うつした あと など）もとの わざで うめる
export function allMovesOf(save: StorySave, bug: CaughtBug): SpecialMoveV2[] {
  const base = battleStatsV2(bug).moves
  const stored = save.moves?.[bug.id]?.filter((m) => !m.ultimate)
  if (!stored) return base
  const out = [...stored]
  for (const m of base) {
    if (out.length >= MAX_MOVES) break
    if (!out.some((x) => x.id === m.id || x.name === m.name)) out.push(m)
  }
  return out
}

// その虫が おぼえている さいきょうわざ（その レベルで つかえる ものだけ。こうげき→へんか→かいふく の じゅん）。
// いつも さいしんの せってい（つかえる かいすう など）で かえす
export function ultimatesOf(save: StorySave, bugId: string, level: number): SpecialMoveV2[] {
  const owned = save.ultimates?.[bugId] ?? []
  // さいきょうわざは しゅるいに かかわらず、レベルで ひらいた わく（Lv30/40/50 で 1/2/3つ）ぶん つかえる。
  // ショップの まきもので おぼえた わざは わくに かかわらず つかえる
  let slots = ULTIMATE_LEVELS.filter((u) => u.level <= level).length
  const fromScroll = new Set(save.scrollUltimates?.[bugId] ?? [])
  return owned
    .filter((m) => {
      if (fromScroll.has(m.id)) return true
      if (slots <= 0) return false
      slots--
      return true
    })
    .map((m) => {
      const def = ULTIMATE_MOVES.find((x) => x.id === m.id)
      return def ? { ...def } : m
    })
}

// いま つかえる わざ（ふつうの わざ レベルぶん ＋ さいきょうわざ ＋ アルティメットわざ）
// net: true の ときは つうしん用。アルティメットわざは つうしんでは つかえないので いれない
export function movesOf(
  save: StorySave,
  bug: CaughtBug,
  level: number,
  opts: { net?: boolean } = {},
): SpecialMoveV2[] {
  const base = baseMovesOf(save, bug, level).map((m) => applyTraining(m, save.trained?.[bug.id]?.[m.id]))
  return opts.net ? base : [...base, ...supremesOf(save, bug.id)]
}

// -------------------------------------------------------------
//  チョウチョちゃん道場：アルティメットわざ
// -------------------------------------------------------------
export const SUPREME_MAX = 1 // アルティメットわざの わく（ふつうの わざ・さいきょうわざとは べつ）

export function supremesOf(save: StorySave, bugId: string): SpecialMoveV2[] {
  return (save.supremes?.[bugId] ?? [])
    .map((id) => SUPREME_MOVES.find((m) => m.id === id))
    .filter((m): m is (typeof SUPREME_MOVES)[number] => !!m)
    .slice(0, SUPREME_MAX)
    .map((m) => ({ ...m }))
}

// アルティメットわざを おぼえる。いっぱいなら replaceId と とりかえる
export function addSupreme(save: StorySave, bugId: string, moveId: string, replaceId?: string): StorySave {
  const cur = (save.supremes?.[bugId] ?? []).filter((id) => id !== moveId)
  const list = replaceId ? cur.map((id) => (id === replaceId ? moveId : id)) : [...cur, moveId]
  return { ...save, supremes: { ...(save.supremes ?? {}), [bugId]: list.slice(0, SUPREME_MAX) } }
}

// きたえる まえの わざ（わざ道場で つかう）
export function baseMovesOf(save: StorySave, bug: CaughtBug, level: number): SpecialMoveV2[] {
  return [...allMovesOf(save, bug).slice(0, moveSlotsOf(save, bug.id, level)), ...ultimatesOf(save, bug.id, level)]
}

// -------------------------------------------------------------
//  わざ道場：わざを きたえる
// -------------------------------------------------------------
export const DOJO_MIN_LEVEL = 50
export const SUPREME_MIN_LEVEL = 70 // チョウチョちゃん道場（アルティメットわざ）に はいれる レベル

export type TrainKey = 'power' | 'uses' | 'accuracy' | 'heal' | 'revive'
export type TrainSteps = Partial<Record<TrainKey, number>>

export interface TrainOption {
  key: TrainKey
  label: string
  emoji: string
  perStep: string // 1かいで どれだけ ふえるか
  max: number // さいだい なんかい きたえられるか
}

// その わざで きたえられる こうもく
export function trainOptions(m: SpecialMoveV2): TrainOption[] {
  const out: TrainOption[] = []
  if (m.fixedDamage) {
    out.push({ key: 'power', label: 'ダメージ', emoji: '💥', perStep: '+5', max: 5 })
  } else if (m.kind === 'attack' && m.power > 0) {
    out.push({ key: 'power', label: 'いりょく', emoji: '💥', perStep: '+5', max: 5 })
  }
  if (m.accuracy != null && m.accuracy < 100) {
    out.push({
      key: 'accuracy',
      label: 'めいちゅうりつ',
      emoji: '🎯',
      perStep: '+5%',
      max: Math.min(5, Math.ceil((100 - m.accuracy) / 5)),
    })
  }
  if (m.healRatio) {
    out.push({ key: 'heal', label: 'かいふくりょう', emoji: '💚', perStep: '+5%', max: 5 })
  }
  if (m.revive) {
    out.push({ key: 'revive', label: 'ふっかつの せいこうりつ', emoji: '🌟', perStep: '+10%', max: 4 })
  }
  out.push({ key: 'uses', label: 'つかえる かいすう', emoji: '🔁', perStep: '+1かい', max: 3 })
  return out
}

// きたえた ぶんを わざに のせる（もとの わざは かえない）
export function applyTraining(m: SpecialMoveV2, t?: TrainSteps): SpecialMoveV2 {
  if (!t) return m
  const out: SpecialMoveV2 = { ...m }
  const lim = (key: TrainKey) =>
    Math.min(t[key] ?? 0, trainOptions(m).find((o) => o.key === key)?.max ?? 0)
  const pw = lim('power')
  if (pw) {
    if (out.fixedDamage) out.fixedDamage += pw * 5
    else out.power += pw * 5
  }
  const ac = lim('accuracy')
  if (ac && out.accuracy != null) out.accuracy = Math.min(100, out.accuracy + ac * 5)
  const hl = lim('heal')
  if (hl && out.healRatio) out.healRatio = Math.min(1, +(out.healRatio + hl * 0.05).toFixed(2))
  const rv = lim('revive')
  if (rv && out.revive) {
    out.revive = { ...out.revive, chance: Math.min(1, +(out.revive.chance + rv * 0.1).toFixed(2)) }
  }
  const us = lim('uses')
  if (us) out.uses += us
  return out
}

export function trainedSteps(save: StorySave, bugId: string, moveId: string, key: TrainKey): number {
  return save.trained?.[bugId]?.[moveId]?.[key] ?? 0
}

// 1だん きたえる（さいだいを こえない）
export function trainMove(save: StorySave, bugId: string, m: SpecialMoveV2, key: TrainKey): StorySave {
  const opt = trainOptions(m).find((o) => o.key === key)
  if (!opt) return save
  const cur = trainedSteps(save, bugId, m.id, key)
  if (cur >= opt.max) return save
  const byBug = { ...(save.trained?.[bugId] ?? {}) }
  byBug[m.id] = { ...(byBug[m.id] ?? {}), [key]: cur + 1 }
  return { ...save, trained: { ...(save.trained ?? {}), [bugId]: byBug } }
}

// -------------------------------------------------------------
//  なかま（ステージの なかだけ いっしょに たたかう）
// -------------------------------------------------------------
export const RECRUIT_CHANCE = 0.25 // たおした あと なかまに なりたがる かくりつ

// 大きい あるく マップ（つるせ など）で、1ぴきだけでなく 2ひき いっしょに であう かくりつ
export const DOUBLE_ENCOUNTER_CHANCE = 0.25
// おなじく 3びき／4ひき いっしょに であう かくりつ（DOUBLE と べつに）
export const TRIPLE_ENCOUNTER_CHANCE = 0.08
export const QUAD_ENCOUNTER_CHANCE = 0.04
// つれていける なかまの かず（じぶん＋なかま3びき＝4ひき）
export const MAX_COMPANIONS = 3

// てきの チーム（リーダー・なかま・3びきめ いこう）
export function foeTeamOf(cell: StoryCell): { bugId: string; level: number }[] {
  if (!cell.bugId) return []
  const team = [{ bugId: cell.bugId, level: cell.level ?? 1 }]
  if (cell.allyBugId) team.push({ bugId: cell.allyBugId, level: cell.allyLevel ?? 1 })
  for (const m of cell.moreAllies ?? []) team.push(m)
  return team
}

// むしかごの なかま（ずっと のこる）
export function cageOf(save: StorySave): string[] {
  return save.cage ?? []
}

// なかまに する（むしかごに いれる）
export function addToCage(save: StorySave, bugId: string, level: number): StorySave {
  if (cageOf(save).includes(bugId)) return save
  const next: StorySave = { ...save, cage: [...cageOf(save), bugId] }
  // たたかった ときの レベルを ひきつぐ（はじめてなら）
  if (!next.levels[bugId]) {
    next.levels = { ...next.levels, [bugId]: { level: Math.max(1, level), exp: 0 } }
  }
  return next
}

// にがす（むしかごから 出す）
export function releaseFromCage(save: StorySave, bugId: string): StorySave {
  return { ...save, cage: cageOf(save).filter((id) => id !== bugId) }
}

export function setMoves(
  save: StorySave,
  bugId: string,
  moves: SpecialMoveV2[],
): StorySave {
  return { ...save, moves: { ...(save.moves ?? {}), [bugId]: moves } }
}

// レベルが あがった とき、わざを おぼえられる レベルを またいだか
// （またいだ なかで いちばん たかい レベルを かえす）
export function learnLevelCrossed(before: number, after: number): number | null {
  for (let lv = after; lv > before; lv--) {
    if (lv % LEARN_EVERY === 0) return lv
  }
  return null
}

// その虫に にあう、まだ もっていない わざを 1つ えらぶ
export function newMoveFor(
  bug: CaughtBug,
  level: number,
  known: SpecialMoveV2[],
): SpecialMoveV2 | null {
  const knownIds = new Set(known.map((m) => m.id))
  const knownNames = new Set(known.map((m) => m.name))
  const tags = tagsOf(bug)
  let pool = MOVE_LIBRARY.filter(
    (m) => !knownIds.has(m.id) && !knownNames.has(m.name) && (m.minLevel ?? 0) <= level,
  )
  if (pool.length === 0) return null
  // レベルが ひくいうちは つよすぎる わざは 出さない
  const maxPower = 40 + level * 14
  const soft = pool.filter((m) => m.power <= maxPower)
  if (soft.length > 0) pool = soft
  const seed = hashStr(`${bug.id}/${level}`)
  const scored = pool
    .map((m, i) => ({
      m,
      s: m.tags.filter((t) => tags.includes(t)).length * 100 + ((seed >>> (i % 8)) % 37),
    }))
    .sort((a, b) => b.s - a.s)
  const pick = scored[0].m
  return { ...pick, uses: usesFor(pick) }
}

// -------------------------------------------------------------
//  さいきょうひっさつわざ（Lv30／40／50 で 1つずつ）
// -------------------------------------------------------------
export type UltimateGroup = 'attack' | 'status' | 'heal'

export const ULTIMATE_LEVELS: { level: number; group: UltimateGroup }[] = [
  { level: 30, group: 'attack' },
  { level: 40, group: 'status' },
  { level: 50, group: 'heal' },
]

// その レベルまでに おぼえて いるはずなのに まだ もっていない さいきょうわざの しゅるい
// （レベルアップの たびに しらべるので、とちゅうで アプリを とじても つぎで おぼえられる）
export function missingUltimates(
  save: StorySave,
  bugId: string,
  level: number,
): { level: number; group: UltimateGroup }[] {
  // もっている わざは しゅるいを とわず わくに はいる（とりかえで しゅるいが かたよっても OK）。
  // おなじ しゅるいの わざで うまっている わくから さきに かぞえ、のこりの わくに ほかの わざを あてる
  const remaining = [...(save.ultimates?.[bugId] ?? [])]
  const missing: { level: number; group: UltimateGroup }[] = []
  for (const u of ULTIMATE_LEVELS.filter((x) => x.level <= level)) {
    const i = remaining.findIndex((m) => m.ultimate === u.group)
    if (i >= 0) remaining.splice(i, 1)
    else missing.push(u)
  }
  return missing.slice(remaining.length)
}

// さいきょうわざを べつわくに おぼえる（さいだい 3つ）。
// replaceId を わたすと、もっている さいきょうわざの すきな 1つと とりかえる（しゅるいは とわない）
export function addUltimate(
  save: StorySave,
  bugId: string,
  move: SpecialMoveV2,
  replaceId?: string,
): StorySave {
  const cur = save.ultimates?.[bugId] ?? []
  const i = replaceId ? cur.findIndex((m) => m.id === replaceId) : -1
  const have = cur.filter((m) => m.id !== move.id || m.id === replaceId)
  const list = i >= 0 ? have.map((m) => (m.id === replaceId ? move : m)) : [...have, move]
  return { ...save, ultimates: { ...(save.ultimates ?? {}), [bugId]: list } }
}

// ショップの「さいきょうの巻物」で おぼえる（3つまで。いっぱいなら replaceId と とりかえ）。
// まきもので おぼえた わざは レベルに かかわらず すぐ つかえる
export function addScrollUltimate(
  save: StorySave,
  bugId: string,
  move: SpecialMoveV2,
  replaceId?: string,
): StorySave {
  const next = addUltimate(save, bugId, move, replaceId)
  const have = (next.scrollUltimates?.[bugId] ?? []).filter((id) => id !== replaceId)
  return {
    ...next,
    scrollUltimates: {
      ...(next.scrollUltimates ?? {}),
      [bugId]: have.includes(move.id) ? have : [...have, move.id],
    },
  }
}

// その虫に にあう、まだ もっていない さいきょうわざを 1つ えらぶ（虫ごとに いつも おなじ）
export function ultimateMoveFor(
  bug: CaughtBug,
  group: UltimateGroup,
  known: SpecialMoveV2[],
): SpecialMoveV2 | null {
  const knownIds = new Set(known.map((m) => m.id))
  // せかいの こんちゅうは その虫の ための さいきょうわざが あれば それを おぼえる
  if (isWorldId(bug.id)) {
    const own = worldUltimate(bug.id, group)
    if (own && !knownIds.has(own.id)) return own
  }
  const pool = ULTIMATE_MOVES.filter((m) => m.ultimate === group && !knownIds.has(m.id))
  if (pool.length === 0) return null
  const tags = tagsOf(bug)
  const seed = hashStr(`${bug.id}/ult/${group}`)
  const pick = pool
    .map((m, i) => ({
      m,
      s: m.tags.filter((t) => tags.includes(t)).length * 100 + ((seed >>> (i % 8)) % 37),
    }))
    .sort((a, b) => b.s - a.s)[0].m
  return { ...pick }
}

// しゃしんを あかす（一度 出会った マス）
export function isSeen(save: StorySave, stageId: string, cell: StoryCell): boolean {
  if (cell.kind !== 'battle') return true
  return (save.seen[stageId] ?? []).includes(cellKey(cell))
}

export function markSeen(save: StorySave, stageId: string, cell: StoryCell): StorySave {
  if (cell.kind !== 'battle') return save
  const list = save.seen[stageId] ?? []
  const key = cellKey(cell)
  if (list.includes(key)) return save
  return { ...save, seen: { ...save.seen, [stageId]: [...list, key] } }
}
