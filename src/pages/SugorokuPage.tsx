// =============================================================
//  ちょうむしの森 だいぼうけん すごろく
//  ・あいぼうの 虫と いっしょに 森を めぐって、虫を つかまえる
//  ・1人 ＋ コンピューター 1〜3人
//  ・ゲームの すすみは async の ループ。人の えらぶ ところは ask() で まつ
// =============================================================
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import type { CaughtBug } from '../types'
import type { Card } from '../lib/cardGame/cards'
import { deckCards, printedPhoto, type DeckChoice } from '../lib/cardGame/printed'
import { DeckChip } from '../components/DeckPicker'
import { PaperCard } from '../components/PaperCard'
import { mainPhoto } from '../lib/storage'
import { sfx } from '../lib/sound'
import { addPoints } from '../lib/points'
import { isWide, useViewport } from '../lib/viewport'
import { orderColor } from './PageOnePage'
import {
  AREA_NAME,
  BOARD_H,
  BOARD_W,
  BRANCH,
  FOREST_FIRST,
  GOAL,
  SEASON_XY,
  SQ_D,
  SQUARES,
  WATER_FIRST,
  progressOf,
  type SqType,
} from '../lib/sugoroku/board'
import {
  ROUNDS_PER_SEASON,
  SEASONS,
  SEASON_COLOR,
  SEASON_HINT,
  SEASON_NAME,
  dice,
  makeQuiz,
  makeKenteiQuiz,
  pick,
  scoreOf,
  skillOf,
  spawnBug,
  tierBonus,
  type Quiz,
  type ScoreLine,
  type Season,
  type Skill,
} from '../lib/sugoroku/game'
import { BATTLE_KINDS, BattleOverlay, type BattleKind, type Fighter } from './SugorokuBattle'
import { DuelOverlay } from './SugorokuDuel'
import { Ruby, plainText } from '../components/Ruby'
import { CharGrid, SLOT_COLORS, SLOT_HEX, SugorokuSelect, type SelSlot, type SlotColor } from './SugorokuSelect'
import { CHARACTERS, charCard, charOf, charSkill, charToken, preloadCharacterAssets, type CharId } from '../lib/sugoroku/characters'
import { isBgmMuted, onBgmMutedChange, setBgm, setBgmMuted } from '../lib/bgm'
import './SugorokuBattle.css'
import {
  createSGRoom,
  joinSGRoom,
  keepOnline,
  leaveSGRoom,
  packView,
  sendSGAct,
  setSGOptions,
  sgMembers,
  sgUid,
  SG_MAX,
  startSGRoom,
  unpackView,
  watchSGRoom,
  writeSGView,
  type SGRoom,
} from '../lib/sugoroku/net'
import { compressImage } from '../lib/image'
import { normalizeRoomCode, ROOM_CODE_MIN } from '../lib/roomWords'
import { RoomWordCard, RoomWordInput } from '../components/RoomWord'
const NAME_KEY = 'chomushi.netbattle.name'
const LAST_ROOM_KEY = 'chomushi.sugoroku.lastRoom'
const AWAY_MS = 60_000 // つうしんが これだけ きれたままなら コンピューターが かわりに うごかす
function loadStr(key: string, fb: string): string {
  try {
    return localStorage.getItem(key) ?? fb
  } catch {
    return fb
  }
}
function saveStr(key: string, v: string) {
  try {
    localStorage.setItem(key, v)
  } catch {
    // むし
  }
}
import './SugorokuPage.css'

interface Props {
  bugs: CaughtBug[]
  deck: DeckChoice
  onChangeDeck?: () => void
}

const asset = (p: string) => new URL(`sugoroku/${p}`, new URL(import.meta.env.BASE_URL, document.baseURI)).href
// 1P あか・2P あお・3P みどり・4P きいろ（人も コンピューターも ばんごうで きまる）
const COLORS = SLOT_COLORS
type PColor = SlotColor
const COLOR_HEX: Record<PColor, string> = SLOT_HEX
const CAGE_MAX = 12
const SQ_DESC: Record<SqType, string> = {
  sagasu: 'この ばしょに すむ 虫を さがそう！',
  quiz: 'むしクイズに ちょうせん！',
  battle: '虫が しょうぶを いどんでくるぞ！',
  teki: 'てきが ちかくに いる…！',
  ame: 'そらが くもってきた…',
  mitsu: 'あまい においが する…',
  okuru: 'おくりものの マス',
  kaze: 'つよい かぜが ふいてきた！',
  kisetsu: 'きせつが かわる マス',
  plain: 'なにも おきなかった',
  start: '',
  goal: '',
}
const SQ_NAME: Record<SqType, string> = {
  sagasu: 'むしさがし',
  quiz: 'クイズ',
  battle: 'バトル',
  teki: 'てき',
  ame: 'あめ',
  mitsu: 'みつ',
  okuru: 'おくる',
  kaze: 'かぜ',
  kisetsu: 'きせつ',
  plain: 'ふつう',
  start: 'スタート',
  goal: 'ゴール',
}

interface Player {
  id: number
  name: string
  cpu: boolean
  color: PColor
  partner: Card // えらんだ 虫の カード（ステータス）
  char: CharId // えらんだ 虫（コマ・かお・なまえ）
  tag: string // 1P／CPU1／つうしんの なまえ（ほじょ）
  skill: Skill
  usesLeft: number
  pos: number
  trail: number[] // とおった マス（もどる とき つかう）
  cage: Card[]
  pts: number
  skip: number
  done: boolean
  place: number
  lap: number // いま なんしゅうめ（0から）
  uid?: string // つうしんの 人
  away?: { uid: string; name: string } // つうしんが きれて コンピューターが かわりに うごかしている（もどったら もとに もどす）
}
interface Game {
  players: Player[]
  turn: number
  round: number
  season: Season
  seasonStep: number
  finish: number[]
  log: string[]
  laps: number
  aborted?: boolean
}
// ゴールに ちかい ほど 大きい（しゅうも いれる）
const prog = (p: Player) => p.lap * 100 + progressOf(p.pos)
type Prompt =
  | { kind: 'roll'; skill: boolean }
  | { kind: 'branch' }
  | { kind: 'stop' }
  | { kind: 'catch'; bug: Card }
  | { kind: 'quiz'; quiz: Quiz; title: string; cpu?: boolean }
  | { kind: 'give'; to: string }
  | { kind: 'msg'; type?: SqType; title: string; text: string; card?: Card; tone?: 'good' | 'bad'; big?: boolean }
// to：こたえる 人（'local'＝この きかい。なし＝だれも こたえない）、n：ばんごう
type Shown = Prompt & { to?: string; n?: number }
interface NetInfo {
  code: string
  uid: string
  host: boolean
}
interface View {
  g: Game
  prompt: Shown | null
  die: { n: number; rolling: boolean; who?: string; vs?: { a: number; b: number } }
  focus: number | null
  // pvp：ふたりとも 人（つうしん）の ときは ふたり どうじに あそぶ（me＝A＝とまった 人、to＝A、b＝B）
  battle: { to: string; n: number; me: Fighter; foe: Fighter; pvp?: { seed: number; kind: BattleKind; b: string } } | null
  results: { p: Player; total: number; lines: ScoreLine[] }[] | null
  phase: 'play' | 'result'
  ev?: number
}
const DEFAULT_ANSWER: Record<string, string | number> = {
  stop: 'ok',
  roll: 'roll',
  branch: 'water',
  catch: 'dice',
  quiz: 0,
  give: 0,
  msg: 'ok',
  battle: 0,
}

const sleep = (ms: number) => new Promise<void>((r) => window.setTimeout(r, ms))
class Abort extends Error {}

// ---------- 小さい 虫カード（むしかご用） ----------
function MiniBug({ c, photo }: { c: Card; photo?: string }) {
  return (
    <span className="sg-mini" style={{ ['--oc' as string]: orderColor(c.order) }} title={c.name}>
      <span className="sg-mini-head">
        {c.order.replace('目', '').slice(0, 4)} {c.hp}
      </span>
      <span className="sg-mini-photo" style={photo ? { backgroundImage: `url("${photo}")` } : undefined}>
        {!photo && <em>{c.name.slice(0, 5)}</em>}
      </span>
      {c.tier !== 'N' && <b className="sg-mini-tier">{c.tier}</b>}
    </span>
  )
}

// ---------- サイコロ ----------
const PIPS: Record<number, number[]> = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] }
function Die({ n, rolling, size = 64, color }: { n: number; rolling?: boolean; size?: number; color?: string }) {
  return (
    <span
      className={`sg-die${rolling ? ' rolling' : ''}`}
      style={{ width: size, height: size, borderColor: color }}
      aria-label={`サイコロ ${n}`}
    >
      {Array.from({ length: 9 }, (_, i) => (
        <i key={i} className={PIPS[n]?.includes(i) ? 'on' : ''} style={n === 1 && i === 4 ? { background: '#d2462a' } : undefined} />
      ))}
    </span>
  )
}

