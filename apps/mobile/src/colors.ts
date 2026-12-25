export const night = {
  light: false,
  bg: '#000000',
  ink: '#F6F7F8',
  muted: '#9AA0A6',
  line: '#24272E',
  panel: '#141519',
  accent: '#9DE6CC',
  button: '#9DE6CC',
  onButton: '#0C2720',
  tint: '#0C241D',
  danger: '#F28B82',
  gain: '#81C995',
  loss: '#F28B82',
}

export const day = {
  light: true,
  bg: '#F8FAF8',
  ink: '#101D1C',
  muted: '#5F6368',
  line: '#D6DDD9',
  panel: '#FFFFFF',
  accent: '#00684F',
  button: '#096451',
  onButton: '#FFFFFF',
  tint: '#DDF4EB',
  danger: '#C5221F',
  gain: '#137333',
  loss: '#C5221F',
}

export function changeColor(change: number | null | undefined, colors: typeof night) {
  return !change ? colors.muted : change > 0 ? colors.gain : colors.loss
}
