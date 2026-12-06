// =============================================================
//  ちょうむしソリティア（ゴルフ／クロンダイク／ピラミッド）
//  ・カードを タップすると うごく。ながおしで 大きく 見られる
//  ・「もどす」で ひとつ まえに もどれる
// =============================================================
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import type { CaughtBug } from '../types'
import type { Card } from '../lib/cardGame/cards'
import { deckCards, footNoOf, printedPhoto, type DeckChoice } from '../lib/cardGame/printed'
import { CardZoom, usePress } from '../components/PaperCard'
import { DeckChip } from '../components/DeckPicker'
import { isWide, useViewport } from '../lib/viewport'
import { mainPhoto } from '../lib/storage'
import { sfx } from '../lib/sound'
import { addPoints } from '../lib/points'
import { orderColor } from './PageOnePage'
import {
  DEAL_SIZE,
  FOUND_GROUPS,
  PYR_PASSES,
  PYR_ROWS,
  dealGolf,
  dealKlon,
  dealPyr,
  golfCanTake,
  golfFlip,
  golfLeft,
  golfStuck,
  golfTake,
  klonAuto,
  klonDone,
  klonFlip,
  klonFoundOk,
  klonInFound,
  klonStuck,
  klonToFound,
  last,
  pyrCardOf,
  pyrFlip,
  pyrFree,
  pyrIndex,
  pyrLeft,
  pyrRemove,
  pyrStuck,
  type GolfState,
  type KFrom,
  type KlonState,
  type Mode,
  type PSel,
  type PyrState,
  type SolState,
} from '../lib/solitaire/engine'
import { SolitaireRules } from './SolitaireRules'
import './SolitairePage.css'

interface Props {
  bugs: CaughtBug[]
  deck: DeckChoice
  onChangeDeck?: () => void
}

const MODES: { id: Mode; emoji: string; name: string; desc: string; points: number; cls: string }[] = [
  {
    id: 'golf',
    emoji: '⛳',
    name: 'ちょうむしゴルフ',
    desc: '目 か たいりょくが おなじ カードを どんどん とろう！',
    points: 5,
    cls: 'battle',
  },
  {
    id: 'klon',
    emoji: '🂡',
    name: 'ちょうむしクロンダイク',
    desc: 'ふつうの ソリティア。目ごとに たいりょくの 小さい じゅんに あつめよう',
    points: 10,
    cls: 'story',
  },
  { id: 'pyr', emoji: '🔺', name: 'ちょうむしピラミッド', desc: 'たいりょくを たして ぴったりの 2まいを とろう！', points: 8, cls: 'quiz' },
]

const ORDER_SHORT: Record<string, string> = {
  チョウ目: 'チョウ',
  コウチュウ目: 'コウチュウ',
  トンボ目: 'トンボ',
  バッタ目: 'バッタ',
  カメムシ目: 'カメムシ',
  ハチ目: 'ハチ',
  ハエ目: 'ハエ',
  アミメカゲロウ目: 'アミメ',
  ナナフシ目: 'ナナフシ',
  カマキリ目: 'カマキリ',
  カゲロウ目: 'カゲロウ',
}
const shortOrder = (o: string) => ORDER_SHORT[o] ?? o.replace(/目$/, '').slice(0, 4)

