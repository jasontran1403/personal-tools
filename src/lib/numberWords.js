// src/lib/numberWords.js
const VI_DIGITS = ['không', 'một', 'hai', 'ba', 'bốn', 'năm', 'sáu', 'bảy', 'tám', 'chín']
const VI_GROUPS = ['', ' nghìn', ' triệu', ' tỷ']

function viTriple(n, full) {
  const h = Math.floor(n / 100)
  const t = Math.floor((n % 100) / 10)
  const u = n % 10
  const out = []
  if (h > 0 || full) out.push(`${VI_DIGITS[h]} trăm`)
  if (t > 1) {
    out.push(`${VI_DIGITS[t]} mươi`)
    if (u === 1) out.push('mốt')
    else if (u === 5) out.push('lăm')
    else if (u > 0) out.push(VI_DIGITS[u])
  } else if (t === 1) {
    out.push('mười')
    if (u === 5) out.push('lăm')
    else if (u > 0) out.push(VI_DIGITS[u])
  } else {
    if (u > 0 && (h > 0 || full)) out.push('lẻ')
    if (u > 0) out.push(VI_DIGITS[u])
  }
  return out.join(' ')
}

export function numberToWordsVi(value) {
  const n = Math.round(Math.abs(Number(value) || 0))
  if (n === 0) return 'Không đồng.'
  const triples = []
  let rest = n
  while (rest > 0) { triples.push(rest % 1000); rest = Math.floor(rest / 1000) }
  const parts = []
  for (let i = triples.length - 1; i >= 0; i--) {
    if (triples[i] === 0 && i !== 0) continue
    const full = i !== triples.length - 1
    if (triples[i] === 0 && i === 0) continue
    parts.push(viTriple(triples[i], full) + (VI_GROUPS[i] || ''))
  }
  let text = parts.join(' ').replace(/\s+/g, ' ').trim()
  text = text.charAt(0).toUpperCase() + text.slice(1)
  return `${Number(value) < 0 ? 'Âm ' + text.toLowerCase() : text} đồng.`
}

const EN_ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine',
  'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen',
  'eighteen', 'nineteen']
const EN_TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety']
const EN_GROUPS = ['', ' thousand', ' million', ' billion', ' trillion']

function enTriple(n) {
  const out = []
  const h = Math.floor(n / 100)
  const r = n % 100
  if (h > 0) out.push(`${EN_ONES[h]} hundred`)
  if (r > 0 && r < 20) out.push(EN_ONES[r])
  else if (r >= 20) {
    const t = Math.floor(r / 10)
    const u = r % 10
    out.push(u > 0 ? `${EN_TENS[t]}-${EN_ONES[u]}` : EN_TENS[t])
  }
  return out.join(' ')
}

export function numberToWordsEn(value) {
  const n = Math.round(Math.abs(Number(value) || 0))
  if (n === 0) return 'Zero Vietnamese dong.'
  const triples = []
  let rest = n
  while (rest > 0) { triples.push(rest % 1000); rest = Math.floor(rest / 1000) }
  const parts = []
  for (let i = triples.length - 1; i >= 0; i--) {
    if (triples[i] === 0) continue
    parts.push(enTriple(triples[i]) + (EN_GROUPS[i] || ''))
  }
  let text = parts.join(' ')
  text = text.charAt(0).toUpperCase() + text.slice(1)
  return `${Number(value) < 0 ? 'Negative ' + text.toLowerCase() : text} Vietnamese dong.`
}
