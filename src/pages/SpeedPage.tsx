// =============================================================
//  ちょうむしスピード（トランプの スピードの ちょうむしカード ばん）
// -------------------------------------------------------------
//  ・コンピューターと 1たい1。おなじ 目 か おなじ たいりょく なら だせる
//  ・じぶんの ばふだ（おもての 4まい）を タップすると、だせる だいふだへ じどうで だす
//  ・ふたりとも だせなく なったら「スピー…」→「ド！」で 山から だいふだへ
// =============================================================
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { CaughtBug } from '../types'
import { mainPhoto } from '../lib/storage'
import { addPoints } from '../lib/points'
import { CardPointsReward } from '../components/CardPointsReward'
import { sfx } from '../lib/sound'
import { deckCards, printedPhoto, type DeckChoice } from '../lib/cardGame/printed'
import { DeckChip } from '../components/DeckPicker'
import { isWide, tableW, useViewport } from '../lib/viewport'
import {
  canMove,
  choose,
  cpuPick,
  createSpeed,
  flip,
  forfeit,
  play,
  setCall,
  startFlip,
  targetFor,
  type Side,
  type SpCard,
  type SpState,
} from '../lib/speed/engine'
import {
  createSpRoom,
  joinSpRoom,
  leaveSpRoom,
  memberList,
  myUid,
  newActs,
  sendSpAct,
  startSpRoom,
  watchSpRoom,
  writeSpState,
  type SpRoom,
} from '../lib/speed/net'
import { compressImage } from '../lib/image'
import { normalizeRoomCode, ROOM_CODE_MIN } from '../lib/roomWords'
import { RoomWordCard, RoomWordInput } from '../components/RoomWord'
import { CardBack } from '../components/CardView'
import { PaperCard } from '../components/PaperCard'
import { orderColor } from './PageOnePage'
import './CardGamePage.css'
import './PageOnePage.css'
import './SpeedPage.css'

interface Props {
  bugs: CaughtBug[]
  deck: DeckChoice
  onChangeDeck?: () => void
}

const SIZE_KEY = 'chomushi.speed.size.v1'
const SIZES = [30, 40, 50, 60]
const LEVEL_KEY = 'chomushi.speed.level.v1'
const NAME_KEY = 'chomushi.netbattle.name'
const WIN_POINTS = 5
type Level = 'easy' | 'normal' | 'hard'
const LEVELS: {
  id: Level
  label: string
  emoji: string
  desc: string
  ms: number
}[] = [
  {
    id: 'easy',
    label: 'ゆっくり',
    emoji: '🐢',
    desc: 'コンピューターが ゆっくり',
    ms: 2300,
  },
  {
    id: 'normal',
    label: 'ふつう',
    emoji: '🐞',
    desc: 'ちょうど いい はやさ',
    ms: 1500,
  },
  {
    id: 'hard',
    label: 'はやい',
    emoji: '⚡',
    desc: 'コンピューターが すばやい',
    ms: 950,
  },
]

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
    // ほぞん できなくても あそべる
  }
}

// カードの 目と たいりょく（ちいさい カードでも わかる ように）
function Tag({ c, big }: { c: SpCard; big?: boolean }) {
  return (
    <span className={`sp-tag${big ? ' big' : ''}`}>
      <i style={{ background: orderColor(c.order) }}>{c.order.replace('目', '')}</i>
      <b>❤️{c.hp}</b>
    </span>
  )
}

// -------------------------------------------------------------
//  ゲームの がめん
// -------------------------------------------------------------
const other = (s: Side): Side => (s === 'me' ? 'cpu' : 'me')