function shuffle<T>(xs: T[]): T[] {
  const a = [...xs]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

// -------------------------------------------------------------
//  ちいさい カード
// -------------------------------------------------------------
function SCard({
  id,
  card,
  photo,
  down,
  cls,
  style,
  onTap,
  onZoom,
}: {
  id: number
  card: Card
  photo?: string
  down?: boolean
  cls?: string
  style?: CSSProperties
  onTap?: () => void
  onZoom: (id: number) => void
}) {
  const press = usePress(() => !down && onZoom(id), onTap)
  if (down)
    return (
      <div className={`so-card down ${cls ?? ''}`} data-cid={id} style={style} {...press}>
        <span className="so-back" />
      </div>
    )
  return (
    <div
      className={`so-card ${cls ?? ''}`}
      data-cid={id}
      style={{ ...style, ['--oc' as string]: orderColor(card.order) }}
      {...press}
      role="button"
      tabIndex={0}
    >
      <span className="so-head">
        <i>{shortOrder(card.order)}</i>
        <b>{card.hp}</b>
      </span>
      <span className="so-photo" style={photo ? { backgroundImage: `url("${photo}")` } : undefined}>
        {!photo && <em>{card.name.slice(0, 6)}</em>}
      </span>
    </div>
  )
}

// やまふだ（タップで めくる）
function Stock({ n, again, onTap, style }: { n: number; again?: boolean; onTap: () => void; style?: CSSProperties }) {
  return (
    <button type="button" className={`so-stock${n ? '' : ' empty'}`} style={style} onClick={onTap}>
      {n ? <span className="so-back" /> : <span className="so-again">{again ? '🔄' : '✖'}</span>}
      {n > 0 && <small>{n}</small>}
    </button>
  )
}

// うごいた カードを すーっと うごかす（FLIP）
function useFlip(dep: unknown, root: React.RefObject<HTMLDivElement | null>) {
  const prev = useRef(new Map<string, DOMRect>())
  useLayoutEffect(() => {
    const el = root.current
    if (!el) return
    const now = new Map<string, DOMRect>()
    el.querySelectorAll<HTMLElement>('[data-cid]').forEach((n) => {
      const id = n.dataset.cid as string
      const r = n.getBoundingClientRect()
      now.set(id, r)
      const p = prev.current.get(id)
      if (p && (Math.abs(p.left - r.left) > 1 || Math.abs(p.top - r.top) > 1)) {
        n.animate([{ transform: `translate(${p.left - r.left}px, ${p.top - r.top}px)` }, { transform: 'translate(0,0)' }], {
          duration: 260,
          easing: 'cubic-bezier(.2,.8,.3,1)',
        })
      }
    })
    prev.current = now
  }, [dep, root])
}

// ボードの はばから カードの おおきさを きめる
function useCardW(root: React.RefObject<HTMLDivElement | null>, max: number, key: unknown, reserve = 0) {
  const [w, setW] = useState(48)
  useLayoutEffect(() => {
    const el = root.current
    if (!el) return
    const calc = () => {
      const cs = getComputedStyle(el)
      const inner = el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight)
      setW(Math.max(34, Math.min(max, Math.floor((inner - reserve - 6 * 5) / 7))))
    }
    calc()
    const ro = new ResizeObserver(calc)
    ro.observe(el)
    return () => ro.disconnect()
  }, [root, max, key, reserve])
  return w
}

