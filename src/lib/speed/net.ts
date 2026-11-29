// =============================================================
//  ちょうむしスピード：つうしん（2人）
// -------------------------------------------------------------
//  ・へやは rooms/{あいことば}。kind: 'speed' で みわける
//  ・つくった ひと（ホスト）＝ がわ 'me'、はいった ひと（ゲスト）＝ がわ 'cpu'
//  ・ホストが カード・しゃしんを よういして「はじめる」。state を 書けるのは ホストだけ
//  ・ゲストは じぶんの て（だす／えらぶ）を acts/{uid} に 書く → ホストが じゅんに はんえい
//  ・「スピー…ド！」の タイミングも ホストが きめて state.call で みんなに しらせる
// =============================================================
import { child, get, onDisconnect, onValue, ref, remove, set, update } from 'firebase/database'
import { db, ensureSignedIn } from '../firebase'
import { pickFreeRoomCode, ROOM_STALE_MS } from '../roomWords'
import { BUILD_ID } from '../netBattle'
import { hydrateSp, type SpCard, type SpState } from './engine'

export interface SpMember {
  name: string
  at: number
  build?: string
}
export interface SpAct {
  n: number // おなじ てを 2かい つかわない ための ばんごう
  type: 'play' | 'choose'
  slot: number
}
export interface SpRoom {
  kind: 'speed'
  createdAt: number
  status: 'waiting' | 'playing'
  host: string
  members: Record<string, SpMember>
  cards?: SpCard[]
  photos?: string[]
  state?: SpState
  acts?: Record<string, Record<string, SpAct>> // uid → ばんごう → て（はやく おしても きえない ように ためる）
}

export const SPEED_MAX_PLAYERS = 2

const roomRef = (code: string) => ref(db, `rooms/${code.toUpperCase()}`)
const sanitize = <T,>(v: T): T => JSON.parse(JSON.stringify(v))

async function roomTaken(code: string): Promise<boolean> {
  const snap = await get(child(roomRef(code), 'createdAt'))
  return snap.exists() && Date.now() - Number(snap.val()) < ROOM_STALE_MS
}

export function normalizeSp(raw: SpRoom): SpRoom {
  return {
    ...raw,
    members: raw.members ?? {},
    cards: (raw.cards ?? []).map((c) => ({ ...c, moves: c.moves ?? [] })),
    photos: raw.photos ?? [],
    acts: raw.acts ?? {},
    state: raw.state ? hydrateSp(raw.state) : undefined,
  }
}

export const memberList = (room: SpRoom): { id: string; name: string }[] =>
  Object.entries(room.members)
    .sort((a, b) => a[1].at - b[1].at)
    .map(([id, m]) => ({ id, name: m.name }))

export async function myUid(): Promise<string> {
  return (await ensureSignedIn()).uid
}

export async function createSpRoom(name: string): Promise<string> {
  const user = await ensureSignedIn()
  const code = await pickFreeRoomCode(roomTaken)
  const room: SpRoom = {
    kind: 'speed',
    createdAt: Date.now(),
    status: 'waiting',
    host: user.uid,
    members: { [user.uid]: { name, at: Date.now(), build: BUILD_ID } },
  }
  await set(roomRef(code), sanitize(room))
  onDisconnect(roomRef(code)).remove()
  return code
}

export async function joinSpRoom(code: string, name: string): Promise<void> {
  const user = await ensureSignedIn()
  const snap = await get(roomRef(code))
  if (!snap.exists()) throw new Error('その あいことばの へやが 見つかりません。つづりを たしかめてね。')
  const room = snap.val() as { kind?: string; status?: string; members?: Record<string, SpMember> }
  if (room.kind !== 'speed') throw new Error('それは スピードの へやでは ありません。')
  if (room.status !== 'waiting') throw new Error('その へやは もう はじまっています。')
  const n = Object.keys(room.members ?? {}).length
  if (n >= SPEED_MAX_PLAYERS && !room.members?.[user.uid]) throw new Error('その へやは もう 2人 いっぱいです。')
  await set(child(roomRef(code), `members/${user.uid}`), { name, at: Date.now(), build: BUILD_ID })
  onDisconnect(child(roomRef(code), `members/${user.uid}`)).remove()
}

export function watchSpRoom(code: string, cb: (room: SpRoom | null) => void): () => void {
  return onValue(roomRef(code), (snap) => cb(snap.exists() ? normalizeSp(snap.val() as SpRoom) : null))
}

export async function startSpRoom(code: string, cards: SpCard[], photos: string[], state: SpState): Promise<void> {
  await update(roomRef(code), sanitize({ cards, photos, state, status: 'playing', acts: null }))
}

// ホストだけ：いまの state を 書く
export function writeSpState(code: string, state: SpState): void {
  update(roomRef(code), sanitize({ state })).catch((e) => console.warn('スピード：書きこみに しっぱい', e))
}

let lastN = 0
export async function sendSpAct(code: string, uid: string, type: SpAct['type'], slot: number): Promise<void> {
  const a: SpAct = { n: Date.now(), type, slot }
  if (a.n <= lastN) a.n = lastN + 1
  lastN = a.n
  await set(child(roomRef(code), `acts/${uid}/${a.n}`), a).catch((e) => console.warn('スピード：おくれませんでした', e))
}

// ホストだけ：まだ はんえい していない ゲストの てを じゅんばんに とりだす
export function newActs(room: SpRoom, seen: Map<string, number>): { uid: string; act: SpAct }[] {
  const out: { uid: string; act: SpAct }[] = []
  for (const [uid, list] of Object.entries(room.acts ?? {})) {
    const last = seen.get(uid) ?? 0
    const acts = Object.values(list ?? {})
      .filter((a) => a && a.n > last)
      .sort((x, y) => x.n - y.n)
    if (acts.length) seen.set(uid, acts[acts.length - 1].n)
    for (const act of acts) out.push({ uid, act })
  }
  return out
}

export async function leaveSpRoom(code: string, uid: string, isHost: boolean): Promise<void> {
  try {
    if (isHost) await remove(roomRef(code))
    else await remove(child(roomRef(code), `members/${uid}`))
  } catch {
    // すでに ない
  }
}
