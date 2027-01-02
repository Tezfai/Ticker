/**
 * A typed number with a point for its decimals. The number keypad of some regions, such as French
 * Canada, offers only a comma. A number that can be read two ways comes back unchanged, so that the
 * checks after this refuse it: "1,500" is a thousand and a half to one reader and 1.5 to another.
 */
export function typedNumber(raw: string, places = 6) {
  const text = raw.replaceAll(/[\s$]/g, '').replace(/^(?=[.,])/, '0')
  if (/^[1-9]\d{0,2}(?:,\d{3})+\.\d+$/.test(text) || /^[1-9]\d{0,2}(?:,\d{3}){2,}$/.test(text))
    return text.replaceAll(',', '')
  if (/^[1-9]\d{0,2}(?:\.\d{3})+,\d+$/.test(text)) return text.replaceAll('.', '').replace(',', '.')
  if (!/^\d+,\d+$/.test(text)) return text
  // With fewer than three decimal places allowed, three digits can only be thousands.
  if (unclear.test(text)) return places < 3 ? text.replace(',', '') : text
  return text.replace(',', '.')
}
const unclear = /^[1-9]\d{0,2},\d{3}$/

/** What to type instead of a number that can be read two ways. */
export function twoWays(raw: string) {
  const text = raw.replaceAll(/[\s$]/g, '')
  if (!unclear.test(text)) return null
  return `${text} can mean two numbers. Type ${text.replace(',', '')} for the larger one, or ${text}0 for the smaller one.`
}
