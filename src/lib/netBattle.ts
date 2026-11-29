// =============================================================
//  つうしんバトル（Firebase Realtime Database ごしの 1〜4ひき ずつ）
// -------------------------------------------------------------
//  ・さいしょの field（フィールド）は、ホスト・ゲスト どちらも
//    おなじ チームデータ（team）から createField() で じぶんで つくる。
//    createField() 自体は 乱数を つかわない ので、2つの はしで
//    ズレなく おなじ ものが できる。
//  ・チームは 1〜4ひき。なかまを なんびき つれていくかは それぞれ じぶんで きめられる
//    （ホストと ゲストで にんずうが ちがっても、エンジンは そのまま たたかえる）。
//  ・2ターンめ いこう（resolveTurn は 乱数を つかう）は、
//    部屋を つくった がわ（ホスト）だけが けいさんして、
//    けっかを Realtime Database に 書きこむ。ゲストは それを うけとって 見るだけ。
//  ・しゃしん（データURL）は 部屋づくりの ときに 1回だけ やりとりし、
//    毎ターンの field には ふくめない（かるく する ため）。
// =============================================================
import { child, get, onDisconnect, onValue, ref, remove, set, update } from 'firebase/database'
import { db, ensureSignedIn } from './firebase'
import {
  createField,
  makeFighter,
  resolveTurn,
  type Command,
  type Field,
  type Fighter,
  type StatusState,
} from './battleEngine'
import type { CaughtBug, SpecialMoveV2 } from '../types'
import { levelOf, movesOf, statsWithLevel, type StorySave } from './story'
import { mainPhoto } from './storage'
import { pickFreeRoomCode, ROOM_STALE_MS } from './roomWords'

export interface BugSnapshot {
  name: string
  photo: string
  hp: number
  attack: number
  defense: number
  speed: number
  moves: SpecialMoveV2[]
}

// もっていく チーム（1〜4ひき）
export const NET_TEAM_MAX = 4
export type Team = BugSnapshot[]

// ストーリーモードで そだてた 今のレベルの すがたを きりだす
export function buildSnapshot(bug: CaughtBug, save: StorySave): BugSnapshot {
  const level = levelOf(save, bug.id).level
  const s = statsWithLevel(bug, level)
  return {
    name: bug.name,
    photo: mainPhoto(bug),
    hp: s.hp,
    attack: s.attack,
    defense: s.defense,
    speed: s.speed,
    moves: movesOf(save, bug, level, { net: true }),
  }
}

// ネットに のせる ための、かるい Fighter（しゃしん・図鑑データは のぞく）
export type LiteFighter = Omit<Fighter, 'bug' | 'photo'>

// ログ1行ごとの「そのときの すがた」。1行ずつ アニメーションを 見せる ために、
// 見た目に かかわる ものだけに しぼって 送る（わざ一覧などは ふくめない）。
export interface LiteStepFighter {
  uid: string
  hp: number
  fainted: boolean
  statuses: StatusState[]
  rank: Fighter['rank']
  charging: { hidden: boolean } | null
}
export interface LiteStep {
  line: string
  fighters: LiteStepFighter[]
}

export interface LiteField {
  fighters: LiteFighter[]
  turnCount: number
  over: boolean
  winner: Field['winner']
  log: string[] // その ターンの ログだけ（るいせきしない）
  steps: LiteStep[] // log と おなじ ながさ。1行ごとの すがた（さいせい用）
}

export type Role = 'host' | 'guest'

// このアプリの ばんごう（あいてと ばんが ちがうと 演出などが そろわないので けいこくに つかう）
export const BUILD_ID: string = __BUILD_ID__

export interface RoomSide {
  uid: string
  name: string
  team: Team
  build?: string // ふるい ばんの アプリが つくった 部屋には ない
}

