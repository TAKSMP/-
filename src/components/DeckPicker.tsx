// =============================================================
//  カードゲームの「どの カードで あそぶ？」（ゲームを えらんだ あとに でる）
// =============================================================
import { useMemo } from 'react'
import type { CaughtBug } from '../types'
import { sfx } from '../lib/sound'
import { DECK_CHOICES, DECK_INFO, deckCards, loadDeckChoice, type DeckChoice } from '../lib/cardGame/printed'
import { CardBack } from './CardView'
import { worldPhotoUrl } from '../lib/world'
import './DeckPicker.css'

function Backs({ d }: { d: DeckChoice }) {
  const w = 34
  if (d === 'zukan') return <span className="dp-backs zukan">📖</span>
  if (d === 'world')
    return (
      <span className="dp-backs world">
        <img src={worldPhotoUrl('world/back.jpg')} alt="" style={{ width: w, height: (w * 88) / 63, borderRadius: 3, objectFit: 'cover' }} />
      </span>
    )
  return (
    <span className={`dp-backs ${d}`}>
      {(d === 'mae' || d === 'both') && <span className="dp-white" style={{ width: w, height: (w * 88) / 63 }} />}
      {(d === 'shin' || d === 'both') && <CardBack width={w} />}
    </span>
  )
}

export function DeckPicker({
  bugs,
  minBugs,
  onPick,
}: {
  bugs: CaughtBug[]
  minBugs: number // ずかんの カードで あそぶのに いる 虫の かず
  onPick: (d: DeckChoice) => void
}) {
  const last = loadDeckChoice()
  const count = useMemo(
    () => Object.fromEntries(DECK_CHOICES.map((d) => [d, deckCards(d, bugs).length])) as Record<DeckChoice, number>,
    [bugs],
  )
  return (
    <div className="dp-page">
      <h2 className="dp-title">🃏 どの カードで あそぶ？</h2>
      <p className="dp-lead">えらんだ カードで やくの でやすさ なども かわるよ。</p>
      <div className="dp-list">
        {DECK_CHOICES.map((d) => {
          const lack = d === 'zukan' && bugs.length < minBugs
          return (
            <button
              key={d}
              type="button"
              className={`dp-card ${d}${last === d ? ' last' : ''}`}
              disabled={lack}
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
                {lack && (
                  <span className="dp-sub">
                    虫が {minBugs}ひき いると あそべるよ（いまは {bugs.length}ひき）
                  </span>
                )}
              </span>
              <span className="dp-count">
                <b>{count[d]}</b>まい
              </span>
            </button>
          )
        })}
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
      🃏 {DECK_INFO[deck].name}
      {deck !== 'zukan' && `（${DECK_INFO[deck].count}まい）`}
      {onChange && <u>かえる</u>}
    </button>
  )
}
