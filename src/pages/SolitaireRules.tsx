// =============================================================
//  ちょうむしソリティアの ルール・あそびかた
// =============================================================
import { useState, type ReactNode } from 'react'
import { sfx } from '../lib/sound'
import { orderColor } from './PageOnePage'
import { PYR_PASSES, type Mode } from '../lib/solitaire/engine'

// せつめい用の ちいさい カード（しゃしん なし）
function Ex({ o, hp, mark, down }: { o?: string; hp?: number; mark?: 'ok' | 'ng' | 'sel'; down?: boolean }) {
  if (down)
    return (
      <span className="sr-card down">
        <span className="so-back" />
      </span>
    )
  return (
    <span className={`sr-card ${mark ?? ''}`} style={{ ['--oc' as string]: orderColor(`${o}目`) }}>
      <span className="sr-head">
        <i>{o}</i>
        <b>{hp}</b>
      </span>
      <span className="sr-body">🐛</span>
      {mark === 'ok' && <span className="sr-mark ok">⭕</span>}
      {mark === 'ng' && <span className="sr-mark ng">✖</span>}
    </span>
  )
}
function Row({ children, note }: { children: ReactNode; note?: ReactNode }) {
  return (
    <div className="sr-ex">
      <div className="sr-row">{children}</div>
      {note && <p className="sr-note">{note}</p>}
    </div>
  )
}
function Sec({ icon, title, children }: { icon: string; title: string; children: ReactNode }) {
  return (
    <section className="sr-sec">
      <h3>
        {icon} {title}
      </h3>
      {children}
    </section>
  )
}

function Golf() {
  return (
    <>
      <Sec icon="🎯" title="もくてき">
        <p>7れつに ならんだ カードを ぜんぶ とったら クリア！</p>
      </Sec>
      <Sec icon="🃏" title="じゅんび">
        <p>7れつ × 5まいを おもてで ならべる。のこりは やまふだ。やまふだの 1まいを めくって「だいふだ」に する。</p>
      </Sec>
      <Sec icon="👆" title="あそびかた">
        <ol>
          <li>れつの いちばん したの カードを タップ。</li>
          <li>だいふだと「目」か「たいりょく」が おなじなら とれる。とった カードが つぎの だいふだに なる。</li>
          <li>とれる カードが ないときは やまふだを タップして 1まい めくる。</li>
          <li>やまふだが なくなって、とれる カードも ないと おしまい。</li>
        </ol>
        <Row note="だいふだが チョウ・80 のとき">
          <span className="sr-label">だいふだ</span>
          <Ex o="チョウ" hp={80} />
          <span className="sr-arrow">→</span>
          <Ex o="チョウ" hp={65} mark="ok" />
          <Ex o="トンボ" hp={80} mark="ok" />
          <Ex o="バッタ" hp={70} mark="ng" />
        </Row>
        <p className="sr-small">目が おなじ ⭕・たいりょくが おなじ ⭕・どちらも ちがう ✖</p>
      </Sec>
      <Sec icon="💡" title="こつ">
        <p>とれる カードが いくつか あるときは、つぎに つながる カードを えらぼう。チョウ目は おおいので つなげやすいよ。</p>
      </Sec>
      <Sec icon="🎁" title="ごほうび">
        <p>クリアで 虫ポイント +5</p>
      </Sec>
    </>
  )
}

function Klon() {
  return (
    <>
      <Sec icon="🎯" title="もくてき">
        <p>ぜんぶの カードを うえの 5つの わくに あつめたら クリア！</p>
        <div className="sr-row wrap">
          {['チョウ', 'コウチュウ', 'トンボ', 'バッタ'].map((o) => (
            <span key={o} className="sr-found" style={{ ['--oc' as string]: orderColor(`${o}目`) }}>
              {o}
            </span>
          ))}
          <span className="sr-found" style={{ ['--oc' as string]: '#9a8a78' }}>
            そのほか
          </span>
        </div>
      </Sec>
      <Sec icon="🃏" title="じゅんび">
        <p>7れつに 1まい・2まい…7まいと くばる。いちばん したの カードだけ おもて。のこりは やまふだ。</p>
        <Row>
          <span className="sr-stack">
            <Ex o="トンボ" hp={85} />
          </span>
          <span className="sr-stack">
            <Ex down />
            <Ex o="チョウ" hp={90} />
          </span>
          <span className="sr-stack">
            <Ex down />
            <Ex down />
            <Ex o="ハチ" hp={70} />
          </span>
          <span className="sr-dots">…</span>
        </Row>
      </Sec>
      <Sec icon="👆" title="あそびかた">
        <ol>
          <li>カードを ゆびで つかんで、おきたい ところまで うごかして はなす（ドラッグ）。おける ところは ひかって おしえて くれるよ。</li>
          <li>
            れつには「<b>ちがう 目</b>」で「<b>たいりょくが おなじか 小さい</b>」カードを したに かさねられる。
          </li>
          <li>かさなった カードは まとめて うごかせる。</li>
          <li>うらの カードは、うえの カードが なくなると おもてに なる。</li>
          <li>からっぽの れつには どの カードでも おける。</li>
          <li>やまふだを タップすると 1まい めくれる。なくなったら 🔄 で さいしょから。</li>
        </ol>
        <Row note="チョウ・80 の したに おけるのは？">
          <Ex o="チョウ" hp={80} />
          <span className="sr-arrow">←</span>
          <Ex o="コウチュウ" hp={75} mark="ok" />
          <Ex o="トンボ" hp={80} mark="ok" />
          <Ex o="チョウ" hp={70} mark="ng" />
          <Ex o="バッタ" hp={90} mark="ng" />
        </Row>
        <p className="sr-small">おなじ 目は ✖・たいりょくが 大きいと ✖</p>
      </Sec>
      <Sec icon="📥" title="あつめかた">
        <p>
          目ごとの わくに、<b>その なかまで いちばん たいりょくが 小さい カード</b>から じゅんに あつめる（トランプの A・2・3… と
          おなじ）。カメムシ目や ハチ目などは「そのほか」に あつめる。
        </p>
        <Row note="チョウの わくには 小さい じゅんに">
          <Ex o="チョウ" hp={60} />
          <span className="sr-arrow">→</span>
          <Ex o="チョウ" hp={65} />
          <span className="sr-arrow">→</span>
          <Ex o="チョウ" hp={70} />
          <span className="sr-arrow">→</span>
          <span className="sr-dots">…</span>
        </Row>
        <p className="sr-small">
          あつめられる カードは 黄色く ひかるよ。ぜんぶ おもてに なったら「✨ ぜんぶ あつめる」で じどうで かたづく。
        </p>
      </Sec>
      <Sec icon="💡" title="こつ">
        <p>うらの カードを はやく めくろう。からっぽの れつは だいじに つかおう。</p>
      </Sec>
      <Sec icon="🎁" title="ごほうび">
        <p>クリアで 虫ポイント +10</p>
      </Sec>
    </>
  )
}

