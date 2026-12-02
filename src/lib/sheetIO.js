import * as XLSX from 'xlsx-js-style'
import { colToLetter, cellKey, addressOf, Engine, formatValue, isError } from './formulaEngine'

/**
 * Đọc / ghi bảng tính.
 *
 * Dùng xlsx-js-style thay vì gói `xlsx` cộng đồng: bản gốc ĐỌC được định dạng
 * ô nhưng khi GHI thì vứt hết đi, nên người dùng tô màu, in đậm rồi lưu lại là
 * mất sạch. xlsx-js-style là bản fork MIT giữ nguyên style lúc ghi.
 *
 * Mô hình dữ liệu trong bộ nhớ — cố ý phẳng để React so sánh nhanh:
 *   sheet = { name, rows, cols, cells: { 'r,c': { v, s } }, colWidths: { c: px }, rowHeights: { r: px } }
 *   v = chuỗi người dùng gõ (bắt đầu bằng '=' là công thức)
 *   s = { bold, italic, underline, align, valign, color, bg, font, fontSize, numFmt, wrap }
 */

export const DEFAULT_ROWS = 60
export const DEFAULT_COLS = 20
export const DEFAULT_COL_WIDTH = 112
export const DEFAULT_ROW_HEIGHT = 30

/** Dài hơn ngần này thì ô xuống dòng thay vì bị cắt cụt */
export const WRAP_CHARS = 60

const MIN_COL_WIDTH = 64
const MAX_COL_WIDTH = 420
const COL_PADDING = 18
const WRAP_LINE_H = 18
const WRAP_PAD_Y = 12
const GRID_FONT_FAMILY =
  'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif'
const GRID_FONT_SIZE = 14

export const emptySheet = (name = 'Trang 1') => ({
  name,
  rows: DEFAULT_ROWS,
  cols: DEFAULT_COLS,
  cells: {},
  colWidths: {},
  rowHeights: {},
  merges: [],
  freeze: { rows: 0, cols: 0 },
})

// ════════════════════════════════════════════════════════════════
// Đọc
// ════════════════════════════════════════════════════════════════

/** @returns [{ name, rows, cols, cells, colWidths, rowHeights }] */
export function readWorkbook(arrayBuffer, ext = 'xlsx') {
  const wb = XLSX.read(arrayBuffer, {
    type: 'array',
    cellStyles: true,
    cellFormula: true,
    cellNF: true,
    cellDates: true,
    // CSV do Excel Việt Nam xuất ra hay là UTF-8 có BOM; SheetJS tự nhận BOM,
    // còn windows-1258 thì phải chỉ định — hiếm nên chấp nhận đọc UTF-8.
    codepage: ext === 'csv' || ext === 'tsv' ? 65001 : undefined,
  })

  return wb.SheetNames.map(name => readSheet(wb.Sheets[name], name))
}

function readSheet(ws, name) {
  const ref = ws['!ref'] || 'A1'
  const range = XLSX.utils.decode_range(ref)

  const cells = {}
  for (let r = range.s.r; r <= range.e.r; r++) {
    for (let c = range.s.c; c <= range.e.c; c++) {
      const addr = XLSX.utils.encode_cell({ r, c })
      const cell = ws[addr]
      if (!cell) continue

      const v = rawOf(cell)
      const s = styleOf(cell)
      if (v === '' && !s) continue

      cells[cellKey(r, c)] = s ? { v, s } : { v }
    }
  }

  const colWidths = {}
  ;(ws['!cols'] || []).forEach((col, i) => {
    // SheetJS đo cột bằng "ký tự"; ~7px một ký tự là tỉ lệ khớp mắt thường nhất
    if (col?.wpx) colWidths[i] = Math.round(col.wpx)
    else if (col?.wch) colWidths[i] = Math.round(col.wch * 7 + 12)
  })

  const rowHeights = {}
  ;(ws['!rows'] || []).forEach((row, i) => {
    if (row?.hpx) rowHeights[i] = Math.round(row.hpx)
    else if (row?.hpt) rowHeights[i] = Math.round(row.hpt * 4 / 3)
  })

  const merges = (ws['!merges'] || []).map(m => ({
    r1: m.s.r, c1: m.s.c, r2: m.e.r, c2: m.e.c,
  }))

  const sheet = {
    name,
    // Chừa sẵn vài dòng/cột trống để gõ tiếp mà không phải bấm "thêm dòng"
    rows: Math.max(DEFAULT_ROWS, range.e.r + 8),
    cols: Math.max(DEFAULT_COLS, range.e.c + 4),
    cells,
    colWidths,
    rowHeights,
    merges,
    freeze: { rows: 0, cols: 0 },
  }

  return prepareImportedSheet(sheet)
}

