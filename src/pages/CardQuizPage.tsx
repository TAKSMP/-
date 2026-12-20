// =============================================================
//  カードバトルクイズ（つめカード）
// -------------------------------------------------------------
//  ・ちょうむしカードバトルの ばめんで「どの わざを えらべば かならず かてる？」
//  ・あいてが どんな わざを つかっても、サイコロが どの めでも かてる わざが 1つだけ ある
//  ・むずかしく なると、かつまでに ひつような じぶんの こうどう（て）が ふえる
//  ・10もん。だんだん むずかしく なる。まちがいの かずで 虫ポイント
//    （0こ 100／1こ 50／2こ 20／3こ 5／それより おおいと 0）
//  ・もんだいは .tmpw/genQuiz.ts で ほんものの エンジンを つかって つくった（src/data/cardQuiz.json）
// =============================================================
import { useMemo, useState } from 'react'
import type { CaughtBug } from '../types'
import QUIZ from '../data/cardQuiz.json'
import { printedDeck, printedPhoto, type DeckChoice } from '../lib/cardGame/printed'
import type { Card } from '../lib/cardGame/cards'
import { createGame, currentActor, moveOf, stepTurn, type CCommand, type CState } from '../lib/cardGame/engine'
import { CardBattleStage } from '../components/CardBattleStage'
import { Confetti } from '../components/Confetti'
import { addPoints } from '../lib/points'
import { sfx } from '../lib/sound'

type SetKey = 'mae' | 'shin' | 'world'
interface Slot {
  key: string
  hp: number
  uses: number[]
}
interface Puzzle {
  set: SetKey
  level: number
  steps: number
  p: { my: Slot[]; opp: Slot[]; seed: number }
  answer: CCommand
  line: { cmd?: CCommand; seed: number }[]
}
const ALL = QUIZ as unknown as Puzzle[]
const COUNT = 10
const SETS: { key: SetKey; emoji: string; name: string; sub: string }[] = [
  { key: 'mae', emoji: '📦', name: 'まえの カード', sub: 'さいしょの 128まい' },
  { key: 'shin', emoji: '✨', name: 'しんシリーズ', sub: '100まい' },
  { key: 'world', emoji: '🌍', name: 'せかいの こんちゅう', sub: '121まい' },
]
const pointsFor = (miss: number) => (miss === 0 ? 100 : miss === 1 ? 50 : miss === 2 ? 20 : miss === 3 ? 5 : 0)

function shuffle<T>(a: T[]): T[] {
  const b = [...a]
  for (let i = b.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[b[i], b[j]] = [b[j], b[i]]
  }
  return b
}

// 1〜10の むずかしさから 1もんずつ（たりない ときは ちかい むずかしさから）
function makeSet(set: SetKey): Puzzle[] {
  const pool = ALL.filter((q) => q.set === set)
  const used = new Set<Puzzle>()
  const out: Puzzle[] = []
  for (let lv = 1; lv <= COUNT; lv++) {
    for (let d = 0; d < COUNT; d++) {
      const c = shuffle(pool.filter((q) => !used.has(q) && (q.level === lv - d || q.level === lv + d)))
      if (c.length) {
        used.add(c[0])
        out.push(c[0])
        break
      }
    }
  }
  return out
}

function build(q: Puzzle, deck: Map<string, Card>): CState {
  const st = createGame(
    q.p.my.map((x) => deck.get(x.key)!),
    q.p.opp.map((x) => deck.get(x.key)!),
    q.p.seed,
  )
  const all = [...q.p.my, ...q.p.opp]
  st.fighters.forEach((f, i) => {
    f.hp = all[i].hp
    f.usesLeft = all[i].uses.slice()
  })
  st.log = []
  return st
}
const keyOf = (st: CState) => JSON.stringify([st.fighters.map((f) => [f.hp, f.fainted, f.usesLeft, f.chips, f.status, f.charging, f.hidden]), st.delayed, st.over])

function cmdName(st: CState, c: CCommand): string {
  const f = st.fighters.find((x) => x.uid === c.uid)!
  const m = moveOf(f, c.move)
  const t = c.target && c.target[0] !== f.side ? st.fighters.find((x) => x.uid === c.target)?.card.name : null
  return `${m ? m.emoji + m.name : '⚔️こうげき'}${t ? `（${t}に）` : ''}`
}

