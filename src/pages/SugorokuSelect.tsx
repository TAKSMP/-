// =============================================================
//  ちょうむしすごろく：むしを えらぼう（キャラクター せんたく）
// -------------------------------------------------------------
//  ・1P から じゅんばんに 10しゅるいの 虫から えらぶ（コンピューターは「おまかせ」も できる）
//  ・えらんだ パネルを タップすると えらびなおし
//  ・みんな えらんだら「じゅんびOK」→ ならんで「だいぼうけん スタート！」
// =============================================================
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { sfx } from '../lib/sound'
import { useViewport } from '../lib/viewport'
import {
  ALLOW_SAME_CHAR,
  CHARACTERS,
  charCardImg,
  charOf,
  charSkill,
  charToken,
  preloadCharacterAssets,
  selAsset,
  type CharId,
} from '../lib/sugoroku/characters'
import './SugorokuSelect.css'

export const SLOT_COLORS = ['red', 'blue', 'green', 'yellow'] as const
export type SlotColor = (typeof SLOT_COLORS)[number]
export const SLOT_HEX: Record<SlotColor, string> = { red: '#e0473f', blue: '#2f7de1', green: '#3e9e3a', yellow: '#e8b10c' }
const LABEL_HEX = ['#b8352c', '#2160b8', '#3a8a2c', '#d0701a']

export interface SelSlot {
  cpu: boolean
  label: string // プレイヤー1／コンピューター1
  short: string // 1P／CPU1
  char: CharId | null
}

export function makeSlots(humans: number, cpus: number): SelSlot[] {
  const out: SelSlot[] = []
  for (let i = 0; i < humans; i++) out.push({ cpu: false, label: `プレイヤー${i + 1}`, short: `${i + 1}P`, char: null })
  for (let i = 0; i < cpus; i++) out.push({ cpu: true, label: `コンピューター${i + 1}`, short: `CPU${i + 1}`, char: null })
  return out
}

// ---------- カード 1まい ----------
function CharCardBtn({
  id,
  w,
  marks,
  pop,
  roulette,
  disabled,
  onPick,
}: {
  id: CharId
  w: number
  marks: { short: string; hex: string }[]
  pop: number
  roulette: boolean
  disabled: boolean
  onPick: () => void
}) {
  const d = charOf(id)
  return (
    <button
      type="button"
      className={`ss-card${roulette ? ' rl' : ''}${disabled ? ' off' : ''}`}
      style={{ width: w }}
      onClick={disabled ? undefined : onPick}
      aria-label={d.name}
    >
      <img key={pop} className={`ss-card-img${pop ? ' pop' : ''}`} src={charCardImg(id)} alt="" draggable={false} />
      {(pop > 0 || roulette) && <img className="ss-card-glow" src={selAsset('ui/glow.webp')} alt="" draggable={false} />}
      {pop > 0 && (
        <span key={`k${pop}`} className="ss-kira">
          {Array.from({ length: 8 }, (_, i) => (
            <i key={i} style={{ '--a': `${i * 45}deg` } as CSSProperties} />
          ))}
        </span>
      )}
      {marks.length > 0 && (
        <span className="ss-marks">
          {marks.map((m, i) => (
            <b key={i} style={{ background: m.hex }}>
              {m.short}
            </b>
          ))}
        </span>
      )}
    </button>
  )
}

// ---------- 10まいの ならび（つうしんの ひとり えらびでも つかう） ----------
export function CharGrid({
  cols,
  cardW,
  marksOf,
  popId,
  popN,
  rouletteId,
  disabledOf,
  onPick,
}: {
  cols: number
  cardW: number
  marksOf: (id: CharId) => { short: string; hex: string }[]
  popId: CharId | null
  popN: number
  rouletteId: CharId | null
  disabledOf: (id: CharId) => boolean
  onPick: (id: CharId) => void
}) {
  return (
    <div className="ss-grid" style={{ gridTemplateColumns: `repeat(${cols}, ${cardW}px)` }}>
      {CHARACTERS.map((c) => (
        <CharCardBtn
          key={c.id}
          id={c.id}
          w={cardW}
          marks={marksOf(c.id)}
          pop={popId === c.id ? popN : 0}
          roulette={rouletteId === c.id}
          disabled={disabledOf(c.id)}
          onPick={() => onPick(c.id)}
        />
      ))}
    </div>
  )
}

