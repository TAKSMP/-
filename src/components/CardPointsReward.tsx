// =============================================================
//  カードゲーム（ポーカー・スピード・ソリティア）で もらう 虫ポイント
// -------------------------------------------------------------
//  ・もとの ポイントは ゲームの がわで さきに わたしてある（とちゅうで やめても なくならない）
//  ・ここでは まいかい ルーレットを まわして、ふえた ぶんだけ あとから たす
//  ・ルーレットが おわるまで、したの ボタン（children）は かくしておく
// =============================================================
import { useState, type ReactNode } from 'react'
import { PointRoulette, type RouletteSlot } from './PointRoulette'
import { addPoints } from '../lib/points'

interface Props {
  basePoints: number
  className?: string // ポイントの ぎょうの クラス（ゲームごとの みため）
  children?: ReactNode // ルーレットの あとに だす ボタンなど
}

export function CardPointsReward({ basePoints, className = 'sp-points', children }: Props) {
  const [slot, setSlot] = useState<RouletteSlot | null>(null)
  const final = slot ? Math.round(basePoints * slot.mult) : basePoints

  function onResult(s: RouletteSlot) {
    setSlot(s)
    const extra = Math.round(basePoints * s.mult) - basePoints
    if (extra > 0) addPoints(extra)
  }

  return (
    <>
      <p className={className}>
        🎁 虫ポイント +{final}
        {slot && slot.mult > 1 && (
          <small>
            （{basePoints}P {slot.label}）
          </small>
        )}
      </p>
      <PointRoulette
        basePoints={basePoints}
        onResult={onResult}
        lead={
          <>
            🎰 ルーレットで <b>{basePoints}P</b> が ふえるかも！
          </>
        }
      />
      {slot && children}
    </>
  )
}
