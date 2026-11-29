// =============================================================
//  ちょうむしスピード（トランプの スピードの ちょうむしカード ばん）
// -------------------------------------------------------------
//  ・コンピューターと 1たい1。おなじ 目 か おなじ たいりょく なら だせる
//  ・じぶんの ばふだ（おもての 4まい）を タップすると、だせる だいふだへ じどうで だす
//  ・ふたりとも だせなく なったら「スピー…」→「ド！」で 山から だいふだへ
// =============================================================
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { CaughtBug } from '../types'
import { loadStory } from '../lib/story'
import { mainPhoto } from '../lib/storage'
import { addPoints } from '../lib/points'
import { sfx } from '../lib/sound'
import { availableCards, buildCard, TIERS } from '../lib/cardGame/cards'
import {
  canMove,
  choose,
  cpuPick,
  createSpeed,
  flip,
  play,
  startFlip,
  targetFor,
  type Side,
  type SpCard,
  type SpState,
} from '../lib/speed/engine'
import { CardBack } from '../components/CardView'
import { PaperCard } from '../components/PaperCard'
import { orderColor } from './PageOnePage'
import './CardGamePage.css'
import './PageOnePage.css'
import './SpeedPage.css'

interface Props {
  bugs: CaughtBug[]
  onGoCapture: () => void
}

