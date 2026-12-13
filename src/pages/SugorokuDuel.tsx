// =============================================================
//  すごろく：ひと どうしの バトル（つうしんで ふたり どうじに あそぶ）
// -------------------------------------------------------------
//  ・A＝とまった 人、B＝もともと いた 人
//  ・カードくばりや サイコロは「seed」で きまる（ふたりとも おなじ けっかに なる）
//  ・じぶんの えらんだ ことだけ duel/{n}/{a|b} に 書き、ふたりとも おなじ けいさんで しょうぶを きめる
// =============================================================
import { useEffect, useMemo, useRef, useState } from 'react'
import type { Card } from '../lib/cardGame/cards'
import { PaperCard } from '../components/PaperCard'
import { sfx } from '../lib/sound'
import { evaluate, roleOf } from '../lib/poker/engine'
import { watchDuel, writeDuel, type DuelSide } from '../lib/sugoroku/net'
import { Back, canPut, Chip, moveDmg, Roulette, type BattleKind, type Fighter } from './SugorokuBattle'

type Side = 'a' | 'b'
type Pair = { a: DuelSide; b: DuelSide }
interface GameProps {
  A: Fighter
  B: Fighter
  side: Side
  seed: number
  deck: Card[]
  photoOf: (c: Card) => string | undefined
  st: Pair
  write: (v: DuelSide) => void
  onDone: (winA: boolean) => void
}

