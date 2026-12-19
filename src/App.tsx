import forestHome from './assets/forest-home.jpg'
import { useEffect, useState } from 'react'
import type { CaptureInput, CaughtBug } from './types'
import {
  collectPlaces,
  loadZukan,
  recordCapture,
  removeFromZukan,
  setMainCapture,
  updateBug,
} from './lib/storage'
import type { BugPatch } from './lib/storage'
import { saveZukan } from './lib/storage'
import { askPersist, startAutoCloudSave } from './lib/cloudSave'
import { compressImage, dataUrlBytes } from './lib/image'
import { CapturePage } from './pages/CapturePage'
import { GiftPage } from './pages/GiftPage'
import { ZukanPage } from './pages/ZukanPage'
import { SearchPage } from './pages/SearchPage'
import { PlayPage } from './pages/PlayPage'
import { MissionPage } from './pages/MissionPage'
import { SettingsModal } from './components/SettingsModal'
import { sfx } from './lib/sound'
import { PointsButton } from './components/PointsButton'
import { notifyPointsChanged } from './lib/points'
import { ChildLockLayer } from './components/ChildLockLayer'
import { guardLock, lockReasonFor } from './lib/childLock'

// 図鑑の中の「大きすぎる写真」を小さくしなおす（容量節約）。
// 変わったものがあれば あたらしい配列を、なければ null をかえす。
async function recompressBugs(bugs: CaughtBug[]): Promise<CaughtBug[] | null> {
  let changed = false
  const out: CaughtBug[] = []
  for (const bug of bugs) {
    const caps = []
    for (const c of bug.captures) {
      if (c.photo && dataUrlBytes(c.photo) > 35000) {
        const small = await compressImage(c.photo)
        if (small.length < c.photo.length) {
          caps.push({ ...c, photo: small })
          changed = true
          continue
        }
      }
      caps.push(c)
    }
    out.push({ ...bug, captures: caps })
  }
  return changed ? out : null
}

type DesignTheme = 'classic' | 'forest'

type Tab = 'capture' | 'zukan' | 'search' | 'quiz' | 'mission' | 'gift'

const TABS: { id: Tab; label: string; emoji: string }[] = [
  { id: 'capture', label: 'しらべる', emoji: '🔎' },
  { id: 'zukan', label: 'ずかん', emoji: '📖' },
  { id: 'mission', label: 'ミッション', emoji: '🎯' },
  { id: 'search', label: 'けんさく', emoji: '🔍' },
  { id: 'quiz', label: 'ゲーム', emoji: '🎮' },
  { id: 'gift', label: 'おくる', emoji: '🎁' },
]

