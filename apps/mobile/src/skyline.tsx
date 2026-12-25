import { memo } from 'react'
import Svg, { Circle, Defs, G, LinearGradient, Path, Rect, Stop } from 'react-native-svg'

// A decorative city engraving. All coordinates are illustration geometry.
function tower(x: number, y: number, left: number, right: number, spacing: number, bright: number) {
  const bottom = 338
  const slope = 0.34
  function facade(end: number, lit: boolean) {
    const width = Math.abs(end - x)
    const base = y + width * slope
    let ribs = ''
    let floors = ''
    let lights = ''
    for (let i = 2; i < width - 1; i += spacing) {
      const at = x + i * Math.sign(end - x)
      ribs += `M${at} ${y + i * slope}V${bottom}`
      for (let row = 3; row < (bottom - y) / 7; row++) {
        if ((row * 19 + Math.floor(at * 7) * 13) % 29 < 2)
          lights += `M${at} ${y + i * slope + 7 * row}v3`
      }
    }
    for (let h = 6; h + y < bottom; h += 7) floors += `M${x} ${y + h}L${end} ${base + h}`
    return (
      <G>
        <Path d={`M${x} ${y}L${end} ${base}V${bottom}H${x}Z`} fill="url(#wall)" />
        <Path
          d={`M${x} ${y}L${end} ${base}V${bottom}H${x}Z`}
          fill={lit ? 'url(#sunlit)' : 'url(#shade)'}
          opacity={bright}
        />
        <Path
          d={ribs}
          stroke={lit ? '#063333' : '#7bcab9'}
          strokeOpacity={lit ? 0.6 : 0.3}
          strokeWidth={spacing * 0.5}
        />
        <Path d={floors} stroke="#091f22" strokeWidth={1.15} opacity={lit ? 0.52 : 0.72} />
        <Path d={lights} stroke="#d5ffdf" strokeWidth={1.3} opacity={lit ? 0.5 : 0.63} />
        <Path
          d={`M${end} ${base}L${x} ${y}V${bottom}`}
          stroke="#aefae4"
          strokeWidth={0.9}
          fill="none"
          opacity={bright}
        />
      </G>
    )
  }
  return (
    <G key={`${x}-${y}`}>
      {facade(x - left, true)}
      {facade(x + right, false)}
    </G>
  )
}

export const Skyline = memo(function Skyline({
  background,
  light,
}: {
  background: string
  light: boolean
}) {
  const distant = Array.from({ length: 39 }, (_, i) => {
    const x = i * 12 - 12
    const y = 155 + Math.sin(i * 82) * 30 + Math.cos(i * 15) * 45
    return `M${x} 310V${y + 7}h2v-7h7v7h3V310Z`
  }).join('')
  return (
    <Svg
      width="100%"
      height="100%"
      viewBox="0 0 420 320"
      preserveAspectRatio="xMidYMid slice"
      accessible={false}
    >
      <Defs>
        <LinearGradient id="sky" x1="0%" y1="0%" x2="0%" y2="100%">
          <Stop offset="0" stopColor={background} />
          <Stop offset="0.72" stopColor={light ? '#9cdaca' : '#1b514a'} />
          <Stop offset="1" stopColor={background} />
        </LinearGradient>
        <LinearGradient id="sun" x1="0%" y1="0%" x2="0%" y2="100%">
          <Stop offset="0" stopColor={light ? '#fafff0' : '#b0f6da'} />
          <Stop offset="1" stopColor={light ? '#dcf6e8' : '#437e75'} />
        </LinearGradient>
        <LinearGradient id="wall" x1="0%" y1="0%" x2="0%" y2="100%">
          <Stop offset="0" stopColor="#163934" />
          <Stop offset="1" stopColor="#091a1f" />
        </LinearGradient>
        <LinearGradient id="sunlit" x1="0%" y1="0%" x2="0%" y2="100%">
          <Stop offset="0" stopColor="#a6f6da" />
          <Stop offset="0.55" stopColor="#459889" />
          <Stop offset="1" stopColor="#0c2827" />
        </LinearGradient>
        <LinearGradient id="shade" x1="0%" y1="0%" x2="0%" y2="100%">
          <Stop offset="0" stopColor="#225656" />
          <Stop offset="1" stopColor="#071217" />
        </LinearGradient>
        <LinearGradient id="fade" x1="0%" y1="0%" x2="0%" y2="100%">
          <Stop offset="0" stopColor={background} stopOpacity={0} />
          <Stop offset="0.76" stopColor={background} stopOpacity={0.83} />
          <Stop offset="1" stopColor={background} />
        </LinearGradient>
      </Defs>
      <Rect width="420" height="320" fill="url(#sky)" />
      <Circle cx="184" cy="126" r="91" fill="url(#sun)" />
      <G stroke={light ? '#1f6358' : '#baf6e2'} fill="none" opacity={0.28} strokeWidth={0.6}>
        <Circle cx="184" cy="126" r="100" />
        <Circle cx="184" cy="126" r="115" strokeDasharray="1 5" />
        <Path d="M0 89H147m28 0h28m86 27h131M60 102h51m2 0h16M232 64h159M18 139H199M162 51h44M80 55h15" />
      </G>
      <Path
        d="M63 29v14m-7-7h14m259 52v10m-5-5h10M136 114v8m-4-4h8M352 11v8m-4-4h8"
        stroke={light ? '#2c6d60' : '#e6fff5'}
        strokeWidth="1"
        opacity={0.7}
      />
      <Path d={distant} fill={light ? '#5fa599' : '#225854'} opacity={0.65} />
      {tower(23, 123, 20, 18, 3, 0.45)}
      {tower(392, 83, 18, 17, 4, 0.55)}
      {tower(196, 133, 12, 14, 3, 0.65)}
      {tower(175, 158, 20, 26, 3, 0.5)}
      {tower(302, 107, 21, 24, 3, 0.4)}
      <Path d="M232 83V7" stroke="#498070" strokeWidth="1.5" />
      <Path d="M230 72L232 29L234 72" fill="#44766b" />
      {tower(232, 53, 6, 7, 2, 0.89)}
      {tower(232, 66, 12, 14, 3, 0.94)}
      {tower(232, 81, 22, 24, 3.3, 1)}
      {tower(232, 110, 30, 36, 4.5, 0.95)}
      {tower(232, 178, 40, 48, 6, 0.78)}
      {tower(96, 99, 22, 31, 4, 0.82)}
      {tower(96, 111, 30, 39, 4, 0.86)}
      {tower(96, 148, 39, 48, 5, 0.77)}
      {tower(346, 121, 33, 48, 5, 0.94)}
      {tower(346, 140, 41, 56, 5, 0.97)}
      {tower(151, 182, 32, 25, 4, 0.9)}
      {tower(286, 210, 34, 30, 5, 0.88)}
      {tower(19, 181, 42, 54, 6, 0.8)}
      {tower(409, 160, 37, 38, 5, 0.65)}
      {tower(99, 230, 53, 64, 6, 0.7)}
      <Rect y="205" width="420" height="116" fill="url(#fade)" />
    </Svg>
  )
})