export function CardQuizPage({ bugs }: { bugs: CaughtBug[] }) {
  const [set, setSet] = useState<SetKey | null>(null)
  const [qs, setQs] = useState<Puzzle[]>([])
  const [i, setI] = useState(0)
  const [miss, setMiss] = useState(0)
  const [judge, setJudge] = useState<{ ok: boolean; mine: string; ans: string } | null>(null)
  const [done, setDone] = useState<number | null>(null)
  const [round, setRound] = useState(0)

  const deck = useMemo(
    () => (set ? new Map(printedDeck(set as DeckChoice, bugs).map((c) => [c.key, c])) : new Map<string, Card>()),
    [set, bugs],
  )
  const q = qs[i]
  const start = useMemo(() => (q ? build(q, deck) : null), [q, deck])
  // こたえの ながれ（さいごまで）
  const replay = useMemo(() => {
    if (!q || !start) return null
    let st = start
    for (const s of q.line) st = stepTurn({ ...st, seed: s.seed }, s.cmd)
    return st
  }, [q, start])
  const photos = useMemo(() => {
    const m: Record<string, string> = {}
    for (const f of start?.fighters ?? []) {
      const p = printedPhoto(f.card)
      if (p) m[f.uid] = p
    }
    return m
  }, [start])

  function begin(s: SetKey) {
    sfx.tap()
    setSet(s)
    setQs(makeSet(s))
    setI(0)
    setMiss(0)
    setJudge(null)
    setDone(null)
    setRound((r) => r + 1)
  }

  function answer(cmd: CCommand) {
    if (!start || !q || judge) return
    // おなじ けっかに なる えらびかたなら せいかい（ねらう あいてが 1ぴきの ときなど）
    const ok = keyOf(stepTurn(start, cmd)) === keyOf(stepTurn(start, q.answer))
    if (ok) sfx.correct()
    else {
      sfx.wrong()
      setMiss((m) => m + 1)
    }
    setJudge({ ok, mine: cmdName(start, cmd), ans: cmdName(start, q.answer) })
  }

  function next() {
    sfx.tap()
    if (i + 1 >= qs.length) {
      const pts = pointsFor(miss)
      if (pts > 0) addPoints(pts)
      setDone(pts)
      return
    }
    setI(i + 1)
    setJudge(null)
  }

  // --- デッキえらび ---
  if (!set || !q || !start) {
    return (
      <div className="cq-pick">
        <p className="cq-lead">
          カードバトルの ばめんで、<b>どの わざを えらべば かならず かてるか</b> を あてよう！
          あいてが どんな わざを つかっても、サイコロが どの めでも かてる わざが 1つだけ あるよ。
          10もんで、だんだん むずかしく なる。
        </p>
        <p className="cq-points">🎁 ぜんもん せいかい 100P／1もん まちがい 50P／2もん 20P／3もん 5P</p>
        <div className="game-menu">
          {SETS.map((s) => (
            <button key={s.key} className="game-card battle" onClick={() => begin(s.key)}>
              <span className="game-emoji">{s.emoji}</span>
              <span className="game-title">{s.name}</span>
              <span className="game-desc">{s.sub}の カードから でる</span>
            </button>
          ))}
        </div>
      </div>
    )
  }

  // --- おわり ---
  if (done !== null) {
    return (
      <div className="cq-done">
        <Confetti show={miss === 0} />
        <h2>{miss === 0 ? '🏆 ぜんもん せいかい！' : `${COUNT - miss}もん せいかい！`}</h2>
        <p className="cq-score">
          {COUNT}もん ちゅう {COUNT - miss}もん せいかい（まちがい {miss}こ）
        </p>
        <p className="cq-get">{done > 0 ? `🎁 虫ポイント +${done}` : 'こんどは ポイントを もらえるように がんばろう！'}</p>
        <div className="cq-btns">
          <button className="btn btn-big btn-primary" onClick={() => begin(set)}>
            🔁 もういちど
          </button>
          <button className="btn btn-big" onClick={() => setSet(null)}>
            カードを えらびなおす
          </button>
        </div>
      </div>
    )
  }

  const me = currentActor(start)
  const stars = '★'.repeat(Math.ceil(q.level / 2)) + '☆'.repeat(5 - Math.ceil(q.level / 2))
  return (
    <div className="cq-play">
      <div className="cq-head">
        <span className="cq-no">
          もんだい {i + 1}/{COUNT}
        </span>
        <span className="cq-star">むずかしさ {stars}</span>
        <span className="cq-miss">❌ {miss}</span>
      </div>
      {!judge ? (
        <>
          <p className="cq-ask">
            🧩 {me?.card.name}の ばん！ <b>{q.steps === 1 ? 'この 1て で' : `じぶんの こうどう ${q.steps}かいで`}</b>{' '}
            かならず かてる わざは どれ？
          </p>
          <CardBattleStage
            key={`q${round}-${i}`}
            state={start}
            me="a"
            photos={photos}
            myName="きみ"
            foeName="あいて"
            onCommand={answer}
            onQuit={() => setSet(null)}
          />
        </>
      ) : (
        <>
          <div className={`cq-judge ${judge.ok ? 'ok' : 'ng'}`}>
            <b>{judge.ok ? '⭕ せいかい！' : '❌ ざんねん…'}</b>
            {!judge.ok && <span>きみの こたえ：{judge.mine}</span>}
            <span>
              こたえ：<b>{judge.ans}</b>
            </span>
            <small>メッセージを タップして、かつまでの ながれを 見よう</small>
          </div>
          {replay && (
            <CardBattleStage
              key={`a${round}-${i}`}
              state={replay}
              me="a"
              photos={photos}
              myName="きみ"
              foeName="あいて"
              onCommand={() => {}}
              onQuit={() => setSet(null)}
              onAgain={next}
              againLabel={i + 1 >= COUNT ? '🏁 けっかを 見る' : '▶ つぎの もんだい'}
              quitLabel="やめる"
            />
          )}
        </>
      )}
    </div>
  )
}
