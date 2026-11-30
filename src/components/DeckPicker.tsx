// =============================================================
//  カードゲームの「どの カードで あそぶ？」（ゲームを えらんだ あとに でる）
// =============================================================
import { useMemo } from 'react'
import type { CaughtBug } from '../types'
import { sfx } from '../lib/sound'
import { DECK_CHOICES, DECK_INFO, loadDeckChoice, printedDeck, type DeckChoice } from '../lib/cardGame/printed'
import { CardBack } from './CardView'
import './DeckPicker.css'

function Backs({ d }: { d: DeckChoice }) {
  const w = 34
  return (
    <span className={`dp-backs ${d}`}>
      {(d === 'mae' || d === 'both') && <span className="dp-white" style={{ width: w, height: (w * 88) / 63 }} />}
      {(d === 'shin' || d === 'both') && <CardBack width={w} />}
    </span>
  )
}

export function DeckPicker({ bugs, onPick }: { bugs: CaughtBug[]; onPick: (d: DeckChoice) => void }) {
  const last = loadDeckChoice()
  const info = useMemo(
    () =>
      Object.fromEntries(
        DECK_CHOICES.map((d) => {
          const cs = printedDeck(d, bugs)
          const tiers = (['N', 'R', 'SR', 'UR'] as const).map((t) => [t, cs.filter((c) => c.tier === t).length] as const).filter(([, n]) => n)
          return [d, { tiers, kinds: new Set(cs.map((c) => c.name)).size }]
        }),
      ) as Record<DeckChoice, { tiers: (readonly [string, number])[]; kinds: number }>,
    [bugs],
  )
  return (
    <div className="dp-page">
      <h2 className="dp-title">🃏 どの カードで あそぶ？</h2>
      <p className="dp-lead">えらんだ カードで やくの でやすさ なども かわるよ。</p>
      <div className="dp-list">
        {DECK_CHOICES.map((d) => (
          <button
            key={d}
            type="button"
            className={`dp-card ${d}${last === d ? ' last' : ''}`}
            onClick={() => {
              sfx.tap()
              onPick(d)
            }}
          >
            <Backs d={d} />
            <span className="dp-body">
              <span className="dp-name">
                {DECK_INFO[d].emoji} {DECK_INFO[d].name}
              </span>
              <span className="dp-sub">{DECK_INFO[d].sub}</span>
              <span className="dp-tiers">
                {info[d].tiers.map(([t, n]) => (
                  <i key={t} className={`dp-t ${t}`}>
                    {t} {n}
                  </i>
                ))}
                <small>{info[d].kinds}しゅるい</small>
              </span>
            </span>
            <span className="dp-count">
              <b>{DECK_INFO[d].count}</b>まい
            </span>
          </button>
        ))}
      </div>
    </div>
  )
}

// ゲームの メニューに だす「いまの カード（かえる）」
export function DeckChip({ deck, onChange }: { deck: DeckChoice; onChange?: () => void }) {
  return (
    <button
      type="button"
      className="dp-chip"
      onClick={() => {
        sfx.tap()
        onChange?.()
      }}
      disabled={!onChange}
    >
      🃏 {DECK_INFO[deck].name}（{DECK_INFO[deck].count}まい）{onChange && <u>かえる</u>}
    </button>
  )
}
