/**
 * ── CustomersTab — 2026-11-07 ─────────────────────────────
 * Tab "Khách hàng": gộp booking theo công ty (hoặc "Khách lẻ") và tính:
 *   • Tổng tiền vé  (base + collectionFee + fees của mọi vé)
 *   • Tổng phí xuất vé (issuanceFee của mọi vé)
 *   • Tổng doanh thu = Tổng tiền vé + Tổng phí xuất vé
 *   • Công nợ hiện tại = tổng giá bán của các VÉ chưa thu đủ (2026-11-11: tính
 *     theo từng vé / hoá đơn tách, không theo cả booking)
 *   • Các ngày quan trọng sắp tới (within 3 months) — mỗi công ty có thể gắn
 *     N ngày (sinh nhật sếp, sinh nhật người đặt vé...).
 *
 * ── Dữ liệu ───────────────────────────────────────────────
 * Pull full danh sách booking qua listBookings (phân trang client-side); aggregate
 * theo t.companyId. USD → quy đổi VND qua exchangeRate đã lưu trên booking.
 *
 * ── "Important dates" lưu đâu? ────────────────────────────
 * Tạm lưu LOCAL (localStorage) để không cần sửa BE lần này. Format:
 *   key = "vmb.company.dates.v1"
 *   value = { [companyId]: [{ id, label, isLunar, month, day }] }
 * Khi nào cần sync nhiều máy → đưa sang BE sau. Fallback 'khachle' cho null.
 *
 * ── Sort ──────────────────────────────────────────────────
 * Click header các cột số → toggle asc/desc. Click header cột "Ngày sắp tới"
 * sort theo khoảng cách ngày gần nhất tới hôm nay.
 */
import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import toast from 'react-hot-toast'
import { listBookings, listCompanies, listPassengers, updatePassengerReferrer } from '../../services/vmbApi'
import { parseAmount, formatMoney, sumTicketFees } from '../../lib/money'
import { isTicketUnpaid, narrowBooking, isRefundBooking, enrichRefundOrigPrices, refundTicketDiffVnd, bookingRefundDiffVnd } from '../../lib/ticketDebt'
import DateRangePicker, { presetRange } from '../common/DateRangePicker'
import Modal from '../common/Modal'
import MobileFabCluster, { Fab } from '../common/MobileFabCluster'
import DebtRevenueChart from './DebtRevenueChart'
import { windowFromRange, twelveBuckets, compareWindow, aggregate } from '../../lib/debtChartData'

// ── Config ─────────────────────────────────────────────────
// 2026-11-07 (rev): bump schema version — giờ lưu { dates, notes } thay vì array.
//   Migrate dữ liệu cũ (v1 = array dates) trong loadCustomerMeta.
const META_KEY = 'vmb.company.meta.v2'
const OLD_DATE_KEY = 'vmb.company.dates.v1'
const UPCOMING_WINDOW_DAYS = 90          // ~3 tháng tới (user yêu cầu 90)
// mỗi passenger walk-in là 1 row riêng

// ── Vietnam lunar helpers ──────────────────────────────────
// Hiện chưa dùng lib âm lịch — nếu date.isLunar=true thì user nhập ngày âm
// lịch, FE cố gắng tính ngày dương gần nhất bằng cách tra bảng precomputed.
// Khi bảng miss → bỏ qua (và warn). Đủ cho Tết + Giỗ tổ cho vài năm tới.
// Chi tiết khi scale: cân nhắc dùng `lunar-javascript` npm.
const LUNAR_SOLAR_MAP = {
  // "MM-DD" (lunar) → mảng { year, solar: "YYYY-MM-DD" }
  // Ví dụ Mùng 1 Tết, Giỗ tổ 10/3 âm. Có thể bổ sung thêm tuỳ nhu cầu.
  '01-01': [
    { year: 2026, solar: '2026-02-17' },
    { year: 2027, solar: '2027-02-06' },
    { year: 2028, solar: '2028-01-26' },
  ],
  '03-10': [
    { year: 2026, solar: '2026-04-26' },
    { year: 2027, solar: '2027-04-16' },
    { year: 2028, solar: '2028-04-04' },
  ],
}

/**
 * Tính ngày dương (Date) sắp tới gần nhất cho 1 "important date" (từ hôm nay).
 * ── 2026-11-07 (rev): hỗ trợ field `year` optional.
 *   - Có year → chỉ dùng ngày cụ thể đó (one-shot, ví dụ sinh nhật năm 2027).
 *   - Không year → recurring hàng năm, trả về lần xảy ra sắp tới ≥ hôm nay.
 */
