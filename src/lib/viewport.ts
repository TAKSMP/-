// =============================================================
//  iPad などの 大きい がめんで 見やすく する
// -------------------------------------------------------------
//  ・アプリは スマホ（はば 400px くらい）むけに つくって あるので、
//    タブレットでは がめんの「かそうの はば」を へらして ぜんたいを 大きく うつす
//    （<meta name="viewport" content="width=…">）
//  ・たて：はば 600〜680 くらいに → スマホの がめんを 大きく した かんじ
//  ・よこ：たかさが 700 くらいに なる はば → よこながの レイアウト（landscape.css）
//  ・スマホ（みじかい ほうの へんが 700 より 小さい）は いままで どおり
// =============================================================

import { useEffect, useState } from 'react'

const vp = (width: string, scale: number) => `width=${width}, initial-scale=${scale}, maximum-scale=${scale}, user-scalable=no`

function deviceSize(): { w: number; h: number } | null {
  const s = window.screen
  if (!s?.width || !s?.height) return null
  const short = Math.min(s.width, s.height)
  const long = Math.max(s.width, s.height)
  const landscape = window.matchMedia?.('(orientation: landscape)').matches ?? window.innerWidth > window.innerHeight
  return landscape ? { w: long, h: short } : { w: short, h: long }
}

let last = ''
function apply() {
  const meta = document.querySelector<HTMLMetaElement>('meta[name="viewport"]')
  if (!meta) return
  const d = deviceSize()
  let content = vp('device-width', 1)
  // タブレット だけ（パソコンは この せっていを つかわない）
  const touch = navigator.maxTouchPoints > 0
  if (d && touch && Math.min(d.w, d.h) >= 700) {
    const cssW = d.w >= d.h ? Math.round((d.w * 700) / d.h) : Math.round(Math.max(600, d.w / 1.5))
    if (cssW < d.w) content = vp(String(cssW), Number((d.w / cssW).toFixed(3)))
  }
  if (content === last) return
  last = content
  meta.setAttribute('content', content)
}

export function setupViewport() {
  apply()
  window.addEventListener('orientationchange', () => window.setTimeout(apply, 60))
  window.matchMedia?.('(orientation: landscape)').addEventListener?.('change', apply)
}

// JS で はばを きめている ところ用：がめんが まわったら つくりなおす
export function useViewport(): { w: number; h: number; landscape: boolean } {
  const get = () => ({ w: window.innerWidth, h: window.innerHeight, landscape: window.innerWidth > window.innerHeight })
  const [v, setV] = useState(get)
  useEffect(() => {
    const on = () => setV(get())
    window.addEventListener('resize', on)
    window.addEventListener('orientationchange', on)
    return () => {
      window.removeEventListener('resize', on)
      window.removeEventListener('orientationchange', on)
    }
  }, [])
  return v
}
// よこながの 大きい がめん（landscape.css と おなじ じょうけん）
export const WIDE_QUERY = '(orientation: landscape) and (min-width: 900px) and (min-height: 560px)'
export const isWide = (v: { w: number; h: number }) => v.w > v.h && v.w >= 900 && v.h >= 560
// たての がめんで カードゲームの ばに つかう はば（スマホ 420まで／タブレット 528まで）
export const tableW = (v: { w: number }) => Math.min(v.w >= 580 ? 528 : 420, v.w - 24)
