// src/lib/reportPngExport.js
const PAD_X = 3
const PAD_Y = 2
const LINE = 1.25
const BORDER = '#CBD5E1'
const FONT_STACK = '"Roboto","Segoe UI",Arial,"Helvetica Neue",sans-serif'
const MAX_PX = 30000

let probe = null
function measurer() {
  if (!probe) probe = document.createElement('canvas').getContext('2d')
  return probe
}

function saveBlobFile(blob, filename) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}

function resolveWidths(widths, totalPt) {
  const fixed = widths.reduce((s, w) => s + (typeof w === 'number' ? w : 0), 0)
  const stars = widths.filter(w => w === '*').length
  const each = stars > 0 ? Math.max(40, (totalPt - fixed) / stars) : 0
  return widths.map(w => (typeof w === 'number' ? w : each))
}

function flatten(node, bag) {
  if (node == null) return bag
  if (Array.isArray(node)) { node.forEach(n => flatten(n, bag)); return bag }
  if (node.stack) { flatten(node.stack, bag); return bag }
  bag.push(node)
  return bag
}

function nodesOf(cell) {
  if (cell.stack) return flatten(cell.stack, [])
  if (cell.text != null) return [cell]
  return []
}

/** Bản đồ ô bị ô phía trên gộp xuống — dùng để không kẻ ngang cắt ngang ô gộp. */
function spanCover(body) {
  const cover = body.map(row => row.map(() => false))
  body.forEach((row, r) => row.forEach((cell, i) => {
    const n = cell?.rowSpan || 1
    for (let k = r + 1; k < Math.min(r + n, body.length); k++) cover[k][i] = true
  }))
  return cover
}

function makeRenderer(scale) {
  const fontOf = (node) =>
    `${node.bold ? '700 ' : '400 '}${(node.fontSize || 8) * scale}px ${FONT_STACK}`

  const wrap = (text, node, maxW) => {
    const c = measurer()
    c.font = fontOf(node)
    const out = []
    const pushWord = (word) => {
      let cur = ''
      for (const ch of word) {
        if (c.measureText(cur + ch).width > maxW && cur) { out.push(cur); cur = ch }
        else cur += ch
      }
      return cur
    }
    for (const para of String(text ?? '').split('\n')) {
      if (para === '') { out.push(''); continue }
      let line = ''
      for (const word of para.split(/\s+/)) {
        const next = line ? line + ' ' + word : word
        if (c.measureText(next).width <= maxW) { line = next; continue }
        if (line) out.push(line)
        line = c.measureText(word).width > maxW ? pushWord(word) : word
      }
      out.push(line)
    }
    return out
  }

  const layoutCell = (cell, colW) => {
    const inner = (colW - PAD_X * 2) * scale
    const blocks = []
    let height = PAD_Y * 2 * scale
    for (const node of nodesOf(cell)) {
      if (node.columns) {
        const h = Math.max(...node.columns.map(c => c.fontSize || 8)) * LINE * scale
        blocks.push({ kind: 'columns', node, h })
        height += h
        continue
      }
      const lines = wrap(node.text, node, inner)
      const h = (node.fontSize || 8) * LINE * scale * lines.length
      blocks.push({ kind: 'text', node, lines, h })
      height += h
    }
    return { blocks, height: Math.max(height, 13 * scale) }
  }

  const drawCell = (c, cell, blocks, x, y, colW, rowH, fallbackAlign) => {
    if (cell.fillColor) {
      c.fillStyle = cell.fillColor
      c.fillRect(x, y, colW * scale, rowH)
    }
    let cy = y + PAD_Y * scale
    const left = x + PAD_X * scale
    const right = x + (colW - PAD_X) * scale
    for (const b of blocks) {
      if (b.kind === 'columns') {
        let edge = right
        for (let i = b.node.columns.length - 1; i >= 0; i--) {
          const n = b.node.columns[i]
          const text = String(n.text ?? '')
          c.font = fontOf(n)
          c.fillStyle = n.color || '#111'
          c.textAlign = 'right'
          c.textBaseline = 'top'
          c.fillText(text, edge, cy)
          edge -= c.measureText(text).width + (n.margin?.[0] || 0) * scale
        }
        cy += b.h
        continue
      }
      const n = b.node
      const align = n.alignment || cell.alignment || fallbackAlign || 'left'
      c.font = fontOf(n)
      c.fillStyle = n.color || '#111'
      c.textBaseline = 'top'
      const lineH = (n.fontSize || 8) * LINE * scale
      for (const line of b.lines) {
        if (align === 'right') { c.textAlign = 'right'; c.fillText(line, right, cy) }
        else if (align === 'center') { c.textAlign = 'center'; c.fillText(line, (left + right) / 2, cy) }
        else { c.textAlign = 'left'; c.fillText(line, left, cy) }
        cy += lineH
      }
    }
  }

  return { layoutCell, drawCell }
}