export interface RoomState {
  createdAt: number
  status: 'waiting' | 'battling'
  host: RoomSide
  guest?: RoomSide
  field?: LiteField
  // それぞれの がわが、じぶんの 生きている虫ぜんいんぶんの めいれいを
  // そろえてから 1かいだけ 書きこむ（にんずうぶん の はいれつ）
  commands?: { host?: Command[]; guest?: Command[] }
}

// その あいことばの へやが いま あるか（ふるい まま のこった へやは あいている あつかい）
async function roomTaken(code: string): Promise<boolean> {
  const snap = await get(child(roomRef(code), 'createdAt'))
  return snap.exists() && Date.now() - Number(snap.val()) < ROOM_STALE_MS
}

function roomRef(code: string) {
  return ref(db, `rooms/${code.toUpperCase()}`)
}

// Firebase は undefined を もつ値を きらうので、JSON往復で きれいに する
function sanitize<T>(v: T): T {
  return JSON.parse(JSON.stringify(v))
}

export function toLiteField(f: Field): LiteField {
  return sanitize({
    fighters: f.fighters.map((x) => {
      const { bug: _bug, photo: _photo, ...rest } = x
      return rest
    }),
    turnCount: f.turnCount,
    over: f.over,
    winner: f.winner,
    log: f.log,
    steps: f.steps.map((s) => ({
      line: s.line,
      fighters: s.fighters.map((x) => ({
        uid: x.uid,
        hp: x.hp,
        fainted: x.fainted,
        statuses: x.statuses,
        rank: x.rank,
        charging: x.charging ? { hidden: x.charging.hidden } : null,
      })),
    })),
  })
}

// ダミーの CaughtBug（Fighter.bug の 型を みたす だけ。中身は つかわない）
function dummyBug(name: string): CaughtBug {
  return {
    id: 'net',
    name,
    order: 'ふめい',
    rarity: 1,
    habitat: 'ふめい',
    captures: [],
    mainCaptureId: '',
    corrected: false,
  }
}

// uid（'me0'／'foe1' など）から、チームの なんばんめかを よみとる
function teamPhoto(uid: string, hostTeam: Team, guestTeam: Team): string {
  const m = uid.match(/^(me|foe)(\d+)$/)
  if (!m) return ''
  const team = m[1] === 'me' ? hostTeam : guestTeam
  return team[Number(m[2])]?.photo ?? ''
}

// ホスト・ゲスト どちらの はしでも おなじ ものが できる、さいしょの field
export function buildInitialField(hostTeam: Team, guestTeam: Team): Field {
  const hostFighters = hostTeam.map((s, i) => makeFighter(dummyBug(s.name), s, `me${i}`, 'me', s.photo))
  const guestFighters = guestTeam.map((s, i) =>
    makeFighter(dummyBug(s.name), s, `foe${i}`, 'foe', s.photo),
  )
  return createField([...hostFighters, ...guestFighters])
}

// 同期された LiteField から、ホストが つづきの resolveTurn を よべる ように
// 本物の Field を くみたてなおす（ページの さいよみこみ 直後など）。
// pending（ちえんわざの よやく）だけは のらない ため、まれに その わざの
// とちゅうだった ばあいは きえてしまうが、それ以外の じょうたいは そのまま もどる。
export function hydrateField(lite: LiteField, hostTeam: Team, guestTeam: Team): Field {
  return {
    // Realtime Database は からの配列（[]）を おとして undefined に する ので、
    // もどす ときに かならず 配列に なるように しておく（さもないと resolveTurn が こわれる）
    fighters: lite.fighters.map((f) => ({
      ...f,
      photo: teamPhoto(f.uid, hostTeam, guestTeam),
      bug: dummyBug(f.name),
      statuses: f.statuses ?? [],
      moves: f.moves ?? [],
      usesLeft: f.usesLeft ?? [],
    })),
    turnCount: lite.turnCount,
    pending: [],
    log: [],
    steps: [],
    over: lite.over,
    winner: lite.winner,
  }
}