// -------------------------------------------------------------
//  ページ
// -------------------------------------------------------------
export function SolitairePage({ bugs, deck: deckChoice, onChangeDeck }: Props) {
  const allCards = useMemo(() => deckCards(deckChoice, bugs, DEAL_SIZE), [deckChoice, bugs])
  const photoByBug = useMemo(() => {
    const m = new Map<string, string>()
    for (const b of bugs) m.set(b.id, mainPhoto(b))
    return m
  }, [bugs])
  const [mode, setMode] = useState<Mode | null>(null)
  const [cards, setCards] = useState<Card[]>([])
  const [st, setSt] = useState<SolState | null>(null)
  const [hist, setHist] = useState<SolState[]>([])
  const [zoom, setZoom] = useState<number | null>(null)
  const [help, setHelp] = useState(false)
  const [rules, setRules] = useState<Mode | null>(null)
  const [won, setWon] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const [pSel, setPSel] = useState<PSel | null>(null)
  const [shake, setShake] = useState<string | null>(null)
  // ピラミッド：たした けいさんを 見せる（あっていても まちがっていても）
  const [calc, setCalc] = useState<{ n: number; a: number; b?: number; sum: number; ok: boolean } | null>(null)
  const calcTimer = useRef<number | undefined>(undefined)
  function showCalc(a: number, b: number | undefined, ok: boolean) {
    window.clearTimeout(calcTimer.current)
    setCalc((c) => ({ n: (c?.n ?? 0) + 1, a, b, sum: a + (b ?? 0), ok }))
    calcTimer.current = window.setTimeout(() => setCalc(null), ok ? 1600 : 2200)
  }
  const boardRef = useRef<HTMLDivElement>(null)
  const vp = useViewport()
  const wide = isWide(vp)
  // よこむきの 大きい がめんでは たかさに あわせて カードを 大きく
  const maxW = wide
    ? Math.floor(mode === 'golf' ? (vp.h - 190) / 2.45 / 1.4 : mode === 'pyr' ? (vp.h - 220) / 4.2 / 1.4 : (vp.h - 260) / 3.6 / 1.4)
    : mode === 'pyr'
      ? 58
      : 62
  const cw = useCardW(boardRef, maxW, `${mode}${wide}`, wide && mode !== 'klon' ? 200 : 0)
  const ch = Math.round((cw * 88) / 63)
  useFlip(st, boardRef)

  const photoOf = (id: number) => {
    const c = cards[id]
    return c ? (printedPhoto(c) ?? photoByBug.get(c.bugId)) : undefined
  }

  function start(m: Mode) {
    sfx.battleStart()
    const cs = shuffle(allCards).slice(0, DEAL_SIZE)
    setCards(cs)
    setSt(m === 'golf' ? dealGolf(cs.length) : m === 'klon' ? dealKlon(cs.length) : dealPyr(cs))
    setHist([])
    setWon(false)
    setMsg(null)
    setPSel(null)
    setMode(m)
  }
  function commit(next: SolState) {
    if (!st) return
    setHist((h) => [...h.slice(-199), st])
    setSt(next)
    setMsg(null)
  }
  function undo() {
    if (!hist.length || won) return
    sfx.tap()
    setSt(hist[hist.length - 1])
    setHist((h) => h.slice(0, -1))
    setPSel(null)
    setMsg(null)
  }
  function nope(key: string, text?: string) {
    sfx.error()
    setShake(key)
    window.setTimeout(() => setShake(null), 350)
    if (text) setMsg(text)
  }

  // クリアの はんてい
  useEffect(() => {
    if (!st || won || !mode) return
    const done = st.mode === 'golf' ? golfLeft(st) === 0 : st.mode === 'klon' ? klonDone(st) : pyrLeft(st) === 0
    if (done) {
      setWon(true)
      addPoints(MODES.find((x) => x.id === mode)?.points ?? 5)
      window.setTimeout(() => sfx.win(), 250)
    }
  }, [st, won, mode])

  // クロンダイク：ぜんぶ おもてで やまふだも なければ じどうで あげる
  const autoReady = st?.mode === 'klon' && !won && !st.stock.length && !st.waste.length && st.cols.every((c) => c.every((x) => x.up))
  const [auto, setAuto] = useState(false)
  useEffect(() => {
    if (!auto || !st || st.mode !== 'klon' || won) return
    const t = window.setTimeout(() => {
      for (let c = 0; c < 7; c++) {
        const col = st.cols[c]
        if (!col.length) continue
        const s = klonToFound(st, cards, { kind: 'col', col: c, row: col.length - 1 })
        if (s) {
          sfx.tap()
          setSt(s)
          return
        }
      }
      setAuto(false)
    }, 140)
    return () => window.clearTimeout(t)
  }, [auto, st, cards, won])

  const stuck = useMemo(() => {
    if (!st || won) return false
    if (st.mode === 'golf') return golfStuck(st, cards)
    if (st.mode === 'klon') return klonStuck(st, cards)
    return pyrStuck(st, cards)
  }, [st, cards, won])

  // ---------------- ルール・あそびかた ----------------
  if (rules) {
    const playing = !!(mode && st)
    return (
      <SolitaireRules
        initial={rules}
        onBack={() => setRules(null)}
        onPlay={
          playing
            ? undefined
            : (m) => {
                setRules(null)
                start(m)
              }
        }
      />
    )
  }

  // ---------------- メニュー ----------------
  if (!mode || !st) {
    return (
      <div className="po-page">
        <DeckChip deck={deckChoice} onChange={onChangeDeck} />
        <div className="game-menu">
          {MODES.map((m) => (
            <button key={m.id} className={`game-card ${m.cls}`} onClick={() => start(m.id)}>
              <span className="game-emoji">{m.emoji}</span>
              <span className="game-title">{m.name}</span>
              <span className="game-desc">{m.desc}</span>
            </button>
          ))}
        </div>
        <button className="btn btn-ghost so-rules-btn" onClick={() => (sfx.tap(), setRules('golf'))}>
          📖 ルール・あそびかた
        </button>
      </div>
    )
  }

  const meta = MODES.find((x) => x.id === mode)!
  const zoomCard = zoom !== null ? cards[zoom] : null
  const off = Math.max(20, Math.round(ch * 0.34)) // おもての カードの ずらし
  const offDown = Math.max(8, Math.round(ch * 0.12))

  // ---------------- ゴルフ ----------------
  function golfBoard(g: GolfState) {
    const top = last(g.waste)
    const colH = ch + off * 4
    return (
      <>
        <div className="so-cols" style={{ height: colH }}>
          {g.cols.map((col, ci) => (
            <div key={ci} className="so-col" style={{ width: cw }}>
              {!col.length && <span className="so-slot" style={{ width: cw, height: ch }} />}
              {col.map((id, r) => {
                const end = r === col.length - 1
                const ok = end && golfCanTake(g, cards, ci)
                return (
                  <SCard
                    key={id}
                    id={id}
                    card={cards[id]}
                    photo={photoOf(id)}
                    cls={`${ok ? 'ok' : ''} ${shake === `g${ci}` && end ? 'shake' : ''}`}
                    style={{ width: cw, height: ch, top: r * off }}
                    onZoom={setZoom}
                    onTap={() => {
                      if (!end) return
                      if (ok) {
                        sfx.tap()
                        commit(golfTake(g, ci))
                      } else nope(`g${ci}`, '目 か たいりょくが おなじ カードだけ とれるよ')
                    }}
                  />
                )
              })}
            </div>
          ))}
        </div>
        <div className="so-bottom">
          <Stock
            n={g.stock.length}
            style={{ width: cw * 1.15, height: ch * 1.15 }}
            onTap={() => {
              if (!g.stock.length) return nope('stock')
              sfx.tap()
              commit(golfFlip(g))
            }}
          />
          <div className="so-waste" style={{ width: cw * 1.4, height: ch * 1.4 }}>
            {top !== undefined && (
              <SCard
                id={top}
                card={cards[top]}
                photo={photoOf(top)}
                cls="big"
                style={{ width: cw * 1.4, height: ch * 1.4 }}
                onZoom={setZoom}
              />
            )}
          </div>
          <div className="so-count">
            のこり
            <b>{golfLeft(g)}</b>まい
          </div>
        </div>
      </>
    )
  }

  // ---------------- クロンダイク ----------------
  function klonMove(k: KlonState, from: KFrom, key: string) {
    const s = klonAuto(k, cards, from)
    if (s) {
      sfx.tap()
      commit(s)
    } else nope(key)
  }
  function klonBoard(k: KlonState) {
    const w = last(k.waste)
    return (
      <>
        <div className="so-top" style={{ height: ch }}>
          <Stock
            n={k.stock.length}
            again={k.waste.length > 0}
            style={{ width: cw, height: ch }}
            onTap={() => {
              if (!k.stock.length && !k.waste.length) return
              sfx.tap()
              commit(klonFlip(k))
            }}
          />
          <div className="so-slot2" style={{ width: cw, height: ch }}>
            {w !== undefined && (
              <SCard
                id={w}
                card={cards[w]}
                photo={photoOf(w)}
                cls={shake === 'kw' ? 'shake' : ''}
                style={{ width: cw, height: ch }}
                onZoom={setZoom}
                onTap={() => klonMove(k, { kind: 'waste' }, 'kw')}
              />
            )}
          </div>
          {k.found.map((f, fi) => {
            const t = last(f)
            const g = FOUND_GROUPS[fi]
            return (
              <div key={fi} className="so-found" style={{ width: cw, height: ch, ['--oc' as string]: fi < 4 ? orderColor(g) : '#9a8a78' }}>
                <span className="so-found-label">{fi < 4 ? shortOrder(g) : 'そのほか'}</span>
                {t !== undefined && <SCard id={t} card={cards[t]} photo={photoOf(t)} style={{ width: cw, height: ch }} onZoom={setZoom} />}
              </div>
            )
          })}
        </div>
        <div className="so-cols klon" style={{ minHeight: ch * 3 }}>
          {k.cols.map((col, ci) => {
            let y = 0
            const tops = col.map((x) => {
              const t = y
              y += x.up ? off : offDown
              return t
            })
            return (
              <div key={ci} className="so-col" style={{ width: cw, height: (tops[tops.length - 1] ?? 0) + ch }}>
                {!col.length && <span className="so-slot" style={{ width: cw, height: ch }} />}
                {col.map((x, r) => (
                  <SCard
                    key={x.id}
                    id={x.id}
                    card={cards[x.id]}
                    photo={photoOf(x.id)}
                    down={!x.up}
                    cls={`${shake === `k${ci}-${r}` ? 'shake' : ''} ${
                      x.up && r === col.length - 1 && klonFoundOk(k, cards, x.id) ? 'ok' : ''
                    }`}
                    style={{ width: cw, height: ch, top: tops[r] }}
                    onZoom={setZoom}
                    onTap={() => {
                      if (!x.up) return
                      klonMove(k, { kind: 'col', col: ci, row: r }, `k${ci}-${r}`)
                    }}
                  />
                ))}
              </div>
            )
          })}
        </div>
        <div className="so-count center">
          あつめた
          <b>{klonInFound(k)}</b>/ {cards.length}まい
        </div>
        {autoReady && !auto && (
          <button className="btn btn-primary so-auto" onClick={() => setAuto(true)}>
            ✨ ぜんぶ あつめる
          </button>
        )}
      </>
    )
  }

  // ---------------- ピラミッド ----------------
  function pyrTap(p: PyrState, s: PSel, key: string) {
    const id = pyrCardOf(p, s)
    if (id === undefined) return
    if (s.kind === 'p' && !pyrFree(p, s.k)) return nope(key, 'うえに カードが のっている カードは とれないよ')
    const hp = cards[id].hp
    if (hp === p.solo) {
      sfx.hit()
      setPSel(null)
      commit(pyrRemove(p, [s]))
      showCalc(hp, undefined, true)
      return
    }
    if (!pSel) {
      sfx.tap()
      setPSel(s)
      return
    }
    const same = pSel.kind === s.kind && (s.kind === 'w' || (pSel.kind === 'p' && pSel.k === s.k))
    if (same) {
      setPSel(null)
      return
    }
    const a = pyrCardOf(p, pSel)
    if (a === undefined) {
      setPSel(s)
      return
    }
    const sum = cards[a].hp + hp
    if (p.targets.includes(sum)) {
      sfx.hit()
      setPSel(null)
      commit(pyrRemove(p, [pSel, s]))
      showCalc(cards[a].hp, hp, true)
    } else {
      nope(key)
      setPSel(null)
      showCalc(cards[a].hp, hp, false)
    }
  }
  function pyrBoard(p: PyrState) {
    const gap = 4
    const rowH = Math.round(ch * 0.52)
    const width = PYR_ROWS * cw + (PYR_ROWS - 1) * gap
    const w = last(p.waste)
    const selId = pSel ? pyrCardOf(p, pSel) : undefined
    return (
      <>
        <p className="so-rule">
          たいりょくを たして <b>{p.targets.join(' か ')}</b> なら とれる！ <b>{p.solo}</b> は 1まいで とれる
          {selId !== undefined && <span className="so-sum">いま：{cards[selId].hp} ＋ ？</span>}
        </p>
        <div className="so-pyr" style={{ width, height: rowH * (PYR_ROWS - 1) + ch }}>
          {p.pyr.map((id, k) => {
            if (id === null) return null
            let r = 0
            while (pyrIndex(r + 1, 0) <= k) r++
            const i = k - pyrIndex(r, 0)
            const left = (width - ((r + 1) * cw + r * gap)) / 2 + i * (cw + gap)
            const free = pyrFree(p, k)
            const sel = pSel?.kind === 'p' && pSel.k === k
            return (
              <SCard
                key={id}
                id={id}
                card={cards[id]}
                photo={photoOf(id)}
                cls={`${free ? 'free' : 'covered'} ${sel ? 'sel' : ''} ${shake === `p${k}` ? 'shake' : ''}`}
                style={{ width: cw, height: ch, left, top: r * rowH, zIndex: r + 1 }}
                onZoom={setZoom}
                onTap={() => pyrTap(p, { kind: 'p', k }, `p${k}`)}
              />
            )
          })}
        </div>
        <div className="so-bottom">
          <Stock
            n={p.stock.length}
            again={p.pass < PYR_PASSES && p.waste.length > 0}
            style={{ width: cw * 1.15, height: ch * 1.15 }}
            onTap={() => {
              const n = pyrFlip(p)
              if (n === p) return nope('stock')
              sfx.tap()
              setPSel(null)
              commit(n)
            }}
          />
          <div className="so-waste" style={{ width: cw * 1.4, height: ch * 1.4 }}>
            {w !== undefined && (
              <SCard
                id={w}
                card={cards[w]}
                photo={photoOf(w)}
                cls={`big free ${pSel?.kind === 'w' ? 'sel' : ''} ${shake === 'pw' ? 'shake' : ''}`}
                style={{ width: cw * 1.4, height: ch * 1.4 }}
                onZoom={setZoom}
                onTap={() => pyrTap(p, { kind: 'w' }, 'pw')}
              />
            )}
          </div>
          <div className="so-count">
            のこり<b>{pyrLeft(p)}</b>まい
            <small>
              やまふだ {p.pass}/{PYR_PASSES}かいめ
            </small>
          </div>
        </div>
      </>
    )
  }

  let board: ReactNode = null
  if (st.mode === 'golf') board = golfBoard(st)
  else if (st.mode === 'klon') board = klonBoard(st)
  else board = pyrBoard(st)

  return (
    <div className={`so-table ${mode}${wide ? ' wide' : ''}`} style={{ ['--cw' as string]: `${cw}px` }}>
      <div className="so-bar">
        <button className="btn btn-ghost so-btn" onClick={() => (sfx.tap(), setMode(null))}>
          ←やめる
        </button>
        <span className="so-title">
          {meta.emoji} {meta.name.replace('ちょうむし', '')}
        </span>
        <button className="btn btn-ghost so-btn" onClick={() => (sfx.tap(), setHelp(true))} aria-label="あそびかた">
          ❓
        </button>
        <button className="btn btn-ghost so-btn" onClick={undo} disabled={!hist.length || won}>
          ↩もどす
        </button>
      </div>
      <div className="so-board" ref={boardRef}>
        {calc && mode === 'pyr' && st.mode === 'pyr' && (
          <div key={calc.n} className={`so-calc ${calc.ok ? 'ok' : 'ng'}`} onClick={() => setCalc(null)}>
            <span className="so-calc-eq">
              {calc.b === undefined ? (
                <>
                  <b>{calc.a}</b> は 1まいで とれる
                </>
              ) : (
                <>
                  <b>{calc.a}</b> ＋ <b>{calc.b}</b> ＝ <b className="sum">{calc.sum}</b>
                </>
              )}
            </span>
            <span className="so-calc-res">
              {calc.ok ? '⭕ せいかい！ とれた！' : `✖ ${st.targets.join(' か ')} に ならないよ`}
            </span>
          </div>
        )}
        {board}
      </div>
      {msg && <p className="so-msg">{msg}</p>}
      {stuck && !won && (
        <div className="so-stuck">
          <p>もう うごかせない みたい…</p>
          <div>
            <button className="btn btn-ghost" onClick={undo} disabled={!hist.length}>
              ↩ もどす
            </button>
            <button className="btn btn-primary" onClick={() => start(mode)}>
              🔄 もういちど
            </button>
          </div>
        </div>
      )}
      {won && (
        <div className="modal-backdrop so-win">
          <div className="modal so-win-in">
            <div className="so-win-emoji">🎉</div>
            <h3>クリア！</h3>
            <p className="sp-points">🎁 虫ポイント +{meta.points}</p>
            <div className="so-win-btns">
              <button className="btn btn-primary" onClick={() => start(mode)}>
                🔄 もういちど
              </button>
              <button className="btn btn-ghost" onClick={() => setMode(null)}>
                ほかの ゲーム
              </button>
            </div>
          </div>
        </div>
      )}
      {help && (
        <div className="modal-backdrop" onClick={() => setHelp(false)}>
          <div className="modal so-help" onClick={(e) => e.stopPropagation()}>
            <button className="modal-close" onClick={() => setHelp(false)} aria-label="とじる">
              ✕
            </button>
            <h3>
              {meta.emoji} {meta.name}
            </h3>
            <HelpText mode={mode} st={st} />
            <p className="so-help-note">カードを タップすると うごくよ。ながおしで 大きく 見られる。</p>
            <button
              className="btn btn-ghost so-rules-btn"
              onClick={() => {
                setHelp(false)
                setRules(mode)
              }}
            >
              📖 くわしい ルールを 見る
            </button>
          </div>
        </div>
      )}
      {zoomCard && zoom !== null && (
        <CardZoom card={zoomCard} photo={photoOf(zoom)} footNo={footNoOf(zoomCard)} onClose={() => setZoom(null)} />
      )}
    </div>
  )
}

