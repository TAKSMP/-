// =============================================================
//  ちょうむしすごろく：えらべる 虫（キャラクター）
// -------------------------------------------------------------
//  ・なまえ・目・カード・コマ・かお・とくいわざ・ステータスを ID ひとつで まとめる
//  ・画像の ファイルめいは ID と おなじ（public/sugoroku/select/{cards|tokens|portraits}/{id}.webp）
//  ・ステータス（たいりょく・すばやさ・わざ）は いまの カード（しんバージョン）から かりる。
//    おなじ 虫が いない ときは いちばん ちかい なかまの カードを つかう（base）
//  ・とくいわざは これまでの「目ごとの とくいわざ」（skillOf）の まま
// =============================================================
import type { Card } from '../cardGame/cards'
import { printedDeck } from '../cardGame/printed'
import { skillOf, type Skill } from './game'

export type CharId =
  | 'kabutomushi'
  | 'ookuwagata'
  | 'monshirochou'
  | 'agehachou'
  | 'shiokaratonbo'
  | 'tonosamabatta'
  | 'minminzemi'
  | 'nihonmitsubachi'
  | 'ookamakiri'
  | 'nanahoshitentou'

// うごきかた（みため だけ。すすむ かずや ルールは かえない）
export type Motion = 'flutter' | 'glide' | 'jump' | 'march' | 'buzz' | 'pounce' | 'float' | 'bounce'

export interface CharDef {
  id: CharId
  name: string
  order: string
  motion: Motion
  base: string // ステータスを かりる カード（printedCards.json の id）
  baseName: string
}

export const CHARACTERS: CharDef[] = [
  { id: 'kabutomushi', name: 'カブトムシ', order: 'コウチュウ目', motion: 'march', base: 's017', baseName: 'シラケオオキバウスバカミキリ' },
  { id: 'ookuwagata', name: 'オオクワガタ', order: 'コウチュウ目', motion: 'march', base: 's047', baseName: 'ノコギリクワガタ' },
  { id: 'monshirochou', name: 'モンシロチョウ', order: 'チョウ目', motion: 'flutter', base: 's020', baseName: 'モンシロチョウ' },
  { id: 'agehachou', name: 'アゲハチョウ', order: 'チョウ目', motion: 'flutter', base: 's046', baseName: 'キアゲハ' },
  { id: 'shiokaratonbo', name: 'シオカラトンボ', order: 'トンボ目', motion: 'glide', base: 's051', baseName: 'オオシオカラトンボ' },
  { id: 'tonosamabatta', name: 'トノサマバッタ', order: 'バッタ目', motion: 'jump', base: 's003', baseName: 'トノサマバッタ' },
  { id: 'minminzemi', name: 'ミンミンゼミ', order: 'カメムシ目', motion: 'float', base: 's030', baseName: 'アブラゼミ' },
  { id: 'nihonmitsubachi', name: 'ニホンミツバチ', order: 'ハチ目', motion: 'buzz', base: 's032', baseName: 'ミツバチ' },
  { id: 'ookamakiri', name: 'オオカマキリ', order: 'カマキリ目', motion: 'pounce', base: 's024', baseName: 'ハラビロカマキリ(ようちゅう)' },
  { id: 'nanahoshitentou', name: 'ナナホシテントウ', order: 'コウチュウ目', motion: 'bounce', base: 's050', baseName: 'ナナホシテントウ' },
]
export const CHAR_BY_ID = new Map(CHARACTERS.map((c) => [c.id, c]))
export const charOf = (id: CharId): CharDef => CHAR_BY_ID.get(id) ?? CHARACTERS[0]

// おなじ 虫を なんにんも えらべるか（あとで きんしに する ときは false）
export const ALLOW_SAME_CHAR = true

const url = (p: string) => new URL(`sugoroku/select/${p}`, new URL(import.meta.env.BASE_URL, document.baseURI)).href
export const selAsset = url
export const charCardImg = (id: CharId) => url(`cards/${id}.webp`)
export const charToken = (id: CharId) => url(`tokens/${id}.webp`)
export const charFace = (id: CharId) => url(`portraits/${id}.webp`)

export const charSkill = (id: CharId): Skill => skillOf(charOf(id).order)

// ゲームで つかう カード（なまえ・目・しゃしんは この 虫、ステータスは base から）
let cache: Map<CharId, Card> | null = null
export function charCard(id: CharId): Card {
  if (!cache) {
    const all = new Map(printedDeck('both', []).map((c) => [c.key, c]))
    cache = new Map(
      CHARACTERS.map((d) => {
        const b = all.get(`pc:${d.base}`)!
        const card: Card = {
          ...b,
          key: `ch:${d.id}`,
          bugId: `ch:${d.id}`,
          name: d.name,
          order: d.order,
          photo: charFace(d.id),
          no: undefined,
          of: undefined,
        } as Card
        return [d.id, card]
      }),
    )
  }
  return cache.get(id)!
}

// さきに よみこんで おく（えらぶ ときや うごく ときに またない）
let preloaded = false
export function preloadCharacterAssets() {
  if (preloaded) return
  preloaded = true
  const list = [
    'bg.webp',
    ...['frame', 'frame-on', 'frame-off', 'back', 'ok-off', 'ok-on', 'spark', 'check', 'plank', 'glow', 'cpu-label', 'pill'].map(
      (n) => `ui/${n}.webp`,
    ),
    ...['p1', 'p2', 'p3', 'p4', 'cpu'].map((n) => `panels/${n}.webp`),
    ...CHARACTERS.flatMap((c) => [`cards/${c.id}.webp`, `tokens/${c.id}.webp`, `portraits/${c.id}.webp`]),
  ]
  for (const p of list) {
    const im = new Image()
    im.src = url(p)
  }
}