/** Ô trong file → chuỗi thô như người dùng đã gõ */
function rawOf(cell) {
  if (cell.f) return '=' + cell.f
  if (cell.v == null) return ''
  if (cell.t === 'd' && cell.v instanceof Date) {
    return cell.v.toISOString().slice(0, 10)
  }
  if (cell.t === 'b') return cell.v ? 'TRUE' : 'FALSE'
  return String(cell.v)
}

/** Style của SheetJS → mô hình gọn của mình. Trả null nếu ô không có định dạng. */
function styleOf(cell) {
  const s = cell.s
  if (!s) return null

  const out = {}
  if (s.font?.bold)      out.bold = true
  if (s.font?.italic)    out.italic = true
  if (s.font?.underline) out.underline = true
  if (s.font?.sz)        out.fontSize = s.font.sz
  if (s.font?.name)      out.font = s.font.name
  if (s.font?.color?.rgb) out.color = '#' + String(s.font.color.rgb).slice(-6)

  // fgColor chứ không phải bgColor: với pattern "solid" thì SheetJS đặt màu nền
  // vào fgColor — đây là chỗ rất dễ nhầm khiến nền luôn ra trắng.
  if (s.fill?.fgColor?.rgb) {
    const rgb = String(s.fill.fgColor.rgb).slice(-6)
    if (rgb.toUpperCase() !== 'FFFFFF') out.bg = '#' + rgb
  }

  if (s.alignment?.horizontal) out.align = s.alignment.horizontal
  if (s.alignment?.vertical) out.valign = s.alignment.vertical === 'middle' ? 'center' : s.alignment.vertical
  if (s.alignment?.wrapText) out.wrap = true

  const b = s.border
  if (b) {
    const edges = {}
    if (b.top?.style)    edges.t = true
    if (b.bottom?.style) edges.b = true
    if (b.left?.style)   edges.l = true
    if (b.right?.style)  edges.r = true
    if (Object.keys(edges).length) out.border = edges
  }

  const z = s.numFmt ? String(s.numFmt) : ''
  if (/%/.test(z)) out.numFmt = 'percent'
  else if (/[₫]|"?\s*vn[dđ]/i.test(z)) out.numFmt = 'currency'
  else if (/#,##0/.test(z) && !/0\.0/.test(z)) out.numFmt = 'money'
  else if (/#,##0/.test(z)) out.numFmt = 'number'

  return Object.keys(out).length ? out : null
}

// ════════════════════════════════════════════════════════════════
// Chuẩn hóa file vừa mở: định dạng số, xuống dòng, auto-fit
// ════════════════════════════════════════════════════════════════

/**
 * Chạy ngay sau khi đọc file: đoán cột tiền → format kiểu Việt Nam, bật xuống
 * dòng cho ô quá dài, rồi co giãn cột / dòng vừa đúng nội dung. Mục đích là mở
 * file lên đọc được ngay, không phải kéo từng cột.
 */
export function prepareImportedSheet(sheet) {
  applyMoneyFormats(sheet)
  applyWrapFlags(sheet)
  autoFit(sheet)
  return sheet
}

const MONEY_PHRASES = [
  'so tien', 'thanh tien', 'tong tien', 'tong so tien', 'tong cong', 'tong so',
  'don gia', 'so du', 'ghi no', 'ghi co', 'phat sinh', 'du no', 'du co',
  'thanh toan', 'cong no', 'doanh thu', 'doanh so', 'chi phi', 'gia tri',
  'gia ban', 'gia mua', 'gia ve', 'tien te', 'chiet khau', 'le phi', 'phu thu',
  'amount', 'balance', 'debit', 'credit', 'total', 'subtotal', 'unit price',
  'opening balance', 'closing balance',
]

const MONEY_WORDS = new Set([
  'tien', 'thue', 'phi', 'luong', 'gia', 'no', 'co', 'vat', 'von', 'lai', 'lo',
  'amount', 'balance', 'debit', 'credit', 'total', 'sum', 'money', 'value',
  'price', 'cost', 'fee', 'tax',
])

function normVi(s) {
  return String(s ?? '')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
}

function isMoneyLabel(text) {
  const n = normVi(text).replace(/[:*]+$/, '')
  if (!n) return false
  if (MONEY_PHRASES.some(p => n.includes(p))) return true
  return n.split(/[^a-z0-9]+/).filter(Boolean).some(w => MONEY_WORDS.has(w))
}

const NUMERIC_RE = /^-?\d+(\.\d+)?$/

/** Ô là SỐ thật sự — "0782273.00006" hay "0901234567" là mã, không phải số */
function numericRaw(raw) {
  const t = String(raw ?? '').trim()
  if (!t || !NUMERIC_RE.test(t)) return null
  if (/^-?0\d/.test(t)) return null
  const n = Number(t)
  return Number.isFinite(n) ? n : null
}

function isTextRaw(raw) {
  const t = String(raw ?? '').trim()
  if (!t) return false
  if (t.startsWith('=')) return false
  return numericRaw(t) === null
}

/**
 * Gán numFmt 'money' cho ô số nằm dưới (hoặc bên phải) một nhãn kiểu tiền.
 *
 * Hai luật, đúng với cả bảng dọc lẫn cặp "nhãn — giá trị" nằm ngang:
 *   1. nhãn gần nhất PHÍA TRÊN trong cùng cột  ("Số tiền ghi nợ" → cả cột)
 *   2. nhãn gần nhất BÊN TRÁI trong cùng dòng  ("Số dư đầu kỳ: 3.734.922")
 * Ô đã có định dạng số sẵn trong file thì giữ nguyên, không đè.
 */
function applyMoneyFormats(sheet) {
  const { cells } = sheet
  const textRowsByCol = new Map()
  const coords = []

  for (const key of Object.keys(cells)) {
    const [r, c] = key.split(',').map(Number)
    coords.push([r, c, key])
    if (isTextRaw(cells[key]?.v)) {
      if (!textRowsByCol.has(c)) textRowsByCol.set(c, [])
      textRowsByCol.get(c).push(r)
    }
  }
  for (const list of textRowsByCol.values()) list.sort((a, b) => a - b)

  const labelAbove = (r, c) => {
    const list = textRowsByCol.get(c)
    if (!list) return null
    let lo = 0, hi = list.length - 1, found = -1
    while (lo <= hi) {
      const mid = (lo + hi) >> 1
      if (list[mid] < r) { found = list[mid]; lo = mid + 1 } else hi = mid - 1
    }
    return found < 0 ? null : cells[cellKey(found, c)]?.v
  }

  const labelLeft = (r, c) => {
    for (let cc = c - 1; cc >= Math.max(0, c - 3); cc--) {
      const v = cells[cellKey(r, cc)]?.v
      if (v == null || String(v).trim() === '') continue
      return isTextRaw(v) ? v : null
    }
    return null
  }

  for (const [r, c, key] of coords) {
    const cell = cells[key]
    if (!cell) continue
    if (cell.s?.numFmt) continue
    if (numericRaw(cell.v) === null) continue

    if (isMoneyLabel(labelAbove(r, c)) || isMoneyLabel(labelLeft(r, c))) {
      cells[key] = { ...cell, s: { ...(cell.s || {}), numFmt: 'money' } }
    }
  }
}

/**
 * Ô nào dài hơn WRAP_CHARS ký tự thì xuống dòng thay vì bị cắt cụt — áp cho
 * mọi cột nên cột "Mô tả", "Diễn giải" hay địa chỉ dài đều đọc được trọn vẹn.
 */
function applyWrapFlags(sheet) {
  const { cells } = sheet
  for (const key of Object.keys(cells)) {
    const cell = cells[key]
    const raw = String(cell?.v ?? '')
    if (!raw || raw.startsWith('=')) continue
    if (cell.s?.wrap) continue
    if (raw.length <= WRAP_CHARS) continue
    cells[key] = { ...cell, s: { ...(cell.s || {}), wrap: true } }
  }
}

let __measureCtx
function measureCtx() {
  if (__measureCtx !== undefined) return __measureCtx
  try {
    __measureCtx = document.createElement('canvas').getContext('2d') || null
  } catch {
    __measureCtx = null
  }
  return __measureCtx
}

function textWidth(text, style) {
  const t = String(text ?? '')
  if (!t) return 0
  const size = style?.fontSize || GRID_FONT_SIZE
  const ctx = measureCtx()
  if (!ctx) return t.length * size * 0.58
  ctx.font = `${style?.italic ? 'italic ' : ''}${style?.bold ? '700 ' : '400 '}${size}px ${style?.font ? `"${style.font}", ` : ''}${GRID_FONT_FAMILY}`
  return ctx.measureText(t).width
}

/** Đếm số dòng khi ô rộng `maxWidth` phải xuống hàng — mô phỏng break-words */
function countWrappedLines(text, maxWidth, style) {
  const limit = Math.max(24, maxWidth)
  let lines = 0

  for (const para of String(text ?? '').split('\n')) {
    const tokens = para.split(/(\s+)/)
    let cur = ''
    let n = 1
    for (const tok of tokens) {
      if (!tok) continue
      const w = textWidth(tok, style)
      if (w > limit) {
        if (cur.trim()) { n++; cur = '' }
        n += Math.ceil(w / limit) - 1
        continue
      }
      const next = cur + tok
      if (cur && textWidth(next, style) > limit) {
        n++
        cur = tok.trimStart()
      } else {
        cur = next
      }
    }
    lines += n
  }
  return Math.max(1, lines)
}

/**
 * Co giãn cột vừa nội dung, rồi nới chiều cao những dòng có ô xuống hàng.
 * Cột rộng tối đa MAX_COL_WIDTH để một ô mô tả dài không đẩy cả bảng ra ngoài.
 */
export function autoFit(sheet) {
  const engine = new Engine((r, c) => sheet.cells[cellKey(r, c)]?.v ?? null)
  const entries = []

  for (const key of Object.keys(sheet.cells)) {
    const [r, c] = key.split(',').map(Number)
    const st = sheet.cells[key]?.s || {}
    const value = engine.value(r, c)
    if (isError(value)) continue
    const text = formatValue(value, st.numFmt)
    if (!text) continue
    entries.push({ r, c, st, text })
  }
  if (!entries.length) return sheet

  const widths = {}
  for (const e of entries) {
    const w = textWidth(e.text, e.st) + COL_PADDING
    if (!widths[e.c] || w > widths[e.c]) widths[e.c] = w
  }

  const colWidths = { ...sheet.colWidths }
  for (const c of Object.keys(widths)) {
    colWidths[c] = Math.round(Math.min(MAX_COL_WIDTH, Math.max(MIN_COL_WIDTH, widths[c])))
  }
  sheet.colWidths = colWidths

  const rowHeights = { ...sheet.rowHeights }
  for (const e of entries) {
    if (!e.st.wrap) continue
    const inner = (colWidths[e.c] || DEFAULT_COL_WIDTH) - COL_PADDING
    const lines = countWrappedLines(e.text, inner, e.st)
    if (lines <= 1) continue
    const h = Math.max(DEFAULT_ROW_HEIGHT, lines * WRAP_LINE_H + WRAP_PAD_Y)
    if (!rowHeights[e.r] || h > rowHeights[e.r]) rowHeights[e.r] = h
  }
  sheet.rowHeights = rowHeights

  return sheet
}


/**
 * Chỉ nới chiều cao của những dòng được nêu, giữ nguyên độ rộng cột. Dùng khi
 * bật xuống dòng cho một vùng: chữ đã ngắt dòng rồi nhưng dòng vẫn cao 24px
 * nên phần sau bị cắt, nhìn như wrap không chạy.
 */
export function autoFitRows(sheet, rowList) {
  const want = new Set(rowList)
  if (!want.size) return sheet
  const engine = new Engine((r, c) => sheet.cells[cellKey(r, c)]?.v ?? null)
  const rowHeights = { ...sheet.rowHeights }

  for (const r of want) rowHeights[r] = DEFAULT_ROW_HEIGHT

  for (const key of Object.keys(sheet.cells)) {
    const [r, c] = key.split(',').map(Number)
    if (!want.has(r)) continue
    const st = sheet.cells[key]?.s || {}
    if (!st.wrap) continue
    const value = engine.value(r, c)
    if (isError(value)) continue
    const text = formatValue(value, st.numFmt)
    if (!text) continue
    const inner = (sheet.colWidths?.[c] || DEFAULT_COL_WIDTH) - COL_PADDING
    const lines = countWrappedLines(text, inner, st)
    if (lines <= 1) continue
    const h = Math.max(DEFAULT_ROW_HEIGHT, lines * WRAP_LINE_H + WRAP_PAD_Y)
    if (h > rowHeights[r]) rowHeights[r] = h
  }

  for (const r of want) if (rowHeights[r] === DEFAULT_ROW_HEIGHT) delete rowHeights[r]

  return { ...sheet, rowHeights }
}

// ════════════════════════════════════════════════════════════════
// Ghi
// ════════════════════════════════════════════════════════════════

/**
 * Xuất ra .xlsx, GIỮ NGUYÊN công thức và định dạng.
 *
 * Công thức được ghi lại dưới dạng công thức (không phải kết quả) để file mở
 * bằng Excel vẫn tính lại được — nhưng đồng thời ghi kèm giá trị đã tính, vì
 * Excel/LibreOffice hiện ô trống cho tới lần tính lại đầu tiên nếu thiếu nó.
 */
export function writeWorkbook(sheets) {
  const wb = XLSX.utils.book_new()

  for (const sheet of sheets) {
    const engine = new Engine((r, c) => sheet.cells[cellKey(r, c)]?.v ?? null)
    const ws = {}
    let maxR = 0, maxC = 0

    for (const [key, cell] of Object.entries(sheet.cells)) {
      if (cell?.v == null || cell.v === '') {
        if (!cell?.s) continue
      }
      const [r, c] = key.split(',').map(Number)
      maxR = Math.max(maxR, r)
      maxC = Math.max(maxC, c)

      const addr = XLSX.utils.encode_cell({ r, c })
      ws[addr] = toXlsxCell(cell, engine, r, c)
    }

    for (const m of sheet.merges || []) {
      maxR = Math.max(maxR, m.r2)
      maxC = Math.max(maxC, m.c2)
    }

    ws['!ref'] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: maxR, c: maxC } })

    if (sheet.merges?.length) {
      ws['!merges'] = sheet.merges.map(m => ({
        s: { r: m.r1, c: m.c1 }, e: { r: m.r2, c: m.c2 },
      }))
    }
    ws['!cols'] = Array.from({ length: maxC + 1 }, (_, i) => ({
      wpx: sheet.colWidths[i] || DEFAULT_COL_WIDTH,
    }))

    const rowHeights = sheet.rowHeights || {}
    if (Object.keys(rowHeights).length) {
      ws['!rows'] = Array.from({ length: maxR + 1 }, (_, i) =>
        rowHeights[i] ? { hpx: rowHeights[i] } : undefined
      )
    }

    // Excel giới hạn tên trang 31 ký tự và cấm : \\ / ? * [ ]
    const safeName = (sheet.name || 'Trang').replace(/[:\\/?*[\]]/g, '').slice(0, 31) || 'Trang'
    XLSX.utils.book_append_sheet(wb, ws, safeName)
  }

  const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array', cellStyles: true })
  return new Blob([out], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  })
}