export default function App() {
  const [tab, setTab] = useState<Tab>('capture')
  const [forestHomeOpen, setForestHomeOpen] = useState(true)
  // ホームに もどるたびに ふえる。各ページの key に いれて、つぎに ひらくときは さいしょから にする（「しらべる」は 登録するまで のこすので いれない）
  const [homeVisits, setHomeVisits] = useState(0)
  function goHome() {
    setForestHomeOpen(true)
    setHomeVisits((n) => n + 1)
    setGameKey(null)
  }
  const [designTheme, setDesignTheme] = useState<DesignTheme>(() => {
    try { return localStorage.getItem('chomushi-design-theme') === 'forest' ? 'forest' : 'classic' }
    catch { return 'classic' }
  })
  function changeDesignTheme(next: DesignTheme) {
    setDesignTheme(next)
    if (next === 'forest') setForestHomeOpen(true)
    try { localStorage.setItem('chomushi-design-theme', next) } catch { /* storage unavailable */ }
  }
  const [bugs, setBugs] = useState<CaughtBug[]>([])
  const [settingsOpen, setSettingsOpen] = useState(false)
  // チャイルドロック：いま ひらいている ゲーム／時間ぎれで メニューへ もどす 合図
  const [gameKey, setGameKey] = useState<string | null>(null)
  const [playReset, setPlayReset] = useState(0)
  // タブを ひらく（ロック中の タブは ひらけない）
  function goTab(id: Tab): boolean {
    if (id !== 'quiz' && !guardLock(id)) return false
    setTab(id)
    return true
  }
  const lockKeyNow = designTheme === 'forest' && forestHomeOpen ? null : tab === 'quiz' ? gameKey : tab
  function handleTimeUp() {
    setPlayReset((n) => n + 1)
    setGameKey(null)
    if (tab !== 'quiz' && lockReasonFor(tab)) {
      if (designTheme === 'forest') goHome()
      else setTab('quiz')
    }
  }
  // バックアップを復元したり、せっていでレベルをもどしたりしたら、
  // 各ページの内部状態も新しいデータで作りなおす。
  const [dataVersion, setDataVersion] = useState(0)

  // さいしょに図鑑データをよみこむ。
  // ついでに、大きすぎる写真を小さくしなおして容量を節約する（1回だけ）。
  useEffect(() => {
    // データが じどうで けされない ように おねがいして、クラウドにも じどうで あずける
    askPersist()
    startAutoCloudSave()
    const loaded = loadZukan()
    setBugs(loaded)
    recompressBugs(loaded).then((next) => {
      if (next) {
        saveZukan(next)
        setBugs(next)
      }
    })
  }, [])

  // 撮影を保存。すでにいる虫なら履歴に足す（merged=true）。
  function handleSaved(input: CaptureInput): boolean {
    const { bugs: next, merged } = recordCapture(input)
    setBugs(next)
    return merged
  }

  function handleDelete(id: string) {
    setBugs(removeFromZukan(id))
  }

  function handleSetMain(bugId: string, captureId: string) {
    setBugs(setMainCapture(bugId, captureId))
  }

  function handleUpdate(bugId: string, patch: BugPatch) {
    setBugs(updateBug(bugId, patch))
  }

  // ともだちから 虫を もらった（図鑑は もう ほぞんずみ。がめんだけ あたらしく する）
  function handleGiftReceived(next: CaughtBug[]) {
    setBugs(next)
  }

  function handleDataRestored(restored: CaughtBug[]) {
    setBugs(restored)
    setDataVersion((version) => version + 1)
    notifyPointsChanged()
  }

  return (
    <div className={`app design-${designTheme}`}>
      {/* 虫ポイント（せっていの ひだり）。おすと もっている ポイントが 出る */}
      {(designTheme !== 'forest' || (tab === 'quiz' && !forestHomeOpen)) && <PointsButton />}
      {(designTheme !== 'forest' || (tab === 'quiz' && !forestHomeOpen)) && (
        <button
          className="settings-fab"
          onClick={() => {
            sfx.tap()
            setSettingsOpen(true)
          }}
          aria-label="せってい"
          title="せってい"
        >
          ⚙️
        </button>
      )}

      {designTheme === 'forest' && forestHomeOpen && (
        <div className="forest-home-bg" style={{ backgroundImage: `url(${forestHome})` }} aria-hidden="true" />
      )}
      {designTheme === 'forest' && forestHomeOpen && (
        <section className="forest-home" aria-label="ちょうむし ホーム" style={{ ['--art' as string]: `url(${forestHome})` }}>
          <img src={forestHome} alt="ちょうむし 森のホーム画面" className="forest-home-art" draggable={false} />
          <button className="forest-home-settings" aria-label="せってい" onClick={() => setSettingsOpen(true)}>⚙</button>
          <PointsButton variant="home" />
          {([
            ['capture', 'しらべる', 'left top'],
            ['zukan', 'ずかん', 'right top'],
            ['mission', 'ミッション', 'left bottom'],
            ['quiz', 'ゲーム', 'right bottom'],
          ] as const).map(([id, label, position]) => (
            <button key={id} className={`forest-home-hit ${position.replace(' ', '-')}`}
              aria-label={`${label}をひらく`} title={label} onClick={() => { if (goTab(id)) { sfx.nav(); setForestHomeOpen(false) } }} />
          ))}
          {/* ともだちに おくる（絵には ない ので ボタンを かさねる） */}
          <button className="forest-home-gift" onClick={() => { if (goTab('gift')) { sfx.nav(); setForestHomeOpen(false) } }}>
            <span className="forest-home-gift-emoji">🎁</span>ともだちに おくる
          </button>
        </section>
      )}
      {designTheme === 'forest' && !forestHomeOpen && (
        <div className="forest-topbar">
          <button className="forest-return-home" onClick={() => { sfx.nav(); goHome() }} aria-label="ホームにもどる">⌂ ホーム</button>
          {/* ページごとの「もどる」ボタンを ここに だす（GiftPage など） */}
          <div id="forest-topbar-slot" className="forest-topbar-slot" />
        </div>
      )}
      <main className="app-main" style={{display: designTheme === 'forest' && forestHomeOpen ? 'none' : undefined}}>
        {/* 「しらべる」はタブを切りかえても入力が消えないよう、
            アンマウントせずに 非表示にするだけにする（登録するまでデータ保持）。 */}
        <div style={{ display: tab === 'capture' ? 'contents' : 'none' }}>
          <CapturePage
            key={`capture-${dataVersion}`}
            onSaved={handleSaved}
            pastPlaces={collectPlaces(bugs)}
          />
        </div>
        {tab === 'zukan' && (
          <ZukanPage
            key={`zukan-${dataVersion}-${homeVisits}`}
            bugs={bugs}
            onDelete={handleDelete}
            onSetMain={handleSetMain}
            onUpdate={handleUpdate}
            pastPlaces={collectPlaces(bugs)}
            onGoCapture={() => goTab('capture')}
            onGoSearch={designTheme === 'forest' ? () => goTab('search') : undefined}
          />
        )}
        {tab === 'search' && (
          <SearchPage
            key={`search-${dataVersion}-${homeVisits}`}
            bugs={bugs}
            onDelete={handleDelete}
            onSetMain={handleSetMain}
            onUpdate={handleUpdate}
            pastPlaces={collectPlaces(bugs)}
          />
        )}
        {tab === 'quiz' && (
          <PlayPage
            key={`play-${dataVersion}-${homeVisits}`}
            bugs={bugs}
            onGoCapture={() => goTab('capture')}
            onActiveChange={setGameKey}
            resetSignal={playReset}
          />
        )}
        {tab === 'gift' && (
          <GiftPage
            key={`gift-${dataVersion}-${homeVisits}`}
            bugs={bugs}
            onReceived={handleGiftReceived}
            onGoCapture={() => goTab('capture')}
          />
        )}
        {tab === 'mission' && (
          <MissionPage
            key={`mission-${dataVersion}-${homeVisits}`}
            bugs={bugs}
            onGoCapture={() => goTab('capture')}
          />
        )}
      </main>

      {/* した の ナビゲーション */}
      {designTheme !== 'forest' && (
      <nav className="tabbar">
        {TABS.map((t) => (
          <button
            key={t.id}
            className={'tabbar-btn' + (tab === t.id ? ' active' : '')}
            onClick={() => {
              if (goTab(t.id)) sfx.nav()
            }}
          >
            <span className="tabbar-emoji">{t.emoji}</span>
            <span className="tabbar-label">{t.label}</span>
            {t.id === 'zukan' && bugs.length > 0 && (
              <span className="tabbar-badge">{bugs.length}</span>
            )}
          </button>
        ))}
      </nav>
      )}

      <ChildLockLayer activeKey={lockKeyNow} onTimeUp={handleTimeUp} deferUntilExit={tab === 'quiz'} />

      {settingsOpen && (
        <SettingsModal
          onClose={() => setSettingsOpen(false)}
          designTheme={designTheme}
          onDesignThemeChange={changeDesignTheme}
          // レベルを もどした ときなど、ストーリー側の セーブが かわった ときに
          // PlayPage を つくりなおして（key で）、さいしんの データを 読みなおさせる
          onChanged={() => setDataVersion((v) => v + 1)}
          onDataRestored={handleDataRestored}
        />
      )}
    </div>
  )
}
