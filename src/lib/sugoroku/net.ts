// =============================================================
//  ちょうむしすごろく：つうしん（2〜4人。たりない ぶんは コンピューター）
// -------------------------------------------------------------
//  ・へやは rooms/{あいことば}。kind: 'sugoroku' で みわける
//  ・つくった ひと（ホスト）が ゲームを すすめ、がめん（view）を 書きこむ
//  ・みんなは じぶんに きいた ことの こたえを acts/{uid} に 書きこむ
//  ・カードは pool に いちど だけ のせ、view では "§key" で よぶ（かるく する）
// =============================================================
import { child, get, onDisconnect, onValue, ref, remove, serverTimestamp, set, update } from 'firebase/database'
import { db, ensureSignedIn } from '../firebase'
import { pickFreeRoomCode, ROOM_STALE_MS } from '../roomWords'
import { BUILD_ID } from '../netBattle'
import type { Card } from '../cardGame/cards'

export const SG_MAX = 4

export interface SGMember {
  name: string
  at: number
  build?: string
  partner?: Card
  photo?: string
}
export interface SGAct {
  n: number
  v: string | number
}
export interface SGRoom {
  kind: 'sugoroku'
  createdAt: number
  status: 'waiting' | 'playing'
  host: string
  laps: number
  cpu: number
  members: Record<string, SGMember>
  pool?: Card[]
  deck?: string[]
  photos?: [string, string][]
  view?: string
  acts?: Record<string, SGAct>
  online?: Record<string, number> // つながっている 人（きれたら きえる）
}

const roomRef = (code: string) => ref(db, `rooms/${code.toUpperCase()}`)
const sanitize = <T>(v: T): T => JSON.parse(JSON.stringify(v))

async function roomTaken(code: string): Promise<boolean> {
  const snap = await get(child(roomRef(code), 'createdAt'))
  return snap.exists() && Date.now() - Number(snap.val()) < ROOM_STALE_MS
}

export const fixCard = (c: Card): Card => ({ ...c, moves: c.moves ?? [] })

export function normalizeSG(raw: SGRoom): SGRoom {
  const members: Record<string, SGMember> = {}
  for (const [k, m] of Object.entries(raw.members ?? {})) members[k] = { ...m, partner: m.partner ? fixCard(m.partner) : undefined }
  return {
    ...raw,
    members,
    pool: (raw.pool ?? []).map(fixCard),
    deck: raw.deck ?? [],
    photos: raw.photos ?? [],
    acts: raw.acts ?? {},
    online: raw.online ?? {},
  }
}

export const sgMembers = (room: SGRoom): ({ id: string } & SGMember)[] =>
  Object.entries(room.members)
    .sort((a, b) => a[1].at - b[1].at)
    .map(([id, m]) => ({ id, ...m }))

export async function sgUid(): Promise<string> {
  return (await ensureSignedIn()).uid
}

export async function createSGRoom(name: string, laps: number, partner: Card, photo: string): Promise<string> {
  const user = await ensureSignedIn()
  const code = await pickFreeRoomCode(roomTaken)
  const room: SGRoom = {
    kind: 'sugoroku',
    createdAt: Date.now(),
    status: 'waiting',
    host: user.uid,
    laps,
    cpu: 0,
    members: { [user.uid]: { name, at: Date.now(), build: BUILD_ID, partner, photo } },
  }
  await set(roomRef(code), sanitize(room))
  // ※ つうしんが いっしゅん きれても へやは けさない（もどってきたら つづきから）
  return code
}