function toXlsxCell(cell, engine, r, c) {
  const raw = cell.v ?? ''
  const out = {}

  if (typeof raw === 'string' && raw.startsWith('=')) {
    out.f = raw.slice(1)
    const computed = engine.value(r, c)
    if (!isError(computed) && computed !== '') {
      out.v = computed
      out.t = typeof computed === 'number' ? 'n' : typeof computed === 'boolean' ? 'b' : 's'
    } else {
      out.v = ''
      out.t = 's'
    }
  } else {
    const computed = engine.value(r, c)
    out.v = computed === '' ? '' : computed
    out.t = typeof computed === 'number' ? 'n' : typeof computed === 'boolean' ? 'b' : 's'
  }

  const s = cell.s
  if (s) {
    out.s = {}
    if (s.bold || s.italic || s.underline || s.color || s.fontSize || s.font) {
      out.s.font = {}
      if (s.bold)      out.s.font.bold = true
      if (s.italic)    out.s.font.italic = true
      if (s.underline) out.s.font.underline = true
      if (s.fontSize)  out.s.font.sz = s.fontSize
      if (s.font)      out.s.font.name = s.font
      if (s.color)     out.s.font.color = { rgb: s.color.replace('#', '').toUpperCase() }
    }
    if (s.bg) {
      // patternType phải là "solid", thiếu nó thì Excel bỏ qua màu nền
      out.s.fill = { patternType: 'solid', fgColor: { rgb: s.bg.replace('#', '').toUpperCase() } }
    }
    if (s.align || s.valign || s.wrap) {
      out.s.alignment = {}
      if (s.align) out.s.alignment.horizontal = s.align
      if (s.wrap) out.s.alignment.wrapText = true
      if (s.valign) out.s.alignment.vertical = s.valign === 'center' ? 'middle' : s.valign
      else if (s.wrap) out.s.alignment.vertical = 'top'
    }
    if (s.border) {
      const line = { style: 'thin', color: { rgb: 'FF9CA3AF' } }
      out.s.border = {}
      if (s.border.t) out.s.border.top = line
      if (s.border.b) out.s.border.bottom = line
      if (s.border.l) out.s.border.left = line
      if (s.border.r) out.s.border.right = line
    }
    if (s.numFmt === 'percent')  out.z = '0.00%'
    if (s.numFmt === 'currency') out.z = '#,##0" ₫"'
    if (s.numFmt === 'money')    out.z = '#,##0'
    if (s.numFmt === 'number')   out.z = '#,##0.##'
  }
  return out
}