function nextSolarOccurrence({ month, day, isLunar, year }, nowMs = Date.now()) {
  const now = new Date(nowMs)
  if (isLunar) {
    const key = `${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
    const arr = LUNAR_SOLAR_MAP[key]
    if (!arr) return null
    for (const x of arr) {
      const d = new Date(x.solar + 'T00:00:00')
      if (d.getTime() >= now.getTime() - 86400000) return d
    }
    return null
  }
  if (year) {
    // One-shot: chỉ trả về ngày đó, kể cả nếu đã qua (caller sẽ lọc bằng daysUntil).
    return new Date(year, month - 1, day, 0, 0, 0, 0)
  }
  for (let y = now.getFullYear(); y <= now.getFullYear() + 1; y++) {
    const d = new Date(y, month - 1, day, 0, 0, 0, 0)
    if (d.getTime() >= now.getTime() - 86400000) return d
  }
  return null
}

function daysUntil(dateObj, nowMs = Date.now()) {
  if (!dateObj) return Infinity
  return Math.round((dateObj.getTime() - nowMs) / 86400000)
}

// ── localStorage helpers ───────────────────────────────────
// 2026-11-07: meta per company = { dates: [{id,label,day,month,isLunar}],
//                                  notes: [{id,text}] }
// Migrate từ v1 (array dates) nếu có.
function loadCustomerMeta() {
  try {
    const raw = localStorage.getItem(META_KEY)
    if (raw) return JSON.parse(raw) || {}
    const old = localStorage.getItem(OLD_DATE_KEY)
    if (!old) return {}
    const parsed = JSON.parse(old) || {}
    const migrated = {}
    for (const [cid, dates] of Object.entries(parsed)) {
      migrated[cid] = { dates: Array.isArray(dates) ? dates : [], notes: [] }
    }
    localStorage.setItem(META_KEY, JSON.stringify(migrated))
    return migrated
  } catch { return {} }
}
function saveCustomerMeta(map) {
  try { localStorage.setItem(META_KEY, JSON.stringify(map)) } catch { }
}
function metaOf(map, cid) {
  const raw = map[cid]
  if (!raw) return { dates: [], notes: [] }
  if (Array.isArray(raw)) return { dates: raw, notes: [] }
  return { dates: raw.dates || [], notes: raw.notes || [] }
}

// ── 2026-11-07: Validate 1 tuple (day, month, year?) đã là ngày hợp lệ ──
//   Tháng không có 31 → báo sai; tháng 2 → check leap year nếu có year, else
//   cho phép 29 (giả định có thể là năm nhuận).
export function validateCalendarDate(day, month, year) {
  if (!Number.isInteger(day) || day < 1 || day > 31) return 'Ngày phải 1-31'
  if (!Number.isInteger(month) || month < 1 || month > 12) return 'Tháng phải 1-12'
  if (year != null && (!Number.isInteger(year) || year < 1900 || year > 2050)) {
    return 'Năm phải trong khoảng 1900-2050'
  }
  const days31 = [1, 3, 5, 7, 8, 10, 12]
  if (day === 31 && !days31.includes(month)) {
    return `Tháng ${month} không có ngày 31`
  }
  if (month === 2) {
    if (day > 29) return 'Tháng 2 không có ngày 30/31'
    if (day === 29 && year != null) {
      const isLeap = (year % 4 === 0 && year % 100 !== 0) || (year % 400 === 0)
      if (!isLeap) return `Tháng 2 năm ${year} không có ngày 29`
    }
  }
  return null   // null = OK
}

// Weekday VN: "Chủ Nhật", "Thứ 2"...
export function vnWeekday(d) {
  return d.getDay() === 0 ? 'Chủ Nhật' : `Thứ ${d.getDay() + 1}`
}

// ── 2026-11-07: Màu badge mã hãng ────────────────────────
//   Fallback: #6B7280 (gray-500) nếu không có code.
const AIRLINE_COLORS = {
  VN: '#0085A1', // Vietnam Airlines
  SP: '#D9A52B', // Sun PhuQuoc Airways
  VU: '#142B52', // Vietravel
  BL: '#003B70', // Pacific Airlines
  MF: '#0072BC', // Xiamen Airlines
  TR: '#F5C400', // Scoot
  TK: '#C8102E', // Turkish Airlines
  SC: '#00529B', // Shandong Airlines
  KE: '#0066B3', // Korean Air
  NH: '#003E7E', // ANA
  JL: '#C8102E', // JAL
  CX: '#006564', // Cathay Pacific
  CI: '#8B1E5A', // China Airlines
  CZ: '#0066B3', // China Southern
  ZH: '#C8102E', // Shenzhen Airlines
  BR: '#008675', // EVA Air
  QR: '#5C0632', // Qatar Airways
  EK: '#D71920', // Emirates
  AK: '#E4002B', // AirAsia
  K6: '#00529B', // Air Cambodia (Cambodia Angkor Air)
  BI: '#D4AF37', // Royal Brunei
  MU: '#C8102E', // China Eastern
  UA: '#002F6C', // United
  TG: '#5B2C83', // Thai Airways
  GA: '#00529B', // Garuda Indonesia
  // Alias phổ biến: VJ, QH, VU...
  VJ: '#E4002B', // VietJet Air (fallback đỏ VJ phổ biến)
  QH: '#142B52', // Bamboo Airways (navy)
}
function airlineColor(code) {
  if (!code) return '#6B7280'
  return AIRLINE_COLORS[String(code).toUpperCase()] || '#6B7280'
}

// Chọn màu chữ trắng/đen dựa trên luminance của bg (WCAG ước lượng).
function textOn(bgHex) {
  const h = bgHex.replace('#', '')
  const r = parseInt(h.slice(0, 2), 16)
  const g = parseInt(h.slice(2, 4), 16)
  const b = parseInt(h.slice(4, 6), 16)
  const L = (0.299 * r + 0.587 * g + 0.114 * b) / 255
  return L > 0.6 ? '#1f2937' : '#ffffff'
}

/** Format epoch ms / ISO → "dd/MM/yyyy" theo local timezone. Null → '—'. */
function fmtDMY(v) {
  if (v == null) return '—'
  const d = typeof v === 'number' ? new Date(v) : new Date(v)
  if (isNaN(d.getTime())) return '—'
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`
}

// ── Money helpers ──────────────────────────────────────────
function toVnd(amount, booking) {
  const n = typeof amount === 'number' ? amount : parseAmount(amount) || 0
  if ((booking.currency || 'VND') === 'USD') {
    const r = parseAmount(booking.exchangeRate) || 0
    return Math.round(n * r)
  }
  return n
}
function ticketSums(t, b) {
  const base = parseAmount(t.basePrice) || 0
  const coll = parseAmount(t.collectionFee) || 0
  // 2026-11-11: phải quy đổi theo currency của TỪNG dòng phí. Trước đây cộng
  //   thẳng rồi nhân tỷ giá cả cụm → phí VNĐ trong booking USD bị nhân ~26.000
  //   lần, doanh thu vọt lên hàng trăm tỷ.
  const feesSum = sumTicketFees(t.fees, b.currency || 'VND', b.exchangeRate)
  const iss = parseAmount(t.issuanceFee) || 0
  // 2026-11-11: cộng phí xuất vé HNH (luôn VND, không quy đổi) để doanh thu /
  //   công nợ khớp tổng hoá đơn BE tính và khớp báo cáo công nợ.
  const hnh = parseAmount(t.hnhFee) || 0
  return {
    ticketPrice: toVnd(base + coll + feesSum, b) + hnh,
    issuanceFee: toVnd(iss, b),
  }
}

function mergeUnpaidBookingsOf(members) {
  const byId = new Map()
  for (const m of members) {
    for (const b of (m.unpaidBookings || [])) {
      const bid = b.id ?? b.bookingCode
      const cur = byId.get(bid)
      if (!cur) {
        byId.set(bid, {
          ...b,
          tickets: [...(b.tickets || [])],
          invoices: (b.invoices || []).map(i => ({ ...i, ticketIds: [...(i.ticketIds || [])] })),
        })
        continue
      }
      const seenT = new Set(cur.tickets.map(t => t.id))
      for (const t of (b.tickets || [])) {
        if (seenT.has(t.id)) continue
        seenT.add(t.id)
        cur.tickets.push(t)
      }
      const invKey = (i) => i.id ?? `n:${i.invoiceNumbers || ''}`
      for (const inv of (b.invoices || [])) {
        const ex = cur.invoices.find(i => invKey(i) === invKey(inv))
        if (!ex) cur.invoices.push({ ...inv, ticketIds: [...(inv.ticketIds || [])] })
        else ex.ticketIds = [...new Set([...(ex.ticketIds || []), ...(inv.ticketIds || [])])]
      }
    }
  }
  return [...byId.values()]
}

function mergeLatestFeeOf(members, field) {
  let best = null
  for (const m of members) {
    const c = m[field]
    if (!c) continue
    if (!best || c.saleDate > best.saleDate) {
      best = { ...c, tickets: [...(c.tickets || [])] }
    } else if (best.bookingId === c.bookingId) {
      const seen = new Set(best.tickets.map(t => `${t.name}|${t.iss}`))
      for (const t of (c.tickets || [])) {
        const k = `${t.name}|${t.iss}`
        if (seen.has(k)) continue
        seen.add(k)
        best.tickets.push(t)
      }
    }
  }
  return best
}

function buildWalkInGroupRow(members) {
  const ms = [...members].sort((a, b) => a.name.localeCompare(b.name, 'vi'))
  const sum = (f) => ms.reduce((acc, m) => acc + (m[f] || 0), 0)
  const paxNames = new Set()
  for (const m of ms) for (const n of (m.paxNames || [])) paxNames.add(n)
  const upcoming = ms.flatMap(m => m.upcoming || [])
    .sort((a, b) => a._date.getTime() - b._date.getTime())
  return {
    key: `g:${ms.map(m => m.key).join('|')}`,
    isWalkIn: true,
    isGroup: true,
    members: ms,
    companyId: null,
    passengerId: null,
    name: `${ms[0].name} +${ms.length - 1}`,
    searchText: ms.map(m => m.name).join(' ').toLowerCase(),
    ticketCount: sum('ticketCount'),
    ticket: sum('ticket'),
    iss: sum('iss'),
    revenue: sum('revenue'),
    debt: sum('debt'),
    unpaidBookings: mergeUnpaidBookingsOf(ms),
    history: ms.flatMap(m => m.history || []).sort((a, b) => (b.saleDate || 0) - (a.saleDate || 0)),
    paxNames,
    paxCount: paxNames.size,
    latestDomestic: mergeLatestFeeOf(ms, 'latestDomestic'),
    latestInternational: mergeLatestFeeOf(ms, 'latestInternational'),
    referrerName: ms.find(m => m.referrerName)?.referrerName || null,
    upcoming,
    noteCount: sum('noteCount'),
    nearestDays: upcoming.length ? daysUntil(upcoming[0]._date) : Infinity,
  }
}

function groupWalkInRows(list, bookings, walkInKeyOfTicket, bookingWalkInKeys) {
  const parent = new Map()
  const find = (x) => {
    let root = x
    while (parent.get(root) !== root) root = parent.get(root)
    while (parent.get(x) !== root) { const nx = parent.get(x); parent.set(x, root); x = nx }
    return root
  }
  const add = (k) => { if (!parent.has(k)) parent.set(k, k) }
  const union = (a, b) => {
    add(a); add(b)
    const ra = find(a), rb = find(b)
    if (ra !== rb) parent.set(ra, rb)
  }
  const unionAll = (keys) => {
    const ks = [...new Set(keys.filter(Boolean))]
    for (let i = 1; i < ks.length; i++) union(ks[0], ks[i])
  }

  for (const b of bookings) {
    if (b.id == null) continue
    unionAll([...(bookingWalkInKeys.get(b.id) || [])])
    for (const inv of (b.invoices || [])) {
      const ids = (inv.ticketIds && inv.ticketIds.length > 0)
        ? inv.ticketIds
        : (b.tickets || []).map(t => t.id)
      unionAll(ids.map(id => walkInKeyOfTicket.get(id)))
    }
    for (const t of (b.tickets || [])) {
      const k = walkInKeyOfTicket.get(t.id)
      if (!k || t.linkedBookingId == null) continue
      for (const ok of (bookingWalkInKeys.get(t.linkedBookingId) || [])) union(k, ok)
    }
  }

  const bucket = new Map()
  for (const r of list) {
    if (!r.isWalkIn || !parent.has(r.key)) continue
    const root = find(r.key)
    if (!bucket.has(root)) bucket.set(root, [])
    bucket.get(root).push(r)
  }

  const out = []
  const emitted = new Set()
  for (const r of list) {
    if (!r.isWalkIn || !parent.has(r.key)) { out.push(r); continue }
    const root = find(r.key)
    const members = bucket.get(root) || []
    if (members.length < 2) { out.push(r); continue }
    if (emitted.has(root)) continue
    emitted.add(root)
    out.push(buildWalkInGroupRow(members))
  }
  return out
}

function CustomerNameBlock({ r, onMeta }) {
  if (r.isGroup) {
    return (
      <div>
        <span className="text-[9px] uppercase tracking-wide px-1.5 py-0.5 rounded font-bold bg-violet-100 text-violet-800 whitespace-nowrap">
          Đoàn · {r.members.length} khách
        </span>
        <div className="mt-1.5 flex flex-wrap gap-x-1.5 gap-y-1">
          {r.members.map((m, i) => (
            <button key={m.key} type="button" onClick={() => onMeta(m)}
              title="Click để quản lý ngày quan trọng & ghi chú"
              className="text-xs font-semibold text-gray-800 text-left hover:underline
                decoration-dotted decoration-amber-400 cursor-pointer">
              {m.name}{i < r.members.length - 1 ? ',' : ''}
              {m.noteCount > 0 && (
                <span className="ml-1 text-[10px] font-semibold text-indigo-700 bg-indigo-100 px-1 py-0.5 rounded">
                  {m.noteCount} 📝
                </span>
              )}
            </button>
          ))}
        </div>
      </div>
    )
  }
  return (
    <div>
      <button type="button" onClick={() => onMeta(r)}
        title="Click để quản lý ngày quan trọng & ghi chú"
        className={`font-semibold text-gray-900 text-left hover:underline decoration-dotted cursor-pointer
          ${r.isWalkIn ? 'decoration-amber-400' : 'decoration-blue-400'}`}>
        {r.name}
        {r.noteCount > 0 && (
          <span className="ml-1.5 text-[10px] font-semibold text-indigo-700 bg-indigo-100 px-1.5 py-0.5 rounded">
            {r.noteCount} 📝
          </span>
        )}
      </button>
    </div>
  )
}

// ═══════════════════════════════════════════════════════════
// 2026-11-08: DebtAgeBadge — số ngày công nợ, màu scale theo mức độ.
//   Tính từ fromMs (ngày phát hành hoặc ngày xuất vé) → hôm nay.
//   Xanh lá <7, vàng <30, cam <90, đỏ ≥90.
// ═══════════════════════════════════════════════════════════
function DebtAgeBadge({ fromMs }) {
  if (!fromMs) return <span className="text-gray-400 text-xs">—</span>
  const days = Math.max(0, Math.floor((Date.now() - fromMs) / 86400000))
  let cls
  if (days < 7) cls = 'bg-emerald-100 text-emerald-800 ring-1 ring-emerald-300'
  else if (days < 30) cls = 'bg-amber-100 text-amber-800 ring-1 ring-amber-300'
  else if (days < 90) cls = 'bg-orange-100 text-orange-800 ring-1 ring-orange-300'
  else cls = 'bg-rose-100 text-rose-800 ring-1 ring-rose-300'
  return (
    <span className={`inline-block px-2 py-0.5 rounded font-mono font-bold text-[11px] whitespace-nowrap ${cls}`}>
      {days} ngày
    </span>
  )
}

// ═══════════════════════════════════════════════════════════
// 2026-11-08: DebtDatesBadges — list badges nhỏ dưới số tiền công nợ.
//   Xanh LÁ   = ngày phát hành hóa đơn (invoice đã có số).
//   Xanh DƯƠNG = ngày xuất vé (fallback khi booking chưa phát hành hóa đơn).
// ═══════════════════════════════════════════════════════════
function DebtDatesBadges({ bookings, fluid = false }) {
  const items = useMemo(() => buildDebtItems(bookings || []), [bookings])
  if (!items.length) return null
  // Group theo (kind, dd/MM/yyyy) — các timestamp cùng NGÀY gộp 1 badge, có
  //   corner count. Key dùng chuỗi dd/MM/yyyy để tránh case 2 timestamp cùng
  //   ngày nhưng khác giờ sinh ra 2 badge.
  const groupMap = new Map()
  for (const it of items) {
    let kind, date
    if (it.type === 'invoice' && it.issueDate) { kind = 'issue'; date = it.issueDate }
    else if (it.saleDate) { kind = 'sale'; date = it.saleDate }
    else continue
    const dmy = fmtDMY(date)
    const k = `${kind}:${dmy}`
    if (!groupMap.has(k)) groupMap.set(k, { kind, dmy, date, count: 0 })
    const g = groupMap.get(k)
    g.count += 1
    if (date > g.date) g.date = date   // giữ ts mới nhất để sort
  }
  const out = [...groupMap.values()].sort((a, b) => b.date - a.date)
  if (!out.length) return null
  return (
    // 2026-11-08 (rev3): Flex-wrap + justify-end + gap đều (ngang = dọc).
    //   Wrapper minWidth 240px: ép table-layout dành chỗ đủ cho 3 badges/dòng
    //   (mỗi badge ~70px + gap 6px + corner-count 4px).
    //   Dùng cùng 1 value cho gap-x / gap-y → spacing đều.
    // ml-auto để wrapper flex này được đẩy sát biên phải của cell (vì td
    //   `text-right` chỉ ảnh hưởng inline content).
    <div className={`mt-1 flex flex-wrap gap-1.5 w-full ${fluid ? 'justify-start' : 'justify-end'}`}>
      {out.map((x, i) => (
        <span key={i}
          title={x.kind === 'issue'
            ? `Ngày phát hành hóa đơn${x.count > 1 ? ` (${x.count} HĐ)` : ''}`
            : `Ngày xuất vé — chưa phát hành${x.count > 1 ? ` (${x.count} vé)` : ''}`}
          className={`relative inline-block text-[10px] font-mono font-semibold px-1.5 py-1 rounded whitespace-nowrap
            ${x.kind === 'issue'
              ? 'bg-emerald-100 text-emerald-800 ring-1 ring-emerald-300'
              : 'bg-blue-100 text-blue-800 ring-1 ring-blue-300'}`}>
          {x.dmy}
          {x.count > 1 && (
            <span className="absolute -top-1 -right-1.5 min-w-[14px] h-[14px] px-0.5
                rounded-full bg-rose-600 text-white text-[8px] font-bold flex items-center
                justify-center leading-none ring-1 ring-white">
              {x.count}
            </span>
          )}
        </span>
      ))}
    </div>
  )
}

// ═══════════════════════════════════════════════════════════
// 2026-11-08: Phân loại tuyến bay nội địa / quốc tế theo IATA.
//   Rule: Nếu TẤT CẢ segments đều có cả fromCode và toCode thuộc VN → DOMESTIC.
//          Chỉ cần 1 segment có airport không thuộc VN → INTERNATIONAL.
//   Danh sách VN giữ hardcode, bổ sung dễ.
// ═══════════════════════════════════════════════════════════
const VN_AIRPORTS = new Set([
  'SGN', 'HAN', 'DAD', 'HPH', 'CXR', 'DLI', 'HUI', 'PQC', 'VCA', 'VII',
  'UIH', 'BMV', 'VDH', 'VCL', 'TBB', 'VCS', 'VKG', 'DIN', 'PXU', 'CAH',
  'TGH', 'VDO', 'VCI', 'VKS', 'SQH', 'THD', 'HOO',
])
function isDomesticBooking(b) {
  const segs = b?.segments || []
  if (!segs.length) return true // Không có segment → coi như domestic để tránh sai lệch
  for (const s of segs) {
    const f = (s.fromCode || '').toUpperCase()
    const t = (s.toCode || '').toUpperCase()
    if (f && !VN_AIRPORTS.has(f)) return false
    if (t && !VN_AIRPORTS.has(t)) return false
  }
  return true
}

// ═══════════════════════════════════════════════════════════
//  Component
// ═══════════════════════════════════════════════════════════

export default function CustomersTab({ onOpenInvoices }) {
  const [companies, setCompanies] = useState([])
  const [bookings, setBookings] = useState([])
  // 2026-11-08: Danh sách passenger khách-lẻ ĐÃ TẠO. Tab "Khách lẻ" dựng rows
  //   chỉ từ list này + attach dữ liệu từ bookings. Không auto-tạo row cho khách
  //   trong booking mà chưa có record.
  const [walkInPassengers, setWalkInPassengers] = useState([])
  const [loading, setLoading] = useState(true)
  const [q, setQ] = useState('')
  // 2026-11-07 (rev): filter loại khách — default = Công ty.
  const [kind, setKind] = useState('company')  // 'company' | 'walkin'
  const [sortKey, setSortKey] = useState('revenue')  // revenue|debt|ticket|iss|date
  const [sortDir, setSortDir] = useState('desc')     // asc|desc
  // 2026-11-07 (rev): `meta` giờ gồm dates + notes per company.
  const [meta, setMeta] = useState(() => loadCustomerMeta())
  const [editFor, setEditFor] = useState(null)   // row cần sửa (có companyId)
  // 2026-11-07: modal chi tiết công nợ khi click vào số công nợ > 0.
  const [debtFor, setDebtFor] = useState(null)   // { row, items }
  // 2026-11-08: modal chi tiết.
  //   mode='referrer'  → click vào tên khách lẻ: chỉ show người giới thiệu.
  //   mode='revenue'   → 2026-12-01: click vào cột PHÍ XUẤT VÉ (trước đây là
  //                      cột doanh thu): chỉ show phí xuất vé QT/QN gần nhất.
  const [detailFor, setDetailFor] = useState(null)   // { row, mode }
  // 2026-11-11: Khoảng ngày (theo ngày bán của booking). Mặc định = TẤT CẢ
  //   thời gian ({ from:'', to:'' }). Chỉ áp cho tiền vé / phí xuất vé / số vé
  //   / doanh thu — công nợ luôn là số HIỆN TẠI.
  const [range, setRange] = useState({ from: '', to: '' })
  const [exporting, setExporting] = useState(false)
  // 2026-11-11 (rev2): modal chọn cách sắp xếp trước khi xuất báo cáo.
  const [sortPick, setSortPick] = useState(false)
  // 2026-11-12: Panel mobile — 'filter' | null (tìm kiếm + khoảng ngày gom modal).
  const [mobilePanel, setMobilePanel] = useState(false)
  // 2026-12-18: Lọc theo HÃNG (null = tất cả) — áp cho CARD + BẢNG + CHART.
  //   airlineCode là field cấp booking nên lọc = lọc danh sách booking.
  const [airlineSel, setAirlineSel] = useState(null)   // null | string[]
  // 2026-12-18: Năm so sánh trên chart (null = không so sánh).
  const [compareYear, setCompareYear] = useState(null)

  // Load companies + fetch toàn bộ booking (phân trang).
  useEffect(() => {
    let cancel = false
      ; (async () => {
        setLoading(true)
        try {
          // 2026-11-17: Lấy toàn bộ booking trong 1 REQUEST duy nhất, chế độ
          //   COMPACT — BE trả payload gọn (bỏ mặt vé/file/cross-invoice/grandTotal),
          //   hydrate nhẹ → nhanh hơn nhiều so với bản đầy đủ.
          const res = await listBookings({ page: 0, size: 2000, compact: true })
          const all = res.data?.data?.content || []
          // 2026-12-08: Loại booking đã được hãng hoàn/hủy khỏi mọi tổng hợp
          //   (công nợ / doanh thu / báo cáo) ở tab Công nợ.
          if (!cancel) setBookings(all.filter(b => !b.airlineRefunded))
        } catch (e) {
          console.error('[customers load bookings]', e)
          toast.error('Không tải được booking')
        } finally {
          if (!cancel) setLoading(false)
        }
      })()
    return () => { cancel = true }
  }, [])

  // 2026-11-11: Tải CẢ công ty lẫn khách lẻ mỗi lần đổi tab (trước đây chỉ
  //   tải list của tab đang mở). Báo cáo doanh thu cần đủ cả 2 nhóm, và việc
  //   ghép vé ↔ khách lẻ cũng cần list khách lẻ ngay cả khi đang ở tab Công ty.
  //   Vẫn reload theo `kind` để lấy data mới sau khi tạo/sửa ở tab khác.
  useEffect(() => {
    let cancel = false
      ; (async () => {
        try {
          const cRes = await listCompanies()
          if (!cancel) setCompanies(cRes.data?.data || [])
        } catch (e) {
          console.error('[customers load companies]', e)
          toast.error('Không tải được công ty')
        }
      })()
      ; (async () => {
        try {
          const pRes = await listPassengers({ walkInOnly: true, size: 500 })
          if (!cancel) setWalkInPassengers(pRes.data?.data?.content || [])
        } catch (e) {
          console.error('[customers load walk-in]', e)
          toast.error('Không tải được khách lẻ')
        }
      })()
    return () => { cancel = true }
  }, [kind])

  // 2026-11-11: Mốc ms của khoảng ngày đang chọn (đầu ngày from → cuối ngày to).
  //   Thiếu đầu nào thì đầu đó không giới hạn.
  const { fromMs, toMs } = useMemo(() => {
    const at = (iso, end) => {
      const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || '')
      if (!m) return null
      return end
        ? new Date(+m[1], +m[2] - 1, +m[3], 23, 59, 59, 999).getTime()
        : new Date(+m[1], +m[2] - 1, +m[3], 0, 0, 0, 0).getTime()
    }
    return { fromMs: at(range.from, false), toMs: at(range.to, true) }
  }, [range])

  // 2026-12-18: Danh sách hãng + SỐ VÉ BÁN TRONG KHOẢNG THỜI GIAN đang lọc
  //   (trước đây đếm tổng mọi thời điểm → không khớp bộ lọc ngày).
  const airlineOptions = useMemo(() => {
    const m = new Map()
    // Giữ mọi hãng xuất hiện (kể cả 0 vé trong kỳ) để dropdown ổn định.
    for (const b of bookings) { const c = b.airlineCode; if (c && !m.has(c)) m.set(c, 0) }
    for (const b of bookings) {
      const code = b.airlineCode
      if (!code) continue
      const soldAt = b.saleDate || b.createdAt || 0
      if (fromMs != null && soldAt < fromMs) continue
      if (toMs != null && soldAt > toMs) continue
      let cnt = 0
      for (const t of (b.tickets || [])) {
        const s = ticketSums(t, b)
        if ((s.ticketPrice || 0) + (s.issuanceFee || 0) > 0.5) cnt += 1
      }
      m.set(code, (m.get(code) || 0) + cnt)
    }
    return [...m.entries()].map(([code, count]) => ({ code, count }))
      .sort((a, b) => b.count - a.count || a.code.localeCompare(b.code))
  }, [bookings, fromMs, toMs])

  // 2026-12-18: Booking sau khi LỌC HÃNG — nguồn dùng chung cho card/bảng/chart.
  const scopedBookings = useMemo(() => {
    if (!airlineSel || airlineSel.length === 0) return bookings
    const set = new Set(airlineSel)
    return bookings.filter(b => set.has(b.airlineCode))
  }, [bookings, airlineSel])

  // 2026-12-18: Các companyId là "Khách lẻ sentinel" — để chart phân loại
  //   Công ty / Khách lẻ giống logic bảng.
  const walkInCompanyIds = useMemo(() => {
    const s = new Set()
    for (const p of walkInPassengers) if (p.companyId != null) s.add(p.companyId)
    return s
  }, [walkInPassengers])

  // Gộp theo công ty (các công ty có booking) + mỗi khách-lẻ ĐÃ TẠO là 1 row.
  //   2026-11-08: Row khách-lẻ dựng từ `walkInPassengers` (đã tạo trong hệ thống)
  //   — không dựng từ tickets. Match ticket với passenger theo passengerId trước,
  //   fallback uppercase name. Ticket không match passenger nào → bỏ qua (dữ liệu
  //   cũ chưa gán passengerId).
  const rows = useMemo(() => {
    enrichRefundOrigPrices(scopedBookings)
    const map = new Map()
    const getCompany = (id) => companies.find(c => c.id === id)

    // 1) Seed rows cho mỗi khách-lẻ đã tạo.
    for (const p of walkInPassengers) {
      const paxName = (p.fullName || '').trim().toUpperCase()
      if (!paxName) continue
      const key = `p:${p.id}`   // key theo ID để tránh đụng tên trùng.
      map.set(key, {
        key,
        companyId: null,
        passengerId: p.id,
        passengerKey: paxName,  // dùng để match ticket nếu không có passengerId
        name: paxName,
        isWalkIn: true,
        ticketCount: 0,
        ticket: 0, iss: 0, revenue: 0, debt: 0,
        unpaidBookings: [], paxNames: new Set(), history: [],
        // 2026-11-08: Phí xuất vé GẦN NHẤT theo loại tuyến.
        latestDomestic: null,
        latestInternational: null,
        // 2026-11-08: Referrer lấy trực tiếp từ passenger (khỏi lệ thuộc booking).
        referrerName: p.referrerName || null,
      })
    }
    // Reverse index tên → key để match ticket theo tên nhanh.
    const walkInByName = new Map()
    for (const r of map.values()) walkInByName.set(r.passengerKey, r.key)
    // 2026-11-08: Set các companyId là "khách lẻ sentinel" (Company seed
    //   tên "Khách lẻ") — để KHÔNG tạo row Công ty cho chúng. Nhận diện
    //   qua companyName trong bản thân passenger walk-in (BE trả về).
    const walkInCompanyIds = new Set()
    for (const p of walkInPassengers) {
      if (p.companyId != null) walkInCompanyIds.add(p.companyId)
    }

    // 2) Gộp booking: ƯU TIÊN match theo passengerId (ticket chọn từ dropdown
    //    → BE/FE set luôn companyId = id của "Khách lẻ" sentinel, nên nếu
    //    duyệt companyId trước thì vé walk-in sẽ vào bucket Company "Khách lẻ"
    //    sai chỗ). Thứ tự match:
    //      1) passengerId có trong map (seeded từ walkInPassengers) → walk-in row
    //      2) companyId != null và KHÔNG phải sentinel → company row
    //      3) passengerName match tên walk-in đã tạo → walk-in row
    //      4) Không match gì → skip (ko tạo row ảo)
    const walkInKeyOfTicket = new Map()
    const bookingWalkInKeys = new Map()

    for (const b of scopedBookings) {
      // 2026-11-11: Booking có nằm trong khoảng ngày đang chọn không (theo ngày
      //   bán, fallback ngày tạo). Ngoài khoảng → không cộng doanh thu / số vé
      //   nhưng VẪN tính công nợ (công nợ là số hiện tại).
      const soldAt = b.saleDate || b.createdAt || 0
      const inRange = (fromMs == null || soldAt >= fromMs) && (toMs == null || soldAt <= toMs)
      const bRoute = buildBookingRoute(b.segments)
      // key → các vé CÒN NỢ của khách hàng đó trong booking này.
      const unpaidByKey = new Map()
      for (const t of (b.tickets || [])) {
        const cid = t.companyId
        const paxName = (t.passengerName || '').trim().toUpperCase()
        let key = null
        if (t.passengerId != null && map.has(`p:${t.passengerId}`)) {
          key = `p:${t.passengerId}`
        } else if (cid != null && !walkInCompanyIds.has(cid)) {
          key = `c${cid}`
          if (!map.has(key)) {
            const c = getCompany(cid)
            map.set(key, {
              key, companyId: cid, name: c?.name || `#${cid}`, isWalkIn: false,
              ticketCount: 0, ticket: 0, iss: 0, revenue: 0, debt: 0,
              unpaidBookings: [], paxNames: new Set(), history: [],
              latestDomestic: null, latestInternational: null, referrerName: null,
            })
          }
        } else if (paxName && walkInByName.has(paxName)) {
          key = walkInByName.get(paxName)
        } else {
          continue    // Khách lẻ chưa tạo record / company là sentinel → skip.
        }
        if (key.startsWith('p:') && b.id != null) {
          walkInKeyOfTicket.set(t.id, key)
          if (!bookingWalkInKeys.has(b.id)) bookingWalkInKeys.set(b.id, new Set())
          bookingWalkInKeys.get(b.id).add(key)
        }
        const sums = ticketSums(t, b)
        const r = map.get(key)
        const sellPrice = sums.ticketPrice + sums.issuanceFee
        r.history.push({
          ticketId: t.id,
          bookingId: b.id,
          bookingCode: b.bookingCode || '—',
          airlineCode: b.airlineCode || null,
          saleDate: soldAt || null,
          route: bRoute,
          passengerName: t.passengerName || '—',
          ticketNumber: t.ticketNumber || null,
          ticketPrice: sums.ticketPrice,
          issuanceFee: sums.issuanceFee,
          isRefund: isRefundBooking(b),
        })
        if (inRange) {
          if (sellPrice > 0.5) {
            r.ticketCount += 1
            // Số người đã mua vé: unique theo TÊN (1 người mua 4 vé = 1).
            const paxKey = paxName.replace(/\s+/g, ' ')
            if (paxKey) r.paxNames.add(paxKey)
          }
          r.ticket += sums.ticketPrice
          r.iss += sums.issuanceFee
          r.revenue += sellPrice
        }
        // 2026-11-11: Công nợ theo TỪNG VÉ — vé còn nợ khi hoá đơn (tách) của
        //   vé đó chưa thu đủ. Trước đây dựa vào booking.paymentStatus nên công
        //   ty đã trả hoá đơn của mình vẫn bị tính nợ khi công ty khác trong
        //   cùng booking chưa trả.
        if (isRefundBooking(b)) {
          if (!b.refundedPaid) {
            r.debt -= refundTicketDiffVnd(t, b)
            if (!unpaidByKey.has(key)) unpaidByKey.set(key, [])
            unpaidByKey.get(key).push(t)
          }
        } else if (isTicketUnpaid(b, t)) {
          r.debt += sellPrice
          if (!unpaidByKey.has(key)) unpaidByKey.set(key, [])
          unpaidByKey.get(key).push(t)
        }

        // 2026-11-08: Theo dõi BOOKING GẦN NHẤT theo nội địa / quốc tế.
        //   "Gần nhất" dựa trên saleDate (fallback createdAt).
        //   Lưu per-ticket để UI render được breakdown: cùng phí → gộp tên,
        //   khác phí → tách dòng.
        const when = b.saleDate || b.createdAt || 0
        const issThis = sums.issuanceFee
        if (issThis > 0.5) {
          const target = isDomesticBooking(b) ? 'latestDomestic' : 'latestInternational'
          const current = r[target]
          const ticketEntry = {
            name: (t.passengerName || '').trim().toUpperCase() || '—',
            iss: issThis,
          }
          if (!current || when > current.saleDate) {
            // Booking mới hơn → reset.
            r[target] = {
              bookingId: b.id,
              bookingCode: b.bookingCode,
              saleDate: when,
              tickets: [ticketEntry],
            }
          } else if (current.bookingId === b.id) {
            // Cùng booking → append vé.
            current.tickets.push(ticketEntry)
          }
          // Cũ hơn → bỏ.
        }
      }
      // Mỗi khách hàng chỉ nhận phần booking gồm ĐÚNG các vé còn nợ của mình
      //   (+ các hoá đơn chưa thu của các vé đó) → chi tiết công nợ không lẫn
      //   vé của công ty khác.
      for (const [k, ts] of unpaidByKey) {
        map.get(k).unpaidBookings.push(narrowBooking(b, ts))
      }
    }
    // 2026-11-07 (rev): Attach dates (within window) + noteCount.
    //   Chỉ lấy ngày từ HÔM NAY trở đi cho tới +90 ngày.
    const nowMs = Date.now()
    const list = [...map.values()]
    // 2026-11-08 (rev4): meta dùng r.key (vừa cho company 'c<id>' vừa cho
    //   walk-in 'p:<pid>'), nên khách lẻ cũng có ngày quan trọng + ghi chú.
    for (const r of list) {
      const { dates: ds, notes } = metaOf(meta, r.key)
      const upcoming = ds
        .map(d => ({ ...d, _date: nextSolarOccurrence(d, nowMs) }))
        .filter(d => d._date && daysUntil(d._date, nowMs) <= UPCOMING_WINDOW_DAYS && daysUntil(d._date, nowMs) >= 0)
        .sort((a, b) => a._date.getTime() - b._date.getTime())
      r.upcoming = upcoming
      r.noteCount = notes.length
      r.nearestDays = upcoming.length ? daysUntil(upcoming[0]._date, nowMs) : Infinity
      r.paxCount = r.paxNames.size
      r.history.sort((a, b) => (b.saleDate || 0) - (a.saleDate || 0))
    }
    return groupWalkInRows(list, scopedBookings, walkInKeyOfTicket, bookingWalkInKeys)
  }, [scopedBookings, companies, walkInPassengers, meta, fromMs, toMs])

  // 2026-12-18: Dữ liệu chart — LUÔN 12 điểm theo khung ngày đang chọn
  //   (windowFromRange + twelveBuckets); kèm bộ số của năm so sánh nếu bật.
  //   Dùng scopedBookings (đã lọc hãng, toàn thời gian) để so sánh năm khác
  //   vẫn có dữ liệu; ticketSums tái dùng đúng logic quy đổi tiền.
  const chartModel = useMemo(() => {
    // 2026-12-18: chart phản ánh bộ lọc Công ty / Khách lẻ (KHÔNG theo ô tìm kiếm).
    const includeTicket = (t) => {
      const realCompany = t.companyId != null && !walkInCompanyIds.has(t.companyId)
      return kind === 'company' ? realCompany : !realCompany
    }
    const win = windowFromRange(range, scopedBookings)
    const { unit, buckets } = twelveBuckets(win.startMs, win.endMs)
    const cur = aggregate(scopedBookings, buckets, ticketSums, includeTicket)
    let cmpBuckets = null, cmp = null
    if (compareYear != null) {
      const cw = compareWindow(win.startMs, win.endMs, compareYear)
      const r = twelveBuckets(cw.startMs, cw.endMs)
      cmpBuckets = r.buckets
      cmp = aggregate(scopedBookings, cmpBuckets, ticketSums, includeTicket)
    }
    const data = buckets.map((b, i) => ({
      label: b.label, sub: b.sub,
      ticket: cur[i].ticket, iss: cur[i].iss, count: cur[i].count,
      ...(cmp ? { cmpLabel: cmpBuckets[i].label, cticket: cmp[i].ticket, ciss: cmp[i].iss, ccount: cmp[i].count } : {}),
    }))
    return { unit, data, baseYear: new Date(win.startMs).getFullYear() }
  }, [scopedBookings, range, compareYear, kind, walkInCompanyIds])

  // Filter + sort.
  const filtered = useMemo(() => {
    // ── 2026-11-07 (rev): filter theo loại khách (Công ty / Khách lẻ) trước.
    // ── 2026-11-08: Ở tab Công ty, bỏ luôn các row có tên "Khách lẻ" (phòng
    //    trường hợp DB có record Company tên trùng).
    let out = rows.filter(r => {
      if ((kind === 'walkin') !== !!r.isWalkIn) return false
      if (kind === 'company' && /^kh[aá]ch\s+l[eẻ]$/i.test((r.name || '').trim())) return false
      return true
    })
    const qq = q.trim().toLowerCase()
    if (qq) out = out.filter(r => (r.searchText || r.name.toLowerCase()).includes(qq))
    const dir = sortDir === 'asc' ? 1 : -1
    out.sort((a, b) => {
      let va, vb
      switch (sortKey) {
        case 'revenue': va = a.revenue; vb = b.revenue; break
        case 'debt': va = a.debt; vb = b.debt; break
        case 'ticketCount': va = a.ticketCount; vb = b.ticketCount; break
        case 'ticket': va = a.ticket; vb = b.ticket; break
        case 'iss': va = a.iss; vb = b.iss; break
        case 'date':
          va = a.nearestDays; vb = b.nearestDays; break
        default:
          // Fallback: revenue desc (ổn định giữa 2 lần render).
          va = a.revenue; vb = b.revenue
      }
      return (va - vb) * dir
    })
    return out
  }, [rows, q, kind, sortKey, sortDir])

  const toggleSort = (k) => {
    if (sortKey === k) setSortDir(d => d === 'asc' ? 'desc' : 'asc')
    else { setSortKey(k); setSortDir(k === 'name' ? 'asc' : 'desc') }
  }

  const onMetaChanged = (companyId, patch) => {
    setMeta(prev => {
      const cur = metaOf(prev, companyId)
      const next = { ...prev, [companyId]: { ...cur, ...patch } }
      saveCustomerMeta(next)
      return next
    })
  }

  /**
   * ── 2026-11-11: Xuất báo cáo doanh thu (PDF ngang) ──
   *   Xuất theo khoảng ngày UI đang chọn, gồm CẢ công ty lẫn khách lẻ (không
   *   phụ thuộc tab / ô tìm kiếm). Chỉ lấy khách hàng có mua vé trong kỳ hoặc
   *   đang còn công nợ. Đang chọn "tất cả" → kỳ báo cáo = từ ngày bán của
   *   booking đầu tiên đến hôm nay.
   *
   * ── rev2: `sortBy` do user chọn ở ReportSortModal ──
   *   'revenue' | 'iss' | 'debt' — đều từ CAO đến THẤP. Sắp xếp RIÊNG trong
   *   từng nhóm (công ty trước, khách lẻ sau), không trộn chung 2 nhóm.
   */
  const onExportRevenue = async (sortBy = 'revenue') => {
    if (loading) return toast.error('Dữ liệu đang tải, thử lại sau giây lát')
    const sortOpt = REPORT_SORTS.find(x => x.key === sortBy) || REPORT_SORTS[0]
    const debtOnly = sortBy === 'debt-only'   // 2026-11-20: option thứ 4
    setExporting(true)
    const tid = toast.loading(debtOnly ? 'Đang tạo báo cáo công nợ…' : 'Đang tạo báo cáo doanh thu…')
    try {
      const now = new Date()
      let firstSold = Infinity
      for (const b of scopedBookings) {
        const w = b.saleDate || b.createdAt
        if (w && w < firstSold) firstSold = w
      }
      const fromDate = fromMs != null ? new Date(fromMs)
        : new Date(Number.isFinite(firstSold) ? firstSold : now.getTime())
      const toDate = toMs != null ? new Date(toMs) : now

      const isSentinel = (r) => !r.isWalkIn && /^kh[aá]ch\s+l[eẻ]$/i.test((r.name || '').trim())
      // 2026-11-20: Báo cáo công nợ → chỉ giữ khách có r.debt > 0.
      //   Báo cáo doanh thu (3 option đầu) → giữ khách có mua vé hoặc có công nợ.
      const keepFilter = debtOnly
        ? (r) => Math.abs(r.debt) > 0.5
        : (r) => r.ticketCount > 0 || r.revenue > 0.5 || Math.abs(r.debt) > 0.5
      // Với báo cáo công nợ, sort theo `debt` DESC xuyên qua cả 2 nhóm (ko tách nhóm).
      const sortKey = debtOnly ? 'debt' : sortOpt.key
      const rowsOut = rows
        .filter(r => !isSentinel(r) && keepFilter(r))
      const sorted = debtOnly
        ? rowsOut.sort((a, b) => (b.debt - a.debt) || a.name.localeCompare(b.name, 'vi'))
        : rowsOut.sort((a, b) => (Number(a.isWalkIn) - Number(b.isWalkIn))
          || (b[sortKey] - a[sortKey])
          || (b.revenue - a.revenue)
          || a.name.localeCompare(b.name, 'vi'))
      // 2026-11-20 (fix): r.unpaidBookings là list narrowBooking(b, ts) — đã CHỨA
      //   SẴN các vé còn nợ (ts đã được filter qua isTicketUnpaid ở trên).
      //   Nay chỉ cần duyệt .tickets của mỗi narrowed booking là đã đúng vé đang
      //   nợ, KHÔNG gọi lại isTicketUnpaid (narrowBooking lọc bớt invoices nên
      //   isTicketUnpaid ở đây có thể trả sai → đếm thiếu).
      //   Phí xuất vé: dùng ticketSums.issuanceFee (đã quy VND theo booking.currency).
      //   HNH fee + phí phát sinh: cộng thẳng vì luôn VND và được tính riêng.
      const unpaidTicketsStats = (unpaidBookings) => {
        let n = 0
        let iss = 0
        for (const b of (unpaidBookings || [])) {
          for (const t of (b.tickets || [])) {
            n += 1
            // Phí xuất vé của vé đang nợ:
            //   - booking VND: parseAmount(t.issuanceFee) trực tiếp
            //   - booking USD: parseAmount(t.issuanceFee) × exchangeRate
            //   + HNH fee (luôn VND, cộng thẳng) nếu có.
            const issRaw = parseAmount(t.issuanceFee) || 0
            const hnh = parseAmount(t.hnhFee) || 0
            let issVnd
            if ((b.currency || 'VND') === 'USD') {
              const rate = parseAmount(b.exchangeRate) || 0
              issVnd = Math.round(issRaw * rate) + hnh
            } else {
              issVnd = issRaw + hnh
            }
            iss += issVnd
          }
        }
        return { n, iss }
      }
      const out = sorted.map(r => {
        let oldest = null
        for (const it of buildDebtItems(r.unpaidBookings)) {
          const ms = it.type === 'invoice' && it.issueDate ? it.issueDate : it.saleDate
          if (ms && (oldest == null || ms < oldest)) oldest = ms
        }
        const base = {
          name: r.name,
          isWalkIn: !!r.isWalkIn,
          revenue: r.revenue,
          iss: r.iss,
          ticketCount: r.ticketCount,
          debt: r.debt,
          debtDays: oldest == null ? null
            : Math.max(0, Math.floor((now.getTime() - oldest) / 86400000)),
          note: r.isGroup ? `Đoàn ${r.members.length} khách`
            : r.isWalkIn ? '' : `${r.paxCount} hành khách`,
        }
        if (debtOnly) {
          const st = unpaidTicketsStats(r.unpaidBookings)
          base.unpaidTicketCount = st.n
          base.unpaidIss = st.iss
        }
        return base
      })
      const mod = await import('../../lib/revenueReportPdf')
      if (debtOnly) {
        await mod.exportDebtOnlyReport({
          rows: out, exportedAt: now,
        })
      } else {
        await mod.exportRevenueReport({
          rows: out, fromDate, toDate, exportedAt: now, sortLabel: sortOpt.label,
        })
      }
      toast.success(debtOnly ? 'Đã tạo báo cáo công nợ' : 'Đã tạo báo cáo doanh thu', { id: tid })
    } catch (e) {
      console.error('[revenue report]', e)
      toast.error(e?.message || 'Tạo báo cáo thất bại', { id: tid })
    } finally {
      setExporting(false)
    }
  }

  // 2026-11-11: Tổng của DANH SÁCH ĐANG HIỂN THỊ — đổi theo tab Công ty /
  //   Khách lẻ, theo ô tìm kiếm và theo khoảng ngày đang chọn.
  const totals = useMemo(() => filtered.reduce((a, r) => ({
    ticket: a.ticket + r.ticket,
    iss: a.iss + r.iss,
    revenue: a.revenue + r.revenue,
    debt: a.debt + r.debt,
    ticketCount: a.ticketCount + r.ticketCount,
    customerCount: a.customerCount + (r.isGroup ? r.members.length : 1),
    groupCount: a.groupCount + (r.isGroup ? 1 : 0),
  }), { ticket: 0, iss: 0, revenue: 0, debt: 0, ticketCount: 0, customerCount: 0, groupCount: 0 }), [filtered])

  const SortH = ({ k, children, align = 'left', style }) => {
    const active = sortKey === k
    const arrow = active ? (sortDir === 'asc' ? '▲' : '▼') : '⇅'
    return (
      <th onClick={() => toggleSort(k)} style={style}
        className={`px-3 py-2 text-xs font-bold text-gray-600 cursor-pointer select-none whitespace-nowrap bg-gray-50
          ${align === 'right' ? 'text-right' : 'text-left'}
          ${active ? 'text-blue-700' : 'hover:text-gray-900'}`}>
        <span className="inline-flex items-center gap-1">
          {children}
          <span className={`text-[9px] ${active ? 'opacity-80' : 'opacity-30'}`}>{arrow}</span>
        </span>
      </th>
    )
  }

  return (
    // 2026-12-18: Màn lớn (lg+) chia 2 cột — TRÁI: card tổng + biểu đồ;
    //   PHẢI: tìm kiếm/lọc/xuất + bảng. Mobile: 1 cột, cuộn dọc cả trang.
    <div className="h-full flex flex-col lg:flex-row lg:gap-3 overflow-y-auto lg:overflow-hidden">
      {/* ── Cột TRÁI (lg) — 4 card tổng + biểu đồ doanh thu ── */}
      <div className="flex flex-col lg:w-[46%] xl:w-[42%] lg:shrink-0 lg:h-full lg:overflow-auto lg:pr-1">
      {/* ── 2026-11-11: Dòng thông số tổng của danh sách đang hiển thị ── */}
      <div className="shrink-0 grid grid-cols-2 sm:grid-cols-4 gap-2 mb-2 px-1">
        <StatTile label="Tổng tiền vé" value={totals.ticket}
          sub={`${totals.customerCount} khách hàng${totals.groupCount ? ` · ${totals.groupCount} đoàn` : ''}`} tone="slate" />
        <StatTile label="Tổng phí xuất vé" value={totals.iss}
          sub={`${totals.ticketCount} vé`} tone="slate" align="right" />
        <StatTile label="Tổng doanh thu" value={totals.revenue} tone="emerald" />
        <StatTile label="Công nợ hiện tại" value={totals.debt}
          tone={totals.debt > 0.5 ? 'rose' : totals.debt < -0.5 ? 'emerald' : 'slate'} align="right" />
      </div>

      {/* 2026-12-18: Chart doanh thu / phí xuất vé / số vé bán theo thời điểm.
          Lọc hãng + so sánh năm nằm trong header của chart. */}
      <DebtRevenueChart
        unit={chartModel.unit}
        data={chartModel.data}
        loading={loading}
        airlineOptions={airlineOptions}
        selectedAirlines={airlineSel}
        onAirlineChange={setAirlineSel}
        compareYear={compareYear}
        baseYear={chartModel.baseYear}
        onSetCompare={setCompareYear}
        onClearCompare={() => setCompareYear(null)}
      />
      </div>{/* /cột trái */}

      {/* ── Cột PHẢI (lg) — tìm kiếm, lọc, xuất báo cáo, bảng công nợ ── */}
      <div className="flex flex-col min-w-0 lg:flex-1 lg:h-full lg:overflow-hidden">
      {/* 2026-11-12: Toolbar — chỉ desktop. Mobile: tìm kiếm + ngày vào modal,
          toggle + xuất báo cáo là FAB ở góc phải dưới. */}
      <div className="shrink-0 hidden lg:flex flex-wrap items-center gap-2 mb-3 px-1">
        <input type="search" value={q} onChange={e => setQ(e.target.value)}
          placeholder="Tìm khách hàng…"
          className="flex-1 min-w-[220px] max-w-[460px] px-3 py-2 rounded-lg border border-gray-300 bg-white text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-200" />
        {/* ── 2026-11-07: Toggle Công ty / Khách lẻ ── */}
        <div className="inline-flex p-0.5 rounded-lg bg-gray-100 border border-gray-200">
          <button type="button" onClick={() => setKind('company')}
            className={`px-3 py-1.5 rounded-md text-xs font-semibold transition flex items-center gap-1.5 ${kind === 'company'
              ? 'bg-blue-600 text-white shadow'
              : 'text-gray-600 hover:text-gray-900'
              }`}>
            🏢 Công ty
          </button>
          <button type="button" onClick={() => setKind('walkin')}
            className={`px-3 py-1.5 rounded-md text-xs font-semibold transition flex items-center gap-1.5 ${kind === 'walkin'
              ? 'bg-amber-500 text-white shadow'
              : 'text-gray-600 hover:text-gray-900'
              }`}>
            👤 Khách lẻ
          </button>
        </div>
        {/* ── 2026-11-11: Khoảng ngày (mặc định tháng này; × = tất cả) ── */}
        <DateRangePicker
          value={range} onChange={setRange}
          presets={['thisMonth', 'thisQuarter', 'thisYear']}
          align="left"
          placeholder="Tất cả thời gian"
          className="w-[300px] shrink-0" />
        <div className="flex-1" />
        <button type="button" onClick={() => setSortPick(true)}
          disabled={loading || exporting}
          title="Xuất PDF báo cáo doanh thu theo khoảng ngày đang chọn (cả công ty và khách lẻ)"
          className="px-3 py-2 rounded-lg bg-emerald-600 text-white text-xs font-semibold whitespace-nowrap
            hover:bg-emerald-700 disabled:opacity-50">
          {exporting ? '⏳ Đang tạo…' : '📄 Xuất báo cáo doanh thu'}
        </button>
      </div>

      {/* Desktop table — chỉ hiện lg+ */}
      <div className="hidden lg:block flex-1 overflow-auto rounded-xl border border-gray-200 bg-white">
        {/* 2026-11-08 (rev4): table-layout fixed + colgroup — đảm bảo widths
            giống hệt ở cả 2 tab Công ty / Khách lẻ, không bị flick layout. */}
        <table className="w-full text-sm min-w-[900px]" style={{ tableLayout: 'fixed' }}>
          {/* 2026-11-12: KHÔNG chèn comment JSX giữa các <col/> — sinh whitespace
              text node → React warning validateDOMNesting trong <colgroup>.
              Thứ tự cột: Tên · Tổng tiền vé · Phí xuất vé · Doanh thu · Công nợ · Ngày sắp tới.
              2026-12-18: nới cột Công nợ (badge ngày) + min-w cho bảng để cột phải hẹp
              (layout 2 cột) không bị dồn lệch; cuộn ngang khi cần. */}
          <colgroup>
            <col style={{ width: '24%' }} />
            <col style={{ width: '12%' }} />
            <col style={{ width: '14%' }} />
            <col style={{ width: '13%' }} />
            <col style={{ width: '24%' }} />
            <col style={{ width: '13%' }} />
          </colgroup>
          <thead className="sticky top-0 z-10 bg-gray-50">
            {/* 2026-11-08 (rev5): tương tự body — pseudo ::after inset khỏi
                top/bottom header cell → giao điểm mượt với line ngang. */}
            <tr className={``}>
              {/* 2026-11-08 (rev3): Để các cột auto-size cho cân, chỉ fix width
                  cột "Công nợ" (vì badges cần chỗ cố định 3/dòng). */}
              <th className="px-3 py-2 text-xs font-bold text-gray-600 bg-gray-50 text-left whitespace-nowrap">
                Tên khách hàng
              </th>
              <SortH k="ticket" align="right">Tổng tiền vé</SortH>
              <SortH k="iss" align="right">Tổng phí xuất vé</SortH>
              <SortH k="revenue" align="right">Tổng doanh thu</SortH>
              <SortH k="debt" align="right">Công nợ hiện tại</SortH>
              <SortH k="date" align="right">Ngày sắp tới</SortH>
            </tr>
          </thead>
          <tbody>
            {loading && filtered.length === 0 ? (
              <tr><td colSpan={6} className="text-center text-xs text-gray-400 italic py-10">Đang tải…</td></tr>
            ) : filtered.length === 0 ? (
              <tr><td colSpan={6} className="text-center text-xs text-gray-400 italic py-10">Không có khách hàng</td></tr>
            ) : filtered.map(r => (
              <tr key={r.key} className={`border-t border-gray-100 hover:bg-blue-50/30`}>
                <td className="px-3 py-3 font-semibold text-gray-900 whitespace-normal break-words">
                  {/* 2026-11-08 (rev4): Click vào TÊN (cả khách lẻ + công ty)
                      → mở modal Ngày quan trọng & ghi chú. Khách lẻ có thêm
                      section Người giới thiệu ở trên. Noti nhỏ (N) khi có note. */}
                  <CustomerNameBlock r={r} onMeta={setEditFor} />
                </td>
                <td className="px-3 py-3.5 text-right font-mono tabular-nums">{formatMoney(r.ticket, 'VND', { withUnit: false })}</td>
                <td className="px-3 py-3.5 text-right font-mono tabular-nums whitespace-nowrap">
                  {/* 2026-12-01: phí xuất vé QT/QN gần nhất chuyển sang click ở ĐÂY. */}
                  <button type="button"
                    onClick={() => setDetailFor({ row: r, mode: 'revenue' })}
                    title="Click để xem phí xuất vé Quốc tế / Quốc nội gần nhất"
                    className="hover:bg-blue-50 rounded px-1 -mx-1 cursor-pointer underline decoration-dotted decoration-blue-300">
                    {formatMoney(r.iss, 'VND', { withUnit: false })}
                  </button>
                  {/* 2026-11-08 (rev2): gộp số vé đã mua vào trong ngoặc, sau phí xuất vé. */}
                  <span className="ml-1 text-[11px] font-sans text-blue-700 font-semibold">
                    ({r.ticketCount} vé)
                  </span>
                </td>
                <td className="px-3 py-3.5 text-right font-mono tabular-nums font-bold text-emerald-700">
                  <button type="button"
                    onClick={() => onOpenInvoices?.(r)}
                    title="Click để xem hóa đơn của khách hàng này (mới nhất trước)"
                    className="hover:bg-emerald-50 rounded px-1 -mx-1 cursor-pointer underline decoration-dotted decoration-emerald-300">
                    {formatMoney(r.revenue, 'VND', { withUnit: false })}
                  </button>
                </td>
                <td className="px-3 py-3.5 text-right font-mono tabular-nums font-bold">
                  {Math.abs(r.debt) > 0.5 ? (
                    <>
                      <button type="button"
                        onClick={() => setDebtFor(r)}
                        title="Click để xem chi tiết hóa đơn / booking chưa thanh toán"
                        className={`${r.debt < 0
                          ? 'text-emerald-700 hover:bg-emerald-50 decoration-emerald-300'
                          : 'text-rose-700 hover:bg-rose-50 decoration-rose-300'} rounded px-1 -mx-1 cursor-pointer underline decoration-dotted`}>
                        {formatMoney(r.debt, 'VND', { withUnit: false })}
                      </button>
                      <DebtDatesBadges bookings={r.unpaidBookings} />
                    </>
                  ) : <span className="text-gray-400">—</span>}
                </td>
                <td className="px-3 py-3.5 text-right">
                  {/* 2026-11-08 (rev4): canh phải — dòng 1 thứ + ngày, dòng 2
                      label + số ngày còn lại. */}
                  {r.upcoming && r.upcoming.length > 0 ? (
                    <div className="flex flex-col gap-1.5 items-end">
                      {r.upcoming.map((d, i) => (
                        <div key={i} className="text-xs leading-tight text-right">
                          <div className="font-bold text-indigo-700 whitespace-nowrap">
                            {vnWeekday(d._date)}, {fmtLocalDate(d._date)}
                          </div>
                          <div className="text-[11px] text-gray-500 break-words">
                            {d.label}
                            <span className="ml-1 text-[10px] text-gray-400">
                              (còn {daysUntil(d._date)} ngày{d.year ? ' · 1 lần' : ''})
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : <span className="text-xs text-gray-400 italic">—</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Mobile cards — thay bảng trên mobile (lg:hidden).
          2026-12-18: cao 600px để hiện nhiều dòng hơn (biểu đồ đẩy bảng xuống);
          trang vẫn cuộn dọc được, vùng bảng cuộn riêng. */}
      <div className="lg:hidden h-[600px] overflow-auto overscroll-contain space-y-2 no-scrollbar">
        {loading && filtered.length === 0 ? (
          <div className="text-center text-xs text-gray-400 italic py-10">Đang tải…</div>
        ) : filtered.length === 0 ? (
          <div className="text-center text-xs text-gray-400 italic py-10">Không có khách hàng</div>
        ) : filtered.map(r => (
          <MobileCustomerCard key={r.key} r={r}
            onMeta={setEditFor}
            onFees={() => setDetailFor({ row: r, mode: 'revenue' })}
            onRevenue={() => onOpenInvoices?.(r)}
            onDebt={() => setDebtFor(r)} />
        ))}
      </div>

      </div>{/* /cột phải */}

      {/* 2026-11-12: FAB mobile — filter · toggle CTY/LẺ · xuất báo cáo */}
      <MobileFabCluster storageKey="vmbCustomersFab">
        <Fab tone="filter" title="Tìm & lọc ngày" onClick={() => setMobilePanel(true)}>🔍</Fab>
        <Fab tone="toggle" title="Chuyển Công ty / Khách lẻ"
          onClick={() => setKind(k => k === 'company' ? 'walkin' : 'company')}>
          {kind === 'company' ? 'CTY' : 'LẺ'}
        </Fab>
        <Fab tone="export" title="Xuất báo cáo doanh thu"
          onClick={() => !loading && !exporting && setSortPick(true)}>📊</Fab>
      </MobileFabCluster>

      {mobilePanel && (
        <Modal open onClose={() => setMobilePanel(false)} title="Tìm & lọc" size="md">
          <div className="space-y-3">
            <div>
              <label className="block text-xs font-semibold text-gray-600 mb-1">Tìm khách hàng</label>
              <input type="search" value={q} onChange={e => setQ(e.target.value)}
                placeholder="Tìm khách hàng…"
                className="w-full px-3 py-2 rounded-lg border border-gray-300 bg-white text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-200" />
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-600 mb-1">Khoảng ngày</label>
              <DateRangePicker value={range} onChange={setRange}
                presets={['thisMonth', 'thisQuarter', 'thisYear']} align="left"
                placeholder="Tất cả thời gian" portal />
            </div>
            <div className="pt-1">
              <div className="text-xs font-semibold text-gray-600 mb-1">Loại khách</div>
              <div className="flex gap-2">
                <button type="button" onClick={() => setKind('company')}
                  className={`flex-1 px-3 py-2 rounded-lg text-xs font-semibold border ${kind === 'company' ? 'bg-blue-600 text-white border-blue-600' : 'bg-white text-gray-600 border-gray-300'}`}>
                  🏢 Công ty
                </button>
                <button type="button" onClick={() => setKind('walkin')}
                  className={`flex-1 px-3 py-2 rounded-lg text-xs font-semibold border ${kind === 'walkin' ? 'bg-amber-500 text-white border-amber-500' : 'bg-white text-gray-600 border-gray-300'}`}>
                  👤 Khách lẻ
                </button>
              </div>
            </div>
            {/* 2026-12-09: Sắp xếp danh sách (mobile) — bảng desktop sort bằng
                click header, mobile không có nên bổ sung ở đây. Bấm lại cùng
                tiêu chí để đảo chiều cao ↔ thấp. */}
            <div className="pt-1">
              <div className="text-xs font-semibold text-gray-600 mb-1">Sắp xếp</div>
              <div className="grid grid-cols-2 gap-2">
                {[
                  { key: 'revenue', label: '🎫 Doanh thu' },
                  { key: 'debt', label: '💰 Công nợ' },
                  { key: 'ticketCount', label: '📄 Số vé' },
                  { key: 'iss', label: '🧾 Phí xuất vé' },
                  { key: 'date', label: '🕑 Gần đây' },
                ].map(o => {
                  const active = sortKey === o.key
                  const arrow = active ? (sortDir === 'asc' ? ' ▲' : ' ▼') : ''
                  return (
                    <button key={o.key} type="button" onClick={() => toggleSort(o.key)}
                      className={`px-3 py-2 rounded-lg text-xs font-semibold border text-left ${active ? 'bg-blue-600 text-white border-blue-600' : 'bg-white text-gray-600 border-gray-300'}`}>
                      {o.label}{arrow}
                    </button>
                  )
                })}
              </div>
              <div className="text-[11px] text-gray-500 mt-1">
                Bấm lại tiêu chí đang chọn để đảo chiều cao ↔ thấp.
              </div>
            </div>
          </div>
        </Modal>
      )}

      {sortPick && (
        <ReportSortModal
          onClose={() => setSortPick(false)}
          onPick={(key) => { setSortPick(false); onExportRevenue(key) }} />
      )}
      {debtFor && (
        <DebtDetailModal row={debtFor} onClose={() => setDebtFor(null)} />
      )}
      {detailFor && (
        <RevenueDetailModal
          row={detailFor.row}
          mode={detailFor.mode}
          onClose={() => setDetailFor(null)}
          onReferrerSaved={(pid, ref) => {
            // Cập nhật in-place walkInPassengers để row + modal re-render với
            // referrer mới (khỏi phải refetch cả list).
            setWalkInPassengers(list => list.map(p =>
              p.id === pid ? { ...p, referrerName: ref } : p
            ))
            setDetailFor(d => d && d.row.passengerId === pid
              ? { ...d, row: { ...d.row, referrerName: ref } }
              : d)
          }}
        />
      )}
      {editFor && (
        <CustomerMetaModal
          customer={editFor}
          initialDates={metaOf(meta, editFor.key).dates}
          initialNotes={metaOf(meta, editFor.key).notes}
          onClose={() => setEditFor(null)}
          onSave={({ dates, notes }) => {
            onMetaChanged(editFor.key, { dates, notes })
            setEditFor(null)
          }}
          onReferrerSaved={editFor.isWalkIn ? ((pid, ref) => {
            setWalkInPassengers(list => list.map(p =>
              p.id === pid ? { ...p, referrerName: ref } : p))
            setEditFor(f => f && f.passengerId === pid
              ? { ...f, referrerName: ref } : f)
          }) : null}
        />
      )}
    </div>
  )
}

// ═══════════════════════════════════════════════════════════
//  2026-11-11 (rev2): ReportSortModal — chọn cách sắp xếp báo cáo
//    Bấm "Xuất báo cáo doanh thu" → mở modal này. Bấm nút nào thì file PDF
//    sắp xếp theo kiểu đó (cao → thấp), riêng từng nhóm công ty / khách lẻ.
// ═══════════════════════════════════════════════════════════
const REPORT_SORTS = [
  {
    key: 'revenue', icon: '🎫', label: 'Tổng tiền vé đã mua (cao đến thấp)',
    hint: 'Khách mua nhiều tiền vé nhất đứng đầu.'
  },
  {
    key: 'iss', icon: '🧾', label: 'Tổng phí xuất vé đã thu (cao đến thấp)',
    hint: 'Khách đóng nhiều phí xuất vé nhất đứng đầu.'
  },
  {
    key: 'debt', icon: '💰', label: 'Công nợ (cao đến thấp)',
    hint: 'Khách còn nợ nhiều nhất đứng đầu.'
  },
  // 2026-11-20: Option thứ 4 — báo cáo công nợ (chỉ data khách còn nợ).
  {
    key: 'debt-only', icon: '📋', label: 'Báo cáo công nợ (chỉ khách còn nợ)',
    hint: 'Chỉ liệt kê khách còn công nợ. Bỏ các card tổng; cột gọn.'
  },
]

function ReportSortModal({ onClose, onPick }) {
  return (
    <Modal open onClose={onClose} title="Xuất báo cáo doanh thu" size="md">
      <div className="text-xs text-gray-600 mb-3">
        Chọn cách sắp xếp dữ liệu trong báo cáo. Khách <b>công ty</b> và <b>khách lẻ</b> được
        sắp xếp riêng từng nhóm.
      </div>
      <div className="space-y-2">
        {REPORT_SORTS.map(o => (
          <button key={o.key} type="button" onClick={() => onPick(o.key)}
            className="w-full text-left p-3 rounded-xl border border-gray-200 bg-white
              hover:border-emerald-400 hover:bg-emerald-50 transition flex items-center gap-3">
            <span className="w-9 h-9 shrink-0 rounded-lg bg-emerald-100 flex items-center justify-center text-lg">
              {o.icon}
            </span>
            <span className="min-w-0">
              <span className="block text-sm font-bold text-gray-900">{o.label}</span>
              <span className="block text-[11px] text-gray-500">{o.hint}</span>
            </span>
          </button>
        ))}
      </div>
    </Modal>
  )
}

/**
 * 2026-11-11: Ô thông số ở đầu tab Khách hàng. Số tiền luôn là VNĐ nên không
 * in đơn vị trong ô cho gọn; `sub` là dòng phụ nhỏ bên dưới (số khách / số vé).
 */
/**
 * 2026-11-12: Card khách hàng cho MOBILE — thay 1 dòng bảng. Giữ nguyên các
 *   hành động: bấm tên → meta; doanh thu → chi tiết; công nợ → chi tiết nợ.
 */
function MobileCustomerCard({ r, onMeta, onFees, onRevenue, onDebt }) {
  // 2026-11-12: có công nợ → nền cam nhạt; hết nợ → trắng.
  const toneCls = r.debt > 0 ? 'bg-amber-50 border-amber-200' : 'bg-white border-gray-200'
  return (
    <div className={`border rounded-2xl p-3 shadow-sm ${toneCls}`}>
      <CustomerNameBlock r={r} onMeta={onMeta} />

      <div className="grid grid-cols-2 gap-x-3 gap-y-2 mt-3 pt-3 border-t border-dashed border-gray-200">
        <div>
          <div className="text-[10px] uppercase tracking-wide text-gray-400">Tổng tiền vé</div>
          <div className="font-mono tabular-nums font-bold text-gray-800 text-sm">{formatMoney(r.ticket, 'VND', { withUnit: false })}</div>
        </div>
        <div className="text-right">
          <div className="text-[10px] uppercase tracking-wide text-gray-400">Phí xuất vé <span className="text-blue-700 font-semibold">({r.ticketCount} vé)</span></div>
          <button type="button" onClick={onFees}
            className="font-mono tabular-nums font-bold text-gray-800 text-sm underline decoration-dotted decoration-blue-300">
            {formatMoney(r.iss, 'VND', { withUnit: false })}
          </button>
        </div>
        <div>
          <div className="text-[10px] uppercase tracking-wide text-gray-400">Doanh thu</div>
          <button type="button" onClick={onRevenue}
            className="font-mono tabular-nums font-bold text-emerald-700 text-sm underline decoration-dotted decoration-emerald-300">
            {formatMoney(r.revenue, 'VND', { withUnit: false })}
          </button>
        </div>
        <div className="text-right">
          <div className="text-[10px] uppercase tracking-wide text-gray-400">Công nợ hiện tại</div>
          {Math.abs(r.debt) > 0.5 ? (
            <button type="button" onClick={onDebt}
              className={`font-mono tabular-nums font-bold text-sm underline decoration-dotted ${r.debt < 0 ? 'text-emerald-700 decoration-emerald-300' : 'text-rose-700 decoration-rose-300'}`}>
              {formatMoney(r.debt, 'VND', { withUnit: false })}
            </button>
          ) : <div className="text-gray-400">—</div>}
        </div>
      </div>

      {Math.abs(r.debt) > 0.5 && <div className="mt-2"><DebtDatesBadges bookings={r.unpaidBookings} fluid /></div>}

      {r.upcoming && r.upcoming.length > 0 && (
        <div className="mt-3 pt-2 border-t border-dashed border-gray-200">
          <div className="text-[10px] uppercase tracking-wide text-gray-400 mb-1">Ngày sắp tới</div>
          <div className="flex flex-col gap-1">
            {r.upcoming.map((d, i) => (
              <div key={i} className="text-xs leading-tight">
                <span className="font-bold text-indigo-700">{vnWeekday(d._date)}, {fmtLocalDate(d._date)}</span>
                <span className="text-[11px] text-gray-500"> · {d.label}
                  <span className="ml-1 text-[10px] text-gray-400">(còn {daysUntil(d._date)} ngày{d.year ? ' · 1 lần' : ''})</span>
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

function StatTile({ label, value, sub, tone = 'slate', align = 'left' }) {
  const toneCls = {
    slate: 'text-gray-900',
    emerald: 'text-emerald-700',
    rose: 'text-rose-700',
  }[tone] || 'text-gray-900'
  // 2026-11-12: canh phải chỉ trên MOBILE (desktop giữ nguyên canh trái).
  const alignCls = align === 'right' ? 'text-right sm:text-left' : ''
  return (
    <div className={`rounded-xl border border-gray-200 bg-white px-4 py-3.5 flex flex-col justify-center min-h-[84px] ${alignCls}`}>
      <div className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">{label}</div>
      <div className={`font-mono tabular-nums text-xl font-bold leading-tight mt-0.5 ${toneCls}`}>
        {formatMoney(value, 'VND', { withUnit: false })}
      </div>
      {sub && <div className="text-[11px] text-gray-400 leading-tight mt-0.5">{sub}</div>}
    </div>
  )
}

function fmtLocalDate(d) {
  const dd = String(d.getDate()).padStart(2, '0')
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  return `${dd}/${mm}/${d.getFullYear()}`
}

// ───────────────────────────────────────────────────────────
//  2026-11-07 (rev): CustomerMetaModal — dates + notes, có thể sửa
//    inline (double-click hoặc nút ✎). Size 80dvw × 70dvh theo yêu cầu.
// ───────────────────────────────────────────────────────────
function newId() {
  return (typeof crypto !== 'undefined' && crypto.randomUUID)
    ? crypto.randomUUID()
    : `id-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}

function TicketHistoryPanel({ rows }) {
  const total = rows.reduce(
    (a, r) => ({ ticket: a.ticket + r.ticketPrice, iss: a.iss + r.issuanceFee }),
    { ticket: 0, iss: 0 })

  if (rows.length === 0) {
    return (
      <div className="py-16 text-center text-slate-400">
        <div className="text-4xl opacity-40 mb-2">🎫</div>
        <div className="text-sm italic">Khách này chưa có vé nào.</div>
      </div>
    )
  }

  return (
    <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
      <table className="w-full text-sm">
        <thead className="bg-slate-50 border-b border-slate-200">
          <tr>
            <th className="px-3 py-2.5 text-left text-[11px] font-bold text-slate-600 uppercase tracking-wide w-32">Ngày xuất vé</th>
            <th className="px-3 py-2.5 text-left text-[11px] font-bold text-slate-600 uppercase tracking-wide w-36">Mã booking</th>
            <th className="px-3 py-2.5 text-left text-[11px] font-bold text-slate-600 uppercase tracking-wide w-32">Hành trình</th>
            <th className="px-3 py-2.5 text-left text-[11px] font-bold text-slate-600 uppercase tracking-wide">Hành khách</th>
            <th className="px-3 py-2.5 text-right text-[11px] font-bold text-slate-600 uppercase tracking-wide w-32">Tiền vé</th>
            <th className="px-3 py-2.5 text-right text-[11px] font-bold text-slate-600 uppercase tracking-wide w-32">Phí xuất vé</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={`${r.ticketId ?? i}`} className="border-b border-slate-100 hover:bg-slate-50/60 align-top">
              <td className="px-3 py-2 text-xs text-slate-700 whitespace-nowrap">{fmtDMY(r.saleDate)}</td>
              <td className="px-3 py-2">
                <div className="flex flex-wrap items-center gap-1">
                  <span className="inline-block px-2 py-0.5 rounded font-mono font-bold text-[11px] bg-gray-900 text-white whitespace-nowrap">
                    {r.bookingCode}
                  </span>
                  {r.airlineCode && (
                    <span className="inline-block px-2 py-0.5 rounded font-mono font-bold text-[10px] whitespace-nowrap"
                      style={{ background: airlineColor(r.airlineCode), color: textOn(airlineColor(r.airlineCode)) }}>
                      {r.airlineCode}
                    </span>
                  )}
                  {r.isRefund && (
                    <span className="inline-block px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-800 whitespace-nowrap">
                      Hoàn
                    </span>
                  )}
                </div>
              </td>
              <td className="px-3 py-2 font-mono text-blue-700 font-semibold text-xs">{r.route || '—'}</td>
              <td className="px-3 py-2 text-xs">
                <span className="font-semibold text-slate-800">{r.passengerName}</span>
                {r.ticketNumber && (
                  <span className="ml-1 font-mono text-[10px] text-slate-400">#{r.ticketNumber}</span>
                )}
              </td>
              <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-800 whitespace-nowrap">
                {formatMoney(r.ticketPrice, 'VND', { withUnit: false })}
              </td>
              <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-800 whitespace-nowrap">
                {formatMoney(r.issuanceFee, 'VND', { withUnit: false })}
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="bg-emerald-100 border-t-2 border-emerald-200">
            <td colSpan={4} className="px-3 py-3 text-right font-bold text-emerald-800 text-sm uppercase tracking-wide">
              Tổng cộng · {rows.length} vé
            </td>
            <td className="px-3 py-3 text-right font-mono tabular-nums font-black text-emerald-800 text-base whitespace-nowrap">
              {formatMoney(total.ticket, 'VND', { withUnit: false })}
            </td>
            <td className="px-3 py-3 text-right font-mono tabular-nums font-black text-emerald-800 text-base whitespace-nowrap">
              {formatMoney(total.iss, 'VND', { withUnit: false })}
            </td>
          </tr>
        </tfoot>
      </table>
    </div>
  )
}

function CustomerMetaModal({ customer, initialDates, initialNotes, onClose, onSave, onReferrerSaved }) {
  const [dates, setDates] = useState(() => initialDates.map(d => ({ ...d })))
  const [notes, setNotes] = useState(() => initialNotes.map(n => ({ ...n })))
  // 2026-11-07 (rev): panel toggle thay cho 2 cột. Default = 'notes'.
  const [panel, setPanel] = useState('notes')   // 'notes' | 'dates'

  // Form thêm ngày
  const [dLabel, setDLabel] = useState('')
  const [dDay, setDDay] = useState('')
  const [dMonth, setDMonth] = useState('')
  const [dYear, setDYear] = useState('')   // optional
  // Form thêm note
  const [nText, setNText] = useState('')
  // Inline edit state
  const [editingDateId, setEditingDateId] = useState(null)
  const [editingNoteId, setEditingNoteId] = useState(null)

  const addDate = () => {
    const dd = parseInt(dDay, 10), mm = parseInt(dMonth, 10)
    const yy = dYear.trim() ? parseInt(dYear, 10) : null
    if (!dLabel.trim()) return toast.error('Nhập nhãn ngày')
    // 2026-11-07: dùng validateCalendarDate thay check rời rạc.
    const err = validateCalendarDate(dd, mm, yy)
    if (err) {
      toast.error(err)
      // user yêu cầu: lỗi → xoá ngày vừa nhập.
      setDDay(''); setDMonth(''); setDYear('')
      return
    }
    setDates(l => [...l, {
      id: newId(), label: dLabel.trim(), day: dd, month: mm, year: yy, isLunar: false,
    }])
    setDLabel(''); setDDay(''); setDMonth(''); setDYear('')
  }
  const removeDate = (id) => setDates(l => l.filter(x => x.id !== id))
  const updateDate = (id, patch) => setDates(l => l.map(x => x.id === id ? { ...x, ...patch } : x))

  const addNote = () => {
    const t = nText.trim()
    if (!t) return toast.error('Nhập nội dung ghi chú')
    setNotes(l => [...l, { id: newId(), text: t, createdAt: Date.now() }])
    setNText('')
  }
  const removeNote = (id) => setNotes(l => l.filter(x => x.id !== id))
  const updateNote = (id, patch) => setNotes(l => l.map(x => x.id === id ? { ...x, ...patch } : x))

  return createPortal(
    <div className="fixed inset-0 z-[200] flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-slate-900/60 backdrop-blur-md" onClick={onClose} />
      {/* 2026-11-08 (rev4): Nền slate-100 (tối hơn trắng) — darkmode remap sang
          #1e293b, light mode cũng dịu hơn gradient trắng trước đây. */}
      <div className="relative w-[80dvw] h-[80dvh] bg-slate-100 rounded-2xl shadow-2xl flex flex-col overflow-hidden ring-1 ring-black/10">
        {/* ── Header gradient — dịu hơn: indigo-700 → blue-700 ── */}
        <div className="shrink-0 px-6 py-4 bg-gradient-to-r from-indigo-700 to-blue-700 text-white flex items-center justify-between">
          <div className="min-w-0 flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-white/15 flex items-center justify-center text-xl backdrop-blur-sm">
              🗂️
            </div>
            <div className="min-w-0">
              <div className="text-base font-bold">Ngày quan trọng &amp; ghi chú</div>
              <div className="text-xs text-white/80 truncate">{customer.name}</div>
            </div>
          </div>
          <button onClick={onClose}
            className="w-9 h-9 rounded-lg text-white/80 hover:bg-white/15 text-xl shrink-0">×</button>
        </div>

        {/* 2026-11-08: Section Người giới thiệu — chỉ khách lẻ. Ở đầu modal
            để nhân viên bàn luôn thấy trước khi scroll xuống ngày/ghi chú. */}
        {customer.isWalkIn && customer.passengerId != null && (
          <div className="shrink-0 px-6 pt-4">
            <ReferrerEditor row={customer} onSaved={onReferrerSaved} />
          </div>
        )}

        {/* ── Panel toggle (segmented) ── */}
        <div className="shrink-0 px-6 pt-4">
          <div className="inline-flex p-1 rounded-xl bg-slate-200 border border-slate-300">
            <button onClick={() => setPanel('notes')}
              className={`px-4 py-2 rounded-lg text-sm font-semibold transition flex items-center gap-2 ${panel === 'notes'
                ? 'bg-white shadow text-amber-700'
                : 'text-slate-500 hover:text-slate-800'
                }`}>
              <span>📝</span> Ghi chú
              <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full ${panel === 'notes' ? 'bg-amber-100 text-amber-800' : 'bg-slate-200 text-slate-600'
                }`}>{notes.length}</span>
            </button>
            <button onClick={() => setPanel('dates')}
              className={`px-4 py-2 rounded-lg text-sm font-semibold transition flex items-center gap-2 ${panel === 'dates'
                ? 'bg-white shadow text-indigo-700'
                : 'text-slate-500 hover:text-slate-800'
                }`}>
              <span>📅</span> Ngày quan trọng
              <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full ${panel === 'dates' ? 'bg-indigo-100 text-indigo-800' : 'bg-slate-200 text-slate-600'
                }`}>{dates.length}</span>
            </button>
            <button onClick={() => setPanel('tickets')}
              className={`px-4 py-2 rounded-lg text-sm font-semibold transition flex items-center gap-2 ${panel === 'tickets'
                ? 'bg-white shadow text-emerald-700'
                : 'text-slate-500 hover:text-slate-800'
                }`}>
              <span>🎫</span> Lịch sử đặt vé
              <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full ${panel === 'tickets' ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-600'
                }`}>{(customer.history || []).length}</span>
            </button>
          </div>
        </div>

        {/* ── Body ── */}
        <div className="flex-1 overflow-y-auto px-6 py-4 min-h-0">
          {panel === 'tickets' ? (
            <TicketHistoryPanel rows={customer.history || []} />
          ) : panel === 'notes' ? (
            <NotesPanel
              notes={notes} nText={nText} setNText={setNText}
              addNote={addNote} removeNote={removeNote} updateNote={updateNote}
              editingNoteId={editingNoteId} setEditingNoteId={setEditingNoteId}
            />
          ) : (
            <DatesPanel
              dates={dates}
              dLabel={dLabel} setDLabel={setDLabel}
              dDay={dDay} setDDay={setDDay}
              dMonth={dMonth} setDMonth={setDMonth}
              dYear={dYear} setDYear={setDYear}
              addDate={addDate} removeDate={removeDate} updateDate={updateDate}
              editingDateId={editingDateId} setEditingDateId={setEditingDateId}
            />
          )}
        </div>

        {/* ── Footer ── */}
        <div className="shrink-0 px-6 py-3 border-t border-slate-200 bg-white flex items-center gap-2">
          <div className="text-[11px] text-slate-500">
            {dates.length} ngày · {notes.length} ghi chú
          </div>
          <div className="flex-1" />
          <button onClick={onClose}
            className="px-4 py-2 text-sm text-gray-600 hover:bg-gray-100 rounded-lg font-medium">Huỷ</button>
          <button onClick={() => onSave({ dates, notes })}
            className="px-5 py-2 text-sm font-bold rounded-lg bg-gradient-to-r from-indigo-600 to-blue-600 text-white shadow-md shadow-indigo-500/30 hover:shadow-lg">
            💾 Lưu
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}

// ── Panel: Ghi chú ─────────────────────────────────────────
function NotesPanel({ notes, nText, setNText, addNote, removeNote, updateNote, editingNoteId, setEditingNoteId }) {
  return (
    <div className="space-y-4">
      {/* 2026-11-08 (rev4): Tone neutral — bỏ gradient vàng chói. */}
      <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 shadow-sm space-y-3">
        <div className="text-[11px] font-bold uppercase tracking-wide text-amber-700 flex items-center gap-2">
          <span>✍️</span> Thêm ghi chú mới
        </div>
        <textarea value={nText} onChange={e => setNText(e.target.value)}
          placeholder="VD: Khách thích gộp HĐ đầu tháng; email kế toán nh.lan@example.com; thường đặt vé thứ 6…"
          rows={4}
          className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-200 resize-y leading-relaxed" />
        <div className="flex justify-end">
          <button type="button" onClick={addNote}
            className="h-10 px-4 rounded-lg bg-amber-600 text-white text-xs font-bold hover:bg-amber-500">
            + Thêm ghi chú
          </button>
        </div>
      </div>

      {notes.length === 0 ? (
        <EmptyState icon="📝" text="Chưa có ghi chú nào — thêm ghi chú đầu tiên ở trên." />
      ) : (
        <ul className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          {notes.map(n => (
            <li key={n.id}
              className="rounded-xl border border-slate-200 bg-white shadow-sm hover:shadow-md transition overflow-hidden">
              {editingNoteId === n.id ? (
                <NoteEditRow value={n} onCancel={() => setEditingNoteId(null)}
                  onSave={(patch) => { updateNote(n.id, patch); setEditingNoteId(null) }} />
              ) : (
                <>
                  <div className="h-1 bg-gradient-to-r from-amber-400 to-orange-400" />
                  <div className="p-3 flex items-start gap-2">
                    <div className="flex-1 whitespace-pre-wrap text-sm leading-relaxed text-slate-800 min-w-0 break-words">
                      {n.text}
                    </div>
                    <div className="shrink-0 flex items-start gap-1">
                      <button onClick={() => setEditingNoteId(n.id)}
                        title="Sửa"
                        className="text-indigo-600 hover:bg-indigo-50 rounded-md w-8 h-8 text-sm font-semibold">✎</button>
                      <button onClick={() => removeNote(n.id)}
                        title="Xoá"
                        className="text-rose-600 hover:bg-rose-50 rounded-md w-8 h-8 text-lg leading-none">×</button>
                    </div>
                  </div>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

// ── Panel: Ngày quan trọng ─────────────────────────────────
function DatesPanel({
  dates, dLabel, setDLabel, dDay, setDDay, dMonth, setDMonth, dYear, setDYear,
  addDate, removeDate, updateDate, editingDateId, setEditingDateId,
}) {
  return (
    <div className="space-y-4">
      {/* 2026-11-08 (rev4): Tone neutral — bỏ gradient chói, dùng slate-50/100. */}
      <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 shadow-sm space-y-3">
        <div className="text-[11px] font-bold uppercase tracking-wide text-indigo-700 flex items-center gap-2">
          <span>➕</span> Thêm ngày mới
        </div>
        <input type="text" value={dLabel} onChange={e => setDLabel(e.target.value)}
          placeholder="Nhãn (VD: SN sếp Hùng, SN chị Lan, Kỷ niệm thành lập…)"
          className="w-full h-10 px-3 py-0 rounded-lg border border-slate-300 bg-white text-sm outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-200" />
        <div className="flex flex-wrap gap-2 items-end">
          <LabeledInput label="Ngày" value={dDay} onChange={setDDay} width="w-20" placeholder="DD" maxLen={2} />
          <LabeledInput label="Tháng" value={dMonth} onChange={setDMonth} width="w-20" placeholder="MM" maxLen={2} />
          <LabeledInput label="Năm (tuỳ chọn)" value={dYear} onChange={setDYear} width="w-28" placeholder="YYYY" maxLen={4} />
          <div className="flex-1" />
          <button type="button" onClick={addDate}
            className="h-10 px-4 rounded-lg bg-indigo-700 text-white text-xs font-bold hover:bg-indigo-600">
            + Thêm ngày
          </button>
        </div>
        <div className="text-[10px] text-slate-500">
          💡 Không nhập năm → lặp lại hàng năm. Nhập năm → ngày 1-lần (VD kỷ niệm năm 2027).
        </div>
      </div>

      {dates.length === 0 ? (
        <EmptyState icon="📅" text="Chưa có ngày nào — thêm sinh nhật / kỷ niệm ở trên." />
      ) : (
        <ul className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
          {dates.map(d => (
            <li key={d.id}
              className="rounded-xl border border-slate-200 bg-slate-50 shadow-sm hover:shadow-md transition overflow-hidden">
              {editingDateId === d.id ? (
                <DateEditRow value={d} onCancel={() => setEditingDateId(null)}
                  onSave={(patch) => { updateDate(d.id, patch); setEditingDateId(null) }} />
              ) : (
                <div className="p-3 flex items-center gap-3">
                  <div className="shrink-0 w-14 h-14 rounded-xl bg-indigo-700 text-white flex flex-col items-center justify-center">
                    <div className="text-[9px] uppercase tracking-wider leading-none mt-0.5">Th {d.month}</div>
                    <div className="text-xl font-black leading-none">{d.day}</div>
                    {d.year && <div className="text-[9px] opacity-80 leading-none mt-0.5">{d.year}</div>}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-semibold text-slate-900 truncate">{d.label}</div>
                    <div className="text-[11px] text-slate-500">
                      {fmtDateDMY(d)} · {d.year ? '1 lần' : 'Hàng năm'}
                    </div>
                  </div>
                  <div className="shrink-0 flex items-start gap-1">
                    <button onClick={() => setEditingDateId(d.id)}
                      title="Sửa"
                      className="text-indigo-600 hover:bg-indigo-50 rounded-md w-8 h-8 text-sm font-semibold">✎</button>
                    <button onClick={() => removeDate(d.id)}
                      title="Xoá"
                      className="text-rose-600 hover:bg-rose-50 rounded-md w-8 h-8 text-lg leading-none">×</button>
                  </div>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function LabeledInput({ label, value, onChange, width = 'w-24', placeholder, maxLen = 4 }) {
  // 2026-11-07: input chỉ nhận số, bỏ spinner. Chặn chữ cái / ký tự đặc biệt
  //   ngay từ onChange (regex /\D/g). maxLen = số ký tự tối đa.
  const handleChange = (e) => {
    const digits = e.target.value.replace(/\D/g, '').slice(0, maxLen)
    onChange(digits)
  }
  return (
    <div className={width}>
      <div className="text-[10px] font-semibold text-indigo-700 mb-1">{label}</div>
      <input type="text" inputMode="numeric" pattern="[0-9]*"
        value={value} onChange={handleChange}
        placeholder={placeholder}
        className="w-full h-10 px-2 rounded-lg border border-indigo-200 bg-white text-sm font-mono text-center outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-200" />
    </div>
  )
}

function EmptyState({ icon, text }) {
  return (
    <div className="py-12 text-center">
      <div className="text-5xl mb-2 opacity-40">{icon}</div>
      <div className="text-sm text-slate-400 italic">{text}</div>
    </div>
  )
}

function fmtDateDMY(d) {
  const dd = String(d.day).padStart(2, '0')
  const mm = String(d.month).padStart(2, '0')
  return d.year ? `${dd}/${mm}/${d.year}` : `${dd}/${mm}`
}

function DateEditRow({ value, onSave, onCancel }) {
  const [label, setLabel] = useState(value.label)
  const [day, setDay] = useState(String(value.day))
  const [month, setMonth] = useState(String(value.month))
  const [year, setYear] = useState(value.year ? String(value.year) : '')
  const only = (max) => (e) => {
    const s = e.target.value.replace(/\D/g, '').slice(0, max)
    return s
  }
  const commit = () => {
    const dd = parseInt(day, 10), mm = parseInt(month, 10)
    const yy = year.trim() ? parseInt(year, 10) : null
    if (!label.trim()) return toast.error('Nhãn không được trống')
    const err = validateCalendarDate(dd, mm, yy)
    if (err) {
      toast.error(err)
      // user yêu cầu: lỗi → clear phần ngày vừa nhập, để nhập lại.
      setDay(''); setMonth(''); setYear('')
      return
    }
    onSave({ label: label.trim(), day: dd, month: mm, year: yy })
  }
  return (
    <div className="p-3 space-y-2 bg-indigo-50/40">
      <input type="text" value={label} onChange={e => setLabel(e.target.value)}
        className="w-full h-9 px-2 rounded-md border border-indigo-300 bg-white text-sm outline-none focus:border-indigo-500" autoFocus />
      <div className="flex items-center gap-2">
        <input type="text" inputMode="numeric" pattern="[0-9]*" value={day}
          onChange={e => setDay(only(2)(e))}
          className="w-16 h-9 px-1 rounded-md border border-indigo-300 bg-white text-xs font-mono text-center" placeholder="DD" />
        <span className="text-slate-400">/</span>
        <input type="text" inputMode="numeric" pattern="[0-9]*" value={month}
          onChange={e => setMonth(only(2)(e))}
          className="w-16 h-9 px-1 rounded-md border border-indigo-300 bg-white text-xs font-mono text-center" placeholder="MM" />
        <span className="text-slate-400">/</span>
        <input type="text" inputMode="numeric" pattern="[0-9]*" value={year}
          onChange={e => setYear(only(4)(e))}
          className="w-20 h-9 px-1 rounded-md border border-indigo-300 bg-white text-xs font-mono text-center" placeholder="YYYY" />
        <div className="flex-1" />
        <button onClick={onCancel} className="h-9 px-3 rounded-md text-slate-500 hover:bg-slate-100 text-xs">Huỷ</button>
        <button onClick={commit} className="h-9 px-3 rounded-md bg-indigo-600 text-white text-xs font-bold hover:bg-indigo-700">Lưu</button>
      </div>
    </div>
  )
}

function NoteEditRow({ value, onSave, onCancel }) {
  const [text, setText] = useState(value.text)
  const commit = () => {
    const t = text.trim()
    if (!t) return toast.error('Ghi chú không được trống')
    onSave({ text: t })
  }
  return (
    <div className="p-3 space-y-2 bg-amber-50/40">
      <textarea value={text} onChange={e => setText(e.target.value)} rows={5} autoFocus
        className="w-full px-3 py-2 rounded-md border border-amber-300 bg-white text-sm leading-relaxed resize-y outline-none focus:border-amber-500" />
      <div className="flex justify-end gap-2">
        <button onClick={onCancel} className="h-9 px-3 rounded-md text-slate-500 hover:bg-slate-100 text-xs">Huỷ</button>
        <button onClick={commit} className="h-9 px-3 rounded-md bg-amber-600 text-white text-xs font-bold hover:bg-amber-700">Lưu</button>
      </div>
    </div>
  )
}

// ═══════════════════════════════════════════════════════════
//  2026-11-07: DebtDetailModal — chi tiết công nợ khi click
//  Hiển thị:
//    - Mỗi INVOICE đã có số (invoice.invoiceNumbers != null) → 1 dòng:
//      số #C26MCB<n> + số tiền của invoice đó.
//    - Mỗi BOOKING không có invoice nào đã phát hành → 1 dòng:
//      Mã booking + tổng booking.
// ═══════════════════════════════════════════════════════════
function DebtDetailModal({ row, onClose }) {
  const items = useMemo(() => buildDebtItems(row.unpaidBookings || []), [row])
  const total = useMemo(() => items.reduce((s, x) => s + x.amount, 0), [items])

  return createPortal(
    <div className="fixed inset-0 z-[200] flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-slate-900/60 backdrop-blur-md" onClick={onClose} />
      <div className="relative w-[80dvw] max-h-[80dvh] bg-white rounded-2xl shadow-2xl flex flex-col overflow-hidden ring-1 ring-black/5">
        <div className="shrink-0 px-6 py-4 bg-gradient-to-r from-rose-600 to-red-600 text-white flex items-center justify-between">
          <div className="min-w-0 flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-white/15 flex items-center justify-center text-xl">💰</div>
            <div className="min-w-0">
              <div className="text-base font-bold">Chi tiết công nợ</div>
              <div className="text-xs text-white/80 truncate">
                {row.isGroup
                  ? `Đoàn ${row.members.length} khách — ${row.members.map(m => m.name).join(', ')}`
                  : row.name}
              </div>
            </div>
          </div>
          <button onClick={onClose}
            className="w-9 h-9 rounded-lg text-white/80 hover:bg-white/15 text-xl shrink-0">×</button>
        </div>

        <div className="flex-1 overflow-y-auto">
          {items.length === 0 ? (
            <div className="py-12 text-center text-sm text-gray-400 italic">
              Không có hoá đơn / booking chưa thanh toán
            </div>
          ) : (
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-gray-50 border-b border-gray-200">
                <tr>
                  {/* 2026-11-07 (rev4): bỏ cột "Loại" (badge bây giờ nằm trong
                      "Số hoá đơn"). Thêm "Ngày xuất vé" (vị trí 1) + "Ngày phát
                      hành" (vị trí 3). */}
                  <th className="px-3 py-2.5 text-left text-[11px] font-bold text-gray-600 uppercase tracking-wide w-28">Ngày xuất vé</th>
                  <th className="px-3 py-2.5 text-left text-[11px] font-bold text-gray-600 uppercase tracking-wide w-28">Ngày phát hành</th>
                  <th className="px-3 py-2.5 text-left text-[11px] font-bold text-gray-600 uppercase tracking-wide w-40">Số hoá đơn</th>
                  <th className="px-3 py-2.5 text-left text-[11px] font-bold text-gray-600 uppercase tracking-wide">Mã Booking</th>
                  <th className="px-3 py-2.5 text-left text-[11px] font-bold text-gray-600 uppercase tracking-wide">Hành trình</th>
                  <th className="px-3 py-2.5 text-left text-[11px] font-bold text-gray-600 uppercase tracking-wide">Tên hành khách</th>
                  <th className="px-3 py-2.5 text-right text-[11px] font-bold text-gray-600 uppercase tracking-wide">Số tiền</th>
                  <th className="px-3 py-2.5 text-right text-[11px] font-bold text-gray-600 uppercase tracking-wide w-36">Tổng tiền hoá đơn</th>
                  {/* 2026-11-08: Số ngày công nợ — từ ngày phát hành (nếu có)
                      hoặc ngày xuất vé đến ngày hiện tại. */}
                  <th className="px-3 py-2.5 text-right text-[11px] font-bold text-gray-600 uppercase tracking-wide w-28">Số ngày CN</th>
                </tr>
              </thead>
              <tbody>
                {items.map((it, gi) => it.lines.map((ln, li) => {
                  const first = li === 0
                  const last = li === it.lines.length - 1
                  const span = it.lines.length
                  const mergeCls = `px-3 py-2 align-top border-l border-gray-100
                    ${span > 1 ? 'bg-slate-50/60' : ''}`
                  return (
                    <tr key={`${gi}-${ln.ticketId ?? li}`}
                      className={`hover:bg-rose-50/30 align-top ${last ? 'border-b border-gray-200' : ''}`}>
                      <td className="px-3 py-2 text-xs text-gray-700">
                        {fmtDMY(ln.saleDate)}
                      </td>
                      {first && (
                        <td rowSpan={span} className={`${mergeCls} text-xs text-gray-700`}>
                          {it.type === 'invoice' ? fmtDMY(it.issueDate) : <span className="text-gray-400">—</span>}
                        </td>
                      )}
                      {first && (
                        <td rowSpan={span} className={mergeCls}>
                          {it.type === 'invoice' && it.codes.length > 0 ? (
                            <div className="flex flex-col gap-1 items-start">
                              {it.codes.map((c, k) => (
                                <span key={k}
                                  className="inline-block px-2 py-1 rounded font-mono font-bold text-[11px] bg-indigo-100 text-indigo-800 whitespace-nowrap">
                                  {c}
                                </span>
                              ))}
                            </div>
                          ) : <span className="text-gray-400">—</span>}
                        </td>
                      )}
                      <td className="px-3 py-2">
                        <div className="flex flex-col gap-1 items-start">
                          <span className="inline-block px-2 py-0.5 rounded font-mono font-bold text-[11px] bg-gray-900 text-white whitespace-nowrap">
                            {ln.bookingCode || '—'}
                          </span>
                          {ln.airlineCode && (
                            <span className="inline-block px-2 py-0.5 rounded font-mono font-bold text-[10px] whitespace-nowrap"
                              style={{ background: airlineColor(ln.airlineCode), color: textOn(airlineColor(ln.airlineCode)) }}>
                              {ln.airlineCode}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-3 py-2 font-mono text-blue-700 font-semibold text-xs">
                        {ln.route || '—'}
                      </td>
                      <td className="px-3 py-2 text-xs">
                        <div>
                          <span className="font-semibold text-gray-800">{ln.name || '—'}</span>
                          {ln.ticketNumber && (
                            <span className="ml-1 font-mono text-[10px] text-gray-500">#{ln.ticketNumber}</span>
                          )}
                        </div>
                        {ln.fees && ln.fees.length > 0 && (
                          <div className="pl-3 mt-0.5 flex flex-col gap-0.5">
                            {ln.fees.map((f, k) => (
                              <div key={k} className="text-[10px] text-gray-600">
                                <span className="text-indigo-700">{f.label}</span>
                                <span className="text-gray-400"> — </span>
                                <span className="font-mono tabular-nums">
                                  {formatMoney(f.amountVnd, 'VND', { withUnit: false })} VNĐ
                                </span>
                                {f.ticketNumber && (
                                  <span className="ml-1 font-mono text-gray-400">#{f.ticketNumber}</span>
                                )}
                              </div>
                            ))}
                          </div>
                        )}
                      </td>
                      <td className={`px-3 py-2 text-right font-mono tabular-nums whitespace-nowrap ${ln.amount < 0 ? 'text-emerald-700' : 'text-gray-700'}`}>
                        {formatMoney(ln.amount, 'VND', { withUnit: false })} <span className="text-[10px] text-gray-400">VND</span>
                      </td>
                      {first && (
                        <td rowSpan={span}
                          className={`${mergeCls} text-right font-mono tabular-nums font-bold whitespace-nowrap ${it.amount < 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                          {formatMoney(it.amount, 'VND', { withUnit: false })} <span className="text-[10px] text-gray-500">VND</span>
                          {span > 1 && (
                            <div className="text-[10px] font-sans font-semibold text-gray-400">{span} vé</div>
                          )}
                        </td>
                      )}
                      {first && (
                        <td rowSpan={span} className={`${mergeCls} text-right whitespace-nowrap`}>
                          <DebtAgeBadge
                            fromMs={it.type === 'invoice' && it.issueDate ? it.issueDate : it.saleDate} />
                        </td>
                      )}
                    </tr>
                  )
                }))}
                {/* TỔNG CÔNG NỢ — label sát số tiền (~30px). */}
                <tr className="bg-rose-50 border-t-2 border-rose-200">
                  <td colSpan={7} className="py-2.5 text-right font-bold text-rose-800 text-sm" style={{ paddingRight: 30 }}>
                    TỔNG CÔNG NỢ
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono tabular-nums font-black text-rose-800 text-sm whitespace-nowrap">
                    {formatMoney(total, 'VND', { withUnit: false })} <span className="text-[10px]">VND</span>
                  </td>
                  <td className="px-3 py-2.5"></td>
                </tr>
              </tbody>
            </table>
          )}
        </div>

        <div className="shrink-0 px-6 py-3 border-t flex items-center gap-2">
          <div className="text-[11px] text-gray-500">
            {items.length} hoá đơn / booking · {items.reduce((n, it) => n + it.lines.length, 0)} vé
          </div>
          <div className="flex-1" />
          <button onClick={onClose}
            className="px-4 py-2 text-sm rounded-md text-gray-600 hover:bg-gray-100 font-medium">
            Đóng
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}

/**
 * ── 2026-11-07 (rev): build route string + passengers kèm vào mỗi item. ──
 */
function buildBookingRoute(segments) {
  const segs = [...(segments || [])].sort((a, b) => (a.segOrder ?? 0) - (b.segOrder ?? 0))
  let out = ''
  for (let i = 0; i < segs.length; i++) {
    const s = segs[i]
    const from = s.fromCode || '?'
    const to = s.toCode || '?'
    if (i === 0) { out = from + to; continue }
    const prev = segs[i - 1]
    if ((prev.toCode || '') === from) out += to
    else out += '//' + from + to
  }
  return out
}

/**
 * ── 2026-11-07 (rev4): Build ticket passenger payload + fees (quy đổi VND). ──
 */
function buildPassenger(t, b) {
  const fees = (t.fees || []).map(f => {
    const raw = parseAmount(f.amount) || 0
    const isUsd = (f.currency || b.currency || 'VND') === 'USD'
    const amountVnd = isUsd
      ? Math.round(raw * (parseAmount(b.exchangeRate) || 0))
      : raw
    return {
      label: f.feeTypeLabel || f.feeType || 'Phí',
      amountVnd,
      ticketNumber: (f.ticketNumber || '').trim() || null,
    }
  })
  return { name: t.passengerName, ticketNumber: t.ticketNumber, fees }
}

function invoiceIssuedAt(inv) {
  return inv?.issuedDate ?? inv?.updatedAt ?? inv?.createdAt ?? null
}

function buildDebtItems(bookings) {
  const out = []

  const ticketCtx = new Map()
  for (const b of bookings) {
    if (isRefundBooking(b)) continue
    for (const t of (b.tickets || [])) ticketCtx.set(t.id, { t, b })
  }

  const lineOf = (t, b, amount) => ({
    ticketId: t.id,
    saleDate: b.saleDate ?? b.createdAt ?? null,
    bookingCode: b.bookingCode || '—',
    airlineCode: b.airlineCode || null,
    route: buildBookingRoute(b.segments),
    ...buildPassenger(t, b),
    amount,
  })
  const sellLine = (ctx) => {
    const s = ticketSums(ctx.t, ctx.b)
    return lineOf(ctx.t, ctx.b, s.ticketPrice + s.issuanceFee)
  }
  const oldestSale = (lines) => lines.reduce(
    (acc, l) => (l.saleDate != null && (acc == null || l.saleDate < acc)) ? l.saleDate : acc, null)

  const invGroups = new Map()
  const covered = new Set()
  bookings.forEach((b, bIdx) => {
    if (isRefundBooking(b)) return
    const ownIds = (b.tickets || []).map(t => t.id)
    for (const inv of (b.invoices || [])) {
      if (!(inv.invoiceNumbers || '').trim()) continue
      const raw = (inv.ticketIds && inv.ticketIds.length > 0) ? inv.ticketIds : ownIds
      const ids = raw.filter(id => ticketCtx.has(id))
      if (ids.length === 0) continue
      const key = inv.id != null ? `i${inv.id}` : `n:${(inv.invoiceNumbers || '').trim()}`
      let g = invGroups.get(key)
      if (!g) {
        g = {
          numbers: (inv.invoiceNumbers || '').trim(), issueDate: invoiceIssuedAt(inv),
          ticketIds: new Set(), firstBookingIdx: bIdx
        }
        invGroups.set(key, g)
      } else {
        const d = invoiceIssuedAt(inv)
        if (d != null && (g.issueDate == null || d < g.issueDate)) g.issueDate = d
        if (!g.numbers) g.numbers = (inv.invoiceNumbers || '').trim()
      }
      ids.forEach(id => { g.ticketIds.add(id); covered.add(id) })
    }
  })

  const emitInvoiceGroups = (bIdx) => {
    for (const g of invGroups.values()) {
      if (g.firstBookingIdx !== bIdx) continue
      const lines = []
      for (const id of [...g.ticketIds].sort((x, y) => x - y)) {
        const ctx = ticketCtx.get(id)
        if (ctx) lines.push(sellLine(ctx))
      }
      const amount = lines.reduce((acc, l) => acc + l.amount, 0)
      if (amount <= 0.5) continue
      const codes = g.numbers.split(',').map(x => x.trim()).filter(Boolean)
        .map(n => `#C26MCB${n}`)
      out.push({
        type: 'invoice',
        code: codes[0] || '—',
        codes,
        saleDate: oldestSale(lines),
        issueDate: g.issueDate,
        amount,
        lines,
      })
    }
  }

  bookings.forEach((b, bIdx) => {
    const saleDate = b.saleDate ?? b.createdAt ?? null

    if (isRefundBooking(b)) {
      if (!b.refundedPaid) {
        const diff = bookingRefundDiffVnd(b)
        const lines = (b.tickets || []).map(t => lineOf(t, b, -refundTicketDiffVnd(t, b)))
        if (Math.abs(diff) > 0.5 && lines.length) {
          out.push({
            type: 'refund', code: b.bookingCode || '—', codes: [],
            saleDate, issueDate: null, amount: -diff, lines,
          })
        }
      }
      return
    }

    const lines = []
    for (const t of (b.tickets || [])) {
      if (covered.has(t.id)) continue
      lines.push(sellLine({ t, b }))
    }
    const total = lines.reduce((acc, l) => acc + l.amount, 0)
    if (total > 0.5) {
      out.push({
        type: 'booking', code: b.bookingCode || '—', codes: [],
        saleDate, issueDate: null, amount: total, lines,
      })
    }

    emitInvoiceGroups(bIdx)
  })

  return out
}

// ═══════════════════════════════════════════════════════════
//  2026-11-08: RevenueDetailModal — click doanh thu (hoặc tên
//  khách lẻ) để xem:
//    - Phí xuất vé Quốc tế gần nhất (breakdown theo phí nếu khác nhau)
//    - Phí xuất vé Quốc nội gần nhất (tương tự)
//    - Người giới thiệu (chỉ khách lẻ)
// ═══════════════════════════════════════════════════════════

/**
 * Gộp list tickets theo số tiền phí xuất vé.
 * Return: [{ amount, names: [...] }, ...] — sorted theo amount desc.
 */
function groupTicketsByFee(tickets) {
  if (!Array.isArray(tickets) || tickets.length === 0) return []
  const m = new Map()
  for (const t of tickets) {
    const k = String(Math.round(t.iss))   // key theo integer VND để tránh floating
    if (!m.has(k)) m.set(k, { amount: t.iss, names: [] })
    m.get(k).names.push(t.name)
  }
  return [...m.values()].sort((a, b) => b.amount - a.amount)
}

function RevenueDetailModal({ row, mode = 'revenue', onClose, onReferrerSaved }) {
  useEffect(() => {
    const onKey = e => { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])

  const dom = row.latestDomestic
  const intl = row.latestInternational
  const isReferrer = mode === 'referrer'
  const title = isReferrer ? 'Thông tin khách lẻ' : 'Chi tiết doanh thu'

  return createPortal(
    <div className="fixed inset-0 z-[200] flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-slate-900/60 backdrop-blur-md" onClick={onClose} />
      <div className="relative w-full max-w-md bg-white rounded-2xl shadow-2xl overflow-hidden ring-1 ring-black/5">
        <div className={`px-5 py-3 text-white flex items-center justify-between
          ${isReferrer
            ? 'bg-gradient-to-r from-amber-600 to-orange-600'
            : 'bg-gradient-to-r from-emerald-600 to-teal-600'}`}>
          <div className="min-w-0">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-white/80">
              {title} — {row.isGroup ? `Đoàn ${row.members.length} khách` : row.isWalkIn ? 'Khách lẻ' : 'Công ty'}
            </div>
            <div className="text-base font-bold truncate">{row.name}</div>
          </div>
          <button onClick={onClose} className="w-8 h-8 rounded-lg hover:bg-white/15 text-xl leading-none">×</button>
        </div>
        <div className="p-4 space-y-3">
          {isReferrer ? (
            <ReferrerEditor row={row} onSaved={onReferrerSaved} />
          ) : (
            <>
              <FeeBreakdownCard title="Phí xuất vé Quốc tế gần nhất" info={intl} tone="indigo" />
              <FeeBreakdownCard title="Phí xuất vé Quốc nội gần nhất" info={dom} tone="emerald" />
            </>
          )}
        </div>
      </div>
    </div>,
    document.body,
  )
}

/**
 * 2026-11-08: Editor inline cho người giới thiệu của khách lẻ.
 *   - Rỗng (null/blank) → display "Khách mới" (italic).
 *   - Click "Sửa" → textbox + Lưu/Hủy.
 *   - Lưu → PATCH /passengers/{id}/referrer, cập nhật lại row ở list cha.
 */
function ReferrerEditor({ row, onSaved }) {
  const [editing, setEditing] = useState(false)
  const [value, setValue] = useState(row.referrerName || '')
  const [busy, setBusy] = useState(false)

  const save = async () => {
    if (!row.passengerId) {
      toast.error('Không xác định được passenger')
      return
    }
    setBusy(true)
    try {
      const v = value.trim()
      await updatePassengerReferrer(row.passengerId, v || null)
      onSaved?.(row.passengerId, v || null)
      setEditing(false)
      toast.success('Đã cập nhật người giới thiệu')
    } catch (e) {
      console.error(e)
      toast.error('Lưu thất bại')
    } finally {
      setBusy(false)
    }
  }

  const cancel = () => { setValue(row.referrerName || ''); setEditing(false) }
  const hasVal = !!(row.referrerName && row.referrerName.trim())

  return (
    <div className="p-3 rounded-lg bg-amber-50 border border-amber-200">
      <div className="flex items-center justify-between">
        <div className="text-[10px] font-bold uppercase tracking-wide text-amber-700">Người giới thiệu</div>
        {!editing && (
          <button type="button" onClick={() => setEditing(true)}
            className="text-[11px] font-semibold text-amber-700 hover:text-amber-800 hover:underline">
            ✎ Sửa
          </button>
        )}
      </div>
      {editing ? (
        <div className="mt-2">
          <input type="text" value={value} autoFocus
            onChange={e => setValue(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Enter') save()
              else if (e.key === 'Escape') cancel()
            }}
            className="w-full px-2 py-1.5 rounded-md bg-white border border-amber-300
              focus:border-amber-500 focus:ring-2 focus:ring-amber-400/30 outline-none text-sm"
            placeholder='VD: "Tiểu Hà (Zalo) thuộc Create Medic" — rỗng = Khách mới' />
          <div className="mt-2 flex items-center justify-end gap-2">
            <button type="button" onClick={cancel} disabled={busy}
              className="px-3 py-1 rounded-md text-xs font-semibold text-gray-600 hover:bg-gray-100">
              Hủy
            </button>
            <button type="button" onClick={save} disabled={busy}
              className="px-3 py-1 rounded-md text-xs font-semibold text-white bg-amber-600 hover:bg-amber-500 disabled:opacity-60">
              {busy ? 'Đang lưu…' : 'Lưu'}
            </button>
          </div>
        </div>
      ) : (
        <div className="mt-1 text-sm font-semibold text-amber-800">
          {hasVal
            ? row.referrerName
            : <span className="italic text-gray-500">Khách mới</span>}
        </div>
      )}
    </div>
  )
}

/**
 * Card hiển thị phí xuất vé GẦN NHẤT của 1 loại tuyến.
 *   - info = null → "Chưa có vé loại này".
 *   - tickets cùng amount → "n cho A, B, C".
 *   - tickets khác amount → nhiều dòng, mỗi dòng "n cho A và B".
 * Tone palette chọn class có remap sẵn trong darkmode.css để không bị trôi.
 */
function FeeBreakdownCard({ title, info, tone }) {
  // Bảng tone → bộ class (background + border + label + body).
  //   Dùng class literal (không string interp Tailwind) để JIT giữ được class.
  // Chọn 700/800: darkmode.css có remap các mức này nên hiển thị tốt ở cả 2 theme.
  const toneMap = {
    indigo: {
      bg: 'bg-indigo-50 border-indigo-200',
      label: 'text-indigo-700',
      body: 'text-indigo-800',
      muted: 'text-indigo-700',
    },
    emerald: {
      bg: 'bg-emerald-50 border-emerald-200',
      label: 'text-emerald-700',
      body: 'text-emerald-800',
      muted: 'text-emerald-700',
    },
  }
  const c = toneMap[tone] || toneMap.indigo

  if (!info) {
    return (
      <div className={`p-3 rounded-lg border ${c.bg}`}>
        <div className={`text-[10px] font-bold uppercase tracking-wide ${c.label}`}>{title}</div>
        <div className="mt-1 text-sm italic text-gray-500">Chưa có vé loại này</div>
      </div>
    )
  }
  const groups = groupTicketsByFee(info.tickets)
  const allSame = groups.length === 1
  return (
    <div className={`p-3 rounded-lg border ${c.bg}`}>
      <div className="flex items-center justify-between">
        <div className={`text-[10px] font-bold uppercase tracking-wide ${c.label}`}>{title}</div>
        <div className={`text-[10px] font-mono ${c.muted}`}>
          Booking <b>{info.bookingCode || '—'}</b>
        </div>
      </div>
      {allSame ? (
        <div className={`mt-1 text-sm font-semibold ${c.body}`}>
          <span className="font-mono">{formatMoney(groups[0].amount, 'VND', { withUnit: false })} VNĐ</span>
          {groups[0].names.length > 1 && (
            <span className={`ml-1 ${c.muted} font-normal`}>· cho {groups[0].names.join(', ')}</span>
          )}
        </div>
      ) : (
        <ul className="mt-1 space-y-1">
          {groups.map((g, i) => (
            <li key={i} className={`text-sm font-semibold ${c.body}`}>
              <span className="font-mono">{formatMoney(g.amount, 'VND', { withUnit: false })} VNĐ</span>
              <span className={`ml-1 ${c.muted} font-normal`}>
                · cho {g.names.length > 1
                  ? g.names.slice(0, -1).join(', ') + ' và ' + g.names[g.names.length - 1]
                  : g.names[0]}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}