function Table({
  st,
  cards,
  photoOf,
  mySide,
  names,
  onTap,
  onQuit,
  onAgain,
  notice,
}: {
  st: SpState
  cards: SpCard[]
  photoOf: (c: SpCard) => string | undefined
  mySide: Side
  names: Record<Side, string>
  onTap: (slot: number) => boolean
  onQuit: () => void
  onAgain?: () => void
  notice?: string | null
}) {
  const rootRef = useRef<HTMLDivElement>(null)
  const pileRef = useRef<Record<Side, HTMLDivElement | null>>({
    me: null,
    cpu: null,
  })
  const rects = useRef(new Map<number, DOMRect>())
  const [shake, setShake] = useState<number | null>(null)
  const vp = useViewport()
  const wide = isWide(vp)
  const W = tableW(vp)
  // よこむきの 大きい がめん：ひだりに あいて・まんなかに 台札・みぎに じぶん（2×2）
  const wideW = Math.floor(Math.min((vp.h - 260) / 2 / 1.45, (Math.min(vp.w, 1040) - 120) / 6.2))
  const fieldW = wide ? wideW : Math.floor((W - 3 * 8) / 4)
  const centerW = wide ? Math.floor(wideW * 0.95) : Math.min(W >= 500 ? 128 : 118, Math.floor(W * 0.3))
  const opp = other(mySide)

  // カードが うごいたら、まえの ばしょ（なければ 山）から すべらせる。
  // 山から でてくる カードは、とちゅうで くるっと ひっくりかえる
  useLayoutEffect(() => {
    const root = rootRef.current
    if (!root) return
    const next = new Map<number, DOMRect>()
    let fresh = 0
    root.querySelectorAll<HTMLElement>('[data-sp-card]').forEach((el) => {
      const id = Number(el.dataset.spCard)
      const r = el.getBoundingClientRect()
      next.set(id, r)
      let from = rects.current.get(id)
      let delay = 0
      const isFresh = !from
      if (!from) {
        const pile = pileRef.current[(el.dataset.from as Side) ?? 'me']
        if (!pile) return
        from = pile.getBoundingClientRect()
        delay = fresh++ * 80
      }
      const dx = from.left + from.width / 2 - (r.left + r.width / 2)
      const dy = from.top + from.height / 2 - (r.top + r.height / 2)
      if (Math.abs(dx) < 2 && Math.abs(dy) < 2) return
      const s = Math.max(0.3, Math.min(2, from.width / r.width))
      const lift = '0 16px 26px rgba(0, 0, 0, 0.35)'
      const frames: Keyframe[] = isFresh
        ? [
            {
              transform: `translate(${dx}px, ${dy}px) scale(${s})`,
              filter: 'brightness(0.6)',
            },
            {
              transform: `translate(${dx * 0.45}px, ${dy * 0.45}px) scale(${(s + 1) / 2}) scaleX(0.06)`,
              filter: 'brightness(0.8)',
              offset: 0.45,
            },
            { transform: 'none', filter: 'none' },
          ]
        : [
            {
              transform: `translate(${dx}px, ${dy}px) scale(${s}) rotate(0deg)`,
            },
            {
              transform: `translate(${dx * 0.5}px, ${dy * 0.5 - 14}px) scale(${(s + 1) / 2 + 0.08}) rotate(${dx > 0 ? -6 : 6}deg)`,
              offset: 0.5,
            },
            { transform: 'none' },
          ]
      el.style.zIndex = '20'
      el.style.boxShadow = isFresh ? '' : lift
      const a = el.animate(frames, {
        duration: isFresh ? 420 : 340,
        delay,
        easing: 'cubic-bezier(.25,.75,.35,1)',
        fill: 'backwards',
      })
      a.onfinish = a.oncancel = () => {
        el.style.zIndex = ''
        el.style.boxShadow = ''
      }
    })
    rects.current = next
  }, [st.seq])

  // かけごえの おと
  useEffect(() => {
    if (st.call === 'spee') sfx.speedSpee()
    else if (st.call === 'do') sfx.speedDo()
  }, [st.call])

  const meChoosing = st.phase === 'choose' && st.choosing.includes(mySide)
  const left = (s: Side) => st.piles[s].length + st.field[s].filter((c) => c !== null).length

  function slotView(side: Side, c: number | null, i: number) {
    if (c === null) return <div key={`e${side}${i}`} className="sp-slot empty" style={{ width: fieldW }} />
    const mine = side === mySide
    const playable = mine && st.phase === 'play' && targetFor(st, cards, c) >= 0
    return (
      <div
        key={c}
        data-sp-card={c}
        data-from={side}
        className={`sp-slot${mine ? ' mine' : ''}${playable ? ' ok' : ''}${shake === c ? ' shake' : ''}${meChoosing && mine ? ' pick' : ''}`}
        style={{ width: fieldW }}
        onPointerDown={
          mine
            ? (e) => {
                e.preventDefault()
                if (!onTap(i)) {
                  setShake(c)
                  window.setTimeout(() => setShake(null), 350)
                }
              }
            : undefined
        }
      >
        <PaperCard card={cards[c]} photo={photoOf(cards[c])} width={fieldW} />
        <Tag c={cards[c]} />
      </div>
    )
  }

  function bar(side: Side) {
    return (
      <div className={`sp-bar ${side === mySide ? 'mine' : 'opp'}`}>
        <span className="sp-bar-name">{names[side]}</span>
        <div
          className="sp-pile"
          ref={(el) => {
            pileRef.current[side] = el
          }}
        >
          {st.piles[side].length ? <CardBack width={40} /> : <span className="sp-pile-empty" />}
          <b>{st.piles[side].length}</b>
        </div>
        <span className="sp-bar-left">のこり {left(side)}まい</span>
      </div>
    )
  }

  const won = st.winner === mySide
  const buttons = (
    <div className="po-result-btns">
      {onAgain && (
        <button className="btn btn-big btn-primary" onClick={onAgain}>
          🔁 もういちど
        </button>
      )}
      <button className="btn btn-big" onClick={onQuit}>
        おわる
      </button>
    </div>
  )
  return (
    <div className={`sp-table${wide ? ' wide' : ''}`} ref={rootRef}>
      {notice && <p className="po-notice">{notice}</p>}
      {bar(opp)}
      <div className="sp-row opp">{st.field[opp].map((c, i) => slotView(opp, c, i))}</div>

      <div className="sp-center">
        {[0, 1].map((i) => {
          const pile = st.center[i]
          const top = pile[pile.length - 1]
          const under = pile[pile.length - 2]
          return (
            <div key={i} className="sp-cpile" style={{ width: centerW }}>
              {under !== undefined && (
                <div className="sp-under">
                  <PaperCard card={cards[under]} photo={photoOf(cards[under])} width={centerW} />
                </div>
              )}
              {top !== undefined ? (
                <div key={top} data-sp-card={top} data-from={i === 0 ? 'me' : 'cpu'} className="sp-top">
                  <PaperCard card={cards[top]} photo={photoOf(cards[top])} width={centerW} />
                  <Tag c={cards[top]} big />
                </div>
              ) : (
                <div className="sp-cpile-empty" style={{ width: centerW, height: Math.round(centerW * 1.4) }} />
              )}
            </div>
          )
        })}
        {st.call && (
          <div className={`sp-call ${st.call}`} key={st.call}>
            {st.call === 'spee' ? 'スピー…' : 'ド！'}
          </div>
        )}
      </div>

      {meChoosing && <p className="sp-choose">ばに でている カードから 1まい えらんでね</p>}
      {st.phase === 'choose' && !meChoosing && <p className="sp-choose wait">あいてが えらぶのを まっているよ…</p>}
      <div className="sp-row mine">{st.field[mySide].map((c, i) => slotView(mySide, c, i))}</div>
      {bar(mySide)}

      {st.phase === 'over' ? (
        <div className={`po-result sp-result ${won ? 'win' : 'lose'}`}>
          <b>{won ? '🏆 あなたの かち！' : `😢 ${names[opp].replace(/^\S+\s/, '')}の かち…`}</b>
          {won ? (
            <CardPointsReward basePoints={WIN_POINTS}>{buttons}</CardPointsReward>
          ) : (
            buttons
          )}
        </div>
      ) : (
        <button className="btn btn-ghost po-quit" onClick={onQuit}>
          🏳️ やめる
        </button>
      )}
    </div>
  )
}

