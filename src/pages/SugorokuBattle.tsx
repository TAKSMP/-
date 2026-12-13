// =============================================================
//  すごろくの バトル：ルーレットで あそびかたが きまる（みじかい ミニゲーム）
//  むしバトル／カードバトル／レース／スピード／ページワン／ポーカー
//  ・あいては コンピューター（おなじ マスの プレイヤー か やせいの 虫）
// =============================================================
import { useEffect, useMemo, useRef, useState } from 'react'
import type { Card } from '../lib/cardGame/cards'
import { PaperCard } from '../components/PaperCard'
import { sfx } from '../lib/sound'
import { evaluate, roleOf } from '../lib/poker/engine'
import { orderColor } from './PageOnePage'

export type BattleKind = 'mushi' | 'card' | 'race' | 'speed' | 'pageone' | 'poker'
export const BATTLE_KINDS: { id: BattleKind; name: string; emoji: string; color: string }[] = [
  { id: 'mushi', name: 'むしバトル', emoji: '⚔️', color: '#cf4f34' },
  { id: 'card', name: 'カードバトル', emoji: '🃏', color: '#2f7de1' },
  { id: 'race', name: 'レース', emoji: '🏁', color: '#3f9b52' },
  { id: 'speed', name: 'スピード', emoji: '⚡', color: '#e9a90f' },
  { id: 'pageone', name: 'ページワン', emoji: '🂠', color: '#8e44c9' },
  { id: 'poker', name: 'ポーカー', emoji: '🎴', color: '#d65f92' },
]
export interface Fighter {
  name: string
  card: Card
  color: string
}
interface MiniProps {
  me: Fighter
  foe: Fighter
  deck: Card[]
  photoOf: (c: Card) => string | undefined
  onDone: (win: boolean) => void
}

const d6 = () => 1 + Math.floor(Math.random() * 6)
const shuffle = <T,>(xs: T[]) => {
  const a = [...xs]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}
const sleep = (ms: number) => new Promise<void>((r) => window.setTimeout(r, ms))
export const canPut = (a: Card, b: Card) => a.order === b.order || a.hp === b.hp

// ---------- 小さい カード ----------
export function Chip({
  c,
  photo,
  onClick,
  dim,
  sel,
  hideHp,
}: {
  c: Card
  photo?: string
  onClick?: () => void
  dim?: boolean
  sel?: boolean
  hideHp?: boolean
}) {
  return (
    <button
      type="button"
      className={`sb-chip${dim ? ' dim' : ''}${sel ? ' sel' : ''}${onClick ? ' can' : ''}`}
      style={{ ['--oc' as string]: orderColor(c.order) }}
      onClick={onClick}
      disabled={!onClick}
    >
      <span className="sb-chip-head">
        <i>{c.order.replace('目', '').slice(0, 5)}</i>
        {!hideHp && <b>{c.hp}</b>}
      </span>
      <span className="sb-chip-photo" style={photo ? { backgroundImage: `url("${photo}")` } : undefined}>
        {!photo && <em>{c.name.slice(0, 6)}</em>}
      </span>
      <span className="sb-chip-name">{c.name}</span>
    </button>
  )
}
export function Back() {
  return <span className="sb-back" />
}

