// =============================================================
//  ピラミッドの ヒント：さくらんぼけいさん の ず
// -------------------------------------------------------------
//  れい）65＋75
//        60    ＋    70
//      (50)(10) ＋ (50)(20) ＝ ？
//         5    ＋    5   ＝ 10
//  ・十のくらいの かず（60・70）を 50 と のこりに わける（50 いかなら わけない）
//  ・一のくらい（5・5）は したで たす
// =============================================================

const W = 340
const H = 176
const Y1 = 24 // 十のくらい
const Y2 = 92 // 50 と のこり
const Y3 = 150 // 一のくらい
const R = 17

function split(n: number) {
  const tens = Math.floor(n / 10) * 10
  const ones = n - tens
  const parts = tens > 50 ? [50, tens - 50] : [tens]
  return { tens, ones, parts }
}

function Bubble({ x, y, v, fill, ink, r = R }: { x: number; y: number; v: number | string; fill: string; ink: string; r?: number }) {
  return (
    <g>
      <circle cx={x} cy={y} r={r} fill={fill} stroke="#fff" strokeWidth={2.5} />
      <text x={x} y={y + 1} fill={ink} fontSize={String(v).length >= 3 ? 14 : 17} fontWeight={900} textAnchor="middle" dominantBaseline="central">
        {v}
      </text>
    </g>
  )
}

function Sym({ x, y, t, color = '#3d2f22', size = 22 }: { x: number; y: number; t: string; color?: string; size?: number }) {
  return (
    <text x={x} y={y + 1} fill={color} fontSize={size} fontWeight={900} textAnchor="middle" dominantBaseline="central">
      {t}
    </text>
  )
}

export function CherryHint({ a, b }: { a: number; b: number }) {
  const L = split(a)
  const Rt = split(b)
  const cols = [
    { s: L, cx: 75, kids: [45, 105] },
    { s: Rt, cx: 225, kids: [195, 255] },
  ]
  const showOnes = L.ones > 0 || Rt.ones > 0
  return (
    <svg className="so-cherry" viewBox={`0 0 ${W} ${showOnes ? H : Y2 + 26}`} role="img" aria-label="さくらんぼけいさんの ヒント">
      {cols.map(({ s, cx, kids }, i) => {
        const xs = s.parts.length === 2 ? kids : [cx]
        return (
          <g key={i}>
            {/* さくらんぼの じく */}
            {xs.map((x) => (
              <line key={x} x1={cx} y1={Y1 + R - 2} x2={x} y2={Y2 - R + 2} stroke="#7a5a3a" strokeWidth={3} strokeLinecap="round" />
            ))}
            <Bubble x={cx} y={Y1} v={s.tens} fill="#ffd0a0" ink="#a04a00" r={19} />
            {s.parts.map((v, j) => (
              <Bubble key={j} x={xs[j]} y={Y2} v={v} fill="#ff6b6b" ink="#fff" />
            ))}
          </g>
        )
      })}
      <Sym x={150} y={Y1} t="＋" />
      <Sym x={150} y={Y2} t="＋" />
      <Sym x={292} y={Y2} t="＝" />
      <Sym x={322} y={Y2} t="？" color="#f0a020" size={24} />
      {showOnes && (
        <g>
          <line x1={20} y1={(Y2 + Y3) / 2 + 4} x2={W - 20} y2={(Y2 + Y3) / 2 + 4} stroke="#d8cbb4" strokeWidth={2} strokeDasharray="5 5" />
          <Bubble x={75} y={Y3} v={L.ones} fill="#bfe3ff" ink="#1d5f9a" />
          <Sym x={150} y={Y3} t="＋" />
          <Bubble x={225} y={Y3} v={Rt.ones} fill="#bfe3ff" ink="#1d5f9a" />
          <Sym x={292} y={Y3} t="＝" />
          <Sym x={322} y={Y3} t={String(L.ones + Rt.ones)} color="#1d5f9a" size={22} />
        </g>
      )}
    </svg>
  )
}