export async function joinSGRoom(code: string, name: string, partner: Card, photo: string): Promise<void> {
  const user = await ensureSignedIn()
  const snap = await get(roomRef(code))
  if (!snap.exists()) throw new Error('その あいことばの へやが 見つかりません。つづりを たしかめてね。')
  const room = snap.val() as { kind?: string; status?: string; members?: Record<string, SGMember> }
  if (room.kind !== 'sugoroku') throw new Error('それは すごろくの へやでは ありません。')
  // はじまった へやでも、まえに はいっていた 人は もどれる
  if (room.status !== 'waiting' && !room.members?.[user.uid]) throw new Error('その へやは もう はじまっています。')
  const n = Object.keys(room.members ?? {}).length
  if (n >= SG_MAX && !room.members?.[user.uid]) throw new Error(`その へやは もう ${SG_MAX}人 いっぱいです。`)
  const old = room.members?.[user.uid]
  // もどってきた ときは じゅんばん（at）と 虫を そのままに
  await set(
    child(roomRef(code), `members/${user.uid}`),
    sanitize(old ? { ...old, name, build: BUILD_ID } : { name, at: Date.now(), build: BUILD_ID, partner, photo }),
  )
}

// つながっている しるし（きれたら きえて、つながりなおしたら また つく）
export function keepOnline(code: string, uid: string): () => void {
  const me = child(roomRef(code), `online/${uid}`)
  return onValue(ref(db, '.info/connected'), (snap) => {
    if (snap.val() !== true) return
    onDisconnect(me)
      .remove()
      .then(() => set(me, serverTimestamp()))
      .catch(() => {})
  })
}

export function watchSGRoom(code: string, cb: (room: SGRoom | null) => void): () => void {
  return onValue(roomRef(code), (snap) => cb(snap.exists() ? normalizeSG(snap.val() as SGRoom) : null))
}

export async function setSGOptions(code: string, o: { laps?: number; cpu?: number }): Promise<void> {
  await update(roomRef(code), o)
}

export async function startSGRoom(code: string, pool: Card[], deck: string[], photos: [string, string][], view: string): Promise<void> {
  await update(roomRef(code), sanitize({ pool, deck, photos, view, status: 'playing', acts: null, duel: null }))
}

export function writeSGView(code: string, view: string): void {
  set(child(roomRef(code), 'view'), view).catch((e) => console.warn('すごろく：書きこみに しっぱい', e))
}

export function sendSGAct(code: string, uid: string, n: number, v: string | number): void {
  set(child(roomRef(code), `acts/${uid}`), { n, v }).catch((e) => console.warn('すごろく：おくれませんでした', e))
}

export async function leaveSGRoom(code: string, uid: string, isHost: boolean): Promise<void> {
  try {
    if (isHost) await remove(roomRef(code))
    else {
      await remove(child(roomRef(code), `members/${uid}`))
      await remove(child(roomRef(code), `online/${uid}`))
    }
  } catch {
    // すでに ない
  }
}

// ---------- view の 書きだし／よみこみ（カードは "§key"） ----------
const isCard = (v: unknown): v is Card =>
  !!v && typeof v === 'object' && typeof (v as Card).key === 'string' && typeof (v as Card).bugId === 'string' && 'tier' in (v as Card)

export function packView(v: unknown): string {
  return JSON.stringify(v, (_k, val) => (isCard(val) ? `§${val.key}` : val))
}
export function unpackView<T>(s: string, pool: Map<string, Card>): T {
  return JSON.parse(s, (_k, val) => (typeof val === 'string' && val.startsWith('§') ? (pool.get(val.slice(1)) ?? val) : val)) as T
}

// ---------- ふたりで どうじに あそぶ バトル（duel/{n}/{a|b}） ----------
export interface DuelSide {
  acts?: unknown[]
  ready?: boolean
  live?: number
  final?: number
}
export function writeDuel(code: string, n: number, side: 'a' | 'b', v: DuelSide): void {
  set(child(roomRef(code), `duel/${n}/${side}`), sanitize(v)).catch((e) => console.warn('すごろく：バトルを おくれませんでした', e))
}
export function watchDuel(code: string, n: number, cb: (v: { a: DuelSide; b: DuelSide }) => void): () => void {
  return onValue(child(roomRef(code), `duel/${n}`), (snap) => {
    const v = (snap.val() ?? {}) as { a?: DuelSide; b?: DuelSide }
    cb({ a: { ...v.a, acts: v.a?.acts ?? [] }, b: { ...v.b, acts: v.b?.acts ?? [] } })
  })
}