/**
 * Xuất CSV — chỉ GIÁ TRỊ, không công thức và không định dạng.
 * Đó là giới hạn của chính định dạng CSV chứ không phải thiếu sót; giao diện
 * nói rõ điều này trước khi người dùng bấm xuất.
 */
export function writeCsv(sheet) {
  const engine = new Engine((r, c) => sheet.cells[cellKey(r, c)]?.v ?? null)

  let maxR = -1, maxC = -1
  for (const key of Object.keys(sheet.cells)) {
    const [r, c] = key.split(',').map(Number)
    if (sheet.cells[key]?.v !== '' && sheet.cells[key]?.v != null) {
      maxR = Math.max(maxR, r)
      maxC = Math.max(maxC, c)
    }
  }
  if (maxR < 0) return new Blob([''], { type: 'text/csv;charset=utf-8' })

  const lines = []
  for (let r = 0; r <= maxR; r++) {
    const row = []
    for (let c = 0; c <= maxC; c++) {
      const cell = sheet.cells[cellKey(r, c)]
      const value = engine.value(r, c)
      row.push(escapeCsv(formatValue(value, cell?.s?.numFmt)))
    }
    lines.push(row.join(','))
  }

  return new Blob([UTF8_BOM + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' })
}

/** Thiếu BOM thì Excel trên Windows mở CSV tiếng Việt ra toàn ký tự lỗi */
const UTF8_BOM = String.fromCharCode(0xFEFF)

const escapeCsv = s => {
  const t = String(s ?? '')
  return /[",\r\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t
}

// ════════════════════════════════════════════════════════════════
// Tiện ích
// ════════════════════════════════════════════════════════════════

export { colToLetter, cellKey, addressOf }

/** Nhãn ô để hiện trên thanh công thức ("B7") đến từ formulaEngine — xem ở trên */

/**
 * Dán dữ liệu từ clipboard. Excel và Google Sheets đều đặt bảng vào clipboard
 * dưới dạng TSV, nên tách theo tab là đủ cho cả hai.
 */
export function parseClipboardTable(text) {
  return text
    .replace(/\r\n?/g, '\n')
    .replace(/\n$/, '')
    .split('\n')
    .map(line => line.split('\t'))
}