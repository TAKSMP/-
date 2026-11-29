// =============================================================
//  ちょうむしポーカー：つうしん（2〜4人）
// -------------------------------------------------------------
//  ・へやは rooms/{あいことば}。kind: 'poker' で みわける
//  ・つくった ひと（ホスト）が カード・しゃしんを よういして「はじめる」
//  ・みんなは じぶんの て（こうかん／しょうぶ／つぎへ）を acts/{uid} に 書きこむ
//    → ホストだけが state を すすめる
// =============================================================
import { child, get, onDisconnect, onValue, ref, remove, set, update } from 'firebase/database'
import { db, ensureSignedIn } from '../firebase'
import { pickFreeRoomCode, ROOM_STALE_MS } from '../roomWords'
import { BUILD_ID } from '../netBattle'
import { applyAction, hydratePK, MAX_PLAYERS, removePlayer, type PKAction, type PKCard, type PKState } from './engine'

export interface PKMember {
  name: string
  at: number
  build?: string
}
export interface PKAct {
  n: number // おなじ てを 2かい つかわない ための ばんごう
  type: PKAction['type']
  cards?: number[]
}
export interface PKRoom {
  kind: 'poker'
  createdAt: number
  status: 'waiting' | 'playing'
  host: string
  exchanges: number
  members: Record<string, PKMember>
  cards?: PKCard[]
  photos?: string[]
  state?: PKState
  acts?: Record<string, PKAct>
}

const roomRef = (code: string) => ref(db, `rooms/${code.toUpperCase()}`)
const sanitize = <T,>(v: T): T => JSON.parse(JSON.stringify(v))

async function roomTaken(code: string): Promise<boolean> {
  const snap = await get(child(roomRef(code), 'createdAt'))
  return snap.exists() && Date.now() - Number(snap.val()) < ROOM_STALE_MS
}

export function normalizePK(raw: PKRoom): PKRoom {
  return {
    ...raw,
    members: raw.members ?? {},
    cards: (raw.cards ?? []).map((c) => ({ ...c, moves: c.moves ?? [] })),
    photos: raw.photos ?? [],
    acts: raw.acts ?? {},
    state: raw.state ? hydratePK(raw.state) : undefined,
  }
}

export const memberList = (room: PKRoom): { id: string; name: string }[] =>
  Object.entries(room.members)
    .sort((a, b) => a[1].at - b[1].at)
    .map(([id, m]) => ({ id, name: m.name }))

export async function myUid(): Promise<string> {
  return (await ensureSignedIn()).uid
}

export async function createPKRoom(name: string, exchanges: number): Promise<string> {
  const user = await ensureSignedIn()
  const code = await pickFreeRoomCode(roomTaken)
  const room: PKRoom = {
    kind: 'poker',
    createdAt: Date.now(),
    status: 'waiting',
    host: user.uid,
    exchanges,
    members: { [user.uid]: { name, at: Date.now(), build: BUILD_ID } },
  }
  await set(roomRef(code), sanitize(room))
  onDisconnect(roomRef(code)).remove()
  return code
}

export async function joinPKRoom(code: string, name: string): Promise<void> {
  const user = await ensureSignedIn()
  const snap = await get(roomRef(code))
  if (!snap.exists()) throw new Error('その あいことばの へやが 見つかりません。つづりを たしかめてね。')
  const room = snap.val() as { kind?: string; status?: string; members?: Record<string, PKMember> }
  if (room.kind !== 'poker') throw new Error('それは ポーカーの へやでは ありません。')
  if (room.status !== 'waiting') throw new Error('その へやは もう はじまっています。')
  const n = Object.keys(room.members ?? {}).length
  if (n >= MAX_PLAYERS && !room.members?.[user.uid]) throw new Error(`その へやは もう ${MAX_PLAYERS}人 いっぱいです。`)
  await set(child(roomRef(code), `members/${user.uid}`), { name, at: Date.now(), build: BUILD_ID })
  onDisconnect(child(roomRef(code), `members/${user.uid}`)).remove()
}

export function watchPKRoom(code: string, cb: (room: PKRoom | null) => void): () => void {
  return onValue(roomRef(code), (snap) => cb(snap.exists() ? normalizePK(snap.val() as PKRoom) : null))
}

export async function startPKRoom(code: string, cards: PKCard[], photos: string[], state: PKState): Promise<void> {
  await update(roomRef(code), sanitize({ cards, photos, state, status: 'playing', acts: null }))
}

let lastN = 0
export async function sendPKAct(code: string, uid: string, act: PKAction): Promise<void> {
  const a: PKAct = { n: Date.now(), type: act.type, ...(act.type === 'swap' ? { cards: act.cards } : {}) }
  if (a.n <= lastN) a.n = lastN + 1
  lastN = a.n
  await set(child(roomRef(code), `acts/${uid}`), a).catch((e) => console.warn('ポーカー：おくれませんでした', e))
}

// ホストだけ：とどいた てと、ぬけた ひとを state に はんえい する
export function hostStep(code: string, room: PKRoom, seen: Map<string, number>): void {
  let st = room.state
  if (!st || room.status !== 'playing') return
  const cards = room.cards ?? []
  let changed = false
  for (const p of st.players) {
    if (!room.members[p.id]) {
      st = removePlayer(st, cards, p.id)
      changed = true
    }
  }
  for (const [uid, a] of Object.entries(room.acts ?? {})) {
    if ((seen.get(uid) ?? 0) >= a.n) continue
    seen.set(uid, a.n)
    // 「つぎへ」は ホストだけ
    if (a.type === 'next' && uid !== room.host) continue
    const act: PKAction | null =
      a.type === 'swap' ? { type: 'swap', cards: a.cards ?? [] } : a.type === 'stay' ? { type: 'stay' } : a.type === 'next' ? { type: 'next' } : null
    if (!act) continue
    const next = applyAction(st, cards, uid, act)
    if (next !== st) {
      st = next
      changed = true
    }
  }
  if (changed) update(roomRef(code), sanitize({ state: st })).catch((e) => console.warn('ポーカー：書きこみに しっぱい', e))
}

export async function leavePKRoom(code: string, uid: string, isHost: boolean): Promise<void> {
  try {
    if (isHost) await remove(roomRef(code))
    else await remove(child(roomRef(code), `members/${uid}`))
  } catch {
    // すでに ない
  }
}
