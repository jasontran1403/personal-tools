/**
 * ── debtChartData — 2026-12-18 ────────────────────────────────────────────
 * Helper THUẦN (không phụ thuộc React) phục vụ chart ở trang Công nợ.
 *
 * Quy tắc LUÔN hiển thị 12 điểm:
 *   • Khoảng chọn ≤ 12 ngày           → 12 điểm, mỗi điểm 1 NGÀY (kết thúc ở ngày `to`).
 *   • Khoảng chọn ≤ 1 năm (theo tháng) → 12 điểm, mỗi điểm 1 THÁNG (kết thúc ở tháng `to`).
 *   • Khoảng chọn > 1 năm              → chia đều span thành 12 điểm bằng nhau.
 *
 * So sánh năm trước: dịch NĂM của cả 2 đầu khoảng sang năm được chọn (giữ
 * nguyên ngày/tháng + độ dài span) rồi chia bucket y hệt, ghép theo chỉ số.
 *
 * aggregate(): gom Tổng tiền vé bán / Tổng phí xuất vé / Tổng số vé bán cho
 * mỗi bucket. Hàm `ticketSums(t, b)` được TRUYỀN TỪ NGOÀI để tái dùng đúng
 * logic quy đổi tiền (VND/USD) của CustomersTab, không nhân bản ở đây.
 */

const DAY = 86400000

function startOfDay(ms) { const d = new Date(ms); d.setHours(0, 0, 0, 0); return d.getTime() }
function endOfDay(ms)   { const d = new Date(ms); d.setHours(23, 59, 59, 999); return d.getTime() }
function startOfMonth(ms) { const d = new Date(ms); d.setDate(1); d.setHours(0, 0, 0, 0); return d.getTime() }
function endOfMonth(ms)   { const d = new Date(ms); d.setMonth(d.getMonth() + 1, 1); d.setHours(0, 0, 0, 0); return d.getTime() - 1 }
function addMonths(ms, n) { const d = new Date(ms); d.setMonth(d.getMonth() + n); return d.getTime() }
function pad2(n) { return String(n).padStart(2, '0') }

/** Parse "YYYY-MM-DD" → ms (đầu/cuối ngày). null nếu rỗng/không hợp lệ. */
export function isoToMs(iso, end = false) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || '')
  if (!m) return null
  return end
    ? new Date(+m[1], +m[2] - 1, +m[3], 23, 59, 59, 999).getTime()
    : new Date(+m[1], +m[2] - 1, +m[3], 0, 0, 0, 0).getTime()
}

/**
 * Khung thời gian cho chart từ `range` ({from,to} ISO). Nếu thiếu:
 *   - Có dữ liệu → [min saleDate, max saleDate] của bookings.
 *   - Không có  → 12 tháng gần nhất tính tới hôm nay.
 */
export function windowFromRange(range, bookings = []) {
  const fromMs = isoToMs(range?.from, false)
  const toMs = isoToMs(range?.to, true)
  if (fromMs != null && toMs != null) return { startMs: fromMs, endMs: toMs }

  let min = Infinity, max = -Infinity
  for (const b of bookings) {
    const t = b.saleDate || b.createdAt || 0
    if (!t) continue
    if (t < min) min = t
    if (t > max) max = t
  }
  if (fromMs != null) return { startMs: fromMs, endMs: Number.isFinite(max) ? Math.max(max, fromMs) : endOfDay(Date.now()) }
  if (toMs != null)   return { startMs: Number.isFinite(min) ? Math.min(min, toMs) : addMonths(toMs, -11), endMs: toMs }

  if (Number.isFinite(min) && Number.isFinite(max) && max > min) {
    return { startMs: startOfDay(min), endMs: endOfDay(max) }
  }
  const now = Date.now()
  return { startMs: startOfMonth(addMonths(now, -11)), endMs: endOfDay(now) }
}

/**
 * Chia các điểm NẰM ĐÚNG trong khoảng [start, end] đang lọc (không neo lùi về
 * trước). Trả { unit, buckets:[{start,end,label,sub}] }.
 *
 *   • ≤ 31 ngày          → theo NGÀY, mỗi ngày trong khoảng 1 điểm.
 *   • ≤ 12 tháng (>31 ngày) → theo THÁNG, mỗi tháng trong khoảng 1 điểm.
 *   • > 12 tháng         → chia đều thành 12 điểm.
 *
 * Nhờ vậy chọn "tháng 12" chỉ hiện các ngày của tháng 12, chọn cả năm hiện 12
 * tháng — chart luôn phản ánh đúng bộ lọc thời gian.
 */
