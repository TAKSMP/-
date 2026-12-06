// =============================================================
//  ちょうむしポーカー（カードバトルの カードで あそぶ ポーカー）
// -------------------------------------------------------------
//  ・コンピューター（1〜3人）と／つうしんで 2〜4人
//  ・こうかんは 1かい か 2かい（さいしょに えらぶ）。かけ・ジョーカーは なし
//  ・やくは いつでも「📜 やく」ボタンで たしかめられる
// =============================================================
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { CaughtBug } from '../types'
import { mainPhoto } from '../lib/storage'
import { compressImage } from '../lib/image'
import { addPoints } from '../lib/points'
import { CardPointsReward } from '../components/CardPointsReward'
import { sfx } from '../lib/sound'
import { deckCards, printedPhoto, type DeckChoice } from '../lib/cardGame/printed'
import { DeckChip } from '../components/DeckPicker'
import { isWide, tableW, useViewport } from '../lib/viewport'
import {
  applyAction,
  cpuChoice,
  createPoker,
  evaluate,
  HAND_SIZE,
  MAX_PLAYERS,
  roleOf,
  roleStats,
  rolesFor,
  ROUNDS,
  type RoleStats,
  type PKAction,
  type PKCard,
  type PKPlayer,
  type PKState,
} from '../lib/poker/engine'
import {
  createPKRoom,
  hostStep,
  joinPKRoom,
  leavePKRoom,
  memberList,
  myUid,
  sendPKAct,
  startPKRoom,
  watchPKRoom,
  type PKRoom,
} from '../lib/poker/net'
import { normalizeRoomCode, ROOM_CODE_MIN } from '../lib/roomWords'
import { RoomWordCard, RoomWordInput } from '../components/RoomWord'
import { CardBack } from '../components/CardView'
import { PressCard } from '../components/PaperCard'
import { orderColor } from './PageOnePage'
import './CardGamePage.css'
import './PageOnePage.css'
import './PokerPage.css'

interface Props {
  bugs: CaughtBug[]
  deck: DeckChoice
  onChangeDeck?: () => void
}

const NAME_KEY = 'chomushi.netbattle.name'
const EXCH_KEY = 'chomushi.poker.exchanges.v1'
const ME = 'me'
const WIN_POINTS = 10 // ゆうしょうで もらえる 虫ポイント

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

// -------------------------------------------------------------
//  やくの いちらん（いつでも ひらける）
// -------------------------------------------------------------
function RoleGuide({ stats, onClose }: { stats?: RoleStats; onClose: () => void }) {
  return (
    <div className="modal-backdrop pk-guide-back" onClick={onClose}>
      <div className="modal pk-guide" onClick={(e) => e.stopPropagation()}>
        <button className="modal-close" onClick={onClose} aria-label="とじる">
          ✕
        </button>
        <h2 className="pk-guide-title">📜 やくの いちらん</h2>
        <p className="pk-guide-lead">
          うえほど つよい！ 目＝トランプの マーク、たいりょく＝すうじ だよ。
          {stats && ' つよさの じゅんばんは、えらんだ カードで でにくい じゅん。'}
        </p>
        <ol className="pk-guide-list">
          {[...rolesFor(stats?.order)]
            .reverse()
            // ちょうむしワンは その カードが ある デッキだけ
            .filter((r) => r.key !== 'choumushiOne' || (stats?.prob.choumushiOne ?? 0) > 0)
            .map((r, i) => (
              <li key={r.key}>
                <span className="pk-guide-no">{i + 1}</span>
                <span className="pk-guide-emoji">{r.emoji}</span>
                <span className="pk-guide-body">
                  <b>{r.name}</b>
                  <small>{r.how}</small>
                </span>
              </li>
            ))}
        </ol>
        <p className="pk-guide-note">
          おなじ やく どうしは、5まいの たいりょくの ごうけいが おおきい ほうが かち。それも おなじなら レアカードが おおい ほうが かち。
        </p>
        <button className="btn btn-big btn-primary" onClick={onClose}>
          とじる
        </button>
      </div>
    </div>
  )
}

