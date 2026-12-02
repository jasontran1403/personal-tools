// src/lib/pdfTextLines.js

/**
 * Trích các DÒNG chữ của một trang PDF kèm kiểu dáng đủ để vẽ lại giống hệt.
 *
 * Vì sao gom theo dòng chứ không theo từng mẩu chữ pdf.js trả về: một dòng
 * như "Do ông (bà): ; Chức vụ:" thường bị cắt thành nhiều mẩu rời. Sửa từng
 * mẩu thì chèn thêm tên vào sẽ đè lên mẩu kế bên. Lấy cả dòng làm một đơn vị
 * thì vẽ lại toàn dòng, phần phía sau tự dịch sang — đúng như gõ trong Word.
 *
 * Màu chữ không đọc từ cấu trúc PDF (phải bóc operator list, rất dài dòng) mà
 * lấy từ chính ảnh đã render: điểm ảnh tối nhất trong khung dòng chính là màu
 * nét chữ. Cách này đúng cho cả chữ đen lẫn chữ màu.
 */

/** Một canvas đo chữ dùng chung, khỏi tạo mới mỗi lần đo. */
let probeCtx = null
function measurer() {
  if (!probeCtx) probeCtx = document.createElement('canvas').getContext('2d')
  return probeCtx
}

const SAME_LINE_PX = 2.5      // chênh lệch baseline còn coi là cùng dòng
const SPACE_RATIO = 0.22      // khoảng hở tính theo cỡ chữ thì chèn dấu cách

export function extractLines(pdfjs, textContent, viewport, imageData, page) {
  const raw = []
  for (const it of textContent.items) {
    if (!it.str || !it.str.length) continue
    const tx = pdfjs.Util.transform(viewport.transform, it.transform)
    const fontSize = Math.hypot(tx[2], tx[3])
    if (!fontSize) continue
    raw.push({
      str: it.str,
      x: tx[4],
      baseline: tx[5],
      w: (it.width || 0) * viewport.scale,
      fontSize,
      fontName: it.fontName,
    })
  }
  raw.sort((a, b) => (a.baseline - b.baseline) || (a.x - b.x))

  const lines = []
  let cur = null
  for (const r of raw) {
    if (cur && Math.abs(r.baseline - cur.baseline) <= SAME_LINE_PX && r.x >= cur.x - 1) {
      const gap = r.x - (cur.x + cur.w)
      if (gap > cur.fontSize * SPACE_RATIO && !/\s$/.test(cur.str) && !/^\s/.test(r.str)) cur.str += ' '
      cur.str += r.str
      cur.w = Math.max(cur.w, r.x + r.w - cur.x)
      cur.fontSize = Math.max(cur.fontSize, r.fontSize)
      continue
    }
    cur = { ...r }
    lines.push(cur)
  }

  return lines
    .filter(l => l.str.trim().length > 0)
    .map((l, i) => {
      const style = describeFont(textContent.styles?.[l.fontName], realFontName(page, l.fontName))
      const top = l.baseline - l.fontSize * 0.82
      const height = l.fontSize * 1.18
      const width = Math.max(l.w, 1)
      const line = {
        id: i,
        str: l.str,
        x: l.x,
        y: top,
        w: width,
        h: height,
        baseline: l.baseline,
        fontSize: l.fontSize,
        ...style,
        color: darkestColor(imageData, l.x, top, width, height),
      }
      return calibrate(line)
    })
}

function realFontName(page, fontName) {
  try {
    const obj = page.commonObjs.get(fontName)
    return obj?.name || obj?.fallbackName || ''
  } catch {
    return ''
  }
}

function describeFont(style, realName) {
  const name = `${realName || ''} ${style?.fontFamily || ''}`.toLowerCase()
  const serif = /times|roman|georgia|garamond|minion|cambria|book|serif/.test(name)
    && !/sans/.test(name)
  const mono = /courier|mono|consol/.test(name)
  return {
    family: mono ? 'ui-monospace, "Courier New", monospace'
      : serif ? '"Times New Roman", Times, serif'
        : 'Arial, Helvetica, sans-serif',
    bold: /bold|black|heavy|semib/.test(name),
    italic: /italic|oblique/.test(name),
  }
}