export function twelveBuckets(startMs, endMs) {
  if (endMs < startMs) { const t = startMs; startMs = endMs; endMs = t }

  const spanDays = Math.round((startOfDay(endMs) - startOfDay(startMs)) / DAY) + 1

  // (1) ≤ 31 ngày → theo NGÀY, đúng từng ngày trong khoảng.
  if (spanDays <= 31) {
    const buckets = []
    let s = startOfDay(startMs)
    const last = startOfDay(endMs)
    while (s <= last) {
      const d = new Date(s)
      buckets.push({ start: s, end: s + DAY - 1, label: `${pad2(d.getDate())}/${pad2(d.getMonth() + 1)}`, sub: String(d.getFullYear()) })
      s += DAY
    }
    return { unit: 'day', buckets }
  }

  const sY = new Date(startMs).getFullYear(), sM = new Date(startMs).getMonth()
  const eY = new Date(endMs).getFullYear(), eM = new Date(endMs).getMonth()
  const monthsSpan = (eY - sY) * 12 + (eM - sM) + 1

  // (2) ≤ 12 tháng → theo THÁNG, đúng từng tháng trong khoảng.
  if (monthsSpan <= 12) {
    const buckets = []
    let m = startOfMonth(startMs)
    for (let i = 0; i < monthsSpan; i++) {
      const d = new Date(m)
      buckets.push({ start: m, end: endOfMonth(m), label: `${pad2(d.getMonth() + 1)}/${String(d.getFullYear()).slice(2)}`, sub: String(d.getFullYear()) })
      m = addMonths(m, 1)
    }
    return { unit: 'month', buckets }
  }

  // (3) > 12 tháng → chia đều thành 12 điểm trên [start, end].
  const s0 = startOfDay(startMs), e0 = endOfDay(endMs)
  const w = (e0 - s0 + 1) / 12
  const buckets = []
  for (let i = 0; i < 12; i++) {
    const s = Math.round(s0 + i * w)
    const e = i === 11 ? e0 : Math.round(s0 + (i + 1) * w) - 1
    const d = new Date(s)
    buckets.push({
      start: s, end: e,
      label: `${pad2(d.getMonth() + 1)}/${String(d.getFullYear()).slice(2)}`,
      sub: `${pad2(d.getDate())}/${pad2(d.getMonth() + 1)}/${d.getFullYear()}`,
    })
  }
  return { unit: 'range', buckets }
}

/** Dịch cả 2 đầu khoảng sang năm so sánh (giữ ngày/tháng + độ dài span). */
export function compareWindow(startMs, endMs, compareYear) {
  const delta = compareYear - new Date(startMs).getFullYear()
  const cs = new Date(startMs); cs.setFullYear(cs.getFullYear() + delta)
  const ce = new Date(endMs);   ce.setFullYear(ce.getFullYear() + delta)
  return { startMs: cs.getTime(), endMs: ce.getTime() }
}

/**
 * Gom số liệu theo bucket.
 *   bookings   — danh sách booking (đã lọc hãng ở ngoài nếu cần).
 *   buckets    — từ twelveBuckets().
 *   ticketSums — (t, b) => { ticketPrice, issuanceFee } (truyền từ CustomersTab).
 * Trả [{ ticket, iss, count }] đúng thứ tự bucket.
 */
export function aggregate(bookings, buckets, ticketSums, includeTicket = null) {
  const pts = buckets.map(() => ({ ticket: 0, iss: 0, count: 0 }))
  for (const b of bookings || []) {
    const soldAt = b.saleDate || b.createdAt || 0
    if (!soldAt) continue
    let idx = -1
    for (let i = 0; i < buckets.length; i++) {
      if (soldAt >= buckets[i].start && soldAt <= buckets[i].end) { idx = i; break }
    }
    if (idx < 0) continue
    for (const t of (b.tickets || [])) {
      // 2026-12-18: lọc theo loại khách (Công ty / Khách lẻ) nếu có.
      if (includeTicket && !includeTicket(t, b)) continue
      const s = ticketSums(t, b)
      const sell = (s.ticketPrice || 0) + (s.issuanceFee || 0)
      if (sell > 0.5) pts[idx].count += 1
      pts[idx].ticket += s.ticketPrice || 0
      pts[idx].iss += s.issuanceFee || 0
    }
  }
  return pts
}

/** Danh sách năm gợi ý cho modal so sánh (mới → cũ), quanh năm gốc. */
export function compareYearOptions(baseYear, span = 6) {
  const out = []
  for (let y = baseYear - 1; y >= baseYear - span; y--) out.push(y)
  return out
}