// 部屋を つくる（じぶんが ホスト）。あいことば（へやの なまえ）を かえす。
export async function createRoom(name: string, team: Team): Promise<string> {
  const user = await ensureSignedIn()
  // あいことばは えいごの ことば（roomWords.ts）。つかわれて いたら べつの ことばに する
  const code = await pickFreeRoomCode(roomTaken)
  const state: RoomState = {
    createdAt: Date.now(),
    status: 'waiting',
    host: { uid: user.uid, name, team: sanitize(team), build: BUILD_ID },
  }
  await set(roomRef(code), sanitize(state))
  onDisconnect(roomRef(code)).remove()
  return code
}

// あいことばを 入れて 部屋に 入る（じぶんが ゲスト）
export async function joinRoom(code: string, name: string, team: Team): Promise<void> {
  const user = await ensureSignedIn()
  const snap = await get(roomRef(code))
  if (!snap.exists()) throw new Error('その あいことばの 部屋が 見つかりません。つづりを たしかめてね。')
  const state = snap.val() as RoomState
  const kind = (state as { kind?: string }).kind
  if (kind === 'gift' || kind === 'trade')
    throw new Error('それは 虫を おくる へやです。「ともだちに おくる」から はいってね。')
  if (kind === 'speed') throw new Error('それは スピードの へやです。「カードゲーム」の「スピード」から はいってね。')
  if (kind === 'poker') throw new Error('それは ポーカーの へやです。「カードゲーム」の「ポーカー」から はいってね。')
  if (kind === 'pageone') throw new Error('それは ページワンの へやです。「カードゲーム」の「ページワン」から はいってね。')
  if (kind === 'card')
    throw new Error('それは カードゲームの へやです。「カードゲーム」の「つうしんで あそぶ」から はいってね。')
  if (kind === 'race')
    throw new Error('それは レースの へやです。「レース」の「つうしんで あそぶ」から はいってね。')
  if (state.guest) throw new Error('その 部屋には もう 2人 そろっています。')
  // Firebase は undefined を もつ値を おくれないので、かならず きれいに してから おくる
  const guest: RoomSide = { uid: user.uid, name, team: sanitize(team), build: BUILD_ID }
  // さいしょの field は 乱数を つかわない ので、ここで つくって そのまま 書きこんで OK
  const initialField = toLiteField(buildInitialField(state.host.team, team))
  await update(roomRef(code), { guest, status: 'battling', field: initialField })
  onDisconnect(child(roomRef(code), 'guest')).remove()
}

// 部屋の じょうたいを かんしする
export function watchRoom(code: string, cb: (state: RoomState | null) => void): () => void {
  return onValue(roomRef(code), (snap) => cb(snap.exists() ? (snap.val() as RoomState) : null))
}

// じぶんの てを だす（生きている虫 ぜんいんぶん、そろえてから 1かいだけ よぶ）
export async function submitCommands(code: string, role: Role, commands: Command[]): Promise<void> {
  await update(child(roomRef(code), 'commands'), { [role]: sanitize(commands) }).catch((e) => {
    console.warn('つうしんバトル：てを 送れませんでした', e)
  })
}

// ホストだけが よぶ：両方の てが そろっていたら 1ターン すすめて 書きこむ。
// すすんだ あとの Field（ホストが つぎの ターンの けいさんに つかう）を かえす。
export function resolveIfReady(
  code: string,
  hostField: Field,
  commands: { host?: Command[]; guest?: Command[] } | undefined,
): Field | null {
  if (!commands?.host || !commands.guest) return null
  const next = resolveTurn(hostField, [...commands.host, ...commands.guest])
  update(roomRef(code), { field: toLiteField(next), commands: null }).catch((e) =>
    console.warn('つうしんバトル：field の 書きこみに しっぱい', e),
  )
  return next
}

// 部屋を 出る（のこっている ほうが こまらない ように、へやごと けす）
export async function leaveRoom(code: string): Promise<void> {
  try {
    await remove(roomRef(code))
  } catch {
    // すでに 消えていても きにしない
  }
}