function Pyr() {
  return (
    <>
      <Sec icon="🎯" title="もくてき">
        <p>ピラミッドの カードを ぜんぶ とったら クリア！</p>
      </Sec>
      <Sec icon="🃏" title="じゅんび">
        <p>28まいを 7だんの ピラミッドに ならべる。のこりは やまふだ。</p>
        <div className="sr-pyr">
          {[1, 2, 3].map((n, r) => (
            <div key={r} className="sr-row">
              {Array.from({ length: n }, (_, i) => (
                <Ex
                  key={i}
                  o={['チョウ', 'トンボ', 'バッタ', 'ハチ', 'コウチュウ', 'カメムシ'][(r + i) % 6]}
                  hp={[70, 85, 60, 90, 75, 80][(r * 2 + i) % 6]}
                />
              ))}
            </div>
          ))}
          <div className="sr-dots">⋮</div>
        </div>
      </Sec>
      <Sec icon="👆" title="あそびかた">
        <ol>
          <li>
            たいりょくを たして、<b>きまった かず</b>に なる 2まいを タップすると とれる。きまった かずは ゲームの うえに
            でるよ（れい：「150 か 155」）。
          </li>
          <li>
            <b>いちばん 大きい たいりょく（ふつうは 100）</b>の カードは 1まいだけで とれる。
          </li>
          <li>つかえるのは、うえに カードが のっていない カードと、やまふだから めくった カード。</li>
          <li>やまふだを タップすると 1まい めくれる。{PYR_PASSES}かいまで まわせる。</li>
        </ol>
        <Row note="きまった かずが 150 か 155 のとき">
          <Ex o="チョウ" hp={70} mark="sel" />
          <span className="sr-arrow">＋</span>
          <Ex o="トンボ" hp={80} mark="sel" />
          <span className="sr-arrow">＝ 150</span>
          <span className="sr-big">⭕</span>
        </Row>
        <Row>
          <Ex o="バッタ" hp={65} mark="sel" />
          <span className="sr-arrow">＋</span>
          <Ex o="ハチ" hp={70} mark="sel" />
          <span className="sr-arrow">＝ 135</span>
          <span className="sr-big ng">✖</span>
        </Row>
        <Row note="100 は 1まいで とれる">
          <Ex o="コウチュウ" hp={100} mark="ok" />
        </Row>
      </Sec>
      <Sec icon="💡" title="こつ">
        <p>したの だんから とって、うえの カードを つかえる ように しよう。たし算の れんしゅうにも なるよ。</p>
      </Sec>
      <Sec icon="🎁" title="ごほうび">
        <p>クリアで 虫ポイント +8</p>
      </Sec>
    </>
  )
}

const TABS: { id: Mode; label: string }[] = [
  { id: 'golf', label: '⛳ ゴルフ' },
  { id: 'klon', label: '🂡 クロンダイク' },
  { id: 'pyr', label: '🔺 ピラミッド' },
]

export function SolitaireRules({ initial, onBack, onPlay }: { initial: Mode; onBack: () => void; onPlay?: (m: Mode) => void }) {
  const [tab, setTab] = useState<Mode>(initial)
  return (
    <div className="sr-page">
      <div className="so-bar">
        <button className="btn btn-ghost so-btn" onClick={() => (sfx.tap(), onBack())}>
          ←もどる
        </button>
        <span className="so-title">📖 ルール・あそびかた</span>
      </div>
      <div className="sr-tabs">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            className={tab === t.id ? 'on' : ''}
            onClick={() => {
              sfx.tap()
              setTab(t.id)
            }}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div className="sr-body-wrap">
        {tab === 'golf' && <Golf />}
        {tab === 'klon' && <Klon />}
        {tab === 'pyr' && <Pyr />}
        <p className="sr-common">
          🖐 ゴルフ・ピラミッドは タップ、クロンダイクは ドラッグで うごかす。ながおしで 大きく 見られる。まちがえたら「↩もどす」で ひとつ まえに もどれるよ。
        </p>
      </div>
      {onPlay && (
        <button className="btn btn-primary sr-play" onClick={() => onPlay(tab)}>
          ▶ この ゲームで あそぶ
        </button>
      )}
    </div>
  )
}