function RoleButton({ stats }: { stats?: RoleStats }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button
        type="button"
        className="pk-role-btn"
        onClick={() => {
          sfx.tap()
          setOpen(true)
        }}
      >
        📜 やく
      </button>
      {open && <RoleGuide stats={stats} onClose={() => setOpen(false)} />}
    </>
  )
}

// カードの したの「目・たいりょく」
function CardTag({ c }: { c: PKCard }) {
  return (
    <span className="pk-tag">
      <i style={{ background: orderColor(c.order) }}>{c.order.replace('目', '')}</i>
      <b>❤️{c.hp}</b>
    </span>
  )
}

// -------------------------------------------------------------
//  ゲームの がめん（CPU・つうしん きょうつう）
// -------------------------------------------------------------
function Table({
  st,
  cards,
  photoOf,
  me,
  canNext,
  onAct,
  onQuit,
  onAgain,
}: {
  st: PKState
  cards: PKCard[]
  photoOf: (c: PKCard) => string | undefined
  me: string
  canNext: boolean
  onAct: (a: PKAction) => void
  onQuit: () => void
  onAgain?: () => void
}) {
  const [sel, setSel] = useState<number[]>([])
  // こうかんの アニメーション中（ボタンを おせない）
  const [anim, setAnim] = useState(false)
  const pileRef = useRef<HTMLDivElement>(null)
  const discardRef = useRef<HTMLDivElement>(null)
  const slotEls = useRef(new Map<number, HTMLDivElement>())
  const prevHand = useRef<number[]>([])
  const outgoing = useRef(new Set<number>()) // すてばへ とんでいる とちゅうの カード
  const [discardN, setDiscardN] = useState(0) // すてばに おいた まいすう（じぶんの ぶん）
  const name = (pid?: string) => (pid === me ? 'あなた' : (st.players.find((p) => p.id === pid)?.name ?? '？'))
  const hand = st.hands[me] ?? []
  const done = !!st.done[me]
  const left = st.exchanges - (st.used[me] ?? 0)
  const now = evaluate(cards, hand, st.order)
  const nowRole = roleOf(now.rank, st.order)
  const stats = useMemo(() => roleStats(cards), [cards])
  const vp = useViewport()
  const wide = isWide(vp)
  const W = wide ? Math.floor((Math.min(vp.w, 1040) - 64) / 2) : tableW(vp)
  // よこむきでは みぎ がわに てふだを 大きく
  const cardW = wide ? Math.floor(((Math.min(vp.w, 1040) - 48) * 0.6 - 4 * 8) / 5) : Math.floor((W - 4 * 6) / 5)
  const paid = useRef(false)

  // ラウンドや こうかんで てが かわったら えらびなおし
  useEffect(() => {
    setSel([])
  }, [st.round, st.used[me], st.phase])
  useEffect(() => {
    setDiscardN(0)
  }, [st.round])

  // ある ばしょ（山・すてば）の まんなかへの ずれ
  function offsetTo(target: HTMLElement | null, el: HTMLElement) {
    if (!target) return { dx: 0, dy: 0 }
    const a = target.getBoundingClientRect()
    const b = el.getBoundingClientRect()
    return {
      dx: a.left + a.width / 2 - (b.left + b.width / 2),
      dy: a.top + a.height / 2 - (b.top + b.height / 2),
    }
  }

  // あたらしく きた カード（こうかん・くばり）は 山から とんでくる
  const handKey = hand.join(',')
  useLayoutEffect(() => {
    if (st.phase !== 'exchange') {
      prevHand.current = hand
      return
    }
    const fresh = hand.filter((c) => !prevHand.current.includes(c))
    prevHand.current = hand
    if (!fresh.length) return
    const timers: number[] = []
    fresh.forEach((c, i) => {
      const el = slotEls.current.get(c)
      if (!el) return
      const { dx, dy } = offsetTo(pileRef.current, el)
      el.style.transition = 'none'
      el.style.transform = `translate(${dx}px, ${dy}px) scale(0.45) rotate(8deg)`
      el.style.opacity = '0'
      void el.offsetWidth // いちど かきなおして から うごかす
      timers.push(
        window.setTimeout(
          () => {
            el.style.transition = 'transform 0.5s cubic-bezier(.2,.8,.3,1), opacity 0.2s'
            el.style.transform = ''
            el.style.opacity = '1'
            sfx.tap()
          },
          120 + i * 150,
        ),
      )
    })
    timers.push(
      window.setTimeout(
        () => {
          fresh.forEach((c) => {
            const el = slotEls.current.get(c)
            if (el && !outgoing.current.has(c)) el.style.transition = ''
          })
          if (!outgoing.current.size) setAnim(false)
        },
        120 + fresh.length * 150 + 520,
      ),
    )
    return () => timers.forEach((t) => window.clearTimeout(t))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [handKey, st.phase])

  // えらんだ カードを すてばへ とばしてから こうかん
  function doSwap() {
    if (!sel.length || anim) return
    sfx.tap()
    setAnim(true)
    const pick = [...sel]
    pick.forEach((c) => outgoing.current.add(c))
    pick.forEach((c, i) => {
      const el = slotEls.current.get(c)
      if (!el) return
      const { dx, dy } = offsetTo(discardRef.current, el)
      el.style.transition = `transform 0.45s ease-in ${i * 0.08}s, opacity 0.2s ease-in ${0.35 + i * 0.08}s`
      el.style.transform = `translate(${dx}px, ${dy}px) scale(0.4) rotate(-14deg)`
      el.style.opacity = '0'
    })
    window.setTimeout(
      () => {
        pick.forEach((c) => outgoing.current.delete(c))
        setDiscardN((n) => n + pick.length)
        onAct({ type: 'swap', cards: pick })
      },
      450 + pick.length * 80,
    )
    // つうしんが こなかった（てふだが かわらなかった）ときは もとに もどす
    window.setTimeout(() => {
      if (!pick.every((c) => prevHand.current.includes(c))) return
      setAnim(false)
      pick.forEach((c) => {
        const el = slotEls.current.get(c)
        if (!el) return
        el.style.transition = ''
        el.style.transform = ''
        el.style.opacity = ''
      })
    }, 4000)
  }

  // おと／ポイント
  const seqRef = useRef(st.seq)
  useEffect(() => {
    if (seqRef.current === st.seq) return
    seqRef.current = st.seq
    if (st.phase === 'show') {
      ;(st.roundWinners ?? []).includes(me) ? sfx.win() : sfx.lose()
    } else if (st.phase === 'over') {
      if ((st.champions ?? []).includes(me) && !paid.current) {
        paid.current = true
        addPoints(WIN_POINTS)
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [st.seq])

  function toggle(c: number) {
    if (done || anim || st.phase !== 'exchange' || left <= 0) return
    sfx.tap()
    setSel((s) => (s.includes(c) ? s.filter((x) => x !== c) : [...s, c]))
  }

  const others = st.players.filter((p) => p.id !== me)

  return (
    <div className={`pk-table${wide ? ' wide' : ''}`}>
      <div className="pk-topbar">
        <RoleButton stats={stats} />
        <span className="pk-round">
          ラウンド {Math.min(st.round, st.rounds)}/{st.rounds}
        </span>
        <span className="pk-wins">
          {st.players.map((p) => (
            <span key={p.id} className={p.id === me ? 'me' : ''}>
              {p.id === me ? 'あなた' : p.name.replace('CPU ', '')} {'⭐'.repeat(st.wins[p.id] ?? 0) || '・'}
            </span>
          ))}
        </span>
      </div>

      {st.phase === 'exchange' && (
        <>
          <div className="pk-left">
            <div className="pk-others">
              {others.map((p) => (
                <div key={p.id} className={`pk-other${st.done[p.id] ? ' done' : ''}`}>
                  <span className="pk-other-name">
                    {p.cpu ? '🤖' : '👤'} {p.name}
                  </span>
                  <span className="pk-other-backs">
                    {Array.from({ length: HAND_SIZE }, (_, i) => (
                      <CardBack key={i} width={16} />
                    ))}
                  </span>
                  <span className="pk-other-state">
                    {st.done[p.id] ? '✋ しょうぶ！' : `🔄 こうかん ${st.used[p.id] ?? 0}/${st.exchanges}`}
                  </span>
                </div>
              ))}
            </div>

            <div className="pk-now">
              いまの やく：
              <b>
                {nowRole.emoji} {nowRole.name}
              </b>
              <small>（たいりょく ごうけい {now.sum}）</small>
            </div>

            <div className="pk-field">
              <div className="pk-stack" ref={pileRef}>
                <span className="pk-stack-cards">
                  <CardBack width={40} />
                  <CardBack width={40} />
                  <CardBack width={40} />
                </span>
                <small>やまふだ（{st.pile.length}）</small>
              </div>
              <div className={`pk-stack discard${discardN ? '' : ' empty'}`} ref={discardRef}>
                <span className="pk-stack-cards">
                  {discardN ? (
                    Array.from({ length: Math.min(3, discardN) }, (_, i) => <CardBack key={i} width={40} />)
                  ) : (
                    <span className="pk-stack-blank" />
                  )}
                </span>
                <small>すてば（{discardN}）</small>
              </div>
            </div>
          </div>

          <div className="pk-right">
            <div className="pk-hand">
              {hand.map((c) => (
                <div
                  key={c}
                  ref={(el) => {
                    if (el) slotEls.current.set(c, el)
                    else slotEls.current.delete(c)
                  }}
                  className={`pk-slot${sel.includes(c) ? ' sel' : ''}`}
                >
                  {sel.includes(c) && <span className="pk-swap-badge">こうかん</span>}
                  <PressCard card={cards[c]} photo={photoOf(cards[c])} width={cardW} onTap={() => toggle(c)} />
                  <CardTag c={cards[c]} />
                </div>
              ))}
            </div>

            {!done ? (
              <div className="pk-actions">
                {left > 0 ? (
                  <>
                    <p className="pk-help">
                      こうかん したい カードを タップ（あと {left}かい こうかん できる）。ながおしで 大きく 見られるよ
                    </p>
                    <button type="button" className="btn btn-big btn-primary" disabled={!sel.length || anim} onClick={doSwap}>
                      🔄 {sel.length ? `${sel.length}まい こうかん する` : 'カードを えらんでね'}
                    </button>
                  </>
                ) : (
                  <p className="pk-help strong">こうかんは おしまい！ てふだを たしかめて「これで いく！」を おしてね</p>
                )}
                <button
                  type="button"
                  className="btn btn-big pk-stay"
                  disabled={anim}
                  onClick={() => {
                    sfx.tap()
                    onAct({ type: 'stay' })
                  }}
                >
                  ✋ これで いく！
                </button>
              </div>
            ) : (
              <p className="pk-wait">⏳ みんなが そろうのを まっているよ…</p>
            )}
          </div>
        </>
      )}

      {st.phase === 'show' && st.show && (
        <div className="pk-show">
          <p className="pk-show-title">
            {(st.roundWinners ?? []).length > 1
              ? `🤝 ${(st.roundWinners ?? []).map(name).join('と ')}の ひきわけ！`
              : `🏆 ${name(st.roundWinners?.[0])}の かち！`}
          </p>
          {st.show.map((x, i) => {
            const role = roleOf(x.rank, st.order)
            const win = (st.roundWinners ?? []).includes(x.pid)
            return (
              <div key={x.pid} className={`pk-show-row${win ? ' win' : ''}${x.pid === me ? ' me' : ''}`}>
                <div className="pk-show-head">
                  <span className="pk-show-rank">{win ? '👑' : `${i + 1}`}</span>
                  <b>{name(x.pid)}</b>
                  <span className="pk-show-role">
                    {role.emoji} {role.name}
                  </span>
                  <small>❤️{x.sum}</small>
                </div>
                <div className="pk-show-cards">
                  {x.hand.map((c) => (
                    <div key={c} className="pk-show-card">
                      <PressCard card={cards[c]} photo={photoOf(cards[c])} width={Math.floor((W - 40) / 5) - 4} />
                      <CardTag c={cards[c]} />
                    </div>
                  ))}
                </div>
              </div>
            )
          })}
          {canNext ? (
            <button
              type="button"
              className="btn btn-big btn-primary"
              onClick={() => {
                sfx.tap()
                onAct({ type: 'next' })
              }}
            >
              {st.round >= st.rounds ? '🏁 けっかを 見る' : `▶ ラウンド ${st.round + 1}へ`}
            </button>
          ) : (
            <p className="pk-wait">⏳ へやを つくった ひとが すすめるのを まってね</p>
          )}
        </div>
      )}

      {st.phase === 'over' && (
        <div className={`po-result ${(st.champions ?? []).includes(me) ? 'win' : 'lose'}`}>
          <b>
            {(st.champions ?? []).includes(me)
              ? (st.champions ?? []).length > 1
                ? '🏆 ゆうしょう（ひきわけ）！'
                : '🏆 あなたの ゆうしょう！'
              : `${(st.champions ?? []).map(name).join('と ')}の ゆうしょう！`}
          </b>
          {(st.champions ?? []).includes(me) && <CardPointsReward basePoints={WIN_POINTS} className="pk-points" />}
          <ol>
            {[...st.players]
              .sort((a, b) => (st.wins[b.id] ?? 0) - (st.wins[a.id] ?? 0))
              .map((p) => (
                <li key={p.id}>
                  {p.id === me ? 'あなた' : p.name}：{st.wins[p.id] ?? 0}かい かち
                </li>
              ))}
          </ol>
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
        </div>
      )}

      {st.phase !== 'over' && (
        <button className="btn btn-ghost po-quit" onClick={onQuit}>
          🏳️ やめる
        </button>
      )}
    </div>
  )
}

// -------------------------------------------------------------
type Phase = 'menu' | 'rules' | 'cpu' | 'netName' | 'netMenu' | 'netJoin' | 'netRoom' | 'net'

export function PokerPage({ bugs, deck: deckChoice, onChangeDeck }: Props) {
  const allCards = useMemo(() => deckCards(deckChoice, bugs, 35), [deckChoice, bugs])
  const deckStats = useMemo(() => roleStats(allCards), [allCards])
  const [phase, setPhase] = useState<Phase>('menu')
  const [exchanges, setExchanges] = useState(() => (loadStr(EXCH_KEY, '1') === '2' ? 2 : 1))
  const [cpuCount, setCpuCount] = useState(2)
  const [notice, setNotice] = useState<string | null>(null)
  const photoByBug = useMemo(() => {
    const m = new Map<string, string>()
    for (const b of bugs) m.set(b.id, mainPhoto(b))
    return m
  }, [bugs])

  function go(p: Phase) {
    sfx.tap()
    setNotice(null)
    setPhase(p)
  }

  // ---------- コンピューター ----------
  const [cards, setCards] = useState<PKCard[]>([])
  const [st, setSt] = useState<PKState | null>(null)
  const [gameNo, setGameNo] = useState(0)

  function startCpu() {
    const players: PKPlayer[] = [
      { id: ME, name: 'あなた' },
      ...['てんとう', 'かぶと', 'とんぼ'].slice(0, cpuCount).map((n, i) => ({ id: `cpu${i}`, name: `CPU ${n}`, cpu: true })),
    ]
    const deck = allCards
    setCards(deck)
    setSt(createPoker(deck.length, players, exchanges, undefined, deckStats.order))
    setGameNo((n) => n + 1)
    sfx.battleStart()
    setPhase('cpu')
  }
  // コンピューターは すこし まって こうかんする（1人ずつ）
  useEffect(() => {
    if (phase !== 'cpu' || !st || st.phase !== 'exchange') return
    const p = st.players.find((x) => x.cpu && !st.done[x.id])
    if (!p) return
    const t = setTimeout(() => setSt((s) => (s ? applyAction(s, cards, p.id, cpuChoice(s, cards, p.id)) : s)), 1300)
    return () => clearTimeout(t)
  }, [phase, st, cards])

  // ---------- つうしん ----------
  const [name, setName] = useState(() => loadStr(NAME_KEY, ''))
  const [codeInput, setCodeInput] = useState('')
  const [code, setCode] = useState<string | null>(null)
  const [uid, setUid] = useState<string>('')
  const [room, setRoom] = useState<PKRoom | null>(null)
  const [busy, setBusy] = useState(false)
  const [gone, setGone] = useState(false)
  const unsub = useRef<(() => void) | null>(null)
  const seen = useRef(new Map<string, number>())
  useEffect(() => () => unsub.current?.(), [])

  function watch(c: string, me: string) {
    unsub.current?.()
    seen.current = new Map()
    setGone(false)
    unsub.current = watchPKRoom(c, (rm) => {
      if (!rm || (rm.status === 'playing' && !rm.members[rm.host])) {
        setGone(true)
        return
      }
      setRoom(rm)
      if (rm.status === 'playing') setPhase('net')
      if (rm.host === me) hostStep(c, rm, seen.current)
    })
  }
  async function doCreate() {
    setBusy(true)
    setNotice(null)
    try {
      const me = await myUid()
      const c = await createPKRoom(name.trim(), exchanges)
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
      await joinPKRoom(c, name.trim())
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
    const members = memberList(room)
    if (members.length < 2) return setNotice('あと 1人 いじょう まってね。')
    setBusy(true)
    try {
      const deck = allCards
      const ids = [...new Set(deck.map((c) => c.bugId))]
      const photos = await Promise.all(
        ids.map((id) =>
          deck.some((c) => c.bugId === id && printedPhoto(c)) ? '' : compressImage(photoByBug.get(id) ?? '', 96, 5000).catch(() => ''),
        ),
      )
      const withP = deck.map((c) => ({ ...c, p: ids.indexOf(c.bugId) }))
      const state = createPoker(withP.length, members, room.exchanges, undefined, deckStats.order)
      await startPKRoom(code, withP, photos, state)
      sfx.battleStart()
    } catch (e) {
      setNotice(e instanceof Error ? e.message : 'はじめられませんでした。')
    } finally {
      setBusy(false)
    }
  }
  function leaveNet() {
    if (code && uid) leavePKRoom(code, uid, room?.host === uid)
    unsub.current?.()
    unsub.current = null
    setCode(null)
    setRoom(null)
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
        me={ME}
        canNext
        onAct={(a) => setSt((s) => (s ? applyAction(s, cards, ME, a) : s))}
        onQuit={() => {
          setSt(null)
          setPhase('menu')
        }}
        onAgain={startCpu}
      />
    )
  }

  if (phase === 'net' && room?.state && uid) {
    const rc = room.cards ?? []
    return (
      <>
        {gone && room.state.phase !== 'over' && <p className="po-notice">へやが なくなりました…</p>}
        <Table
          key={room.createdAt}
          st={room.state}
          cards={rc}
          photoOf={(c) => printedPhoto(c) || (c.p !== undefined ? room.photos?.[c.p] : undefined) || photoByBug.get(c.bugId)}
          me={uid}
          canNext={room.host === uid}
          onAct={(a) => code && sendPKAct(code, uid, a)}
          onQuit={leaveNet}
        />
      </>
    )
  }

  const exchPicker = (
    <div className="po-mode">
      <span className="po-mode-title">こうかん できる かいすう</span>
      <div className="po-mode-btns">
        {[1, 2].map((n) => (
          <button
            key={n}
            type="button"
            className={exchanges === n ? 'on' : ''}
            onClick={() => {
              setExchanges(n)
              saveStr(EXCH_KEY, String(n))
              sfx.tap()
            }}
          >
            🔄 {n}かい
            <small>{n === 1 ? 'ドキドキ！ いっぱつ しょうぶ' : 'やくが そろいやすい'}</small>
          </button>
        ))}
      </div>
    </div>
  )

  if (phase === 'rules') {
    return (
      <div className="po-page po-rules">
        <h2 className="po-h2">📖 ポーカーの あそびかた</h2>
        <ol>
          <li>みんなに カードを 5まい くばる。</li>
          <li>
            いらない カードを タップして えらび、「こうかん」で 山の カードと とりかえる。こうかん できるのは 1かい か 2かい（さいしょに
            えらぶ）。
          </li>
          <li>てふだを たしかめて「✋ これで いく！」。こうかん しないで いっても いいよ。</li>
          <li>みんなが そろったら カードを 見せあって、いちばん つよい やくの ひとの かち！</li>
          <li>
            <b>目（もく）</b>は トランプの マーク、<b>たいりょく</b>は すうじ の かわり。やくは「📜 やく」ボタンで いつでも 見られるよ。
          </li>
          <li>おなじ やく どうしは、たいりょくの ごうけいが おおきい ほうが かち。</li>
          <li>{ROUNDS}ラウンド しょうぶ して、いちばん かった ひとが ゆうしょう！ 虫ポイントが もらえるよ。</li>
        </ol>
        <RoleButton stats={deckStats} />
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
        {exchPicker}
        <div className="net-battle-menu-actions">
          <button className="btn btn-big btn-primary" disabled={busy} onClick={doCreate}>
            🆕 じぶんで つくる
          </button>
          <button className="btn btn-big" disabled={busy} onClick={() => go('netJoin')}>
            🔑 つくってもらう
          </button>
        </div>
        <p className="po-small">こうかんの かいすうは へやを つくった ひとの ものに なるよ。</p>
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
    const isHost = room?.host === uid
    return (
      <div className="po-page net-battle-menu">
        <h2 className="po-h2">
          あつまっています（{members.length}/{MAX_PLAYERS}人）
        </h2>
        <RoomWordCard code={code} note="この ことばを みんなに つたえてね。「カードゲーム」→「ポーカー」→「つうしん」から はいるよ。" />
        <ul className="po-members">
          {members.map((m) => (
            <li key={m.id}>
              {m.id === room?.host ? '👑' : '👤'} {m.name}
              {m.id === uid ? '（あなた）' : ''}
            </li>
          ))}
        </ul>
        {room && (
          <p className="po-small">
            ルール：こうかん {room.exchanges}かい／{ROUNDS}ラウンド
          </p>
        )}
        {gone && <p className="story-notice">へやが なくなりました。</p>}
        {notice && <p className="story-notice">{notice}</p>}
        {isHost ? (
          <button className="btn btn-big btn-primary" disabled={busy || members.length < 2} onClick={doStart}>
            {busy ? 'じゅんびちゅう…' : members.length < 2 ? 'ともだちを まっています…' : `▶ ${members.length}人で はじめる`}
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

  // ---------- メニュー ----------
  return (
    <div className="po-page">
      <div className="pk-menu-top">
        <DeckChip deck={deckChoice} onChange={onChangeDeck} />
        <RoleButton stats={deckStats} />
      </div>
      {exchPicker}
      <div className="po-mode">
        <span className="po-mode-title">コンピューターの 人数</span>
        <div className="po-mode-btns three">
          {[1, 2, 3].map((n) => (
            <button key={n} type="button" className={cpuCount === n ? 'on' : ''} onClick={() => (setCpuCount(n), sfx.tap())}>
              {'🤖'.repeat(n)}
              <small>{n}人</small>
            </button>
          ))}
        </div>
      </div>
      <div className="game-menu">
        <button className="game-card battle" onClick={startCpu}>
          <span className="game-emoji">🤖</span>
          <span className="game-title">コンピューターと あそぶ</span>
          <span className="game-desc">あなた ＋ コンピューター {cpuCount}人</span>
        </button>
        <button className="game-card battle" onClick={() => go('netName')}>
          <span className="game-emoji">📡</span>
          <span className="game-title">つうしんで あそぶ</span>
          <span className="game-desc">2〜{MAX_PLAYERS}人。あいことばで みんなで</span>
        </button>
        <button className="game-card story" onClick={() => go('rules')}>
          <span className="game-emoji">📖</span>
          <span className="game-title">あそびかた</span>
          <span className="game-desc">5まいで やくを つくろう！ {ROUNDS}ラウンド しょうぶ</span>
        </button>
      </div>
    </div>
  )
}