// ---------- seed つきの さいころ ----------
function rng(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
function sShuffle<T>(xs: T[], r: () => number): T[] {
  const a = [...xs]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}
const nums = (s: DuelSide) => (s.acts ?? []) as number[]
const other = (s: Side): Side => (s === 'a' ? 'b' : 'a')

// おわったら すこし まって けっかへ
function useFinish(end: boolean, winA: boolean, onDone: (w: boolean) => void, ms = 1500) {
  const fired = useRef(false)
  useEffect(() => {
    if (!end || fired.current) return
    fired.current = true
    const id = window.setTimeout(() => onDone(winA), ms)
    return () => window.clearTimeout(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [end])
}
const Waiting = ({ name }: { name: string }) => <p className="sb-log sb-waiting">{name}を まっています…</p>

// =============================================================
//  むしバトル：ふたり どうじに わざを えらぶ × 3ターン
// =============================================================
function MushiDuel({ A, B, side, seed, photoOf, st, write, onDone }: GameProps) {
  const a = nums(st.a)
  const b = nums(st.b)
  const t = Math.min(a.length, b.length, 3)
  const F = [A, B]
  const hp = [A.card.hp, B.card.hp]
  let log = 'わざを えらんでね（ふたり どうじに・3ターン）'
  for (let k = 0; k < t; k++) {
    const r = rng(seed * 31 + k)
    const lines: string[] = []
    ;[a[k], b[k]].forEach((mi, who) => {
      const f = F[who]
      const m = f.card.moves[mi] ?? f.card.moves[0]
      const roll = 1 + Math.floor(r() * 6)
      if (!m) return
      if (m.heal) {
        hp[who] = Math.min(f.card.hp, hp[who] + m.heal)
        lines.push(`${f.card.name}の ${m.name} ＋${m.heal}`)
      } else {
        const dmg = Math.max(5, Math.round((moveDmg(m) || 15) * (0.7 + roll * 0.1)))
        hp[1 - who] = Math.max(0, hp[1 - who] - dmg)
        lines.push(`${f.card.name}の ${m.name} ${dmg}ダメージ`)
      }
    })
    log = lines.join('／')
  }
  const end = t >= 3 || hp[0] <= 0 || hp[1] <= 0
  const ra = hp[0] / A.card.hp
  const rb = hp[1] / B.card.hp
  const winA = hp[1] <= 0 && hp[0] > 0 ? true : hp[0] <= 0 && hp[1] > 0 ? false : ra > rb || (ra === rb && rng(seed + 99)() < 0.5)
  useFinish(end, winA, onDone)
  const lastT = useRef(0)
  useEffect(() => {
    if (t > lastT.current) {
      lastT.current = t
      sfx.hit()
    }
  }, [t])
  const me = side === 'a' ? 0 : 1
  const mine = side === 'a' ? a : b
  const waiting = mine.length > t && !end
  const moves = F[me].card.moves.slice(0, 3)
  const bar = (v: number, max: number) => (
    <span className="sb-hp">
      <i style={{ width: `${(100 * v) / max}%` }} />
    </span>
  )
  const sideView = (i: number) => (
    <div className="sb-side">
      <PaperCard card={F[i].card} photo={photoOf(F[i].card)} width={110} />
      {bar(hp[i], F[i].card.hp)}
      <small>
        {hp[i]} / {F[i].card.hp}
      </small>
    </div>
  )
  return (
    <div className="sb-game">
      <p className="sb-title">⚔️ むしバトル　{Math.min(t + 1, 3)} / 3ターン</p>
      <div className="sb-vs">
        {sideView(me)}
        <b className="sb-vs-mark">VS</b>
        {sideView(1 - me)}
      </div>
      <p className="sb-log">{log}</p>
      {waiting && <Waiting name={F[1 - me].name} />}
      <div className="sb-moves">
        {moves.map((m, i) => (
          <button
            key={i}
            className="btn sb-move"
            disabled={waiting || end || mine.length > t}
            onClick={() => (sfx.tap(), write({ acts: [...mine, i] }))}
          >
            {m.name}
            <small>{m.heal ? `かいふく ${m.heal}` : `いりょく ${moveDmg(m) || 15}`}</small>
          </button>
        ))}
      </div>
    </div>
  )
}

// =============================================================
//  カードバトル：ふたり どうじに 1まい だす（さきに 2しょう）
// =============================================================
function CardDuel({ A, B, side, seed, deck, photoOf, st, write, onDone }: GameProps) {
  const deal = useMemo(() => sShuffle(deck, rng(seed)), [deck, seed])
  const hands = [deal.slice(0, 3), deal.slice(3, 6)]
  const a = nums(st.a)
  const b = nums(st.b)
  const t = Math.min(a.length, b.length)
  const score = [0, 0]
  let last: { ca: Card; cb: Card; ra: number; rb: number } | null = null
  for (let k = 0; k < t; k++) {
    const r = rng(seed + k * 7 + 1)
    const ca = hands[0][a[k]]
    const cb = hands[1][b[k]]
    const ra = 1 + Math.floor(r() * 6)
    const rb = 1 + Math.floor(r() * 6)
    if (ca.hp + ra * 10 >= cb.hp + rb * 10) score[0]++
    else score[1]++
    last = { ca, cb, ra, rb }
    if (score[0] >= 2 || score[1] >= 2) break
  }
  const end = score[0] >= 2 || score[1] >= 2
  useFinish(end, score[0] >= 2, onDone, 1800)
  const me = side === 'a' ? 0 : 1
  const mine = side === 'a' ? a : b
  const theirs = side === 'a' ? b : a
  const waiting = mine.length > t && !end
  const myScore = score[me]
  const foeScore = score[1 - me]
  const pow = (c: Card, r: number) => (
    <div className="sb-pow">
      <Chip c={c} photo={photoOf(c)} />
      <span>
        {c.hp}＋🎲{r}×10＝<b>{c.hp + r * 10}</b>
      </span>
    </div>
  )
  const F = [A, B]
  return (
    <div className="sb-game">
      <p className="sb-title">
        🃏 カードバトル　さきに 2しょう！{' '}
        <b>
          {myScore} − {foeScore}
        </b>
      </p>
      <div className="sb-row">
        {Array.from({ length: 3 - theirs.length }, (_, i) => (
          <Back key={i} />
        ))}
        <small className="sb-who">{F[1 - me].name}</small>
      </div>
      <div className="sb-arena">
        {last ? (
          <>
            {me === 0 ? pow(last.ca, last.ra) : pow(last.cb, last.rb)}
            <b className="sb-vs-mark">VS</b>
            {me === 0 ? pow(last.cb, last.rb) : pow(last.ca, last.ra)}
          </>
        ) : (
          <p className="sb-log">だす カードを えらんでね（ふたり どうじに だす・たいりょく＋サイコロ×10）</p>
        )}
      </div>
      {waiting && <Waiting name={F[1 - me].name} />}
      <div className="sb-row">
        {hands[me].map((c, i) =>
          mine.includes(i) ? null : (
            <Chip
              key={c.key + i}
              c={c}
              photo={photoOf(c)}
              onClick={waiting || end ? undefined : () => (sfx.tap(), write({ acts: [...mine, i] }))}
            />
          ),
        )}
      </div>
    </div>
  )
}

// =============================================================
//  じゅんび → 3・2・1 → スタート（レース・スピード）
// =============================================================
function useStartTogether(st: Pair, side: Side, write: (v: DuelSide) => void, secs: number) {
  const both = !!st.a.ready && !!st.b.ready
  const [count, setCount] = useState<number | null>(null)
  const [left, setLeft] = useState<number | null>(null)
  useEffect(() => {
    if (!both || count !== null) return
    setCount(3)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [both])
  useEffect(() => {
    if (count === null || left !== null) return
    if (count <= 0) {
      setLeft(secs)
      sfx.battleStart()
      return
    }
    sfx.tap()
    const id = window.setTimeout(() => setCount(count - 1), 800)
    return () => window.clearTimeout(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [count])
  useEffect(() => {
    if (left === null || left <= 0) return
    const id = window.setTimeout(() => setLeft((x) => Math.max(0, (x ?? 0) - 0.1)), 100)
    return () => window.clearTimeout(id)
  }, [left])
  const ready = !!st[side].ready
  const readyUp = () => (sfx.tap(), write({ ready: true }))
  return { ready, readyUp, count: left === null ? count : null, left }
}
function StartPanel({
  ready,
  readyUp,
  count,
  foe,
  label,
}: {
  ready: boolean
  readyUp: () => void
  count: number | null
  foe: string
  label: string
}) {
  if (count !== null) return <p className="sb-count">{count > 0 ? count : 'スタート！'}</p>
  if (ready) return <Waiting name={foe} />
  return (
    <button className="btn btn-primary sb-go" onClick={readyUp}>
      {label}
    </button>
  )
}

// =============================================================
//  レース：ふたり どうじに 5びょう タップれんだ
// =============================================================
function RaceDuel({ A, B, side, st, write, photoOf, onDone }: GameProps) {
  const GOAL = 40
  const { ready, readyUp, count, left } = useStartTogether(st, side, write, 5)
  const [taps, setTaps] = useState(0)
  const bonus = (c: Card) => Math.round((c.speed ?? 10) / 5)
  const me = side === 'a' ? A : B
  const foe = side === 'a' ? B : A
  const theirs = st[other(side)]
  const myPos = taps + bonus(me.card)
  const foePos = theirs.final ?? (theirs.live ?? 0) + bonus(foe.card)
  // とちゅうの かずを ときどき おくる
  const lastSent = useRef(0)
  useEffect(() => {
    if (left === null) return
    if (left <= 0) {
      write({ final: myPos })
      return
    }
    if (Date.now() - lastSent.current > 250) {
      lastSent.current = Date.now()
      write({ live: taps })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [taps, left === null, left !== null && left <= 0])
  const fa = st.a.final
  const fb = st.b.final
  const end = fa !== undefined && fb !== undefined
  useFinish(end, (fa ?? 0) >= (fb ?? 0), onDone, 1200)
  const lane = (pos: number, c: Card, name: string) => (
    <div className="sb-lane">
      <span
        className="sb-runner"
        style={{ left: `${Math.min(92, (pos / GOAL) * 92)}%`, backgroundImage: photoOf(c) ? `url("${photoOf(c)}")` : undefined }}
      />
      <small>{name}</small>
    </div>
  )
  const playing = left !== null && left > 0
  return (
    <div className="sb-game">
      <p className="sb-title">
        🏁 レース　{left === null ? 'ふたり いっしょに 5びょう タップれんだ！' : `のこり ${left.toFixed(1)}びょう`}
      </p>
      {lane(myPos, me.card, me.name)}
      {lane(foePos, foe.card, foe.name)}
      {left === null ? (
        <StartPanel ready={ready} readyUp={readyUp} count={count} foe={foe.name} label="じゅんび OK！" />
      ) : playing ? (
        <button
          className="btn sb-tap-btn"
          onPointerDown={(e) => {
            e.preventDefault()
            setTaps((x) => x + 1)
            sfx.tap()
          }}
        >
          タップ！ タップ！
        </button>
      ) : (
        !end && <Waiting name={foe.name} />
      )}
      <p className="sb-log">
        すばやさ ボーナス：じぶん ＋{bonus(me.card)}・あいて ＋{bonus(foe.card)}
      </p>
    </div>
  )
}

// =============================================================
//  スピード：ふたり どうじに 20びょう（おなじ くばりかたで たくさん だした ほうが かち）
// =============================================================
function SpeedDuel({ A, B, side, seed, deck, st, write, photoOf, onDone }: GameProps) {
  const { ready, readyUp, count, left } = useStartTogether(st, side, write, 20)
  const seq = useMemo(() => {
    const r = rng(seed + 5)
    return Array.from({ length: 6 }, () => sShuffle(deck, r)).flat()
  }, [deck, seed])
  const ptr = useRef(4)
  const draw = () => seq[ptr.current++ % seq.length]
  const [field, setField] = useState<Card[]>(() => seq.slice(0, 3))
  const [center, setCenter] = useState<Card>(() => seq[3])
  const [mine, setMine] = useState(0)
  const me = side === 'a' ? A : B
  const foe = side === 'a' ? B : A
  const theirs = st[other(side)]
  const playing = left !== null && left > 0
  useEffect(() => {
    if (left !== null && left <= 0) write({ final: mine })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [left !== null && left <= 0])
  function put(i: number) {
    if (!playing) return
    const c = field[i]
    if (!canPut(c, center)) {
      sfx.error()
      return
    }
    sfx.speedDo()
    setCenter(c)
    const nf = [...field]
    nf[i] = draw()
    setField(nf)
    setMine(mine + 1)
    write({ live: mine + 1 })
  }
  const fa = st.a.final
  const fb = st.b.final
  const end = fa !== undefined && fb !== undefined
  useFinish(end, (fa ?? 0) >= (fb ?? 0), onDone, 1200)
  const stuck = !field.some((c) => canPut(c, center))
  return (
    <div className="sb-game">
      <p className="sb-title">⚡ スピード　{left === null ? 'ふたり いっしょに 20びょう！' : `のこり ${Math.ceil(left)}びょう`}</p>
      <p className="sb-score">
        じぶん <b>{mine}</b>まい ／ {foe.name} <b>{theirs.final ?? theirs.live ?? 0}</b>まい
      </p>
      {left === null ? (
        <>
          <p className="sb-log">台札と 目 か たいりょくが おなじ カードを タップ！（くばりかたは ふたり おなじ）</p>
          <StartPanel ready={ready} readyUp={readyUp} count={count} foe={foe.name} label="じゅんび OK！" />
        </>
      ) : playing ? (
        <>
          <div className="sb-arena">
            <Chip c={center} photo={photoOf(center)} />
          </div>
          <div className="sb-row">
            {field.map((c, i) => (
              <Chip key={c.key + i + mine} c={c} photo={photoOf(c)} onClick={() => put(i)} dim={!canPut(c, center)} />
            ))}
          </div>
          {stuck && (
            <button className="btn btn-ghost" onClick={() => (sfx.tap(), setCenter(draw()))}>
              🔄 台札を めくる
            </button>
          )}
        </>
      ) : (
        !end && <Waiting name={foe.name} />
      )}
      <span hidden>{me.name}</span>
    </div>
  )
}

// =============================================================
//  ページワン：こうたいで だす（4まい・8かいずつ）
// =============================================================
function PageOneDuel({ A, B, side, seed, deck, photoOf, st, write, onDone }: GameProps) {
  const deal = useMemo(() => sShuffle(deck, rng(seed + 3)), [deck, seed])
  const acts = { a: nums(st.a), b: nums(st.b) }
  const hands: Card[][] = [deal.slice(0, 4), deal.slice(4, 8)]
  let top = deal[8]
  let ri = 9
  let m = 0
  let msg = 'おなじ 目 か たいりょくの カードを だそう（こうたいばんこ）'
  let winner: number | null = null
  const F = [A, B]
  for (;;) {
    if (m >= 16) {
      winner = hands[0].length <= hands[1].length ? 0 : 1
      break
    }
    const who = m % 2
    const act = acts[who === 0 ? 'a' : 'b'][Math.floor(m / 2)]
    if (act === undefined) break
    if (act >= 0 && hands[who][act] && canPut(hands[who][act], top)) {
      top = hands[who][act]
      hands[who] = hands[who].filter((_, k) => k !== act)
      msg = `${F[who].name}は ${top.name}を だした`
      if (!hands[who].length) {
        winner = who
        m++
        break
      }
    } else {
      if (ri < deal.length) hands[who] = [...hands[who], deal[ri++]]
      msg = `${F[who].name}は 1まい ひいた`
    }
    m++
  }
  const end = winner !== null
  useFinish(end, winner === 0, onDone, 1300)
  const me = side === 'a' ? 0 : 1
  const myTurn = !end && m % 2 === me
  const mineActs = acts[side]
  const send = (i: number) => (sfx.tap(), write({ acts: [...mineActs, i] }))
  return (
    <div className="sb-game">
      <p className="sb-title">🂠 ページワン　さきに なくした ほうが かち（{Math.min(Math.floor(m / 2) + 1, 8)} / 8）</p>
      <div className="sb-row">
        {hands[1 - me].map((_, i) => (
          <Back key={i} />
        ))}
        <small className="sb-who">{F[1 - me].name}</small>
      </div>
      <div className="sb-arena">
        <Chip c={top} photo={photoOf(top)} />
      </div>
      <p className="sb-log">{msg}</p>
      {!end && !myTurn && <Waiting name={F[1 - me].name} />}
      <div className="sb-row">
        {hands[me].map((c, i) => (
          <Chip
            key={c.key + i}
            c={c}
            photo={photoOf(c)}
            onClick={myTurn && canPut(c, top) ? () => send(i) : undefined}
            dim={!canPut(c, top)}
          />
        ))}
      </div>
      <button className="btn btn-ghost" disabled={!myTurn || hands[me].some((c) => canPut(c, top))} onClick={() => send(-1)}>
        だせない ときは 1まい ひく
      </button>
    </div>
  )
}

// =============================================================
//  ポーカー：ふたり どうじに 1かい こうかん
// =============================================================
function PokerDuel({ A, B, side, seed, deck, photoOf, st, write, onDone }: GameProps) {
  const cards = useMemo(() => sShuffle(deck, rng(seed + 9)).slice(0, 20), [deck, seed])
  const [sel, setSel] = useState<number[]>([])
  const ma = nums(st.a)[0]
  const mb = nums(st.b)[0]
  const handOf = (base: number, extra: number, mask?: number) => {
    let nx = extra
    return [0, 1, 2, 3, 4].map((k) => (mask !== undefined && mask & (1 << k) ? nx++ : base + k))
  }
  const hands = [handOf(0, 10, ma), handOf(5, 15, mb)]
  const end = ma !== undefined && mb !== undefined
  const ea = evaluate(cards, hands[0])
  const eb = evaluate(cards, hands[1])
  useFinish(end, ea.rank > eb.rank || (ea.rank === eb.rank && ea.sum >= eb.sum), onDone, 2600)
  const me = side === 'a' ? 0 : 1
  const sent = (side === 'a' ? ma : mb) !== undefined
  const F = [A, B]
  const evs = [ea, eb]
  return (
    <div className="sb-game">
      <p className="sb-title">🎴 ポーカー　かえたい カードを えらんで 1かい こうかん</p>
      <div className="sb-row">
        {hands[1 - me].map((i, k) => (end ? <Chip key={k} c={cards[i]} photo={photoOf(cards[i])} /> : <Back key={k} />))}
        <small className="sb-who">
          {F[1 - me].name}
          {end ? `：${roleOf(evs[1 - me].rank).name}` : ''}
        </small>
      </div>
      <p className="sb-log">{end ? `じぶん：${roleOf(evs[me].rank).name}` : `いまの やく：${roleOf(evs[me].rank).name}`}</p>
      {sent && !end && <Waiting name={F[1 - me].name} />}
      <div className="sb-row">
        {hands[me].map((i, k) => (
          <Chip
            key={k}
            c={cards[i]}
            photo={photoOf(cards[i])}
            sel={!sent && sel.includes(k)}
            onClick={sent ? undefined : () => (sfx.tap(), setSel(sel.includes(k) ? sel.filter((x) => x !== k) : [...sel, k]))}
          />
        ))}
      </div>
      {!sent && (
        <button className="btn btn-primary sb-go" onClick={() => (sfx.tap(), write({ acts: [sel.reduce((m, k) => m | (1 << k), 0)] }))}>
          {sel.length ? `${sel.length}まい こうかんして しょうぶ` : 'このまま しょうぶ'}
        </button>
      )}
    </div>
  )
}

// =============================================================
//  まとめ
// =============================================================
export function DuelOverlay({
  code,
  n,
  side,
  seed,
  kind,
  A,
  B,
  deck,
  photoOf,
  foeGone,
  onEnd,
}: {
  code: string
  n: number
  side: Side
  seed: number
  kind: BattleKind
  A: Fighter
  B: Fighter
  deck: Card[]
  photoOf: (c: Card) => string | undefined
  foeGone: boolean
  onEnd: (win: boolean) => void
}) {
  const [st, setSt] = useState<Pair>({ a: { acts: [] }, b: { acts: [] } })
  useEffect(() => watchDuel(code, n, setSt), [code, n])
  const mineRef = useRef<DuelSide>({})
  const write = (v: DuelSide) => {
    mineRef.current = { ...mineRef.current, ...v }
    writeDuel(code, n, side, mineRef.current)
  }
  const [picked, setPicked] = useState(false)
  const [res, setRes] = useState<boolean | null>(null)
  const [gone, setGone] = useState(false)
  const done = (winA: boolean) => {
    if (res !== null) return
    const w = side === 'a' ? winA : !winA
    if (w) sfx.win()
    else sfx.lose()
    setRes(w)
  }
  useEffect(() => {
    if (foeGone && res === null) {
      setGone(true)
      setRes(true)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [foeGone])
  const me = side === 'a' ? A : B
  const foe = side === 'a' ? B : A
  const props: GameProps = { A, B, side, seed, deck, photoOf, st, write, onDone: done }
  return (
    <div className="modal-backdrop sb-backdrop">
      <div className="modal sb-modal">
        <p className="sb-matchup">
          <span style={{ color: me.color }}>{me.name}</span>
          {me.name.includes(me.card.name) ? '' : `（${me.card.name}）`} VS <span style={{ color: foe.color }}>{foe.name}</span>
          {foe.name.includes(foe.card.name) ? '' : `（${foe.card.name}）`}
        </p>
        <p className="sb-pvp">📡 ふたりで たいせん！</p>
        {!picked && <Roulette fixed={kind} auto onPicked={() => setPicked(true)} />}
        {picked && res === null && (
          <>
            {kind === 'mushi' && <MushiDuel {...props} />}
            {kind === 'card' && <CardDuel {...props} />}
            {kind === 'race' && <RaceDuel {...props} />}
            {kind === 'speed' && <SpeedDuel {...props} />}
            {kind === 'pageone' && <PageOneDuel {...props} />}
            {kind === 'poker' && <PokerDuel {...props} />}
          </>
        )}
        {res !== null && (
          <div className={`sb-result ${res ? 'win' : 'lose'}`}>
            <p>{res ? '🎉 かった！' : '😢 まけた…'}</p>
            {gone && <p className="sb-log">あいてが いなくなったよ</p>}
            <button className="btn btn-primary" onClick={() => onEnd(res)}>
              すごろくに もどる
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