// -------------------------------------------------------------
type Phase = 'menu' | 'rules' | 'cpu' | 'netName' | 'netMenu' | 'netJoin' | 'netRoom' | 'net'

export function SpeedPage({ bugs, deck: deckChoice, onChangeDeck }: Props) {
  const allCards = useMemo(() => deckCards(deckChoice, bugs, 60), [deckChoice, bugs])
  // たいせんで つかう まいすう（えらんだ カードから ランダムに とりだす）
  const [size, setSize] = useState<number>(() => {
    const v = Number(loadStr(SIZE_KEY, '40'))
    return SIZES.includes(v) ? v : 40
  })
  const pickDeck = () => [...allCards].sort(() => Math.random() - 0.5).slice(0, size)
  const [phase, setPhase] = useState<Phase>('menu')
  const [level, setLevel] = useState<Level>(() => {
    const v = loadStr(LEVEL_KEY, 'normal')
    return v === 'easy' || v === 'hard' ? v : 'normal'
  })
  const [cards, setCards] = useState<SpCard[]>([])
  // コンピューター戦と、つうしんの ホストは じぶんの てもとで st を すすめる
  const [st, setSt] = useState<SpState | null>(null)
  const [gameNo, setGameNo] = useState(0)
  const [notice, setNotice] = useState<string | null>(null)
  const photoByBug = useMemo(() => {
    const m = new Map<string, string>()
    for (const b of bugs) m.set(b.id, mainPhoto(b))
    return m
  }, [bugs])
  const stRef = useRef(st)
  stRef.current = st

  // ---------- つうしん ----------
  const [name, setName] = useState(() => loadStr(NAME_KEY, ''))
  const [codeInput, setCodeInput] = useState('')
  const [code, setCode] = useState<string | null>(null)
  const [uid, setUid] = useState('')
  const [room, setRoom] = useState<SpRoom | null>(null)
  const [busy, setBusy] = useState(false)
  const [gone, setGone] = useState(false)
  const unsub = useRef<(() => void) | null>(null)
  const seen = useRef(new Map<string, number>())
  const cardsRef = useRef<SpCard[]>([])
  cardsRef.current = cards
  useEffect(() => () => unsub.current?.(), [])

  const isHost = !!room && room.host === uid
  // じぶんが すすめる（タイマーを うごかす）か
  const driving = phase === 'cpu' || (phase === 'net' && isHost)
  const versusCpu = phase === 'cpu'

  function go(p: Phase) {
    sfx.tap()
    setNotice(null)
    setPhase(p)
  }

  function startCpu() {
    sfx.battleStart()
    const deck = pickDeck()
    setCards(deck)
    setSt(createSpeed(deck.length))
    setGameNo((n) => n + 1)
    setPhase('cpu')
  }

  // ===== すすめかた（コンピューター戦・ホスト きょうつう）=====
  // ready：「スピー…」→「ド！」で 山から だいふだへ
  const flips = st ? st.center[0].length + st.center[1].length : 0
  useEffect(() => {
    if (!driving || st?.phase !== 'ready') return
    const first = flips === 0
    const t1 = window.setTimeout(() => setSt((s) => (s ? setCall(s, 'spee') : s)), first ? 1000 : 300)
    const t2 = window.setTimeout(() => setSt((s) => (s && s.phase === 'ready' ? setCall(flip(s), 'do') : s)), first ? 2150 : 1450)
    return () => {
      window.clearTimeout(t1)
      window.clearTimeout(t2)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [driving, st?.phase, flips])

  // 「ド！」は すこし したら けす
  useEffect(() => {
    if (!driving || st?.call !== 'do') return
    const t = window.setTimeout(() => setSt((s) => (s && s.call === 'do' ? setCall(s, undefined) : s)), 700)
    return () => window.clearTimeout(t)
  }, [driving, st?.call])

  // ふたりとも だせなく なったら、すこし まって スピー…ド！
  useEffect(() => {
    if (!driving || !st || st.phase !== 'play') return
    if (canMove(st, cards, 'me') || canMove(st, cards, 'cpu')) return
    const t = window.setTimeout(() => setSt((s) => (s && s.phase === 'play' ? startFlip(s) : s)), 1100)
    return () => window.clearTimeout(t)
  }, [driving, st, cards])

  // コンピューター：だせる カードを すこし まって だす／choose では じぶんで えらぶ
  useEffect(() => {
    if (!versusCpu || !st) return
    if (st.phase === 'choose' && st.choosing.includes('cpu')) {
      const t = window.setTimeout(() => {
        setSt((s) => {
          if (!s || s.phase !== 'choose') return s
          const slot = s.field.cpu.findIndex((c) => c !== null)
          return slot >= 0 ? choose(s, 'cpu', slot) : s
        })
      }, 900)
      return () => window.clearTimeout(t)
    }
    if (st.phase !== 'play' || !canMove(st, cards, 'cpu')) return
    const base = LEVELS.find((l) => l.id === level)?.ms ?? 1500
    const t = window.setTimeout(
      () => {
        setSt((s) => {
          if (!s || s.phase !== 'play') return s
          const p = cpuPick(s, cards)
          return p ? play(s, cards, 'cpu', p.slot, p.to) : s
        })
      },
      base * (0.6 + Math.random() * 0.8),
    )
    return () => window.clearTimeout(t)
  }, [versusCpu, st, cards, level])

  // ホスト：かわったら みんなに しらせる
  useEffect(() => {
    if (phase === 'net' && isHost && code && st) writeSpState(code, st)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [st?.seq])

  // ===== がめんに だす state と、じぶんの がわ =====
  const mySide: Side = phase === 'net' && !isHost ? 'cpu' : 'me'
  const view: SpState | null = phase === 'net' && !isHost ? (room?.state ?? null) : st
  const viewCards = phase === 'net' ? (room?.cards ?? []) : cards

  // おわったら おと・ポイント
  const paid = useRef('')
  useEffect(() => {
    if (view?.phase !== 'over') return
    const key = `${gameNo}:${room?.createdAt ?? ''}`
    if (paid.current === key) return
    paid.current = key
    if (view.winner === mySide) {
      sfx.win()
      addPoints(WIN_POINTS)
    } else sfx.lose()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view?.phase, view?.winner])

  // じぶんの ばふだを タップ（だせなければ false）
  function tapMine(slot: number): boolean {
    const s = view
    if (!s) return false
    const type = s.phase === 'choose' ? 'choose' : 'play'
    if (s.phase !== 'choose' && s.phase !== 'play') return true // スピー…ド！の あいだは なにも しない
    const next = type === 'choose' ? choose(s, mySide, slot) : play(s, viewCards, mySide, slot)
    if (next === s) {
      if (type === 'play') sfx.error()
      return false
    }
    sfx.tap()
    if (phase === 'net' && !isHost) {
      if (code) void sendSpAct(code, uid, type, slot)
    } else setSt((cur) => (cur ? (type === 'choose' ? choose(cur, mySide, slot) : play(cur, viewCards, mySide, slot)) : cur))
    return true
  }

  // ===== つうしん =====
  function watch(c: string, me: string) {
    unsub.current?.()
    seen.current = new Map()
    setGone(false)
    unsub.current = watchSpRoom(c, (rm) => {
      if (!rm) {
        setGone(true)
        return
      }
      setRoom(rm)
      if (rm.status === 'playing') setPhase('net')
      if (rm.host === me) {
        // ゲストの てを じゅんに はんえい／ぬけたら こちらの かち
        const acts = newActs(rm, seen.current)
        const guestLeft = rm.status === 'playing' && memberList(rm).length < 2
        if (acts.length || guestLeft)
          setSt((s) => {
            if (!s) return s
            let n = s
            for (const { uid: who, act } of acts) {
              if (who === me) continue
              n = act.type === 'choose' ? choose(n, 'cpu', act.slot) : play(n, cardsRef.current, 'cpu', act.slot)
            }
            if (guestLeft) n = forfeit(n, 'cpu')
            return n
          })
      } else if (rm.status === 'playing' && !rm.members[rm.host]) setGone(true)
    })
  }
  async function doCreate() {
    setBusy(true)
    setNotice(null)
    try {
      const me = await myUid()
      const c = await createSpRoom(name.trim())
      setUid(me)
      setCode(c)
      setPhase('netRoom')
      watch(c, me)
    } catch (e) {
      setNotice(e instanceof Error ? e.message : 'へやを つくれませんでした。')
    } finally {
      setBusy(false)
    }
  }
  async function doJoin() {
    const c = normalizeRoomCode(codeInput)
    if (c.length < ROOM_CODE_MIN) return setNotice('あいことば（えいごの ことば）を 入れてね。')
    setBusy(true)
    setNotice(null)
    try {
      const me = await myUid()
      await joinSpRoom(c, name.trim())
      setUid(me)
      setCode(c)
      setPhase('netRoom')
      watch(c, me)
    } catch (e) {
      setNotice(e instanceof Error ? e.message : 'はいれませんでした。')
    } finally {
      setBusy(false)
    }
  }
  async function doStart() {
    if (!room || !code) return
    if (memberList(room).length < 2) return setNotice('ともだちを まってね。')
    setBusy(true)
    try {
      const deck = pickDeck()
      const ids = [...new Set(deck.map((c) => c.bugId))]
      const photos = await Promise.all(
        ids.map((id) =>
          deck.some((c) => c.bugId === id && printedPhoto(c)) ? '' : compressImage(photoByBug.get(id) ?? '', 96, 5000).catch(() => ''),
        ),
      )
      const withP = deck.map((c) => ({ ...c, p: ids.indexOf(c.bugId) }))
      const state = createSpeed(withP.length)
      setCards(withP)
      setSt(state)
      setGameNo((n) => n + 1)
      await startSpRoom(code, withP, photos, state)
      sfx.battleStart()
    } catch (e) {
      setNotice(e instanceof Error ? e.message : 'はじめられませんでした。')
    } finally {
      setBusy(false)
    }
  }
  function leaveNet() {
    if (code && uid) leaveSpRoom(code, uid, room?.host === uid)
    unsub.current?.()
    unsub.current = null
    setCode(null)
    setRoom(null)
    setSt(null)
    setPhase('menu')
  }

  // ===================== がめん =====================

  if (phase === 'cpu' && st) {
    return (
      <Table
        key={gameNo}
        st={st}
        cards={cards}
        photoOf={(c) => printedPhoto(c) ?? photoByBug.get(c.bugId)}
        mySide="me"
        names={{ me: '🙂 あなた', cpu: '🤖 コンピューター' }}
        onTap={tapMine}
        onQuit={() => {
          setSt(null)
          setPhase('menu')
        }}
        onAgain={startCpu}
      />
    )
  }

  if (phase === 'net' && view && room) {
    const members = memberList(room)
    const hostName = members.find((m) => m.id === room.host)?.name ?? 'ホスト'
    const guestName = members.find((m) => m.id !== room.host)?.name ?? 'ともだち'
    return (
      <Table
        key={room.createdAt}
        st={view}
        cards={viewCards}
        photoOf={(c) =>
          printedPhoto(c) ||
          ((c as SpCard & { p?: number }).p !== undefined ? room.photos?.[(c as SpCard & { p?: number }).p!] : undefined) ||
          photoByBug.get(c.bugId)
        }
        mySide={mySide}
        names={{
          me: `${isHost ? '🙂' : '👤'} ${hostName}`,
          cpu: `${isHost ? '👤' : '🙂'} ${guestName}`,
        }}
        onTap={tapMine}
        onQuit={leaveNet}
        notice={gone && view.phase !== 'over' ? 'へやが なくなりました…' : null}
      />
    )
  }

  if (phase === 'rules') {
    return (
      <div className="po-page po-rules">
        <h2 className="po-h2">📖 スピードの あそびかた</h2>
        <ol>
          <li>カードを はんぶんずつ わけて、じぶんの 山に する。山から 4まいを おもてで ならべる。</li>
          <li>「スピー…ド！」で、ふたりとも 山の いちばん うえを まんなかに だす。</li>
          <li>
            まんなかの 2つの カードの どちらかと <b>おなじ 目</b> か <b>おなじ たいりょく</b> の カードを、タップして どんどん だそう！
            あいた ところには 山から カードが くるよ。
          </li>
          <li>じゅんばんは ないよ。はやい ものがち！</li>
          <li>
            ふたりとも だせなく なったら、また「スピー…ド！」で 山から 1まいずつ だす。山が ない ときは、じぶんの ならべた カードから 1まい
            えらんで だす。
          </li>
          <li>さきに カードが ぜんぶ なくなった ほうの かち！</li>
        </ol>
        <button className="btn btn-ghost po-back" onClick={() => go('menu')}>
          ← もどる
        </button>
      </div>
    )
  }

  if (phase === 'netName') {
    return (
      <div className="po-page net-battle-menu">
        <h2 className="po-h2">📡 あなたの なまえ</h2>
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
        {notice && <p className="story-notice">{notice}</p>}
        <button className="btn btn-big btn-primary" onClick={() => (name.trim() ? go('netMenu') : setNotice('なまえを 入れてね。'))}>
          つぎへ 👉
        </button>
        <button className="btn btn-ghost po-back" onClick={() => go('menu')}>
          ← もどる
        </button>
      </div>
    )
  }

  if (phase === 'netMenu') {
    return (
      <div className="po-page net-battle-menu">
        <h2 className="po-h2">📡 へやを つくる？ はいる？</h2>
        <div className="net-battle-menu-actions">
          <button className="btn btn-big btn-primary" disabled={busy} onClick={doCreate}>
            🆕 じぶんで つくる
          </button>
          <button className="btn btn-big" disabled={busy} onClick={() => go('netJoin')}>
            🔑 つくってもらう
          </button>
        </div>
        <p className="po-small">カードは へやを つくった ひとの 図鑑の 虫を つかうよ。</p>
        {notice && <p className="story-notice">{notice}</p>}
        <button className="btn btn-ghost po-back" onClick={() => go('netName')}>
          ← もどる
        </button>
      </div>
    )
  }

  if (phase === 'netJoin') {
    return (
      <div className="po-page net-battle-menu">
        <h2 className="po-h2">あいことばを 入れてね</h2>
        <RoomWordInput value={codeInput} onChange={setCodeInput} />
        {notice && <p className="story-notice">{notice}</p>}
        <button className="btn btn-big btn-primary" disabled={busy} onClick={doJoin}>
          {busy ? 'じゅんびちゅう…' : 'はいる 🚪'}
        </button>
        <button className="btn btn-ghost po-back" onClick={() => go('netMenu')}>
          ← もどる
        </button>
      </div>
    )
  }

  if ((phase === 'netRoom' || phase === 'net') && code) {
    const members = room ? memberList(room) : []
    return (
      <div className="po-page net-battle-menu">
        <h2 className="po-h2">あつまっています（{members.length}/2人）</h2>
        <RoomWordCard code={code} note="この ことばを ともだちに つたえてね。「カードゲーム」→「スピード」→「つうしん」から はいるよ。" />
        <ul className="po-members">
          {members.map((m) => (
            <li key={m.id}>
              {m.id === room?.host ? '👑' : '👤'} {m.name}
              {m.id === uid ? '（あなた）' : ''}
            </li>
          ))}
        </ul>
        {gone && <p className="story-notice">へやが なくなりました。</p>}
        {notice && <p className="story-notice">{notice}</p>}
        {isHost ? (
          <button className="btn btn-big btn-primary" disabled={busy || members.length < 2} onClick={doStart}>
            {busy ? 'じゅんびちゅう…' : members.length < 2 ? 'ともだちを まっています…' : '▶ 2人で はじめる'}
          </button>
        ) : (
          <p className="po-small">へやを つくった ひとが はじめるのを まってね</p>
        )}
        <button className="btn btn-ghost po-back" onClick={leaveNet}>
          ← やめる
        </button>
      </div>
    )
  }

  return (
    <div className="po-page">
      <DeckChip deck={deckChoice} onChange={onChangeDeck} />
      <div className="po-mode">
        <span className="po-mode-title">たいせんする まいすう</span>
        <div className="po-mode-btns four">
          {SIZES.map((n) => (
            <button
              key={n}
              type="button"
              className={size === n ? 'on' : ''}
              onClick={() => {
                setSize(n)
                saveStr(SIZE_KEY, String(n))
                sfx.tap()
              }}
            >
              {n}まい
            </button>
          ))}
        </div>
      </div>
      <div className="po-mode">
        <span className="po-mode-title">コンピューターの はやさ</span>
        <div className="po-mode-btns three">
          {LEVELS.map((l) => (
            <button
              key={l.id}
              type="button"
              className={level === l.id ? 'on' : ''}
              onClick={() => {
                setLevel(l.id)
                saveStr(LEVEL_KEY, l.id)
                sfx.tap()
              }}
            >
              {l.emoji} {l.label}
              <small>{l.desc}</small>
            </button>
          ))}
        </div>
      </div>
      <div className="game-menu">
        <button className="game-card battle" onClick={startCpu}>
          <span className="game-emoji">⚡</span>
          <span className="game-title">コンピューターと しょうぶ</span>
          <span className="game-desc">はやい ものがち！ 「スピー…ド！」で スタート</span>
        </button>
        <button className="game-card battle" onClick={() => go('netName')}>
          <span className="game-emoji">📡</span>
          <span className="game-title">つうしんで しょうぶ</span>
          <span className="game-desc">ともだちと 1たい1。あいことばで あそぶよ</span>
        </button>
        <button className="game-card story" onClick={() => go('rules')}>
          <span className="game-emoji">📖</span>
          <span className="game-title">あそびかた</span>
          <span className="game-desc">おなじ 目 か おなじ たいりょく なら だせる！</span>
        </button>
      </div>
    </div>
  )
}