// ---------- プレイヤーパネル ----------
function Panel({ slot, i, active, w, onTap }: { slot: SelSlot; i: number; active: boolean; w: number; onTap: () => void }) {
  const d = slot.char ? charOf(slot.char) : null
  return (
    <button
      type="button"
      className={`ss-panel${active ? ' active' : ''}${slot.char ? ' done' : ''}`}
      style={{ width: w, height: w * 0.512, ['--pw' as string]: `${w}px` } as CSSProperties}
      onClick={onTap}
      aria-label={`${slot.label} ${d?.name ?? 'まだ'}`}
    >
      <img className="ss-panel-bg" src={selAsset(`panels/p${i + 1}.webp`)} alt="" draggable={false} />
      {slot.cpu && (
        <span className="ss-panel-label" style={{ background: LABEL_HEX[i] }}>
          🤖 {w < 230 ? slot.short : slot.label}
        </span>
      )}
      {d && (
        <>
          <span className="ss-panel-face">
            <img src={charToken(d.id)} alt="" draggable={false} />
          </span>
          <span className="ss-panel-name">
            {d.name}
            <small>
              {d.order}・{charSkill(d.id).name}
            </small>
          </span>
          <img className="ss-panel-check" src={selAsset('ui/check.webp')} alt="" draggable={false} />
        </>
      )}
      {!d && <span className="ss-panel-name empty">{active ? 'えらんでね！' : 'まだ'}</span>}
    </button>
  )
}

