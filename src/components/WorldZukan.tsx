// =============================================================
//  しらべた ずかん（せかいの こんちゅう シリーズ）
// -------------------------------------------------------------
//  ・図鑑や 本で しらべた 世界の 虫 121ぴき（しゃしんは じゆうに つかえる 写真）
//  ・ストーリーで なかまに した 虫には「なかま」マークが つく
// =============================================================
import { useMemo, useState } from 'react'
import { WORLD, worldCaught, type WorldBug } from '../lib/world'
import { loadStory, cageOf } from '../lib/story'
import { orderEmoji } from '../data/orders'
import { mainPhoto } from '../lib/storage'
import { StarRating } from './StarRating'
import { sfx } from '../lib/sound'

const TIER_LABEL: Record<string, string> = { UR: 'ウルトラレア', SR: 'スーパーレア', R: 'レア', N: 'ノーマル' }

export function WorldZukan() {
  const [openOrder, setOpenOrder] = useState<string | null>(null)
  const [sel, setSel] = useState<WorldBug | null>(null)
  const caught = useMemo(() => new Map(worldCaught().map((b) => [b.id, b])), [])
  const friends = useMemo(() => new Set(cageOf(loadStory())), [])
  const friendCount = WORLD.filter((w) => friends.has(w.id)).length

  // 目の もくじ（かずが おおい じゅん）
  const orders = useMemo(() => {
    const m = new Map<string, number>()
    for (const w of WORLD) m.set(w.order, (m.get(w.order) ?? 0) + 1)
    return Array.from(m.entries()).sort((a, b) => b[1] - a[1])
  }, [])

  const list = openOrder ? WORLD.filter((w) => w.order === openOrder) : []

  const detail = sel && (
    <div className="modal-backdrop" onClick={() => setSel(null)}>
      <div className="modal wz-modal" onClick={(e) => e.stopPropagation()}>
        <button className="modal-close" onClick={() => setSel(null)} aria-label="とじる">
          ✕
        </button>
        <div className="modal-photo">
          <img src={mainPhoto(caught.get(sel.id)!)} alt={sel.name} />
        </div>
        <div className="wz-body">
          <div className={`wz-tier wz-${sel.tier}`}>
            {sel.tier} {TIER_LABEL[sel.tier]}
          </div>
          <h2 className="wz-name">{sel.name}</h2>
          <div className="wz-sci">{sel.sci}</div>
          <StarRating value={sel.rarity} size={18} />
          <div className="bugcard-meta wz-meta">
            <span className="chip">{sel.order}</span>
            <span className="chip chip-soft">📍{sel.habitat}</span>
          </div>
          <p className="wz-fact">{sel.fact}</p>
          {friends.has(sel.id) ? (
            <p className="wz-friend">🧺 ストーリーで なかまに なったよ！</p>
          ) : (
            <p className="wz-hint">🗺️ ストーリーの「つるせ」で であえるかも。なかまに すると いっしょに たたかえるよ</p>
          )}
          <h3 className="wz-h3">わざ</h3>
          <ul className="wz-moves">
            {sel.moves.map((m) => (
              <li key={m.id} className={m.ultimate ? 'ult' : ''}>
                <span className="wz-mv-name">
                  {m.ultimate ? '👑' : m.emoji} {m.name}
                  {m.ultimate && <small>（さいきょうわざ）</small>}
                </span>
                <span className="wz-mv-desc">{m.desc}</span>
              </li>
            ))}
          </ul>
          <p className="wz-credit">
            しゃしん：{sel.credit.author}（{sel.credit.license}）
            {sel.credit.file && (
              <>
                {' '}
                <a
                  href={`https://commons.wikimedia.org/wiki/File:${encodeURIComponent(sel.credit.file)}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  Wikimedia Commons
                </a>
              </>
            )}
          </p>
        </div>
      </div>
    </div>
  )

  if (openOrder) {
    return (
      <>
        <button
          className="back-btn"
          onClick={() => {
            sfx.tap()
            setOpenOrder(null)
          }}
        >
          ← もくじにもどる
        </button>
        <header className="page-head">
          <h1>
            {orderEmoji(openOrder)} {openOrder}
          </h1>
          <p className="sub">せかいの {list.length}ひき</p>
        </header>
        <div className="bug-grid">
          {list.map((w) => {
            const b = caught.get(w.id)!
            return (
              <button
                key={w.id}
                className="bugcard"
                type="button"
                onClick={() => {
                  sfx.tap()
                  setSel(w)
                }}
              >
                <div className="bugcard-photo">
                  <img src={mainPhoto(b)} alt={w.name} loading="lazy" />
                  <span className={`wz-badge wz-${w.tier}`}>{w.tier}</span>
                  {friends.has(w.id) && <span className="bugcard-count">🧺なかま</span>}
                </div>
                <div className="bugcard-body">
                  <div className="bugcard-name">{w.name}</div>
                  <div className="bugcard-meta">
                    <span className="chip chip-soft">📍{w.habitat}</span>
                  </div>
                  <StarRating value={w.rarity} size={16} />
                </div>
              </button>
            )
          })}
        </div>
        {detail}
      </>
    )
  }

  return (
    <>
      <div className="zukan-count">
        🌍 せかいの こんちゅう {WORLD.length}ひき ／ 🧺 なかま {friendCount}ひき
      </div>
      <p className="wz-lead">
        図鑑や 本で しらべた、せかいの めずらしい 虫たち。ストーリーの マップで であって、なかまに しよう！
      </p>
      <div className="mokuji-head">
        <h3 className="mokuji-title">もくじ</h3>
      </div>
      <div className="mokuji-list">
        {orders.map(([name, n]) => (
          <button
            key={name}
            className="mokuji-item"
            onClick={() => {
              sfx.tap()
              setOpenOrder(name)
            }}
          >
            <span className="mokuji-emoji">{orderEmoji(name)}</span>
            <span className="mokuji-name">{name}</span>
            <span className="mokuji-count">{n}</span>
          </button>
        ))}
      </div>
    </>
  )
}
