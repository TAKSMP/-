// せってい：☁️ クラウドに あずける（あいことばで ほかの スマホでも もどせる）
import { useState } from 'react'
import type { CaughtBug } from '../types'
import {
  listCloud,
  loadCloud,
  restoreFromCloud,
  startCloud,
  stopCloud,
  uploadNow,
  type CloudVersion,
} from '../lib/cloudSave'
import { loadZukan } from '../lib/storage'
import { sfx } from '../lib/sound'

const fmt = (t?: number) =>
  t
    ? new Date(t).toLocaleString('ja-JP', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })
    : 'まだ'

export function CloudSaveSection({ onDataRestored }: { onDataRestored: (bugs: CaughtBug[]) => void }) {
  const [info, setInfo] = useState(loadCloud)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null)
  const [code, setCode] = useState('')
  const [versions, setVersions] = useState<CloudVersion[] | null>(null)

  async function run(f: () => Promise<void>) {
    setBusy(true)
    setMsg(null)
    try {
      await f()
    } catch (e) {
      setMsg({ type: 'error', text: e instanceof Error ? e.message : 'うまく いきませんでした。' })
      sfx.tap()
    } finally {
      setBusy(false)
      setInfo(loadCloud())
    }
  }

  const start = () =>
    run(async () => {
      if (loadZukan().length === 0) throw new Error('図鑑が からっぽの ときは あずけられません。')
      const c = await startCloud()
      setMsg({ type: 'success', text: `✅ あずけました！ あいことば：${c}（メモして おいてね）` })
      sfx.discover()
    })

  const saveNow = () =>
    run(async () => {
      const r = await uploadNow(true)
      if (r === 'empty') throw new Error('図鑑が からっぽなので あずけませんでした。')
      setMsg({ type: 'success', text: '✅ いまの データを あずけました。' })
    })

  const find = () =>
    run(async () => {
      setVersions(await listCloud(code))
    })

  const restore = (v: CloudVersion) =>
    run(async () => {
      const now = loadZukan().length
      const q = now
        ? `いまの図鑑（${now}しゅるい）と ゲームの データを、${fmt(v.at)} に あずけた データ（図鑑 ${v.count}しゅるい）で うわがき します。よろしいですか？`
        : `${fmt(v.at)} に あずけた データ（図鑑 ${v.count}しゅるい）を もどしますか？`
      if (!confirm(q)) return
      const bugs = await restoreFromCloud(code, v.slot)
      onDataRestored(bugs)
      setVersions(null)
      setMsg({ type: 'success', text: `✅ 図鑑 ${bugs.length}しゅるいと、ゲームの データを もどしました！` })
      sfx.discover()
    })

  return (
    <section className="settings-backup cloud-save">
      <h3>☁️ クラウドに あずける</h3>
      <p>
        図鑑・ストーリー（レベル・わざ・なかま）・ポイントを インターネットに あずけます。
        <b>あいことば</b>が あれば、データが きえても、ほかの スマホや パソコンでも もとに もどせます。
      </p>

      {info ? (
        <>
          <div className="cloud-code">
            あいことば <b>{info.code}</b>
          </div>
          <p className="settings-backup-guide">
            データが かわると じどうで あずけます（さいごに あずけた：{fmt(info.lastAt)}）。あいことばは
            かみに メモして おいてください。
          </p>
          <div className="settings-backup-actions">
            <button className="btn btn-ghost" onClick={saveNow} disabled={busy}>
              ☁️ いま あずける
            </button>
            <button
              className="btn btn-ghost"
              onClick={() => {
                if (confirm('この スマホからは あずけるのを やめますか？（あずけた データは のこります）')) {
                  stopCloud()
                  setInfo(null)
                }
              }}
              disabled={busy}
            >
              やめる
            </button>
          </div>
        </>
      ) : (
        <div className="settings-backup-actions">
          <button className="btn btn-primary" onClick={start} disabled={busy}>
            ☁️ あいことばを つくって あずける
          </button>
        </div>
      )}

      <h4 className="cloud-h4">あいことばで もどす</h4>
      <div className="cloud-restore">
        <input
          className="cloud-input"
          value={code}
          placeholder="XXXX-XXXX"
          maxLength={9}
          autoCapitalize="characters"
          onChange={(e) => {
            setCode(e.target.value)
            setVersions(null)
          }}
        />
        <button className="btn btn-ghost" onClick={find} disabled={busy || code.replace(/[^A-Za-z0-9]/g, '').length !== 8}>
          🔍 さがす
        </button>
      </div>
      {versions && (
        <ul className="cloud-versions">
          {versions.map((v) => (
            <li key={v.slot}>
              <span>
                {fmt(v.at)}　図鑑 {v.count}しゅるい{v.slot === 'latest' ? '（いちばん あたらしい）' : ''}
              </span>
              <button className="btn btn-ghost" onClick={() => restore(v)} disabled={busy}>
                もどす
              </button>
            </li>
          ))}
        </ul>
      )}
      {msg && <p className={`settings-data-message ${msg.type}`}>{msg.text}</p>}
    </section>
  )
}