// ---------- ボード ----------
//  ・ふだんは いまの 人の コマを 大きく うつして ついていく（zoom）
//  ・「ぜんたい」で ボード ぜんぶ
function Board({
  w,
  season,
  players,
  focus,
  center,
  zoom,
  onToggle,
  curId,
}: {
  w: number
  season: Season
  players: Player[]
  focus: number | null
  center: number
  zoom: boolean
  onToggle: () => void
  curId: number
}) {
  const k = w / BOARD_W
  const h = BOARD_H * k
  const d = SQ_D * k * 0.84
  const xy = SEASON_XY[season]
  const pieceW = Math.max(26, w * 0.062)
  const byPos = new Map<number, Player[]>()
  for (const p of players) byPos.set(p.pos, [...(byPos.get(p.pos) ?? []), p])
  // ズーム：まんなかに いまの マス（はしは はみださない）
  const Z = zoom ? (w < 500 ? 2.4 : 2.0) : 1
  const [cx, cy] = xy[center] ?? [BOARD_W / 2, BOARD_H / 2]
  const tx = Math.min(0, Math.max(w - w * Z, w / 2 - cx * k * Z))
  const ty = Math.min(0, Math.max(h - h * Z, h / 2 - (cy - 30) * k * Z))
  return (
    <div className="sg-board" style={{ width: w, height: h }}>
      <div className="sg-world" style={{ width: w, height: h, transform: `translate(${tx}px, ${ty}px) scale(${Z})` }}>
        {SEASONS.map((s) => (
          <img key={s} src={asset(`board-${s}.webp`)} alt="" className={`sg-board-img${s === season ? ' on' : ''}`} draggable={false} />
        ))}
        {SQUARES.filter((s) => s.type !== 'start' && s.type !== 'goal').map((s) => (
          <img
            key={s.i}
            src={asset(`sq-${s.type}.webp`)}
            alt={SQ_NAME[s.type]}
            className={`sg-sq${focus === s.i ? ' focus' : ''}`}
            style={{ left: xy[s.i][0] * k - d / 2, top: xy[s.i][1] * k - d / 2, width: d, height: d }}
            draggable={false}
          />
        ))}
        {players.map((p) => {
          const [px, py] = xy[p.pos]
          const same = byPos.get(p.pos) ?? [p]
          const idx = same.indexOf(p)
          // おなじ マスに いる ときは ずらして ならべる
          const [ox, oy] = SPREAD[Math.min(same.length, 4) - 1][idx] ?? [0, 0]
          const tw = pieceW * (same.length > 2 ? 1.0 : same.length > 1 ? 1.15 : 1.3)
          const style: CSSProperties = {
            left: px * k + ox * tw,
            top: py * k + oy * tw + tw * 0.12,
            width: tw,
            zIndex: 10 + Math.round(py + oy * 40) + (p.id === curId ? 5 : 0),
          }
          const hex = COLOR_HEX[p.color]
          return (
            <div key={p.id} className={`sg-token mv-${charOf(p.char).motion}${p.id === curId ? ' cur' : ''}`} style={style}>
              <span className="sg-token-ring" style={{ borderColor: hex, boxShadow: p.id === curId ? `0 0 10px 3px ${hex}` : undefined }} />
              <img key={`${p.pos}-${p.trail.length}`} src={charToken(p.char)} alt={p.name} className="sg-token-img" draggable={false} />
              <b className="sg-token-no" style={{ background: hex }}>
                {p.id + 1}
              </b>
            </div>
          )
        })}
      </div>
      <button type="button" className="sg-zoom-btn" onClick={() => (sfx.tap(), onToggle())}>
        {zoom ? '🗺 ぜんたい' : '🔍 ズーム'}
      </button>
    </div>
  )
}

// おなじ マスに いる コマの ずらしかた（コマの はば で）
const SPREAD: [number, number][][] = [
  [[0, 0]],
  [
    [-0.42, 0],
    [0.42, 0],
  ],
  [
    [-0.5, 0.1],
    [0.5, 0.1],
    [0, -0.32],
  ],
  [
    [-0.5, -0.3],
    [0.5, -0.3],
    [-0.5, 0.22],
    [0.5, 0.22],
  ],
]