/** Điểm ảnh tối nhất trong khung — chính là màu nét chữ. */
function darkestColor(imageData, x, y, w, h) {
  if (!imageData) return '#000000'
  const { data, width, height } = imageData
  const x0 = Math.max(0, Math.floor(x))
  const y0 = Math.max(0, Math.floor(y))
  const x1 = Math.min(width - 1, Math.ceil(x + w))
  const y1 = Math.min(height - 1, Math.ceil(y + h))
  let best = null
  let bestLum = 255
  for (let py = y0; py <= y1; py++) {
    for (let px = x0; px <= x1; px++) {
      const i = (py * width + px) * 4
      if (data[i + 3] < 128) continue
      const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]
      if (lum < bestLum) { bestLum = lum; best = [data[i], data[i + 1], data[i + 2]] }
    }
  }
  if (!best || bestLum > 190) return '#000000'
  // Nét chữ bị khử răng cưa nên điểm tối nhất vẫn có thể là xám đậm; để
  // nguyên thì dòng vừa sửa trông nhạt hơn hẳn các dòng xung quanh.
  const sat = Math.max(...best) - Math.min(...best)
  if (sat < 40 && bestLum < 110) return '#000000'
  return '#' + best.map(v => v.toString(16).padStart(2, '0')).join('')
}

const FAMILIES = [
  '"Times New Roman", Times, serif',
  'Arial, Helvetica, sans-serif',
  '"Courier New", ui-monospace, monospace',
]

/**
 * Tên font trong PDF nhiều khi chỉ là "ABCDEF+Subset" nên đoán theo tên không
 * đáng tin, mà đoán sai thì dòng vừa sửa trông khác hẳn các dòng còn lại.
 *
 * Nhưng PDF đã cho sẵn một thước đo: bề ngang THẬT mà dòng chữ cũ chiếm. Thử
 * đo lại đúng chuỗi đó bằng từng họ font rồi chọn họ cho bề ngang sát nhất,
 * sau đó tinh chỉnh cỡ chữ cho khớp hẳn. Nhờ vậy chữ mới nằm đúng mạch với
 * chữ cũ, kể cả khi tên font không nói lên điều gì.
 */
function calibrate(line) {
  if (!line.str || line.str.trim().length < 4 || line.w < 8) return line
  const probe = measurer()
  const candidates = [line.family, ...FAMILIES.filter(f => f !== line.family)]

  let best = null
  for (const family of candidates) {
    probe.font = cssFont({ ...line, family }, line.fontSize)
    const w = probe.measureText(line.str).width
    if (!w) continue
    const err = Math.abs(w - line.w) / line.w
    if (!best || err < best.err) best = { family, w, err }
  }
  if (!best) return line

  // Lệch quá nửa thì có thể chuỗi pdf.js ghép lại không khớp bề ngang đã
  // tính — giữ nguyên còn hơn phóng đại cỡ chữ cho sai thêm.
  const ratio = line.w / best.w
  const fontSize = (ratio > 0.75 && ratio < 1.33) ? line.fontSize * ratio : line.fontSize
  return { ...line, family: best.family, fontSize }
}

export function cssFont(line, sizePx) {
  const size = sizePx ?? line.fontSize
  return `${line.italic ? 'italic ' : ''}${line.bold ? '700 ' : '400 '}${size}px ${line.family}`
}

/**
 * Vẽ chuỗi mới ra canvas trong suốt, phóng SS lần cho nét mịn rồi nhúng vào
 * PDF dưới dạng ảnh PNG. Nhúng font Unicode vào PDF cần thư viện fontkit và
 * một file .ttf có dấu tiếng Việt; vẽ thành ảnh thì dùng luôn font của máy,
 * không thêm phụ thuộc và không lo thiếu glyph.
 */
export function renderTextCanvas(line, text, ss = 6) {
  const probe = measurer()
  probe.font = cssFont(line, line.fontSize * ss)
  const w = Math.max(1, Math.ceil(probe.measureText(text).width));
  const ascent = line.fontSize * 0.82 * ss
  const h = Math.ceil(line.fontSize * 1.18 * ss)

  const canvas = document.createElement('canvas')
  canvas.width = w + 2
  canvas.height = h
  const ctx = canvas.getContext('2d')
  ctx.font = cssFont(line, line.fontSize * ss)
  ctx.fillStyle = line.color || '#000000'
  ctx.textBaseline = 'alphabetic'
  ctx.fillText(text, 1, ascent)
  return { canvas, width: (w + 2) / ss, height: h / ss }
}

export function measureText(line, text) {
  const probe = measurer()
  probe.font = cssFont(line, line.fontSize)
  return probe.measureText(text).width
}