// =============================================================
export function SugorokuSelect({
  humans,
  cpus,
  onBack,
  onReady,
}: {
  humans: number
  cpus: number
  onBack: () => void
  onReady: (slots: SelSlot[]) => void
}) {
  useEffect(() => preloadCharacterAssets(), [])
  const vp = useViewport()
  const [slots, setSlots] = useState<SelSlot[]>(() => makeSlots(humans, cpus))
  const [cur, setCur] = useState(0) // いま えらんでいる 人（-1＝みんな おわり）
  const [pop, setPop] = useState<{ id: CharId; n: number } | null>(null)
  const [rl, setRl] = useState<CharId | null>(null) // おまかせ ルーレット ちゅう
  const [intro, setIntro] = useState<0 | 1 | 2>(0)
  const busy = rl !== null || intro > 0
  const timers = useRef<number[]>([])
  useEffect(() => () => timers.current.forEach((t) => window.clearTimeout(t)), [])
  const later = (fn: () => void, ms: number) => timers.current.push(window.setTimeout(fn, ms))

  const allDone = slots.every((s) => s.char)
  const curSlot = cur >= 0 ? slots[cur] : null
  const takenBy = (id: CharId) => slots.map((s, i) => ({ s, i })).filter(({ s }) => s.char === id)

  function pick(id: CharId, idx = cur) {
    if (idx < 0) return
    sfx.discover()
    const next = slots.map((s, i) => (i === idx ? { ...s, char: id } : s))
    setSlots(next)
    setPop((p) => ({ id, n: (p?.n ?? 0) + 1 }))
    // つぎの まだの 人へ
    const after = next.findIndex((s, i) => i > idx && !s.char)
    const first = next.findIndex((s) => !s.char)
    setCur(after >= 0 ? after : first)
  }
  function omakase() {
    if (cur < 0 || busy) return
    const idx = cur
    const pool = CHARACTERS.map((c) => c.id).filter((id) => ALLOW_SAME_CHAR || !takenBy(id).some(({ i }) => i !== idx))
    const goal = pool[Math.floor(Math.random() * pool.length)]
    // わくが じゅんばんに うごいて、だんだん ゆっくり とまる
    const order = CHARACTERS.map((c) => c.id)
    let at = Math.floor(Math.random() * order.length)
    const steps = 18 + ((order.indexOf(goal) - at + order.length * 3) % order.length)
    let t = 0
    for (let s = 0; s <= steps; s++) {
      const id = order[(at + s) % order.length]
      t += 40 + s * s * 0.22
      later(() => {
        setRl(id)
        sfx.tap()
      }, t)
    }
    at = 0
    later(() => {
      setRl(null)
      pick(goal, idx)
    }, t + 380)
  }
  function ready() {
    if (!allDone || busy) return
    sfx.badge()
    setIntro(1)
    later(() => (setIntro(2), sfx.battleStart()), 1700)
    later(() => onReady(slots), 3300)
  }

  // ---------- おおきさ（画面に おさまるように） ----------
  const L = useMemo(() => {
    const { w, h } = vp
    const land = w > h
    const pad = 10
    const headH = Math.max(52, Math.min(96, h * 0.12))
    const bannerH = 34
    if (land && h < 560) {
      // スマホ よこ：ひだりに カード、みぎに パネル
      // じゅんびOK は みぎうえ。パネルは 3人から 2れつ
      const n = slots.length
      const panelCols = n >= 3 ? 2 : 1
      const rows = Math.ceil(n / panelCols)
      const avail = h - headH - bannerH - pad * 2
      const cardW = Math.min((avail / 2 - 6) / 1.16, (w * 0.56 - 4 * 6) / 5)
      const rightW = w - (cardW * 5 + 4 * 6) - pad * 4
      const panelW = Math.min((rightW - (panelCols - 1) * 8) / panelCols, ((avail - 4) / rows - 6) / 0.512, 300)
      return { mode: 'side' as const, cols: 5, cardW, panelW, panelCols, headH }
    }
    if (land) {
      // iPad よこ：カード 5×2、したに パネルと じゅんびOK
      // カードを さきに きめて（たかさの 5わり くらい）、のこりに パネル
      const okW = Math.min(240, w * 0.2)
      const panelCols = slots.length <= 2 ? slots.length : 2
      const rows = Math.ceil(slots.length / panelCols)
      const cardW = Math.min(185, (w - pad * 2 - 4 * 12) / 5, (((h - headH - bannerH) * 0.56) / 2 - 10) / 1.16)
      const left = h - headH - bannerH - 2 * (cardW * 1.16 + 10) - pad * 3
      const panelW = Math.min(400, (w - okW - pad * 4 - (panelCols - 1) * 10) / panelCols, (left / rows - 8) / 0.512)
      return { mode: 'stack' as const, cols: 5, cardW, panelW, panelCols, headH }
    }
    // たて：カード 4〜5れつ、パネル 2れつ
    const cols = w >= 600 ? 5 : 4
    const cardW = Math.min(150, (w - pad * 2 - (cols - 1) * 8) / cols)
    const panelCols = slots.length === 1 ? 1 : 2
    const panelW = Math.min(slots.length === 1 ? 360 : 330, (w - pad * 2 - 8) / panelCols)
    return { mode: 'tall' as const, cols, cardW, panelW, panelCols, headH }
  }, [vp, slots.length])

  const banner = allDone ? 'みんな えらんだね！「じゅんびOK」を おしてね' : curSlot ? `${curSlot.label}の むしを えらぼう！` : ''

  const grid = (
    <CharGrid
      cols={L.cols}
      cardW={L.cardW}
      marksOf={(id) => takenBy(id).map(({ s, i }) => ({ short: s.short, hex: SLOT_HEX[SLOT_COLORS[i]] }))}
      popId={pop?.id ?? null}
      popN={pop?.n ?? 0}
      rouletteId={rl}
      disabledOf={(id) => busy || cur < 0 || (!ALLOW_SAME_CHAR && takenBy(id).some(({ i }) => i !== cur))}
      onPick={(id) => pick(id)}
    />
  )
  const panels = (
    <div className="ss-panels" style={{ gridTemplateColumns: `repeat(${L.panelCols}, ${L.panelW}px)` }}>
      {slots.map((s, i) => (
        <Panel
          key={i}
          slot={s}
          i={i}
          w={L.panelW}
          active={i === cur && !busy}
          onTap={() => {
            if (busy) return
            sfx.tap()
            setCur(i) // えらびなおし
          }}
        />
      ))}
    </div>
  )
  const okBtn = (
    <button type="button" className={`ss-ok${allDone ? ' on' : ''}`} disabled={!allDone || busy} onClick={ready}>
      <img src={selAsset(allDone ? 'ui/ok-on.webp' : 'ui/ok-off.webp')} alt="じゅんびOK" draggable={false} />
    </button>
  )

  return (
    <div className={`ss-root ss-${L.mode}`} style={{ backgroundImage: `url("${selAsset('bg.webp')}")` }}>
      <header className="ss-head" style={{ height: L.headH }}>
        <button type="button" className="ss-back" onClick={() => (sfx.tap(), onBack())} aria-label="もどる">
          <img src={selAsset('ui/back.webp')} alt="" draggable={false} />
        </button>
        <span className="ss-logo">ちょうむし</span>
        <h2 className="ss-title" style={{ backgroundImage: `url("${selAsset('ui/plank.webp')}")` }}>
          むしを えらぼう
        </h2>
        {L.mode === 'side' && <span className="ss-head-ok">{okBtn}</span>}
      </header>
      <div className="ss-banner">
        <span className="ss-banner-txt" style={curSlot && !allDone ? { borderColor: SLOT_HEX[SLOT_COLORS[cur]] } : undefined}>
          {banner}
        </span>
        {curSlot?.cpu && !allDone && (
          <button type="button" className="ss-omakase" disabled={busy} onClick={omakase}>
            🎲 おまかせ
          </button>
        )}
        {curSlot?.cpu && !allDone && <small className="ss-hint">カードを タップすると じぶんで えらべるよ</small>}
      </div>
      {L.mode === 'side' ? (
        <div className="ss-body side">
          <div className="ss-left">{grid}</div>
          <div className="ss-right">{panels}</div>
        </div>
      ) : (
        <div className={`ss-body ${L.mode}`}>
          {grid}
          <div className="ss-bottom">
            {panels}
            {okBtn}
          </div>
        </div>
      )}
      {intro > 0 && (
        <div className="ss-intro">
          <p className="ss-intro-txt" key={intro}>
            {intro === 1 ? 'みんな じゅんびは いいかな？' : 'だいぼうけん スタート！'}
          </p>
          <div className="ss-intro-row">
            {slots.map((s, i) => (
              <div key={i} className="ss-intro-p" style={{ animationDelay: `${i * 0.15}s` }}>
                <span className="ss-ring" style={{ borderColor: SLOT_HEX[SLOT_COLORS[i]] }}>
                  <img src={charToken(s.char!)} alt="" draggable={false} />
                </span>
                <b style={{ background: SLOT_HEX[SLOT_COLORS[i]] }}>{s.short}</b>
                <small>{charOf(s.char!).name}</small>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