// =============================================================
export function SugorokuPage({ bugs, deck: deckChoice, onChangeDeck }: Props) {
  const deck = useMemo(() => deckCards(deckChoice, bugs, 40), [deckChoice, bugs])
  const photoByBug = useMemo(() => {
    const m = new Map<string, string>()
    for (const b of bugs) m.set(b.id, mainPhoto(b))
    return m
  }, [bugs])
  const photoOf = (c: Card) => printedPhoto(c) ?? netPhotos.get(c.bugId) ?? photoByBug.get(c.bugId)
  const vp = useViewport()
  const wide = isWide(vp)

  const [phase, setPhase] = useState<'setup' | 'count' | 'select' | 'play' | 'result'>('setup')
  const [humans, setHumans] = useState(1)
  const [cpuN, setCpuN] = useState(3)
  const [laps, setLaps] = useState(2)
  const [myChar, setMyChar] = useState<CharId | null>(null) // つうしんで えらぶ 虫
  const partner = myChar ? charCard(myChar) : null
  const [pickPop, setPickPop] = useState(0)
  useEffect(() => preloadCharacterAssets(), [])
  const [help, setHelp] = useState(false)
  const [, setTick] = useState(0)
  const bump = () => setTick((t) => t + 1)
  const G = useRef<Game | null>(null)
  const loop = useRef<Promise<void> | null>(null)
  const [prompt, setPrompt] = useState<Shown | null>(null)
  const resolver = useRef<{ res: (v: string | number) => void; rej: (e: Error) => void } | null>(null)
  // つうしん
  const [mode, setMode] = useState<'solo' | 'net'>('solo')
  const [net, setNet] = useState<NetInfo | null>(null)
  const netRef = useRef<NetInfo | null>(null)
  netRef.current = net
  const askN = useRef(0)
  const pending = useRef(new Map<string, { kind: string; res: (v: string | number) => void; rej: (e: Error) => void }>())
  const [answered, setAnswered] = useState(-1)
  const [netBattle, setNetBattle] = useState<View['battle']>(null)
  const [eventOn, setEventOn] = useState(0) // マスの できごと ちゅう（BGM）
  // ふたりで あそぶ バトル（はじまったら おわるまで ひらいておく）
  const [duel, setDuel] = useState<View['battle']>(null)
  const [duelDone, setDuelDone] = useState(-1)
  useEffect(() => {
    if (netBattle?.pvp && netBattle.n !== duel?.n) setDuel(netBattle)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [netBattle])
  const [die, setDie] = useState<{ n: number; rolling: boolean; who?: string; vs?: { a: number; b: number } }>({ n: 1, rolling: false })
  const [focus, setFocus] = useState<number | null>(null)
  const [zoom, setZoom] = useState(true)
  // バトル（ルーレット → ミニゲーム）
  const [battle, setBattle] = useState<{ me: Fighter; foe: Fighter } | null>(null)
  const battleRes = useRef<{ res: (w: boolean) => void; rej: (e: Error) => void } | null>(null)
  const [results, setResults] = useState<{ p: Player; total: number; lines: ScoreLine[] }[] | null>(null)

  // やめる・ページを はなれる：ループを とめる
  function abort() {
    if (G.current) G.current.aborted = true
    resolver.current?.rej(new Abort())
    resolver.current = null
    battleRes.current?.rej(new Abort())
    battleRes.current = null
    for (const v of pending.current.values()) v.rej(new Abort())
    pending.current.clear()
    setBattle(null)
    setNetBattle(null)
    setDuel(null)
    setEventOn(0)
  }
  useEffect(() => () => abort(), [])
  // まつ（とちゅうで やめたら そこで おわる）
  async function wait(ms: number) {
    const gg = G.current
    await sleep(ms)
    if (!gg || gg.aborted || G.current !== gg) throw new Abort()
  }

  const g = G.current
  const cur = g ? g.players[g.turn] : null
  // この きかいの 人（みんなで 1だいの ときは いまの 人。コンピューターの ばんは まえの 人）
  const lastHuman = useRef(0)
  if (!net && cur && !cur.cpu) lastHuman.current = cur.id
  const me = g
    ? net
      ? (g.players.find((p) => p.uid === net.uid) ?? g.players[0])
      : (g.players[lastHuman.current] ?? g.players.find((p) => !p.cpu) ?? g.players[0])
    : undefined
  const isGuest = !!net && !net.host

  // こたえる 人（この きかいの 人 なら 'local'、つうしんの 人 なら uid）
  const whoOf = (p?: Player) => (p?.uid ? p.uid : 'local')
  const isLocal = (to?: string) => (netRef.current ? to === netRef.current.uid : to === 'local')

  // とおくの 人の こたえを まつ
  function waitRemote(to: string, n: number, kind: string): Promise<string | number> {
    return new Promise((res, rej) => {
      pending.current.set(`${to}:${n}`, {
        kind,
        res: (v) => {
          pending.current.delete(`${to}:${n}`)
          res(v)
        },
        rej,
      })
    })
  }

  // 人が えらぶまで まつ
  function ask<T extends string | number>(p: Prompt, who?: Player): Promise<T> {
    if (!G.current || G.current.aborted) return Promise.reject(new Abort())
    const to = whoOf(who)
    const n = ++askN.current
    setPrompt({ ...p, to, n })
    if (!isLocal(to)) {
      return waitRemote(to, n, p.kind).then((v) => {
        setPrompt(null)
        return v as T
      })
    }
    return new Promise<T>((res, rej) => {
      resolver.current = {
        res: (v) => {
          resolver.current = null
          setPrompt(null)
          res(v as T)
        },
        rej,
      }
    })
  }
  const answer = (v: string | number) => {
    if (isGuest) {
      if (!prompt?.n || answered === prompt.n) return
      setAnswered(prompt.n)
      sendSGAct(net!.code, net!.uid, prompt.n, v)
      return
    }
    resolver.current?.res(v)
  }

  // おしらせ（人の ばんは 「つぎへ」、コンピューターは すこし まって つぎへ）
  // タップで つぎへ（あなたが ゴールした あとは じどうで すすむ）
  async function say(p: Player, m: Omit<Extract<Prompt, { kind: 'msg' }>, 'kind'>) {
    // つうしん：その 人が タップ（コンピューターや ゴールずみの 人は じどう）
    const auto = fast() || (!!netRef.current && (p.cpu || p.done || !p.uid))
    if (auto) {
      setPrompt({ kind: 'msg', ...m })
      await wait(fast() ? 900 : 1700)
      setPrompt(null)
      return
    }
    await ask({ kind: 'msg', ...m }, netRef.current ? p : undefined)
  }
  // 人が みんな ゴールしたら はやく すすむ
  const fast = () => {
    const ps = G.current?.players ?? []
    const humans = ps.filter((x) => !x.cpu)
    return humans.length > 0 && humans.every((x) => x.done)
  }
  const stepMs = () => (fast() ? 110 : 230)

  // by：人なら まわしつづけて、じぶんで「ストップ」を おす
  async function roll(who: string, color?: string, by?: Player): Promise<number> {
    if (by && !by.cpu && !by.done && !G.current?.aborted) {
      let face = dice()
      setDie({ n: face, rolling: true, who })
      sfx.tap()
      const id = window.setInterval(() => {
        let f = dice()
        if (f === face) f = (f % 6) + 1
        face = f
        setDie({ n: f, rolling: true, who })
      }, 75)
      try {
        await ask({ kind: 'stop' }, by)
      } finally {
        window.clearInterval(id)
      }
      sfx.hit()
      setDie({ n: face, rolling: false, who })
      void color
      await wait(450)
      return face
    }
    const n = dice()
    setDie({ n: 1, rolling: true, who })
    sfx.tap()
    for (let i = 0; i < 7; i++) {
      setDie({ n: dice(), rolling: true, who })
      await wait(fast() ? 40 : 70)
    }
    setDie({ n, rolling: false, who })
    void color
    await wait(fast() ? 150 : 350)
    return n
  }

  // ---------- うごく ----------
  async function stepTo(p: Player, to: number) {
    p.trail.push(p.pos)
    p.pos = to
    setFocus(to)
    bump()
    await wait(stepMs())
  }
  async function chooseBranch(p: Player): Promise<number> {
    if (p.cpu) {
      // むしかごが すくない ときは みずべ、おくれている ときは もり
      const behind = G.current!.players.some((o) => o !== p && prog(o) > prog(p) + 3)
      return behind || Math.random() < 0.35 ? FOREST_FIRST : WATER_FIRST
    }
    const r = await ask<string>({ kind: 'branch' }, p)
    return r === 'forest' ? FOREST_FIRST : WATER_FIRST
  }
  async function move(p: Player, steps: number) {
    const before = prog(p)
    for (let s = 0; s < steps && p.pos !== GOAL; s++) {
      const sq = SQUARES[p.pos]
      const to = sq.i === BRANCH ? await chooseBranch(p) : sq.next[0]
      await stepTo(p, to)
    }
    // カマキリ：おいこした 人
    if (p.skill.id === 'kama') {
      const after = prog(p)
      const n = G.current!.players.filter((o) => o !== p && !o.done && prog(o) >= before && prog(o) < after).length
      if (n) {
        p.pts += n
        await say(p, { title: 'かま！', text: `${n}人 おいこして ＋${n}てん`, tone: 'good' })
      }
    }
  }
  async function back(p: Player, n: number) {
    for (let s = 0; s < n && p.trail.length; s++) {
      p.pos = p.trail.pop() as number
      setFocus(p.pos)
      bump()
      await wait(stepMs())
    }
  }

  // ---------- きせつ ----------
  async function nextSeason(p: Player | null, why: string) {
    const gg = G.current!
    gg.season = SEASONS[(SEASONS.indexOf(gg.season) + 1) % 4]
    bump()
    sfx.badge()
    const who = p ?? gg.players[0]
    await say(p ?? { ...who, cpu: true }, {
      type: 'kisetsu',
      title: `${SEASON_NAME[gg.season]}に なった！`,
      text: `${why}${SEASON_HINT[gg.season]}`,
      tone: 'good',
    })
  }

  // ---------- マスの できごと ----------
  async function catchBug(p: Player, bug: Card): Promise<boolean> {
    let how: string
    if (p.cpu) how = Math.random() < 0.5 ? 'dice' : 'quiz'
    else how = await ask<string>({ kind: 'catch', bug }, p)
    if (how === 'pass') return false
    if (how === 'quiz') {
      // 昆虫検定（初級・中級）から ランダム
      const quiz = makeKenteiQuiz()
      let ok: boolean
      if (p.cpu) {
        await cpuQuiz(p, quiz)
        ok = Math.random() < 0.6
      } else {
        const a = await ask<number>({ kind: 'quiz', quiz, title: 'クイズで つかまえる' }, p)
        ok = a === quiz.answer
        if (ok) sfx.correct()
        else {
          sfx.wrong()
          await say(p, { type: 'quiz', title: 'ざんねん…', text: `こたえは「${plainText(quiz.choices[quiz.answer])}」`, tone: 'bad' })
        }
      }
      return ok
    }
    // サイコロしょうぶ
    const a = (await roll(p.name, undefined, p)) + (p.skill.id === 'nebari' ? 1 : 0) + (p.partner.speed >= bug.speed ? 1 : 0)
    const b = (await roll(bug.name)) + tierBonus(bug)
    setDie((d) => ({ ...d, vs: { a, b } }))
    await wait(fast() ? 200 : 600)
    setDie((d) => ({ ...d, vs: undefined }))
    return a >= b
  }

  async function cpuQuiz(p: Player, quiz: Quiz) {
    if (fast() || netRef.current) {
      setPrompt({ kind: 'quiz', quiz, title: `${p.name}の クイズ`, cpu: true })
      await wait(fast() ? 900 : 1800)
      setPrompt(null)
      return
    }
    await ask({ kind: 'quiz', quiz, title: `${p.name}の クイズ`, cpu: true })
  }

  // バトル：p が かったら true（人が かかわる ときは ミニゲーム）
  async function fight(p: Player, foe: Fighter, foeP?: Player): Promise<boolean> {
    const mine: Fighter = { name: p.name, card: p.partner, color: COLOR_HEX[p.color] }
    const humanIsP = !p.cpu
    const humanIsFoe = !!foeP && !foeP.cpu
    if (!humanIsP && !humanIsFoe) {
      // コンピューターどうし：ルーレットだけ して けっか
      const k = pick(BATTLE_KINDS)
      const win = Math.random() < 0.5 + (tierBonus(p.partner) - tierBonus(foe.card)) * 0.1
      await say(p, {
        type: 'battle',
        title: `ルーレット：${k.emoji} ${k.name}！`,
        text: `${p.name} たい ${foe.name}… ${win ? p.name : foe.name}の かち！`,
      })
      return win
    }
    const meF = humanIsP ? mine : foe
    const foeF = humanIsP ? foe : mine
    const hp = humanIsP ? p : foeP!
    if (netRef.current && humanIsP && humanIsFoe && p.uid && foeP!.uid) {
      // ふたりとも 人：ふたり どうじに あそぶ。けっかは A（とまった 人）から うけとる
      const n = ++askN.current
      const kind = pick(BATTLE_KINDS).id
      setPrompt({ kind: 'msg', type: 'battle', title: 'ふたりで バトルちゅう！', text: `${p.name} たい ${foeP!.name}…` })
      setNetBattle({ to: p.uid, n, me: mine, foe, pvp: { seed: Math.floor(Math.random() * 1e9), kind, b: foeP!.uid } })
      const v = await waitRemote(p.uid, n, 'battle')
      setNetBattle(null)
      setPrompt(null)
      return Number(v) === 1
    }
    if (!isLocal(whoOf(hp))) {
      // とおくの 人が ミニゲームを する。ほかの 人は まつ
      const n = ++askN.current
      setPrompt({
        kind: 'msg',
        type: 'battle',
        title: 'バトルちゅう！',
        text: `${meF.name} たい ${foeF.name}… ${hp.name}が あそんでいるよ`,
      })
      setNetBattle({ to: hp.uid!, n, me: meF, foe: foeF })
      const v = await waitRemote(hp.uid!, n, 'battle')
      setNetBattle(null)
      setPrompt(null)
      const w = Number(v) === 1
      return humanIsP ? w : !w
    }
    const w = await new Promise<boolean>((res, rej) => {
      battleRes.current = { res, rej }
      setBattle({ me: meF, foe: foeF })
    })
    battleRes.current = null
    setBattle(null)
    return humanIsP ? w : !w
  }

  // マスの できごと ちゅうは BGM（ふつうの マスは なし）
  async function land(p: Player, depth = 0) {
    const sq0 = SQUARES[p.pos]
    const rival0 = G.current!.players.some((o) => o !== p && !o.done && o.pos === p.pos && p.pos !== 0)
    const on = sq0.type !== 'plain' || rival0
    if (on) setEventOn((n) => n + 1)
    try {
      await landInner(p, depth)
    } finally {
      if (on) setEventOn((n) => Math.max(0, n - 1))
    }
  }
  async function landInner(p: Player, depth = 0) {
    const gg = G.current!
    const sq = SQUARES[p.pos]
    setFocus(sq.i)
    // おなじ マスに だれか いたら バトル
    const rival = gg.players.find((o) => o !== p && !o.done && o.pos === p.pos && p.pos !== 0)
    if (rival) {
      sfx.battleStart()
      await say(p, {
        type: 'battle',
        big: true,
        title: `${rival.name}と おなじ マス！`,
        text: 'バトルで しょうぶ！ かつと ＋3てん、まけると 2マス もどる',
      })
      const win = await fight(p, { name: rival.name, card: rival.partner, color: COLOR_HEX[rival.color] }, rival)
      const [w, l] = win ? [p, rival] : [rival, p]
      w.pts += 3
      await say(p, {
        type: 'battle',
        title: `${w.name}の かち！ ＋3てん`,
        text: `${l.name}は 2マス もどる`,
        tone: !w.cpu ? 'good' : !l.cpu ? 'bad' : undefined,
      })
      await back(l, 2)
      if (p.pos !== sq.i) return // まけて もどった
    }
    // ワンクッション：「〇〇マスに とまった！」
    await say(p, {
      type: sq.type,
      big: true,
      title: `${p.cpu ? `${p.name}は ` : ''}「${SQ_NAME[sq.type]}」マスに とまった！`,
      text: SQ_DESC[sq.type],
    })
    switch (sq.type) {
      case 'sagasu': {
        if (p.cage.length >= CAGE_MAX) {
          await say(p, { type: 'sagasu', title: 'むしかごが いっぱい', text: 'もう 入らないよ' })
          break
        }
        const bug = spawnBug(deck, sq.area, gg.season)
        if (!bug) {
          await say(p, {
            type: 'sagasu',
            title: 'みつからなかった…',
            text: gg.season === 'winter' ? '虫たちは ふゆごもり ちゅう。たまごや さなぎで ねむっているよ' : 'にげられちゃった',
          })
          break
        }
        sfx.discover()
        if (p.cpu)
          await say(p, { type: 'sagasu', title: `${AREA_NAME[sq.area]}で 虫を みつけた！`, text: `${bug.name}が でた！`, card: bug })
        const ok = await catchBug(p, bug)
        if (ok) {
          p.cage.push(bug)
          bump()
          sfx.correct()
          await say(p, { type: 'sagasu', title: 'つかまえた！', text: `${bug.name}を むしかごに 入れた`, card: bug, tone: 'good' })
        } else await say(p, { type: 'sagasu', title: 'にげられた…', text: `${bug.name}は どこかへ いっちゃった`, card: bug, tone: 'bad' })
        break
      }
      case 'quiz': {
        const quiz = makeQuiz(deck)
        let ok: boolean
        if (p.cpu) {
          await cpuQuiz(p, quiz)
          ok = Math.random() < 0.65
        } else {
          ok = (await ask<number>({ kind: 'quiz', quiz, title: 'むしクイズ！' }, p)) === quiz.answer
        }
        if (ok) {
          p.pts += 2
          sfx.correct()
        } else sfx.wrong()
        await say(p, {
          type: 'quiz',
          title: ok ? 'せいかい！ ＋2てん' : 'ざんねん…',
          text: `こたえは「${quiz.choices[quiz.answer]}」`,
          tone: ok ? 'good' : 'bad',
        })
        break
      }
      case 'battle': {
        const foe = spawnBug(deck, sq.area, 'summer') ?? pick(deck)
        sfx.battleStart()
        await say(p, { type: 'battle', title: 'バトル！', text: `やせいの ${foe.name}が しょうぶを いどんできた！`, card: foe })
        const win = await fight(p, { name: `やせいの ${foe.name}`, card: foe, color: '#6b4423' })
        if (win) {
          p.pts += 3
          await say(p, { type: 'battle', title: 'かった！ ＋3てん', text: `${p.partner.name}の かち！`, tone: 'good' })
        } else {
          await say(p, { type: 'battle', title: 'まけた… 2マス もどる', text: `${foe.name}の かち`, tone: 'bad' })
          await back(p, 2)
        }
        break
      }
      case 'teki': {
        if (p.skill.id === 'katai') {
          await say(p, { type: 'teki', title: 'てきが きた！ でも…', text: 'かたいからだで へっちゃら！', tone: 'good' })
        } else if (p.skill.id === 'hirahira') {
          await say(p, { type: 'teki', title: 'てきが きた！ でも…', text: 'ひらひら かわして 1マス すすむ', tone: 'good' })
          await move(p, 1)
        } else {
          sfx.wrong()
          await say(p, { type: 'teki', title: 'てきに おいかけられた！', text: '3マス もどる', tone: 'bad' })
          await back(p, 3)
        }
        break
      }
      case 'ame': {
        if (p.skill.id === 'hirahira') {
          await say(p, { type: 'ame', title: 'あめが ふってきた！ でも…', text: 'ひらひら はっぱの したへ 1マス すすむ', tone: 'good' })
          await move(p, 1)
        } else {
          p.skip = 1
          await say(p, { type: 'ame', title: 'あめが ふってきた', text: 'つぎの ばんは 1かい やすみ', tone: 'bad' })
        }
        break
      }
      case 'mitsu': {
        if (depth > 0) break
        await say(p, { type: 'mitsu', title: 'じゅえきを みつけた！', text: 'げんきが でて もう1かい サイコロ', tone: 'good' })
        const n = await roll(p.name, undefined, p)
        await move(p, n)
        if (p.pos !== GOAL) await land(p, depth + 1)
        break
      }
      case 'okuru': {
        const others = gg.players.filter((o) => o !== p)
        if (p.cage.length) {
          const to = [...others].sort((x, y) => x.cage.length - y.cage.length)[0]
          let idx: number
          if (p.cpu) idx = p.cage.reduce((bi, c, i, a) => (c.hp < a[bi].hp ? i : bi), 0)
          else idx = await ask<number>({ kind: 'give', to: to.name }, p)
          const [c] = p.cage.splice(idx, 1)
          to.cage.push(c)
          p.pts += 2
          bump()
          sfx.gift()
          await say(p, { type: 'okuru', title: 'プレゼント！ ＋2てん', text: `${to.name}に ${c.name}を あげた`, card: c, tone: 'good' })
        } else {
          const from = [...others].sort((x, y) => y.cage.length - x.cage.length)[0]
          if (from?.cage.length) {
            const c = from.cage.splice(Math.floor(Math.random() * from.cage.length), 1)[0]
            p.cage.push(c)
            bump()
            sfx.gift()
            await say(p, {
              type: 'okuru',
              title: 'プレゼントを もらった！',
              text: `${from.name}から ${c.name}を もらった`,
              card: c,
              tone: 'good',
            })
          } else await say(p, { type: 'okuru', title: 'おくりもの', text: 'まだ だれも 虫を もっていない' })
        }
        break
      }
      case 'kaze': {
        await say(p, { type: 'kaze', title: 'かぜに のった！', text: '4マス すすむ', tone: 'good' })
        await move(p, 4)
        break
      }
      case 'kisetsu':
        await nextSeason(p, '')
        break
      default:
        break
    }
  }

  // ---------- 1人の ばん ----------
  async function turn(p: Player) {
    const gg = G.current!
    if (p.done) return
    setFocus(p.pos)
    if (p.skip > 0) {
      p.skip--
      await say(p, { type: 'ame', title: `${p.name}は おやすみ`, text: 'あまやどり ちゅう…' })
      return
    }
    let boost: 'suisui' | 'jump' | null = null
    const active = p.skill.uses > 0
    if (!p.cpu) {
      for (;;) {
        const r = await ask<string>({ kind: 'roll', skill: active && p.usesLeft > 0 && !boost }, p)
        if (r === 'skill') {
          p.usesLeft--
          if (p.skill.id === 'chikutto') await chikutto(p)
          else boost = p.skill.id as 'suisui' | 'jump'
          bump()
          continue
        }
        break
      }
    } else {
      await wait(fast() ? 150 : 500)
      if (active && p.usesLeft > 0) {
        if (p.skill.id === 'chikutto' && gg.players.some((o) => o !== p && !o.done && prog(o) > prog(p))) {
          p.usesLeft--
          await chikutto(p)
        } else if (p.skill.id === 'suisui' && Math.random() < 0.4) {
          p.usesLeft--
          boost = 'suisui'
        }
      }
    }
    let n = await roll(p.name, undefined, p)
    if (p.cpu && p.skill.id === 'jump' && p.usesLeft > 0 && n >= 4) {
      p.usesLeft--
      boost = 'jump'
    }
    if (boost === 'suisui') n += 2
    if (boost === 'jump') n *= 2
    if (boost) await say(p, { title: boost === 'suisui' ? 'すいすい！' : 'ジャンプ！', text: `${n}マス すすむ`, tone: 'good' })
    await move(p, n)
    if (p.pos === GOAL && p.lap < gg.laps - 1) {
      // 1しゅうめ おわり：大木で ひとやすみ して スタートへ
      p.lap++
      p.pts += 2
      sfx.badge()
      await say(p, {
        type: 'goal',
        title: `${p.name} 大木に とうちゃく！ ＋2てん`,
        text: `${p.lap + 1}しゅうめへ！ スタートから もういちど 森を めぐろう`,
        tone: 'good',
      })
      p.pos = 0
      p.trail = []
      setFocus(0)
      bump()
      return
    }
    if (p.pos === GOAL) {
      p.done = true
      p.place = gg.finish.length
      gg.finish.push(p.id)
      sfx.win()
      await say(p, { type: 'goal', title: `${p.name} ゴール！`, text: `${p.place + 1}ばんで ちょうむしの 大木に ついた！`, tone: 'good' })
      return
    }
    await land(p)
  }
  async function chikutto(p: Player) {
    const gg = G.current!
    const top = gg.players.filter((o) => o !== p && !o.done).sort((a, b) => prog(b) - prog(a))[0]
    if (!top) return
    top.skip = Math.max(top.skip, 1)
    sfx.hit()
    await say(p, { title: 'ちくっ！', text: `${top.name}は つぎの ばん おやすみ`, tone: 'good' })
  }

  // ---------- ゲーム ぜんたい ----------
  async function run() {
    try {
      await play()
    } catch (e) {
      if (!(e instanceof Abort)) throw e
    }
  }
  async function play() {
    const gg = G.current!
    while (gg.players.some((p) => !p.done) && gg.round <= 40 * gg.laps) {
      const p = gg.players[gg.turn]
      await turn(p)
      // つぎの 人
      gg.turn = (gg.turn + 1) % gg.players.length
      if (gg.turn === 0) {
        gg.round++
        gg.seasonStep++
        if (gg.seasonStep >= ROUNDS_PER_SEASON && gg.players.some((x) => !x.done)) {
          gg.seasonStep = 0
          await nextSeason(null, 'じかんが たって ')
        }
      }
      bump()
    }
    // まだ ゴールして いない 人は すすみぐあいの じゅん
    for (const p of [...gg.players].filter((x) => !x.done).sort((a, b) => prog(b) - prog(a))) {
      p.place = gg.finish.length
      gg.finish.push(p.id)
    }
    const res = gg.players
      .map((p) => ({ p, ...scoreOf(p.cage, p.place, p.pts) }))
      .sort((a, b) => b.total - a.total || a.p.place - b.p.place)
    setResults(res)
    const n = netRef.current
    const iWin = n ? res[0].p.uid === n.uid : !res[0].p.cpu
    addPoints(iWin ? 10 : 5)
    if (iWin) sfx.win()
    else sfx.lose()
    setPhase('result')
  }

  function newPlayer(i: number, name: string, cpu: boolean, char: CharId, tag: string, uid?: string): Player {
    const pc = charCard(char)
    const skill = charSkill(char)
    return {
      id: i,
      name,
      cpu,
      color: COLORS[i],
      partner: pc,
      char,
      tag,
      skill,
      usesLeft: skill.uses,
      pos: 0,
      trail: [],
      cage: [],
      pts: 0,
      skip: 0,
      done: false,
      place: 0,
      lap: 0,
      ...(uid ? { uid } : {}),
    }
  }

  // なまえは えらんだ 虫の なまえ（おなじ 虫が いたら 1P などを そえる）
  const nameFor = (chars: CharId[], i: number, tag: string) =>
    chars.filter((c) => c === chars[i]).length > 1 ? `${charOf(chars[i]).name}（${tag}）` : charOf(chars[i]).name

  async function start(slots: SelSlot[]) {
    if (loop.current) await loop.current // まえの ゲームが とまるのを まつ
    const chars = slots.map((s) => s.char!)
    const players: Player[] = slots.map((s, i) => newPlayer(i, nameFor(chars, i, s.short), s.cpu, s.char!, s.short))
    lastHuman.current = 0
    G.current = { players, turn: 0, round: 1, season: 'spring', seasonStep: 0, finish: [], log: [], laps }
    setResults(null)
    setPhase('play')
    await sleep(400)
    const l = run()
    loop.current = l
    await l
    if (loop.current === l) loop.current = null
  }
  function quit() {
    abort()
    setPrompt(null)
    leaveNet()
    setPhase('setup')
  }

  const charIdOf = (c?: Card): CharId | null =>
    c && c.key.startsWith('ch:') && CHARACTERS.some((d) => d.id === c.key.slice(3)) ? (c.key.slice(3) as CharId) : null

  // ================= つうしん =================
  const [name, setName] = useState(() => loadStr(NAME_KEY, ''))
  const [codeInput, setCodeInput] = useState('')
  const [room, setRoom] = useState<SGRoom | null>(null)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const unsub = useRef<(() => void) | null>(null)
  const seenAct = useRef(new Map<string, number>())
  const pool = useRef(new Map<string, Card>())
  const [netDeck, setNetDeck] = useState<Card[] | null>(null)
  const [netPhotos, setNetPhotos] = useState<Map<string, string>>(() => new Map())
  const gotPoints = useRef(false)
  useEffect(() => () => unsub.current?.(), [])

  function leaveNet() {
    const n = netRef.current
    if (n) void leaveSGRoom(n.code, n.uid, n.host)
    saveStr(LAST_ROOM_KEY, '')
    unsub.current?.()
    unsub.current = null
    setNet(null)
    netRef.current = null
    setRoom(null)
    setNetDeck(null)
  }

  async function myPhoto(c: Card): Promise<string> {
    if (printedPhoto(c)) return ''
    const src = photoByBug.get(c.bugId)
    return src ? compressImage(src, 120, 7000).catch(() => '') : ''
  }

  function watch(info: NetInfo) {
    unsub.current?.()
    seenAct.current = new Map()
    gotPoints.current = false
    saveStr(LAST_ROOM_KEY, info.code)
    const offOnline = keepOnline(info.code, info.uid)
    const offRoom = watchSGRoom(info.code, (rm) => {
      if (!rm || (rm.status === 'playing' && !rm.members[rm.host])) {
        // ホストが いなくなった
        abort()
        unsub.current?.()
        unsub.current = null
        setNet(null)
        netRef.current = null
        setRoom(null)
        setNetDeck(null)
        setPrompt(null)
        setPhase('setup')
        setNotice('へやが なくなりました（へやを つくった 人が ぬけたよ）。')
        return
      }
      setRoom(rm)
      latestRoom.current = rm
      if (info.host) hostSee(rm)
      else guestSee(rm, info)
    })
    unsub.current = () => {
      offOnline()
      offRoom()
    }
  }

  // ホスト：こたえを うけとる・ぬけた 人は コンピューターに する
  function hostSee(rm: SGRoom) {
    for (const [uid, a] of Object.entries(rm.acts ?? {})) {
      if ((seenAct.current.get(uid) ?? 0) >= a.n) continue
      seenAct.current.set(uid, a.n)
      pending.current.get(`${uid}:${a.n}`)?.res(a.v)
    }
    checkAway(rm)
  }

  // つうしんが きれた 人：しばらく（AWAY_MS）もどらなければ コンピューターが かわりに うごかす。
  // ・「へやを でる」を おした 人（members から きえた 人）は すぐ かわる
  // ・もどってきたら（online に また ついたら）もとの 人に もどす
  const latestRoom = useRef<SGRoom | null>(null)
  const offlineSince = useRef(new Map<string, number>())
  function checkAway(rm: SGRoom) {
    const gg = G.current
    if (!gg || rm.status !== 'playing' || !netRef.current?.host) return
    const now = Date.now()
    let changed = false
    for (const p of gg.players) {
      // もどってきた
      if (p.away && rm.members[p.away.uid] && rm.online?.[p.away.uid]) {
        p.uid = p.away.uid
        p.name = p.away.name
        p.cpu = false
        p.away = undefined
        offlineSince.current.delete(p.uid)
        changed = true
        continue
      }
      if (!p.uid) continue
      const left = !rm.members[p.uid]
      const online = !!rm.online?.[p.uid]
      if (online) {
        offlineSince.current.delete(p.uid)
        continue
      }
      const since = offlineSince.current.get(p.uid) ?? now
      offlineSince.current.set(p.uid, since)
      if (!left && now - since < AWAY_MS) continue
      const gone = p.uid
      p.away = left ? undefined : { uid: gone, name: p.name }
      p.uid = undefined
      p.cpu = true
      p.name = `${p.name}（CPU）`
      offlineSince.current.delete(gone)
      for (const [k, v] of [...pending.current.entries()]) if (k.startsWith(`${gone}:`)) v.res(DEFAULT_ANSWER[v.kind] ?? 0)
      changed = true
    }
    if (changed) bump()
  }
  useEffect(() => {
    if (!net?.host) return
    const id = window.setInterval(() => latestRoom.current && checkAway(latestRoom.current), 3000)
    return () => window.clearInterval(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [net?.host])

  // ゲスト：ホストの がめんを うつす
  function guestSee(rm: SGRoom, info: NetInfo) {
    if (rm.status !== 'playing' || !rm.view) return
    if (pool.current.size !== rm.pool!.length) {
      pool.current = new Map(rm.pool!.map((c) => [c.key, c]))
      setNetDeck(rm.deck!.map((k) => pool.current.get(k)!).filter(Boolean))
      setNetPhotos(new Map(rm.photos!.filter(([, u]) => !!u)))
    }
    const v = unpackView<View>(rm.view, pool.current)
    for (const p of v.g.players) {
      p.trail = p.trail ?? []
      p.cage = p.cage ?? []
    }
    G.current = v.g
    setPrompt(v.prompt)
    setDie(v.die)
    setFocus(v.focus)
    setNetBattle(v.battle)
    setEventOn(v.ev ?? 0)
    setResults(v.results)
    if (v.phase === 'result' && v.results && !gotPoints.current) {
      gotPoints.current = true
      const iWin = v.results[0].p.uid === info.uid
      addPoints(iWin ? 10 : 5)
      if (iWin) sfx.win()
      else sfx.lose()
    }
    setPhase(v.phase)
    bump()
  }

  // ホスト：がめんを 書きこむ（かわった ときだけ、すこし まとめて）
  const lastView = useRef('')
  const viewTimer = useRef<number | null>(null)
  useEffect(() => {
    const n = netRef.current
    if (!n?.host || !G.current || (phase !== 'play' && phase !== 'result')) return
    const v: View = { g: G.current, prompt, die, focus, battle: netBattle, results, phase, ev: eventOn }
    const s = packView(v)
    if (s === lastView.current) return
    lastView.current = s
    if (viewTimer.current) return
    viewTimer.current = window.setTimeout(() => {
      viewTimer.current = null
      if (netRef.current) writeSGView(netRef.current.code, lastView.current)
    }, 60)
  })

  // BGM：マップを すすむ あいだ だけ（バトルの ミニゲーム ちゅうは とめる）
  const [bgmMuted, setBgmMutedState] = useState(isBgmMuted)
  useEffect(() => onBgmMutedChange(setBgmMutedState), [])
  const mineB = (b: View['battle']) => !!b && !!net && (b.to === net.uid || b.pvp?.b === net.uid)
  const bgmOn =
    phase === 'play' &&
    (eventOn > 0 || !!battle || (!!netBattle && !netBattle.pvp && mineB(netBattle)) || (!!duel && duel.n !== duelDone && mineB(duel)))
  useEffect(() => setBgm(bgmOn ? 'sugoroku' : null), [bgmOn])
  useEffect(() => () => setBgm(null), [])

  async function doCreate() {
    if (!partner) return setNotice('むしを えらんでね。')
    if (!name.trim()) return setNotice('なまえを 入れてね。')
    setBusy(true)
    setNotice(null)
    try {
      const uid = await sgUid()
      const code = await createSGRoom(name.trim(), laps, partner, await myPhoto(partner))
      const info = { code, uid, host: true }
      setNet(info)
      netRef.current = info
      watch(info)
    } catch (e) {
      setNotice(e instanceof Error ? e.message : 'へやを つくれませんでした。')
    } finally {
      setBusy(false)
    }
  }
  const lastRoom = loadStr(LAST_ROOM_KEY, '')
  async function doJoin(codeArg?: string) {
    if (!partner) return setNotice('むしを えらんでね。')
    if (!name.trim()) return setNotice('なまえを 入れてね。')
    const code = normalizeRoomCode(codeArg ?? codeInput)
    if (code.length < ROOM_CODE_MIN) return setNotice('あいことば（えいごの ことば）を 入れてね。')
    setBusy(true)
    setNotice(null)
    try {
      const uid = await sgUid()
      await joinSGRoom(code, name.trim(), partner, await myPhoto(partner))
      const info = { code, uid, host: false }
      setNet(info)
      netRef.current = info
      watch(info)
    } catch (e) {
      setNotice(e instanceof Error ? e.message : 'はいれませんでした。')
    } finally {
      setBusy(false)
    }
  }

  // ホスト：はじめる
  async function doNetStart() {
    const n = netRef.current
    if (!n?.host || !room) return
    // つながっていない 人は いれない
    const ms = sgMembers(room).filter((m) => m.id === n.uid || room.online?.[m.id])
    if (ms.length + room.cpu < 2) return setNotice('あと 1人 いじょう（ともだち か コンピューター）')
    setBusy(true)
    try {
      if (loop.current) await loop.current
      const used = new Set<string>()
      const players: Player[] = []
      const photos: [string, string][] = []
      const chars: CharId[] = ms.map((m) => charIdOf(m.partner) ?? pick(CHARACTERS).id)
      for (let i = 0; i < room.cpu && ms.length + i < SG_MAX; i++) chars.push(pick(CHARACTERS).id)
      void used
      void photos
      chars.forEach((c, i) => {
        const m = ms[i]
        const tag = m ? m.name : `CPU${i - ms.length + 1}`
        players.push(newPlayer(i, nameFor(chars, i, tag), !m, c, tag, m?.id))
      })
      const poolMap = new Map<string, Card>()
      for (const c of [...deck, ...players.map((p) => p.partner)]) poolMap.set(c.key, c)
      const ids = [...new Set(deck.filter((c) => !printedPhoto(c)).map((c) => c.bugId))]
      const deckPhotos = await Promise.all(
        ids.map(async (id) => [id, await compressImage(photoByBug.get(id) ?? '', 96, 5000).catch(() => '')] as [string, string]),
      )
      setNetPhotos(new Map([...photos, ...deckPhotos].filter(([, u]) => !!u)))
      G.current = { players, turn: 0, round: 1, season: 'spring', seasonStep: 0, finish: [], log: [], laps: room.laps }
      const view: View = { g: G.current, prompt: null, die: { n: 1, rolling: false }, focus: 0, battle: null, results: null, phase: 'play' }
      await startSGRoom(
        n.code,
        [...poolMap.values()],
        deck.map((c) => c.key),
        [...photos, ...deckPhotos.filter(([, u]) => u)],
        packView(view),
      )
      sfx.battleStart()
      setResults(null)
      setPrompt(null)
      setPhase('play')
      await sleep(400)
      const l = run()
      loop.current = l
      await l
      if (loop.current === l) loop.current = null
    } catch (e) {
      setNotice(e instanceof Error ? e.message : 'はじめられませんでした。')
    } finally {
      setBusy(false)
    }
  }

  // ---------------- じゅんび ----------------
  if (phase === 'setup' && net) {
    const ms = room ? sgMembers(room) : []
    const cpuMax = Math.max(0, SG_MAX - ms.length)
    const cpu = Math.min(room?.cpu ?? 0, cpuMax)
    return (
      <div className="sg-setup">
        <h3 className="sg-lobby-h">
          📡 あつまっています（{ms.length}/{SG_MAX}人）
        </h3>
        <RoomWordCard code={net.code} note="この ことばを みんなに つたえてね。「あそぶ」→「すごろく」→「つうしんで」から はいるよ。" />
        <ul className="sg-lobby">
          {ms.map((m, i) => (
            <li key={m.id}>
              <span className="sg-pface" style={{ borderColor: COLOR_HEX[COLORS[i]] }}>
                {charIdOf(m.partner) ? <img src={charToken(charIdOf(m.partner)!)} alt="" /> : null}
                <i style={{ background: COLOR_HEX[COLORS[i]] }}>{i + 1}</i>
              </span>
              <b>
                {m.id === room?.host ? '👑 ' : ''}
                {m.name}
                {m.id === net.uid ? '（あなた）' : ''}
                {m.id !== net.uid && !room?.online?.[m.id] ? ' 📵' : ''}
              </b>
              <small>{m.partner ? `${m.partner.name}・${skillOf(m.partner.order).name}` : ''}</small>
            </li>
          ))}
          {Array.from({ length: cpu }, (_, i) => (
            <li key={`cpu${i}`} className="cpu">
              <span className="sg-pface" style={{ borderColor: COLOR_HEX[COLORS[ms.length + i]] }}>
                <i style={{ background: COLOR_HEX[COLORS[ms.length + i]] }}>{ms.length + i + 1}</i>
              </span>
              <b>🤖 CPU {i + 1}</b>
            </li>
          ))}
        </ul>
        {net.host && room ? (
          <>
            <section className="sg-box">
              <h3>ながさ</h3>
              <div className="sg-seg">
                {[1, 2].map((n) => (
                  <button
                    key={n}
                    type="button"
                    className={room.laps === n ? 'on' : ''}
                    onClick={() => (sfx.tap(), void setSGOptions(net.code, { laps: n }))}
                  >
                    {n}しゅう
                  </button>
                ))}
              </div>
            </section>
            <section className="sg-box">
              <h3>コンピューターも いれる</h3>
              <div className="sg-seg">
                {Array.from({ length: cpuMax + 1 }, (_, n) => (
                  <button
                    key={n}
                    type="button"
                    className={cpu === n ? 'on' : ''}
                    onClick={() => (sfx.tap(), void setSGOptions(net.code, { cpu: n }))}
                  >
                    {n ? `${n}人` : 'なし'}
                  </button>
                ))}
              </div>
            </section>
            <button className="btn btn-primary sg-start" disabled={busy || ms.length + cpu < 2} onClick={() => void doNetStart()}>
              {busy ? 'じゅんびちゅう…' : ms.length + cpu < 2 ? 'ともだちを まっています…' : `▶ ${ms.length + cpu}人で はじめる`}
            </button>
          </>
        ) : (
          <p className="sg-lobby-wait">{room ? `${room.laps}しゅう／へやを つくった 人が はじめるのを まってね` : 'つないでいます…'}</p>
        )}
        {notice && <p className="story-notice">{notice}</p>}
        <button className="btn btn-ghost sg-help-btn" onClick={() => (sfx.tap(), leaveNet())}>
          ← へやを でる
        </button>
      </div>
    )
  }

  // ---------- むしを えらぼう（1だいで みんな） ----------
  if (phase === 'select') {
    return (
      <SugorokuSelect
        key={`${humans}-${cpuN}`}
        humans={humans}
        cpus={cpuN}
        onBack={() => setPhase('count')}
        onReady={(slots) => void start(slots)}
      />
    )
  }

  // ---------- あそぶ 人数・コンピューターの 人数 ----------
  if (phase === 'count') {
    const cpuMax = 4 - humans
    const cpu = Math.min(cpuN, cpuMax)
    return (
      <div className="sg-setup sg-count">
        <h2 className="sg-count-title">なんにんで あそぶ？</h2>
        <section className="sg-box">
          <h3>① あそぶ 人の かず</h3>
          <div className="sg-count-row">
            {[1, 2, 3, 4].map((n) => (
              <button
                key={n}
                type="button"
                className={`sg-count-btn${humans === n ? ' on' : ''}`}
                onClick={() => {
                  sfx.tap()
                  setHumans(n)
                  // ふたり いじょうの ときは コンピューター なしから（かってに 人数が ふえないように）
                  setCpuN(n === 1 ? Math.min(Math.max(cpuN, 1), 3) : 0)
                }}
              >
                <b>{n}</b>
                <small>人</small>
              </button>
            ))}
          </div>
          {humans > 1 && <p className="sg-count-note">1だいの きかいを じゅんばんに つかって あそぶよ</p>}
        </section>
        <section className="sg-box">
          <h3>② コンピューターの かず</h3>
          <div className="sg-count-row">
            {Array.from({ length: cpuMax + 1 }, (_, n) => (
              <button key={n} type="button" className={`sg-count-btn cpu${cpu === n ? ' on' : ''}`} onClick={() => (sfx.tap(), setCpuN(n))}>
                <b>{n}</b>
                <small>{n ? '🤖' : 'なし'}</small>
              </button>
            ))}
          </div>
          <p className="sg-count-note">
            ぜんぶで <b>{humans + cpu}人</b>（あそぶ 人 {humans}・コンピューター {cpu}）
          </p>
        </section>
        <button
          className="btn btn-primary sg-start"
          onClick={() => {
            sfx.nav()
            setCpuN(cpu)
            setPhase('select')
          }}
        >
          ▶ むしを えらぶ
        </button>
        <button className="btn btn-ghost sg-help-btn" onClick={() => (sfx.tap(), setPhase('setup'))}>
          ← もどる
        </button>
      </div>
    )
  }

  if (phase === 'setup') {
    return (
      <div className="sg-setup">
        <div className="sg-seg sg-mode">
          <button type="button" className={mode === 'solo' ? 'on' : ''} onClick={() => (sfx.tap(), setMode('solo'), setNotice(null))}>
            🏠 この きかいで
          </button>
          <button type="button" className={mode === 'net' ? 'on' : ''} onClick={() => (sfx.tap(), setMode('net'), setNotice(null))}>
            📡 つうしんで（4人まで）
          </button>
        </div>
        <DeckChip deck={deckChoice} onChange={onChangeDeck} />
        <section className="sg-box">
          <h3>ながさ</h3>
          <div className="sg-seg">
            {[
              [1, '1しゅう', 'やく 15ふん'],
              [2, '2しゅう', 'やく 30ぷん'],
            ].map(([n, label, sub]) => (
              <button key={n} type="button" className={laps === n ? 'on' : ''} onClick={() => (sfx.tap(), setLaps(n as number))}>
                {label}
                <small className="sg-seg-sub">{sub}</small>
              </button>
            ))}
          </div>
        </section>
        {mode === 'solo' ? (
          <button className="btn btn-primary sg-start" onClick={() => (sfx.nav(), setPhase('count'))}>
            ▶ つぎへ（あそぶ 人数を きめる）
          </button>
        ) : (
          <>
            <section className="sg-box">
              <h3>あなたの 虫を えらぼう</h3>
              <CharGrid
                cols={wide ? 5 : vp.w >= 560 ? 5 : 4}
                cardW={Math.min(120, ((wide ? Math.min(vp.w, 900) : vp.w) - 60) / (wide || vp.w >= 560 ? 5 : 4))}
                marksOf={(id) => (id === myChar ? [{ short: 'あなた', hex: SLOT_HEX.red }] : [])}
                popId={myChar}
                popN={pickPop}
                rouletteId={null}
                disabledOf={() => false}
                onPick={(id) => {
                  sfx.discover()
                  setMyChar(id)
                  setPickPop((n) => n + 1)
                }}
              />
              {myChar && (
                <p className="sg-count-note">
                  <b>{charOf(myChar).name}</b>（{charOf(myChar).order}）とくいわざ：<b>{charSkill(myChar).name}</b>…{charSkill(myChar).desc}
                </p>
              )}
            </section>
            <section className="sg-box sg-netbox">
              <h3>あなたの なまえ</h3>
              <input
                className="net-battle-input"
                value={name}
                maxLength={10}
                placeholder="なまえ（10もじまで）"
                onChange={(e) => {
                  setName(e.target.value)
                  saveStr(NAME_KEY, e.target.value)
                }}
              />
              <button className="btn btn-primary sg-start" disabled={busy || !partner} onClick={() => void doCreate()}>
                🆕 へやを つくる
              </button>
              {lastRoom && (
                <button
                  className="btn sg-start"
                  disabled={busy || !partner}
                  onClick={() => {
                    setCodeInput(lastRoom)
                    void doJoin(lastRoom)
                  }}
                >
                  ↩ さっきの へや（{lastRoom}）に もどる
                </button>
              )}
              <h3>ともだちの へやに はいる</h3>
              <RoomWordInput value={codeInput} onChange={setCodeInput} />
              <button className="btn sg-start" disabled={busy || !partner} onClick={() => void doJoin()}>
                {busy ? 'じゅんびちゅう…' : '🔑 はいる'}
              </button>
              {!partner && <p className="sg-lobby-wait">さきに 虫を えらんでね</p>}
            </section>
          </>
        )}
        {notice && <p className="story-notice">{notice}</p>}
        <button className="btn btn-ghost sg-help-btn" onClick={() => (sfx.tap(), setHelp(true))}>
          📖 あそびかた
        </button>
        {help && <Help onClose={() => setHelp(false)} />}
      </div>
    )
  }

  // ---------------- けっか ----------------
  if (phase === 'result' && results) {
    return (
      <div className="sg-result">
        <div className="sg-confetti" aria-hidden>
          {Array.from({ length: 36 }, (_, i) => (
            <i
              key={i}
              style={{
                left: `${(i * 37) % 100}%`,
                animationDelay: `${(i % 12) * 0.25}s`,
                animationDuration: `${2.6 + (i % 5) * 0.4}s`,
                background: ['#ff5d5d', '#ffd23f', '#4fc3f7', '#7bd46b', '#ff9ad5', '#b388ff'][i % 6],
              }}
            />
          ))}
        </div>
        <h2>🏆 けっか はっぴょう</h2>
        <div className="sg-winner" style={{ borderColor: COLOR_HEX[results[0].p.color] }}>
          <span className="sg-crown">👑</span>
          <span className="sg-winner-face" style={{ borderColor: COLOR_HEX[results[0].p.color] }}>
            <img src={charToken(results[0].p.char)} alt="" />
          </span>
          <b className="sg-winner-name">{results[0].p.name}</b>
          <small>
            {results[0].p.cpu ? '🤖' : '🙂'}
            {results[0].p.tag}・{results[0].total}てん・🐛{results[0].p.cage.length}ひき
          </small>
          <span className="sg-kirakira">✨ 1い おめでとう！ ✨</span>
        </div>
        <ol className="sg-rank">
          {results.map((r, i) => (
            <li
              key={r.p.id}
              className={(net ? r.p.uid === net.uid : !r.p.cpu) ? 'me' : ''}
              style={{ borderLeft: `6px solid ${COLOR_HEX[r.p.color]}` }}
            >
              <div className="sg-rank-head">
                <span className={`sg-rank-no r${i + 1}`}>{i + 1}</span>
                <span className="sg-pface" style={{ borderColor: COLOR_HEX[r.p.color] }}>
                  <img src={charToken(r.p.char)} alt="" />
                  <i style={{ background: COLOR_HEX[r.p.color] }}>{r.p.id + 1}</i>
                </span>
                <b>
                  {r.p.name}
                  <small className="sg-rank-sub">
                    {r.p.cpu ? '🤖' : '🙂'}
                    {r.p.tag}・🐛{r.p.cage.length}ひき
                  </small>
                </b>
                <span className="sg-rank-total">{r.total}てん</span>
              </div>
              <ul>
                {r.lines.map((l, j) => (
                  <li key={j}>
                    {l.label}
                    <span>＋{l.pts}</span>
                  </li>
                ))}
              </ul>
              <div className="sg-cage-row">
                {r.p.cage.map((c, j) => (
                  <MiniBug key={j} c={c} photo={photoOf(c)} />
                ))}
              </div>
            </li>
          ))}
        </ol>
        <p className="sg-get">🎁 虫ポイント ＋{(net ? results[0].p.uid === net.uid : !results[0].p.cpu) ? 10 : 5}</p>
        <div className="sg-result-btns">
          <button className="btn btn-primary" onClick={() => (leaveNet(), setPhase('setup'))}>
            {net ? 'おわる' : 'もういちど'}
          </button>
        </div>
      </div>
    )
  }

  if (!g || !me || !cur) return null

  // ---------------- あそぶ ----------------
  const boardW = wide ? Math.min(vp.h - 24, (Math.min(vp.w, 1040) - 48) * 0.62) : Math.min(vp.w - 24, 600)
  const myTurn = cur === me
  const canAnswer = !!prompt && isLocal(prompt.to) && (isGuest ? answered !== prompt.n : !!resolver.current)
  const promptView = renderPrompt()
  const tapNext = canAnswer && (prompt!.kind === 'msg' || (prompt!.kind === 'quiz' && !!prompt!.cpu))
  const guestBattle = isGuest && netBattle && !netBattle.pvp && netBattle.to === net!.uid ? netBattle : null
  const duelSide = duel && duel.n !== duelDone && net ? (duel.to === net.uid ? 'a' : duel.pvp!.b === net.uid ? 'b' : null) : null

  return (
    <div className={`sg-table${wide ? ' wide' : ''}`}>
      {net && !net.host && room && !room.online?.[room.host] && (
        <div className="sg-netwarn">📡 へやを つくった 人の つうしんを まっています…</div>
      )}
      {net && room && !room.online?.[net.uid] && <div className="sg-netwarn">📡 つうしんが きれています。つなぎなおしています…</div>}
      <div className="sg-left">
        <Board
          w={boardW}
          season={g.season}
          players={g.players}
          focus={focus}
          center={cur.pos}
          zoom={zoom}
          onToggle={() => setZoom((z) => !z)}
          curId={cur.id}
        />
      </div>
      <div className="sg-right">
        <div className="sg-bar">
          <button className="btn btn-ghost sg-mini-btn" onClick={quit}>
            ←やめる
          </button>
          <span className="sg-seasons">
            {SEASONS.map((s) => (
              <span key={s} className={s === g.season ? 'on' : ''} style={s === g.season ? { background: SEASON_COLOR[s] } : undefined}>
                {SEASON_NAME[s]}
              </span>
            ))}
          </span>
          <span className="sg-bar-btns">
            <button
              className="btn btn-ghost sg-mini-btn"
              onClick={() => (sfx.tap(), setBgmMuted(!bgmMuted))}
              aria-label={bgmMuted ? 'おんがくを ながす' : 'おんがくを とめる'}
            >
              {bgmMuted ? '🔇' : '🎵'}
            </button>
            <button className="btn btn-ghost sg-mini-btn" onClick={() => (sfx.tap(), setHelp(true))} aria-label="あそびかた">
              ❓
            </button>
          </span>
        </div>
        <ul className="sg-players">
          {g.players.map((p) => (
            <li
              key={p.id}
              className={`${p === cur ? 'cur' : ''}${p.done ? ' done' : ''}`}
              style={{
                borderColor: COLOR_HEX[p.color],
                ...(p === cur ? { boxShadow: `0 0 0 2px ${COLOR_HEX[p.color]}, 0 0 12px ${COLOR_HEX[p.color]}` } : {}),
              }}
            >
              <span className="sg-pface" style={{ borderColor: COLOR_HEX[p.color] }}>
                <img src={charToken(p.char)} alt="" />
                <i style={{ background: COLOR_HEX[p.color] }}>{p.id + 1}</i>
              </span>
              <span className="sg-pname">
                <b>
                  {p === cur && '▶ '}
                  {p.name}
                </b>
                <small>
                  {p.cpu ? '🤖' : '🙂'}
                  {p.tag}・{p.skill.name}
                  {p.skill.uses > 0 && `（あと${p.usesLeft}）`}
                </small>
              </span>
              <span className="sg-pstat">
                {p.done ? `🏁 ゴール ${p.place + 1}ばん` : p.skip ? 'おやすみ' : g.laps > 1 ? `${p.lap + 1}しゅうめ` : ''}
                <b>
                  ⭐{scoreOf(p.cage, p.done ? p.place : 9, p.pts).total} 🐛{p.cage.length}
                </b>
              </span>
            </li>
          ))}
        </ul>
        <div
          className={`sg-event${tapNext ? ' tap' : ''}`}
          onClick={() => {
            if (tapNext) {
              sfx.tap()
              answer('ok')
            }
          }}
        >
          {promptView}
          {tapNext && <span className="sg-tap">▼ タップで つぎへ</span>}
        </div>
        <div
          className={`sg-dice-row${prompt?.kind === 'stop' && canAnswer ? ' can-stop' : ''}`}
          onClick={() => prompt?.kind === 'stop' && canAnswer && answer('ok')}
        >
          <Die n={die.n} rolling={die.rolling} color={COLOR_HEX[cur.color]} />
          <span className="sg-dice-who">
            {die.vs ? (
              <>
                <b>{die.vs.a}</b> たい <b>{die.vs.b}</b>
              </>
            ) : (
              <>
                {cur.name}の ばん
                <small>{myTurn ? '' : 'まってね…'}</small>
              </>
            )}
          </span>
        </div>
        <div className="sg-cage">
          <div className="sg-cage-title">
            {net || g.players.filter((x) => !x.cpu).length < 2 ? 'あなたの' : `${me.name}の`} むしかご
            <span>
              {me.cage.length} / {CAGE_MAX}
            </span>
          </div>
          <div className="sg-cage-row">
            {me.cage.length ? (
              me.cage.map((c, i) => <MiniBug key={i} c={c} photo={photoOf(c)} />)
            ) : (
              <em className="sg-empty">まだ からっぽ</em>
            )}
          </div>
        </div>
      </div>
      {help && <Help onClose={() => setHelp(false)} />}
      {duel && duelSide && net && (
        <DuelOverlay
          key={duel.n}
          code={net.code}
          n={duel.n}
          side={duelSide}
          seed={duel.pvp!.seed}
          kind={duel.pvp!.kind}
          A={duel.me}
          B={duel.foe}
          deck={netDeck ?? deck}
          photoOf={photoOf}
          foeGone={(() => {
            const fu = duelSide === 'a' ? duel.pvp!.b : duel.to
            return !!room && (!room.members[fu] || !g.players.some((x) => x.uid === fu))
          })()}
          onEnd={(win) => {
            sfx.tap()
            setDuelDone(duel.n)
            if (duelSide !== 'a') return
            if (net.host) pending.current.get(`${net.uid}:${duel.n}`)?.res(win ? 1 : 0)
            else sendSGAct(net.code, net.uid, duel.n, win ? 1 : 0)
          }}
        />
      )}
      {guestBattle && (
        <GuestBattle
          key={guestBattle.n}
          b={guestBattle}
          deck={netDeck ?? deck}
          photoOf={photoOf}
          onEnd={(win) => {
            sfx.tap()
            setAnswered(guestBattle.n)
            sendSGAct(net!.code, net!.uid, guestBattle.n, win ? 1 : 0)
            setNetBattle(null)
          }}
        />
      )}
      {battle && (
        <BattleOverlay
          me={battle.me}
          foe={battle.foe}
          deck={deck}
          photoOf={photoOf}
          onEnd={(r) => {
            sfx.tap()
            battleRes.current?.res(r.win)
          }}
        />
      )}
    </div>
  )

  // ---------- できごとの ひょうじ ----------
  function renderPrompt(): ReactNode {
    const p = prompt
    if (!p) return <p className="sg-wait">…</p>
    if (p.kind === 'stop')
      return canAnswer ? (
        <div className="sg-ev">
          <p className="sg-ev-title">サイコロが まわっているよ！</p>
          <div className="sg-btns">
            <button className="btn btn-primary sg-big sg-stop" onClick={() => answer('ok')}>
              ✋ ストップ！
            </button>
          </div>
        </div>
      ) : (
        <div className="sg-ev">
          <p className="sg-wait">{cur!.name}が サイコロを とめるよ…</p>
        </div>
      )
    if (!canAnswer && (p.kind === 'roll' || p.kind === 'branch' || p.kind === 'catch' || p.kind === 'give'))
      return (
        <div className="sg-ev">
          {p.kind === 'catch' && <EvHead type="sagasu" title={`${cur!.name}が 虫を みつけた！`} />}
          {p.kind === 'catch' && (
            <div className="sg-ev-card">
              <PaperCard card={p.bug} photo={photoOf(p.bug)} width={wide ? 110 : 100} />
              <p>{p.bug.name}</p>
            </div>
          )}
          <p className="sg-wait">
            {cur!.name}が {p.kind === 'roll' ? 'サイコロを ふるよ' : p.kind === 'branch' ? 'みちを えらんでいるよ' : 'えらんでいるよ'}…
          </p>
        </div>
      )
    if (p.kind === 'roll')
      return (
        <div className="sg-ev">
          <p className="sg-ev-title">{cur!.name}の ばん！</p>
          <div className="sg-btns">
            <button className="btn btn-primary sg-big" onClick={() => answer('roll')}>
              🎲 サイコロを ふる
            </button>
            {p.skill && (
              <button className="btn btn-ghost" onClick={() => (sfx.tap(), answer('skill'))}>
                ✨ {me!.skill.name}を つかう
              </button>
            )}
          </div>
        </div>
      )
    if (p.kind === 'branch')
      return (
        <div className="sg-ev">
          <p className="sg-ev-title">わかれみち！ どっちに いく？</p>
          <div className="sg-btns col">
            <button className="btn sg-choice danger" onClick={() => (sfx.tap(), answer('forest'))}>
              ⚠️ あぶない ちかみち（もり）
              <small>みじかいけど てきや バトルが おおい</small>
            </button>
            <button className="btn sg-choice safe" onClick={() => (sfx.tap(), answer('water'))}>
              🍃 あんぜんな とおまわり（みずべ）
              <small>ながいけど 虫が たくさん</small>
            </button>
          </div>
        </div>
      )
    if (p.kind === 'catch')
      return (
        <div className="sg-ev">
          <EvHead type="sagasu" title="虫を みつけた！" />
          <div className="sg-ev-card">
            <PaperCard card={p.bug} photo={photoOf(p.bug)} width={wide ? 120 : 110} />
            <p>
              <b>{p.bug.name}</b>
              <br />
              どうやって つかまえる？
            </p>
          </div>
          <div className="sg-btns">
            <button className="btn sg-choice safe" onClick={() => (sfx.tap(), answer('dice'))}>
              🎲 サイコロで しょうぶ
            </button>
            <button className="btn sg-choice quiz" onClick={() => (sfx.tap(), answer('quiz'))}>
              ❓ クイズで つかまえる
            </button>
          </div>
        </div>
      )
    if (p.kind === 'quiz')
      return (
        <div className="sg-ev">
          <EvHead type="quiz" title={p.title} />
          {p.quiz.tag && <p className="sg-q-tag">📘 {p.quiz.tag}</p>}
          <p className="sg-q">{p.quiz.ruby ? <Ruby text={p.quiz.q} /> : p.quiz.q}</p>
          {p.quiz.cards.length > 1 && (
            <div className="sg-q-cards">
              {p.quiz.cards.map((c) => (
                <span key={c.key} className="sg-q-tile">
                  <span style={photoOf(c) ? { backgroundImage: `url("${photoOf(c)}")` } : undefined} />
                  {c.name}
                </span>
              ))}
            </div>
          )}
          <div className="sg-btns col">
            {p.quiz.choices.map((ch, i) => (
              <button key={i} className="btn sg-choice quiz" disabled={!canAnswer || !!p.cpu} onClick={() => answer(i)}>
                {p.quiz.ruby ? (
                  <span className="sg-choice-txt">
                    <Ruby text={ch} />
                  </span>
                ) : (
                  ch
                )}
              </button>
            ))}
          </div>
        </div>
      )
    if (p.kind === 'give')
      return (
        <div className="sg-ev">
          <EvHead type="okuru" title={`${p.to}に 虫を 1ぴき プレゼント`} />
          <p className="sg-ev-text">あげる 虫を えらんでね（＋2てん）</p>
          <div className="sg-cage-row pick">
            {me!.cage.map((c, i) => (
              <button key={i} type="button" className="sg-pick" onClick={() => (sfx.tap(), answer(i))}>
                <MiniBug c={c} photo={photoOf(c)} />
              </button>
            ))}
          </div>
        </div>
      )
    // msg
    if (p.big && p.type)
      return (
        <div className="sg-ev sg-landed">
          <img src={asset(`sq-${p.type}-label.webp`)} alt="" />
          <div>
            <p className="sg-ev-title">{p.title}</p>
            <p className="sg-ev-text">{p.text}</p>
          </div>
        </div>
      )
    return (
      <div className={`sg-ev ${p.tone ?? ''}`}>
        {p.type ? <EvHead type={p.type} title={p.title} /> : <p className="sg-ev-title">{p.title}</p>}
        {p.card ? (
          <div className="sg-ev-card">
            <PaperCard card={p.card} photo={photoOf(p.card)} width={wide ? 110 : 100} />
            <p>{p.text}</p>
          </div>
        ) : (
          <p className="sg-ev-text">{p.text}</p>
        )}
      </div>
    )
  }
}

// ゲストの きかいで あそぶ バトル（ひらいた ときの あいてで きめる）
function GuestBattle({
  b,
  deck,
  photoOf,
  onEnd,
}: {
  b: { me: Fighter; foe: Fighter }
  deck: Card[]
  photoOf: (c: Card) => string | undefined
  onEnd: (win: boolean) => void
}) {
  const [f] = useState(b)
  return <BattleOverlay me={f.me} foe={f.foe} deck={deck} photoOf={photoOf} onEnd={(r) => onEnd(r.win)} />
}

function EvHead({ type, title }: { type: SqType; title: string }) {
  return (
    <div className="sg-ev-head">
      <img src={asset(`sq-${type}.webp`)} alt="" />
      <p className="sg-ev-title">{title}</p>
    </div>
  )
}

function Help({ onClose }: { onClose: () => void }) {
  const rows: [SqType, string][] = [
    ['sagasu', 'むしさがし：その ばしょの 虫が でる。サイコロ か クイズで つかまえる'],
    ['quiz', 'クイズ：せいかいで ＋2てん'],
    [
      'battle',
      'バトル：ルーレットで あそびかたが きまる（むしバトル・カードバトル・レース・スピード・ページワン・ポーカー）。かつと ＋3てん、まけると 2マス もどる。ほかの 人と おなじ マスに とまっても バトル！',
    ],
    ['teki', 'てき：3マス もどる'],
    ['ame', 'あめ：1かい やすみ'],
    ['mitsu', 'みつ：もう1かい サイコロ'],
    ['okuru', 'おくる：虫を 1ぴき あげて ＋2てん（もっていなければ もらえる）'],
    ['kaze', 'かぜ：4マス すすむ'],
    ['kisetsu', 'きせつ：きせつが かわる（でる 虫も かわる）'],
    ['plain', 'ふつう：なにも おきない'],
  ]
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal sg-help" onClick={(e) => e.stopPropagation()}>
        <button className="modal-close" onClick={onClose} aria-label="とじる">
          ✕
        </button>
        <h3>📖 ちょうむしすごろくの あそびかた</h3>
        <ol>
          <li>あいぼうの 虫を えらぶ。目ごとに とくいわざが あるよ。</li>
          <li>サイコロを ふって すすむ。わかれみちでは みちを えらぶ。</li>
          <li>とまった マスで いろいろな ことが おきる。虫を つかまえて むしかごへ！</li>
          <li>3かい まわるごとに きせつが かわる。きせつで でる 虫が かわるよ。</li>
          <li>「2しゅう」の ときは、大木に ついたら スタートに もどって もう1しゅう。みんなが ゴールしたら てんすう はっぴょう。</li>
        </ol>
        <h4>マス</h4>
        <ul className="sg-help-sq">
          {rows.map(([t, d]) => (
            <li key={t}>
              <img src={asset(`sq-${t}.webp`)} alt="" />
              {d}
            </li>
          ))}
        </ul>
        <h4>てんすう</h4>
        <p>
          虫 1ぴき 1てん（R 2てん・SR/UR 3てん）／おなじ目 3びき ＋3・5ひき ＋6／いろいろな目 4しゅるい ＋4／ちょうむしワン ＋5／ゴール
          1ばん ＋5・2ばん ＋3・3ばん ＋1
        </p>
      </div>
    </div>
  )
}