function plan(body, cols, scale) {
  const { layoutCell } = makeRenderer(scale)
  const grid = body.map(row => row.map((cell, i) => layoutCell(cell || {}, cols[i])))
  const spans = []
  const rowH = grid.map((cells, r) => {
    let h = 0
    cells.forEach((lay, i) => {
      const cell = body[r][i] || {}
      if (cell.rowSpan > 1) { spans.push({ r, n: cell.rowSpan, h: lay.height }); return }
      h = Math.max(h, lay.height)
    })
    return Math.max(h, 14 * scale)
  })
  for (const s of spans) {
    const end = Math.min(s.r + s.n, rowH.length)
    let got = 0
    for (let r = s.r; r < end; r++) got += rowH[r]
    if (got < s.h) rowH[end - 1] += s.h - got
  }
  return { grid, rowH, tableH: rowH.reduce((a, b) => a + b, 0) }
}

/**
 * Vẽ cả bảng thành MỘT ảnh dài: tiêu đề chỉ xuất hiện một lần, không có
 * khái niệm sang trang như PDF. Ảnh quá cao thì tự hạ độ phân giải để
 * không vượt giới hạn canvas của trình duyệt.
 */
export function renderTablePng({ title, subtitle, footer, body, widths, tableWidthPt = 802 }) {
  const cols = resolveWidths(widths, tableWidthPt)
  const tableW = cols.reduce((s, w) => s + w, 0)

  let scale = 2
  let laid = plan(body, cols, scale)
  if (laid.tableH + 120 * scale > MAX_PX) {
    scale = 1
    laid = plan(body, cols, scale)
  }
  const { grid, rowH, tableH } = laid
  if (tableH + 120 * scale > MAX_PX) {
    throw new Error('Báo cáo quá dài để xuất thành một ảnh — hãy thu hẹp khoảng ngày hoặc xuất PDF.')
  }

  const { drawCell } = makeRenderer(scale)
  const titleH = 22 * scale
  const subH = 16 * scale
  const marginX = 20 * scale
  const marginTop = 14 * scale

  const canvas = document.createElement('canvas')
  canvas.width = Math.ceil(tableW * scale + marginX * 2)
  canvas.height = Math.ceil(marginTop + titleH + subH + tableH + 32 * scale)
  const c = canvas.getContext('2d')
  c.fillStyle = '#FFFFFF'
  c.fillRect(0, 0, canvas.width, canvas.height)

  const midX = canvas.width / 2
  c.textBaseline = 'top'
  c.textAlign = 'center'
  c.fillStyle = '#111'
  c.font = `700 ${14 * scale}px ${FONT_STACK}`
  c.fillText(title, midX, marginTop)
  c.font = `400 ${10 * scale}px ${FONT_STACK}`
  c.fillText(subtitle, midX, marginTop + titleH)

  const top = marginTop + titleH + subH
  const x0 = marginX
  let y = top
  for (let r = 0; r < body.length; r++) {
    let x = x0
    for (let i = 0; i < cols.length; i++) {
      const cell = body[r][i] || {}
      const span = cell.rowSpan > 1 ? cell.rowSpan : 1
      let h = 0
      for (let k = r; k < Math.min(r + span, rowH.length); k++) h += rowH[k]
      drawCell(c, cell, grid[r][i].blocks, x, y, cols[i], h, r === 0 ? 'center' : null)
      x += cols[i] * scale
    }
    y += rowH[r]
  }

  const cover = spanCover(body)
  c.strokeStyle = BORDER
  c.lineWidth = Math.max(1, 0.5 * scale)

  let gy = top
  for (let r = 0; r <= body.length; r++) {
    const edge = Math.round(gy) + 0.5
    let x = x0
    for (let i = 0; i < cols.length; i++) {
      const w = cols[i] * scale
      const inside = r > 0 && r < body.length && cover[r][i]
      if (!inside) {
        c.beginPath()
        c.moveTo(x, edge)
        c.lineTo(x + w, edge)
        c.stroke()
      }
      x += w
    }
    if (r < body.length) gy += rowH[r]
  }

  let gx = x0
  for (let i = 0; i <= cols.length; i++) {
    const edge = Math.round(gx) + 0.5
    c.beginPath()
    c.moveTo(edge, top)
    c.lineTo(edge, top + tableH)
    c.stroke()
    if (i < cols.length) gx += cols[i] * scale
  }

  c.textAlign = 'center'
  c.fillStyle = '#666'
  c.font = `400 ${7 * scale}px ${FONT_STACK}`
  c.fillText(footer, midX, top + tableH + 9 * scale)

  return canvas
}

export async function downloadTablePng(model, filename) {
  const canvas = renderTablePng(model)
  const blob = await new Promise(res => canvas.toBlob(res, 'image/png'))
  if (!blob) throw new Error('Không tạo được ảnh PNG')
  saveBlobFile(blob, filename)
  return blob
}