const LEVEL_KEY = 'chomushi.speed.level.v1'
const MIN_BUGS = 4
const WIN_POINTS = 5
type Level = 'easy' | 'normal' | 'hard'
const LEVELS: { id: Level; label: string; emoji: string; desc: string; ms: number }[] = [
  { id: 'easy', label: 'ゆっくり', emoji: '🐢', desc: 'コンピューターが ゆっくり', ms: 2300 },
  { id: 'normal', label: 'ふつう', emoji: '🐞', desc: 'ちょうど いい はやさ', ms: 1500 },
  { id: 'hard', label: 'はやい', emoji: '⚡', desc: 'コンピューターが すばやい', ms: 950 },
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

// てもちの カードから 山を つくる（まだ もっていない レア度も つかって ふやす）
function buildDeck(bugs: CaughtBug[]): SpCard[] {
  const save = loadStory()
  const out: SpCard[] = availableCards(bugs, save)
  const need = 52
  const have = new Set(out.map((c) => c.key))
  for (const b of bugs)
    for (const t of TIERS) {
      if (out.length >= need) break
      if (!have.has(`${b.id}:${t}`)) out.push(buildCard(b, save, t))
    }
  return out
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
type Call = null | 'spee' | 'do'

function Table({
  st,
  cards,
  photoOf,
  call,
  onTap,
  onQuit,
  onAgain,
}: {
  st: SpState
  cards: SpCard[]
  photoOf: (c: SpCard) => string | undefined
  call: Call
  onTap: (slot: number) => boolean
  onQuit: () => void
  onAgain: () => void
}) {
  const rootRef = useRef<HTMLDivElement>(null)
  const pileRef = useRef<Record<Side, HTMLDivElement | null>>({ me: null, cpu: null })
  const rects = useRef(new Map<number, DOMRect>())
  const [shake, setShake] = useState<number | null>(null)
  const W = Math.min(420, window.innerWidth - 24)
  const fieldW = Math.floor((W - 3 * 8) / 4)
  const centerW = Math.min(118, Math.floor(W * 0.3))

  // カードが うごいたら、まえの ばしょ（なければ 山）から すっと うごかす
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
      if (!from) {
        const pile = pileRef.current[(el.dataset.from as Side) ?? 'me']
        if (!pile) return
        from = pile.getBoundingClientRect()
        delay = fresh++ * 70
      }
      const dx = from.left + from.width / 2 - (r.left + r.width / 2)
      const dy = from.top + from.height / 2 - (r.top + r.height / 2)
      if (Math.abs(dx) < 2 && Math.abs(dy) < 2) return
      const s = Math.max(0.3, Math.min(2, from.width / r.width))
      el.style.transition = 'none'
      el.style.transform = `translate(${dx}px, ${dy}px) scale(${s})`
      el.style.zIndex = '20'
      void el.offsetWidth
      el.style.transition = `transform 0.28s cubic-bezier(.2,.7,.3,1) ${delay}ms`
      el.style.transform = ''
      window.setTimeout(() => {
        el.style.zIndex = ''
      }, 320 + delay)
    })
    rects.current = next
  }, [st.seq])

  const meChoosing = st.phase === 'choose' && st.choosing.includes('me')
  const left = (s: Side) => st.piles[s].length + st.field[s].filter((c) => c !== null).length

  function slotView(side: Side, c: number | null, i: number) {
    if (c === null) return <div key={`e${side}${i}`} className="sp-slot empty" style={{ width: fieldW }} />
    const mine = side === 'me'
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
      <div className={`sp-bar ${side}`}>
        <span className="sp-bar-name">{side === 'me' ? '🙂 あなた' : '🤖 コンピューター'}</span>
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

  return (
    <div className="sp-table" ref={rootRef}>
      {bar('cpu')}
      <div className="sp-row">{st.field.cpu.map((c, i) => slotView('cpu', c, i))}</div>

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
        {call && (
          <div className={`sp-call ${call}`} key={call}>
            {call === 'spee' ? 'スピー…' : 'ド！'}
          </div>
        )}
      </div>

      {meChoosing && <p className="sp-choose">ばに でている カードから 1まい えらんでね</p>}
      <div className="sp-row">{st.field.me.map((c, i) => slotView('me', c, i))}</div>
      {bar('me')}

      {st.phase === 'over' ? (
        <div className={`po-result sp-result ${st.winner === 'me' ? 'win' : 'lose'}`}>
          <b>{st.winner === 'me' ? '🏆 あなたの かち！' : '😢 コンピューターの かち…'}</b>
          {st.winner === 'me' && <p className="sp-points">🎁 虫ポイント +{WIN_POINTS}</p>}
          <div className="po-result-btns">
            <button className="btn btn-big btn-primary" onClick={onAgain}>
              🔁 もういちど
            </button>
            <button className="btn btn-big" onClick={onQuit}>
              おわる
            </button>
          </div>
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
type Phase = 'menu' | 'rules' | 'game'

export function SpeedPage({ bugs, onGoCapture }: Props) {
  const [phase, setPhase] = useState<Phase>('menu')
  const [level, setLevel] = useState<Level>(() => {
    const v = loadStr(LEVEL_KEY, 'normal')
    return v === 'easy' || v === 'hard' ? v : 'normal'
  })
  const [cards, setCards] = useState<SpCard[]>([])
  const [st, setSt] = useState<SpState | null>(null)
  const [gameNo, setGameNo] = useState(0)
  const [call, setCall] = useState<Call>(null)
  const photoByBug = useMemo(() => {
    const m = new Map<string, string>()
    for (const b of bugs) m.set(b.id, mainPhoto(b))
    return m
  }, [bugs])
  const stRef = useRef(st)
  stRef.current = st
  const paid = useRef(false)

  function startGame() {
    sfx.battleStart()
    const deck = buildDeck(bugs)
    setCards(deck)
    setSt(createSpeed(deck.length))
    setCall(null)
    paid.current = false
    setGameNo((n) => n + 1)
    setPhase('game')
  }

  // ready：「スピー…」→「ド！」で 山から だいふだへ
  useEffect(() => {
    if (phase !== 'game' || st?.phase !== 'ready') return
    const first = st.center[0].length === 0
    const t1 = window.setTimeout(() => {
      setCall('spee')
      sfx.speedSpee()
    }, first ? 900 : 300)
    const t2 = window.setTimeout(
      () => {
        setSt((s) => (s ? flip(s) : s))
        setCall('do')
        sfx.speedDo()
      },
      first ? 2000 : 1400,
    )
    const t3 = window.setTimeout(() => setCall(null), first ? 2700 : 2100)
    return () => {
      window.clearTimeout(t1)
      window.clearTimeout(t2)
      window.clearTimeout(t3)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, st?.phase, st?.seq])

  // ふたりとも だせなく なったら、すこし まって スピー…ド！
  useEffect(() => {
    if (phase !== 'game' || !st || st.phase !== 'play') return
    if (canMove(st, cards, 'me') || canMove(st, cards, 'cpu')) return
    const t = window.setTimeout(() => setSt((s) => (s && s.phase === 'play' ? startFlip(s) : s)), 1100)
    return () => window.clearTimeout(t)
  }, [phase, st, cards])

  // コンピューター：だせる カードを すこし まって だす／choose では じぶんで えらぶ
  useEffect(() => {
    if (phase !== 'game' || !st) return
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
  }, [phase, st, cards, level])

  // おわったら おと・ポイント
  useEffect(() => {
    if (st?.phase !== 'over' || paid.current) return
    paid.current = true
    if (st.winner === 'me') {
      sfx.win()
      addPoints(WIN_POINTS)
    } else sfx.lose()
  }, [st?.phase, st?.winner])

  // じぶんの ばふだを タップ（だせなければ false）
  function tapMine(slot: number): boolean {
    const s = stRef.current
    if (!s) return false
    if (s.phase === 'choose') {
      const n = choose(s, 'me', slot)
      if (n === s) return false
      sfx.tap()
      setSt(n)
      return true
    }
    if (s.phase !== 'play') return true // スピー…ド！の あいだは なにも しない
    const n = play(s, cards, 'me', slot)
    if (n === s) {
      sfx.error()
      return false
    }
    sfx.tap()
    setSt(n)
    return true
  }

  // ===================== がめん =====================
  if (bugs.length < MIN_BUGS) {
    return (
      <div className="po-page">
        <p className="po-lead">
          スピードは 虫が {MIN_BUGS}ひき いると あそべるよ。いまは {bugs.length}ひき。
        </p>
        <button className="btn btn-big btn-primary" onClick={onGoCapture}>
          📷 虫を しらべに いく
        </button>
      </div>
    )
  }

  if (phase === 'game' && st) {
    return (
      <Table
        key={gameNo}
        st={st}
        cards={cards}
        photoOf={(c) => photoByBug.get(c.bugId)}
        call={call}
        onTap={tapMine}
        onQuit={() => {
          setSt(null)
          setPhase('menu')
        }}
        onAgain={startGame}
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
            まんなかの 2つの カードの どちらかと <b>おなじ 目</b> か <b>おなじ たいりょく</b> の カードを、タップして どんどん だそう！ あいた ところには 山から カードが くるよ。
          </li>
          <li>じゅんばんは ないよ。はやい ものがち！</li>
          <li>ふたりとも だせなく なったら、また「スピー…ド！」で 山から 1まいずつ だす。山が ない ときは、じぶんの ならべた カードから 1まい えらんで だす。</li>
          <li>さきに カードが ぜんぶ なくなった ほうの かち！</li>
        </ol>
        <button className="btn btn-ghost po-back" onClick={() => setPhase('menu')}>
          ← もどる
        </button>
      </div>
    )
  }

  return (
    <div className="po-page">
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
        <button className="game-card battle" onClick={startGame}>
          <span className="game-emoji">⚡</span>
          <span className="game-title">コンピューターと しょうぶ</span>
          <span className="game-desc">はやい ものがち！ 「スピー…ド！」で スタート</span>
        </button>
        <button className="game-card story" onClick={() => setPhase('rules')}>
          <span className="game-emoji">📖</span>
          <span className="game-title">あそびかた</span>
          <span className="game-desc">おなじ 目 か おなじ たいりょく なら だせる！</span>
        </button>
      </div>
    </div>
  )
}