// =============================================================
//  ルーレット
// =============================================================
export function Roulette({ onPicked, auto, fixed }: { onPicked: (k: BattleKind) => void; auto?: boolean; fixed?: BattleKind }) {
  const [spin, setSpin] = useState<number | null>(null)
  const [idx, setIdx] = useState(0)
  const [done, setDone] = useState(false)
  const target = useMemo(
    () => (fixed ? BATTLE_KINDS.findIndex((k) => k.id === fixed) : Math.floor(Math.random() * BATTLE_KINDS.length)),
    [fixed],
  )
  async function go() {
    if (spin !== null) return
    sfx.tap()
    const total = BATTLE_KINDS.length * 4 + target
    setSpin(total)
    for (let i = 0; i <= total; i++) {
      setIdx(i % BATTLE_KINDS.length)
      sfx.tap()
      await sleep(50 + Math.pow(i / total, 3) * 260)
    }
    setDone(true)
    sfx.badge()
    await sleep(900)
    onPicked(BATTLE_KINDS[target].id)
  }
  useEffect(() => {
    if (auto) void go()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return (
    <div className="sb-roulette">
      <p className="sb-title">🎡 バトルの ルーレット！</p>
      <div className="sb-wheel">
        {BATTLE_KINDS.map((k, i) => (
          <span
            key={k.id}
            className={`sb-slot${i === idx ? ' on' : ''}${done && i === idx ? ' hit' : ''}`}
            style={{ ['--c' as string]: k.color }}
          >
            <b>{k.emoji}</b>
            {k.name}
          </span>
        ))}
      </div>
      {!auto && spin === null && (
        <button className="btn btn-primary sb-go" onClick={() => void go()}>
          ルーレットを まわす
        </button>
      )}
      {done && <p className="sb-picked">{BATTLE_KINDS[idx].name}で しょうぶ！</p>}
    </div>
  )
}

// =============================================================
//  むしバトル：わざを えらんで 3ターン
// =============================================================
export function moveDmg(m: Card['moves'][number]): number {
  const hits = m.hits ? Math.round((m.hits[0] + m.hits[1]) / 2) : 1
  return (m.dmg ?? 0) * hits
}
function MushiBattle({ me, foe, photoOf, onDone }: MiniProps) {
  const [hp, setHp] = useState([me.card.hp, foe.card.hp])
  const [turn, setTurn] = useState(1)
  const [log, setLog] = useState('わざを えらんでね（3ターン）')
  const [busy, setBusy] = useState(false)
  const [shake, setShake] = useState<number | null>(null)
  const moves = me.card.moves.slice(0, 3)
  async function use(i: number) {
    if (busy) return
    setBusy(true)
    const m = moves[i]
    const h = [...hp]
    const roll = d6()
    let t = `${me.card.name}の ${m.name}！`
    if (m.heal) {
      h[0] = Math.min(me.card.hp, h[0] + m.heal)
      t += ` たいりょく ＋${m.heal}`
    } else {
      const dmg = Math.max(5, Math.round((moveDmg(m) || 15) * (0.7 + roll * 0.1)))
      h[1] = Math.max(0, h[1] - dmg)
      t += ` ${dmg}ダメージ`
      setShake(1)
      sfx.hit()
    }
    setHp(h)
    setLog(t)
    await sleep(900)
    setShake(null)
    if (h[1] > 0) {
      const fm = foe.card.moves[Math.floor(Math.random() * Math.min(3, foe.card.moves.length))]
      if (fm?.heal) {
        h[1] = Math.min(foe.card.hp, h[1] + fm.heal)
        setLog(`${foe.card.name}の ${fm.name}！ たいりょく ＋${fm.heal}`)
      } else {
        const dmg = Math.max(5, Math.round(((fm && moveDmg(fm)) || 15) * (0.7 + d6() * 0.1)))
        h[0] = Math.max(0, h[0] - dmg)
        setLog(`${foe.card.name}の ${fm?.name ?? 'たいあたり'}！ ${dmg}ダメージ`)
        setShake(0)
        sfx.hit()
      }
      setHp([...h])
      await sleep(900)
      setShake(null)
    }
    if (h[0] <= 0 || h[1] <= 0 || turn >= 3) {
      // のこりの わりあいで くらべる
      const win = h[1] <= 0 || (h[0] > 0 && h[0] / me.card.hp >= h[1] / foe.card.hp)
      onDone(win)
      return
    }
    setTurn(turn + 1)
    setBusy(false)
  }
  const bar = (v: number, max: number) => (
    <span className="sb-hp">
      <i style={{ width: `${(100 * v) / max}%` }} />
    </span>
  )
  return (
    <div className="sb-game">
      <p className="sb-title">⚔️ むしバトル　{turn} / 3ターン</p>
      <div className="sb-vs">
        <div className={`sb-side${shake === 0 ? ' shake' : ''}`}>
          <PaperCard card={me.card} photo={photoOf(me.card)} width={110} />
          {bar(hp[0], me.card.hp)}
          <small>
            {hp[0]} / {me.card.hp}
          </small>
        </div>
        <b className="sb-vs-mark">VS</b>
        <div className={`sb-side${shake === 1 ? ' shake' : ''}`}>
          <PaperCard card={foe.card} photo={photoOf(foe.card)} width={110} />
          {bar(hp[1], foe.card.hp)}
          <small>
            {hp[1]} / {foe.card.hp}
          </small>
        </div>
      </div>
      <p className="sb-log">{log}</p>
      <div className="sb-moves">
        {moves.map((m, i) => (
          <button key={i} className="btn sb-move" disabled={busy} onClick={() => void use(i)}>
            {m.name}
            <small>{m.heal ? `かいふく ${m.heal}` : `いりょく ${moveDmg(m) || 15}`}</small>
          </button>
        ))}
      </div>
    </div>
  )
}

// =============================================================
//  カードバトル：3まいで 2しょう
// =============================================================
function CardBattle({ deck, photoOf, onDone, foe }: MiniProps) {
  const [mine, setMine] = useState(() => shuffle(deck).slice(0, 3))
  const [theirs, setTheirs] = useState(() => shuffle(deck).slice(0, 3))
  const [score, setScore] = useState([0, 0])
  const [show, setShow] = useState<{ a: Card; b: Card; ra: number; rb: number } | null>(null)
  const [busy, setBusy] = useState(false)
  async function play(i: number) {
    if (busy) return
    setBusy(true)
    const a = mine[i]
    const j = Math.floor(Math.random() * theirs.length)
    const b = theirs[j]
    const ra = d6()
    const rb = d6()
    setShow({ a, b, ra, rb })
    sfx.hit()
    const s = [...score]
    if (a.hp + ra * 10 >= b.hp + rb * 10) s[0]++
    else s[1]++
    setScore(s)
    await sleep(1400)
    setMine(mine.filter((_, k) => k !== i))
    setTheirs(theirs.filter((_, k) => k !== j))
    setShow(null)
    if (s[0] >= 2 || s[1] >= 2) {
      onDone(s[0] >= 2)
      return
    }
    setBusy(false)
  }
  return (
    <div className="sb-game">
      <p className="sb-title">
        🃏 カードバトル　さきに 2しょう！{' '}
        <b>
          {score[0]} − {score[1]}
        </b>
      </p>
      <div className="sb-row">
        {theirs.map((_, i) => (
          <Back key={i} />
        ))}
        <small className="sb-who">{foe.name}</small>
      </div>
      <div className="sb-arena">
        {show ? (
          <>
            <div className="sb-pow">
              <Chip c={show.a} photo={photoOf(show.a)} />
              <span>
                {show.a.hp}＋🎲{show.ra}×10＝<b>{show.a.hp + show.ra * 10}</b>
              </span>
            </div>
            <b className="sb-vs-mark">VS</b>
            <div className="sb-pow">
              <Chip c={show.b} photo={photoOf(show.b)} />
              <span>
                {show.b.hp}＋🎲{show.rb}×10＝<b>{show.b.hp + show.rb * 10}</b>
              </span>
            </div>
          </>
        ) : (
          <p className="sb-log">だす カードを えらんでね（たいりょく＋サイコロ×10 で しょうぶ）</p>
        )}
      </div>
      <div className="sb-row">
        {mine.map((c, i) => (
          <Chip key={c.key + i} c={c} photo={photoOf(c)} onClick={busy ? undefined : () => void play(i)} />
        ))}
      </div>
    </div>
  )
}

// =============================================================
//  レース：5びょう タップれんだ
// =============================================================
function Race({ me, foe, photoOf, onDone }: MiniProps) {
  const GOAL = 40
  const [left, setLeft] = useState<number | null>(null)
  const [taps, setTaps] = useState(0)
  const [cpu, setCpu] = useState(0)
  const bonus = (c: Card) => Math.round((c.speed ?? 10) / 5)
  const myPos = taps + bonus(me.card)
  const t0 = useRef(0)
  useEffect(() => {
    if (left === null) return
    if (left <= 0) {
      onDone(myPos >= cpu)
      return
    }
    const id = window.setTimeout(() => {
      setLeft((x) => (x ?? 0) - 0.1)
      setCpu((c) => c + (Math.random() < 0.52 + (foe.card.speed ?? 10) / 200 ? 1 : 0))
    }, 100)
    return () => window.clearTimeout(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [left])
  const start = () => {
    t0.current = Date.now()
    setCpu(bonus(foe.card))
    setLeft(5)
    sfx.battleStart()
  }
  const lane = (pos: number, c: Card, name: string) => (
    <div className="sb-lane">
      <span
        className="sb-runner"
        style={{ left: `${Math.min(92, (pos / GOAL) * 92)}%`, backgroundImage: photoOf(c) ? `url("${photoOf(c)}")` : undefined }}
      />
      <small>{name}</small>
    </div>
  )
  return (
    <div className="sb-game">
      <p className="sb-title">🏁 レース　{left === null ? '5びょうで タップれんだ！' : `のこり ${Math.max(0, left).toFixed(1)}びょう`}</p>
      {lane(myPos, me.card, me.name)}
      {lane(cpu, foe.card, foe.name)}
      {left === null ? (
        <button className="btn btn-primary sb-go" onClick={start}>
          よーい スタート！
        </button>
      ) : (
        <button
          className="btn sb-tap-btn"
          onPointerDown={(e) => {
            e.preventDefault()
            if ((left ?? 0) > 0) {
              setTaps((t) => t + 1)
              sfx.tap()
            }
          }}
        >
          タップ！ タップ！
        </button>
      )}
      <p className="sb-log">
        すばやさ ボーナス：じぶん ＋{bonus(me.card)}・あいて ＋{bonus(foe.card)}
      </p>
    </div>
  )
}

// =============================================================
//  スピード：20びょうで たくさん だす
// =============================================================
function Speed({ deck, photoOf, onDone, foe }: MiniProps) {
  const [pile, setPile] = useState(() => shuffle(deck).slice(0, 14))
  const [field, setField] = useState<Card[]>(() => [])
  const [center, setCenter] = useState<Card | null>(null)
  const [mine, setMine] = useState(0)
  const [cpu, setCpu] = useState(0)
  const [left, setLeft] = useState<number | null>(null)
  const cpuRate = 0.33
  const begin = () => {
    const p = [...pile]
    setField(p.splice(0, 3))
    setCenter(shuffle(deck)[0])
    setPile(p)
    setLeft(20)
    sfx.speedSpee()
  }
  useEffect(() => {
    if (left === null) return
    if (left <= 0) {
      onDone(mine >= cpu)
      return
    }
    const id = window.setTimeout(() => {
      setLeft((x) => (x ?? 0) - 0.5)
      if (Math.random() < cpuRate) {
        setCpu((c) => c + 1)
        // あいてが だした カードで 台札が かわる
        setCenter(shuffle(deck)[0])
      }
    }, 500)
    return () => window.clearTimeout(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [left])
  function put(i: number) {
    if (!center || (left ?? 0) <= 0) return
    const c = field[i]
    if (!canPut(c, center)) {
      sfx.error()
      return
    }
    sfx.speedDo()
    setCenter(c)
    setMine((m) => m + 1)
    const p = [...pile]
    const nf = [...field]
    nf[i] = p.shift() ?? shuffle(deck)[0]
    setField(nf)
    setPile(p.length ? p : shuffle(deck).slice(0, 10))
  }
  const stuck = center && field.length && !field.some((c) => canPut(c, center))
  return (
    <div className="sb-game">
      <p className="sb-title">
        ⚡ スピード　{left === null ? '20びょうで たくさん だそう！' : `のこり ${Math.max(0, left).toFixed(0)}びょう`}
      </p>
      <p className="sb-score">
        じぶん <b>{mine}</b>まい ／ {foe.name} <b>{cpu}</b>まい
      </p>
      {left === null ? (
        <>
          <p className="sb-log">台札と 目 か たいりょくが おなじ カードを タップ！</p>
          <button className="btn btn-primary sb-go" onClick={begin}>
            スピー…ド！
          </button>
        </>
      ) : (
        <>
          <div className="sb-arena">{center && <Chip c={center} photo={photoOf(center)} />}</div>
          <div className="sb-row">
            {field.map((c, i) => (
              <Chip key={c.key + i + mine} c={c} photo={photoOf(c)} onClick={() => put(i)} dim={!!center && !canPut(c, center)} />
            ))}
          </div>
          {stuck && (
            <button className="btn btn-ghost" onClick={() => (sfx.tap(), setCenter(shuffle(deck)[0]))}>
              🔄 台札を めくる
            </button>
          )}
        </>
      )}
    </div>
  )
}

// =============================================================
//  ページワン：4まいで さきに なくした ほうが かち
// =============================================================
function PageOne({ deck, photoOf, onDone, foe }: MiniProps) {
  const init = useMemo(() => {
    const d = shuffle(deck)
    return { mine: d.slice(0, 4), theirs: d.slice(4, 8), top: d[8], rest: d.slice(9) }
  }, [deck])
  const [mine, setMine] = useState(init.mine)
  const [theirs, setTheirs] = useState(init.theirs)
  const [top, setTop] = useState(init.top)
  const [rest, setRest] = useState(init.rest)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('おなじ 目 か たいりょくの カードを だそう')
  const [turns, setTurns] = useState(0)
  async function cpuTurn(t: Card, th: Card[], r: Card[]) {
    await sleep(800)
    const i = th.findIndex((c) => canPut(c, t))
    if (i >= 0) {
      const c = th[i]
      th = th.filter((_, k) => k !== i)
      setTheirs(th)
      setTop(c)
      t = c
      setMsg(`${foe.name}は ${c.name}を だした`)
      sfx.tap()
      if (!th.length) {
        await sleep(700)
        onDone(false)
        return
      }
    } else {
      th = [...th, r[0]]
      setTheirs(th)
      setRest(r.slice(1))
      setMsg(`${foe.name}は 1まい ひいた`)
    }
    const nt = turns + 1
    setTurns(nt)
    if (nt >= 8) {
      await sleep(700)
      onDone(mine.length <= th.length)
      return
    }
    setBusy(false)
  }
  async function play(i: number) {
    if (busy) return
    const c = mine[i]
    if (!canPut(c, top)) {
      sfx.error()
      return
    }
    setBusy(true)
    sfx.tap()
    const m = mine.filter((_, k) => k !== i)
    setMine(m)
    setTop(c)
    if (!m.length) {
      setMsg('ぜんぶ だした！')
      await sleep(700)
      onDone(true)
      return
    }
    await cpuTurn(c, theirs, rest)
  }
  async function draw() {
    if (busy) return
    setBusy(true)
    sfx.tap()
    setMine([...mine, rest[0]])
    const r = rest.slice(1)
    setRest(r)
    await cpuTurn(top, theirs, r)
  }
  return (
    <div className="sb-game">
      <p className="sb-title">🂠 ページワン　さきに なくした ほうが かち（{Math.min(turns + 1, 8)} / 8）</p>
      <div className="sb-row">
        {theirs.map((_, i) => (
          <Back key={i} />
        ))}
        <small className="sb-who">{foe.name}</small>
      </div>
      <div className="sb-arena">
        <Chip c={top} photo={photoOf(top)} />
      </div>
      <p className="sb-log">{msg}</p>
      <div className="sb-row">
        {mine.map((c, i) => (
          <Chip key={c.key + i} c={c} photo={photoOf(c)} onClick={busy ? undefined : () => void play(i)} dim={!canPut(c, top)} />
        ))}
      </div>
      <button className="btn btn-ghost" disabled={busy || mine.some((c) => canPut(c, top))} onClick={() => void draw()}>
        だせない ときは 1まい ひく
      </button>
    </div>
  )
}

// =============================================================
//  ポーカー：5まい・1かい こうかん
// =============================================================
function Poker({ deck, photoOf, onDone, foe }: MiniProps) {
  const [cards, setCards] = useState(() => shuffle(deck).slice(0, 20))
  const [mine, setMine] = useState([0, 1, 2, 3, 4])
  const [theirs, setTheirs] = useState([5, 6, 7, 8, 9])
  const [sel, setSel] = useState<number[]>([])
  const [shown, setShown] = useState(false)
  const next = useRef(10)
  function swap() {
    sfx.tap()
    const nm = mine.map((x, i) => (sel.includes(i) ? next.current++ : x))
    // あいて：おなじ 目が 2まい いじょう ない カードを こうかん
    const cnt = new Map<string, number>()
    for (const i of theirs) cnt.set(cards[i].order, (cnt.get(cards[i].order) ?? 0) + 1)
    const nt = theirs.map((x) => ((cnt.get(cards[x].order) ?? 0) >= 2 ? x : next.current++))
    setMine(nm)
    setTheirs(nt)
    setSel([])
    setCards(cards)
    setShown(true)
    const a = evaluate(cards, nm)
    const b = evaluate(cards, nt)
    const win = a.rank > b.rank || (a.rank === b.rank && a.sum >= b.sum)
    window.setTimeout(() => onDone(win), 2600)
  }
  const ra = evaluate(cards, mine)
  const rb = evaluate(cards, theirs)
  return (
    <div className="sb-game">
      <p className="sb-title">🎴 ポーカー　かえたい カードを えらんで 1かい こうかん</p>
      <div className="sb-row">
        {theirs.map((i) => (shown ? <Chip key={i} c={cards[i]} photo={photoOf(cards[i])} /> : <Back key={i} />))}
        <small className="sb-who">
          {foe.name}
          {shown ? `：${roleOf(rb.rank).name}` : ''}
        </small>
      </div>
      <p className="sb-log">{shown ? `じぶん：${roleOf(ra.rank).name}` : `いまの やく：${roleOf(ra.rank).name}`}</p>
      <div className="sb-row">
        {mine.map((i, k) => (
          <Chip
            key={i}
            c={cards[i]}
            photo={photoOf(cards[i])}
            sel={sel.includes(k)}
            onClick={shown ? undefined : () => (sfx.tap(), setSel(sel.includes(k) ? sel.filter((x) => x !== k) : [...sel, k]))}
          />
        ))}
      </div>
      {!shown && (
        <button className="btn btn-primary sb-go" onClick={swap}>
          {sel.length ? `${sel.length}まい こうかんして しょうぶ` : 'このまま しょうぶ'}
        </button>
      )}
    </div>
  )
}

// =============================================================
//  まとめ：ルーレット → ミニゲーム → けっか
// =============================================================
export function BattleOverlay({
  me,
  foe,
  deck,
  photoOf,
  onEnd,
}: {
  me: Fighter
  foe: Fighter
  deck: Card[]
  photoOf: (c: Card) => string | undefined
  onEnd: (r: { win: boolean; kind: BattleKind }) => void
}) {
  const [kind, setKind] = useState<BattleKind | null>(null)
  const [res, setRes] = useState<boolean | null>(null)
  const props: MiniProps = { me, foe, deck, photoOf, onDone: (w) => (w ? sfx.win() : sfx.lose(), setRes(w)) }
  return (
    <div className="modal-backdrop sb-backdrop">
      <div className="modal sb-modal">
        <p className="sb-matchup">
          <span style={{ color: me.color }}>{me.name}</span>
          {me.name.includes(me.card.name) ? '' : `（${me.card.name}）`} VS <span style={{ color: foe.color }}>{foe.name}</span>
          {foe.name.includes(foe.card.name) ? '' : `（${foe.card.name}）`}
        </p>
        {!kind && <Roulette onPicked={setKind} />}
        {kind && res === null && (
          <>
            {kind === 'mushi' && <MushiBattle {...props} />}
            {kind === 'card' && <CardBattle {...props} />}
            {kind === 'race' && <Race {...props} />}
            {kind === 'speed' && <Speed {...props} />}
            {kind === 'pageone' && <PageOne {...props} />}
            {kind === 'poker' && <Poker {...props} />}
          </>
        )}
        {kind && res !== null && (
          <div className={`sb-result ${res ? 'win' : 'lose'}`}>
            <p>{res ? '🎉 かった！' : '😢 まけた…'}</p>
            <button className="btn btn-primary" onClick={() => onEnd({ win: res, kind })}>
              すごろくに もどる
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