function HelpText({ mode, st }: { mode: Mode; st: SolState }) {
  if (mode === 'golf')
    return (
      <ul>
        <li>したの 大きい カード（だいふだ）と 「目」か「たいりょく」が おなじ カードを とれる。</li>
        <li>とれるのは れつの いちばん したの カードだけ。とった カードが つぎの だいふだに なる。</li>
        <li>とれる カードが ないときは やまふだを めくる。</li>
        <li>れつの カードを ぜんぶ とったら クリア！</li>
      </ul>
    )
  if (mode === 'klon')
    return (
      <ul>
        <li>
          れつには「ちがう 目」で「たいりょくが おなじか 小さい」カードを したに かさねられる。かさなった カードは まとめて うごかせる。
        </li>
        <li>からっぽの れつには どの カードでも おける。</li>
        <li>うえの わくに、目ごとに たいりょくの 小さい じゅんに あつめる（チョウ・コウチュウ・トンボ・バッタ・そのほか）。</li>
        <li>あつめられるのは、その なかまで いちばん たいりょくが 小さい カード。</li>
        <li>やまふだを タップすると 1まい めくれる。なくなったら もういちど さいしょから。</li>
        <li>ぜんぶ あつめたら クリア！</li>
      </ul>
    )
  const p = st as PyrState
  return (
    <ul>
      <li>
        たいりょくを たして <b>{p.targets.join(' か ')}</b> に なる 2まいを えらぶと とれる。
      </li>
      <li>
        たいりょく <b>{p.solo}</b> の カードは 1まいだけで とれる。
      </li>
      <li>うえに カードが のっていない カードと、やまふだから めくった カードが つかえる。</li>
      <li>やまふだは {PYR_PASSES}かいまで まわせる。</li>
      <li>ピラミッドを ぜんぶ とったら クリア！</li>
    </ul>
  )
}
