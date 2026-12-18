/**
 * ── DebtRevenueChart — 2026-12-18 ─────────────────────────────────────────
 * Container chart cho trang Công nợ. Hiển thị theo 12 điểm thời gian:
 *   • Tổng tiền vé bán   (cột / bar, trục trái VND)
 *   • Tổng phí xuất vé   (vùng / area, trục trái VND)
 *   • Tổng số vé bán     (đường / line, trục phải — đơn vị "vé")
 *
 * Tính năng:
 *   • Lọc theo HÃNG (nhiều hãng / 1 hãng / tất cả) — state nằm ở CustomersTab,
 *     control dùng lại ở đây qua <AirlineFilter/>.
 *   • SO SÁNH với 1 năm trước (chọn năm qua modal) — vẽ thêm bộ cột/vùng/đường
 *     cho năm so sánh, màu nhạt hơn + nét đứt.
 *   • Animation khi đổi filter / bật-tắt so sánh (Recharts isAnimationActive).
 *   • Màn nhỏ (mobile/tablet/laptop nhỏ) không đủ rộng → PAN ngang (overflow-x).
 *     Màn lớn đủ rộng → không có thanh cuộn.
 *   • Click vào 1 điểm → panel chi tiết 3 thông số (năm nay / năm so sánh).
 *
 * Lib: recharts  →  npm i recharts
 */
import { useMemo, useRef, useState } from 'react'
import {
  ComposedChart, Bar, Area, Line, XAxis, YAxis, CartesianGrid,
  Tooltip, Legend, ResponsiveContainer,
} from 'recharts'
import Modal from '../common/Modal'
import { useTheme } from '../../theme/ThemeProvider'
import { compareYearOptions } from '../../lib/debtChartData'

// ── Bảng màu (thẩm mỹ, tương phản tốt) ────────────────────────────────────
const C = {
  ticket:  '#6366F1', // indigo-500  — Tổng tiền vé bán (cột)
  ticketC: '#C7D2FE', // indigo-200  — so sánh
  iss:     '#14B8A6', // teal-500    — Tổng phí xuất vé (vùng)
  issC:    '#5EEAD4', // teal-300    — so sánh
  count:   '#F59E0B', // amber-500   — Tổng số vé bán (đường)
  countC:  '#FBBF24', // amber-400   — so sánh
}

function fmtShort(n) {
  n = Number(n) || 0
  const a = Math.abs(n)
  if (a >= 1e9) return (n / 1e9).toFixed(a >= 1e10 ? 0 : 1).replace(/\.0$/, '') + ' tỷ'
  if (a >= 1e6) return (n / 1e6).toFixed(a >= 1e7 ? 0 : 1).replace(/\.0$/, '') + ' tr'
  if (a >= 1e3) return Math.round(n / 1e3) + 'k'
  return String(Math.round(n))
}
function fmtVnd(n) { return new Intl.NumberFormat('vi-VN').format(Math.round(Number(n) || 0)) + ' đ' }

/** Làm tròn LÊN số "đẹp" (1/2/5 × 10^n) để trục trái cố định & trục cuộn trùng mốc chia. */
function niceCeil(n) {
  if (!n || n <= 0) return 1
  const exp = Math.floor(Math.log10(n))
  const base = Math.pow(10, exp)
  const f = n / base
  const nf = f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10
  return nf * base
}

// ── Lọc hãng (dropdown nhiều lựa chọn) ─────────────────────────────────────
// options: [{ code, count }]; value: array mã hãng hoặc null (= tất cả).
export function AirlineFilter({ options = [], value, onChange, className = '' }) {
  const [open, setOpen] = useState(false)
  const all = value == null || value.length === 0
  const set = new Set(value || [])
  const label = all ? 'Tất cả hãng' : (value.length === 1 ? `Hãng: ${value[0]}` : `${value.length} hãng`)

  const toggle = (code) => {
    const next = new Set(set)
    next.has(code) ? next.delete(code) : next.add(code)
    const arr = [...next]
    onChange(arr.length === 0 ? null : arr)
  }

  return (
    <div className={`relative ${className}`}>
      <button type="button" onClick={() => setOpen(o => !o)}
        className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border text-xs font-semibold whitespace-nowrap transition
          ${all ? 'border-gray-300 bg-white text-gray-700 hover:border-gray-400'
                : 'border-indigo-300 bg-indigo-50 text-indigo-700'}`}>
        <span>✈️</span> {label}
        <span className="text-[9px] opacity-60">▼</span>
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-[60]" onClick={() => setOpen(false)} />
          <div className="absolute z-[61] mt-1 w-60 max-h-72 overflow-auto rounded-xl border border-gray-200 bg-white shadow-xl p-1.5">
            <button type="button" onClick={() => { onChange(null) }}
              className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-xs font-semibold
                ${all ? 'bg-indigo-600 text-white' : 'hover:bg-gray-100 text-gray-700'}`}>
              Tất cả hãng
              {all && <span>✓</span>}
            </button>
            <div className="my-1 h-px bg-gray-100" />
            {options.length === 0 && (
              <div className="px-2.5 py-3 text-xs text-gray-400 text-center">Không có dữ liệu hãng</div>
            )}
            {options.map(o => {
              const on = set.has(o.code)
              return (
                <button key={o.code} type="button" onClick={() => toggle(o.code)}
                  className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-xs font-medium
                    ${on ? 'bg-indigo-50 text-indigo-700' : 'hover:bg-gray-100 text-gray-700'}`}>
                  <span className="inline-flex items-center gap-2">
                    <span className={`w-4 h-4 inline-flex items-center justify-center rounded border text-[10px]
                      ${on ? 'bg-indigo-600 border-indigo-600 text-white' : 'border-gray-300 text-transparent'}`}>✓</span>
                    {o.code || '—'}
                  </span>
                  <span className="text-[10px] text-gray-400">{o.count}</span>
                </button>
              )
            })}
          </div>
        </>
      )}
    </div>
  )
}

// ── Modal chọn năm so sánh ─────────────────────────────────────────────────
function CompareYearModal({ open, onClose, baseYear, current, onPick }) {
  const years = compareYearOptions(baseYear, 6)
  return (
    <Modal open={open} onClose={onClose} title="So sánh với năm" size="sm">
      <div className="p-1">
        <p className="text-xs text-gray-500 mb-3">
          Khung đang xem lấy năm gốc <b>{baseYear}</b>. Chọn năm để so sánh cùng khoảng ngày/tháng.
        </p>
        <div className="grid grid-cols-3 gap-2">
          {years.map(y => (
            <button key={y} type="button" onClick={() => { onPick(y); onClose() }}
              className={`px-3 py-2.5 rounded-lg text-sm font-semibold border transition
                ${current === y ? 'bg-indigo-600 text-white border-indigo-600'
                                : 'bg-white text-gray-700 border-gray-200 hover:border-indigo-300 hover:bg-indigo-50'}`}>
              {y}
            </button>
          ))}
        </div>
      </div>
    </Modal>
  )
}

// ── Tooltip tuỳ biến ───────────────────────────────────────────────────────
function ChartTooltip({ active, payload, hasCompare }) {
  if (!active || !payload || !payload.length) return null
  const row = payload[0]?.payload || {}
  const Line_ = ({ color, label, value }) => (
    <div className="flex items-center justify-between gap-6 text-[11px]">
      <span className="inline-flex items-center gap-1.5 text-gray-600">
        <span className="w-2.5 h-2.5 rounded-sm" style={{ background: color }} />{label}
      </span>
      <b className="text-gray-900">{value}</b>
    </div>
  )
  return (
    <div className="rounded-lg border border-gray-200 bg-white px-3 py-2 shadow-lg min-w-[220px]">
      <div className="text-xs font-bold text-gray-800 mb-1.5">
        {row.label}{hasCompare && row.cmpLabel ? <span className="text-gray-400 font-medium"> · so với {row.cmpLabel}</span> : null}
      </div>
      <div className="space-y-1">
        <Line_ color={C.ticket} label="Tổng tiền vé bán" value={fmtVnd(row.ticket)} />
        <Line_ color={C.iss} label="Tổng phí xuất vé" value={fmtVnd(row.iss)} />
        <Line_ color={C.count} label="Tổng số vé bán" value={`${row.count || 0} vé`} />
        {hasCompare && (
          <>
            <div className="my-1 h-px bg-gray-100" />
            <Line_ color={C.ticketC} label="Tiền vé (so sánh)" value={fmtVnd(row.cticket)} />
            <Line_ color={C.issC} label="Phí xuất vé (so sánh)" value={fmtVnd(row.ciss)} />
            <Line_ color={C.countC} label="Số vé (so sánh)" value={`${row.ccount || 0} vé`} />
          </>
        )}
      </div>
    </div>
  )
}

export default function DebtRevenueChart({
  unit, data = [], loading,
  airlineOptions = [], selectedAirlines, onAirlineChange,
  compareYear = null, baseYear, onSetCompare, onClearCompare,
}) {
  const [hidden, setHidden] = useState({})
  const [sel, setSel] = useState(null)        // điểm được click
  const [modalOpen, setModalOpen] = useState(false)
  const hasCompare = compareYear != null

  // 2026-12-18: Màu SVG (trục/lưới) theo theme — Recharts dùng hex inline nên
  //   KHÔNG được darkmode.css remap như class Tailwind; phải tự đổi theo dark.
  const { resolved } = useTheme()
  const dark = resolved === 'dark'
  const axGrid = dark ? '#273349' : '#EEF0F4'
  const axLine = dark ? '#3b4a63' : '#E5E7EB'
  const tkVnd  = dark ? '#a5b4fc' : '#4f46e5'   // trục trái (tiền vé) — indigo
  const tkIss  = dark ? '#5eead4' : '#0d9488'   // trục phải (phí xuất vé) — teal
  const cursorFill = dark ? 'rgba(129,140,248,0.14)' : 'rgba(99,102,241,0.06)'

  // 2026-12-18: Tách 2 đường "Tổng phí xuất vé" và "Tổng số vé bán" sang 2
  //   BĂNG dọc khác nhau để không dính/đè nhau:
  //     • Phí xuất vé (area, trục iss) → băng DƯỚI  (domain 0..max*2.3).
  //     • Số vé bán  (line, trục cnt)  → băng TRÊN  (domain âm → đẩy lên cao).
  const { issDomain, cntDomain, vndMax } = useMemo(() => {
    let mi = 0, mc = 0, mv = 0
    for (const d of data) {
      mi = Math.max(mi, d.iss || 0, d.ciss || 0)
      mc = Math.max(mc, d.count || 0, d.ccount || 0)
      mv = Math.max(mv, d.ticket || 0, d.cticket || 0)
    }
    mi = mi || 1; mc = mc || 1
    return {
      // Phí xuất vé (area) nằm BĂNG DƯỚI; số vé (line) BĂNG TRÊN nhưng hạ bớt độ
      // cao (thêm headroom phía trên) để không sát đỉnh chart.
      issDomain: [0, Math.ceil(mi * 2.3)],
      cntDomain: [-Math.ceil(mc * 1.1), Math.ceil(mc * 1.9)],
      // Domain cố định cho trục TRÁI (tiền vé) để trục cố định & chart cuộn trùng mốc.
      vndMax: niceCeil(mv || 1),
    }
  }, [data])

  // 2026-12-18: Mốc chia cho trục trái (dùng chung cho nhãn HTML + grid chart).
  const vndTicks = useMemo(() => {
    const n = 4
    return Array.from({ length: n + 1 }, (_, i) => Math.round((vndMax * i) / n))
  }, [vndMax])

  // 2026-12-18: Kéo (chuột/chạm) để pan ngang vùng chart; trục trái tách riêng cố định.
  const AXIS_W = 54
  // Hình học vùng vẽ của ComposedChart (để vẽ trục trái bằng HTML cho khớp):
  //   tổng cao CH_H; chừa trên PLOT_TOP (= margin top); chừa dưới PLOT_BOTTOM (= XAxis height + margin bottom).
  const CH_H = 430
  const PLOT_TOP = 14
  const PLOT_BOTTOM = 32   // XAxis height(26) + margin bottom(6)
  const scrollRef = useRef(null)
  const dragRef = useRef({ down: false, moved: false, x: 0, left: 0 })
  const onPanDown = (e) => {
    const el = scrollRef.current; if (!el) return
    dragRef.current = { down: true, moved: false, x: e.clientX, left: el.scrollLeft }
    try { el.setPointerCapture(e.pointerId) } catch { /* noop */ }
  }
  const onPanMove = (e) => {
    const el = scrollRef.current, d = dragRef.current
    if (!el || !d.down) return
    const dx = e.clientX - d.x
    if (Math.abs(dx) > 4) d.moved = true
    el.scrollLeft = d.left - dx
  }
  const onPanUp = (e) => {
    const el = scrollRef.current
    dragRef.current.down = false
    try { el && el.releasePointerCapture(e.pointerId) } catch { /* noop */ }
  }

  const isHidden = (k) => !!hidden[k]
  const toggle = (k) => setHidden(h => ({ ...h, [k]: !h[k] }))

  // Bề rộng tối thiểu để còn pan trên màn nhỏ / cột trái hẹp; đủ rộng thì fill 100%.
  const minWidth = (hasCompare ? 88 : 54) * Math.max(data.length, 1) + 96

  const empty = !loading && data.every(d => !d.ticket && !d.iss && !d.count && !d.cticket && !d.ciss && !d.ccount)

  const legendItems = useMemo(() => {
    const base = [
      { k: 'ticket', name: 'Tổng tiền vé bán', color: C.ticket, shape: 'bar' },
      { k: 'iss', name: 'Tổng phí xuất vé', color: C.iss, shape: 'area' },
      { k: 'count', name: 'Tổng số vé bán', color: C.count, shape: 'line' },
    ]
    if (hasCompare) base.push(
      { k: 'cticket', name: `Tiền vé ${compareYear}`, color: C.ticketC, shape: 'bar' },
      { k: 'ciss', name: `Phí xuất vé ${compareYear}`, color: C.issC, shape: 'area' },
      { k: 'ccount', name: `Số vé ${compareYear}`, color: C.countC, shape: 'line' },
    )
    return base
  }, [hasCompare, compareYear])

  const onChartClick = (state) => {
    // Vừa kéo để pan → không coi là click mở modal.
    if (dragRef.current.moved) { dragRef.current.moved = false; return }
    const i = state?.activeTooltipIndex
    if (i == null || !data[i]) { setSel(null); return }
    setSel(data[i])
  }

  return (
    <div className="shrink-0 mb-3 rounded-2xl border border-gray-200 bg-white shadow-sm overflow-hidden">
      {/* Header */}
      <div className="flex flex-wrap items-center gap-2 px-3 sm:px-4 py-2.5 border-b border-gray-100 bg-gradient-to-r from-indigo-50/60 to-transparent">
        <div className="font-semibold text-sm text-gray-800 inline-flex items-center gap-1.5">
          📊 Biểu đồ doanh thu &amp; vé bán
        </div>
        <span className="text-[11px] text-gray-400 hidden sm:inline">
          12 điểm · {unit === 'day' ? 'theo ngày' : unit === 'month' ? 'theo tháng' : 'chia đều khoảng'}
        </span>
        <div className="flex-1" />
        <AirlineFilter options={airlineOptions} value={selectedAirlines} onChange={onAirlineChange} />
        {hasCompare ? (
          <div className="inline-flex items-center rounded-lg border border-indigo-300 bg-indigo-50 overflow-hidden">
            <button type="button" onClick={() => setModalOpen(true)}
              className="px-3 py-2 text-xs font-semibold text-indigo-700 hover:bg-indigo-100">
              So sánh: {compareYear}
            </button>
            <button type="button" onClick={onClearCompare} title="Bỏ so sánh"
              className="px-2 py-2 text-indigo-500 hover:bg-indigo-100 border-l border-indigo-200">✕</button>
          </div>
        ) : (
          <button type="button" onClick={() => setModalOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-gray-300 bg-white text-xs font-semibold text-gray-700 hover:border-indigo-300 hover:text-indigo-700 whitespace-nowrap">
            ⟳ So sánh năm
          </button>
        )}
      </div>

      {/* Legend tuỳ biến (click để ẩn/hiện) */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 sm:px-4 pt-2.5">
        {legendItems.map(it => (
          <button key={it.k} type="button" onClick={() => toggle(it.k)}
            className={`inline-flex items-center gap-1.5 text-[11px] font-medium transition ${isHidden(it.k) ? 'opacity-35' : 'opacity-100'}`}>
            <span className="w-3.5 h-3.5 rounded-sm inline-block"
              style={{ background: it.shape === 'line' ? 'transparent' : it.color, border: `2px solid ${it.color}`, borderRadius: it.shape === 'line' ? 999 : 3 }} />
            <span className="text-gray-700">{it.name}</span>
          </button>
        ))}
      </div>

      {/* Chart: trục TRÁI cố định (vẽ bằng HTML → luôn hiện & không cuộn) + vùng cuộn/PAN.
          select-none: chặn bôi đen vùng chart khi click/kéo (project đã bật select text toàn cục). */}
      <div className="px-1 sm:px-2 py-2 flex select-none">
        {/* Trục trái (tiền vé) — CỐ ĐỊNH, không cuộn. Nhãn khớp vùng vẽ của chart. */}
        <div className="shrink-0 relative" style={{ width: AXIS_W, height: CH_H }} aria-hidden="true">
          {vndTicks.map((v, i) => {
            const top = PLOT_TOP + (1 - (vndMax ? v / vndMax : 0)) * (CH_H - PLOT_TOP - PLOT_BOTTOM)
            return (
              <div key={i}
                className="absolute right-1.5 text-[11px] font-medium leading-none whitespace-nowrap tabular-nums"
                style={{ top, transform: 'translateY(-50%)', color: tkVnd }}>
                {fmtShort(v)}
              </div>
            )
          })}
        </div>

        {/* Vùng vẽ — cuộn ngang, kéo để pan */}
        <div ref={scrollRef}
          className="flex-1 overflow-x-auto overflow-y-hidden cursor-grab active:cursor-grabbing select-none"
          style={{ touchAction: 'pan-y' }}
          onPointerDown={onPanDown} onPointerMove={onPanMove} onPointerUp={onPanUp} onPointerLeave={onPanUp}>
        <div style={{ minWidth }}>
          <ResponsiveContainer width="100%" height={CH_H}>
            <ComposedChart data={data} margin={{ top: PLOT_TOP, right: 16, bottom: 6, left: 0 }}
              onClick={onChartClick} barGap={2} barCategoryGap={hasCompare ? '18%' : '28%'}>
              <defs>
                <linearGradient id="gTicket" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={C.ticket} stopOpacity={0.95} />
                  <stop offset="100%" stopColor={C.ticket} stopOpacity={0.65} />
                </linearGradient>
                <linearGradient id="gIss" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={C.iss} stopOpacity={0.35} />
                  <stop offset="100%" stopColor={C.iss} stopOpacity={0.02} />
                </linearGradient>
                <linearGradient id="gIssC" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={C.issC} stopOpacity={0.25} />
                  <stop offset="100%" stopColor={C.issC} stopOpacity={0.02} />
                </linearGradient>
              </defs>

              <CartesianGrid strokeDasharray="3 3" stroke={axGrid} vertical={false} />
              <XAxis dataKey="label" height={26} tick={{ fontSize: 11, fill: dark ? '#94a3b8' : '#6B7280' }} tickLine={false} axisLine={{ stroke: axLine }}
                interval={data.length > 14 ? Math.ceil(data.length / 12) : 0} />
              {/* Trục trái: Tổng tiền vé bán — ẨN ở đây (đã vẽ cố định bên ngoài bằng HTML).
                  Khóa domain + ticks trùng với nhãn HTML để grid ngang nằm đúng mốc. */}
              <YAxis yAxisId="vnd" domain={[0, vndMax]} ticks={vndTicks} hide />
              {/* 2026-12-18: Trục phải RIÊNG cho Tổng phí xuất vé (vài triệu → chục triệu)
                  — trước đây dùng chung trục trái nên bị dí sát đáy. */}
              <YAxis yAxisId="iss" orientation="right" domain={issDomain} tickFormatter={fmtShort} tick={{ fontSize: 11, fill: tkIss }} tickLine={false} axisLine={false} width={46} />
              {/* Số vé bán: trục ẩn, băng TRÊN (đọc giá trị ở tooltip / modal chi tiết). */}
              <YAxis yAxisId="cnt" orientation="right" domain={cntDomain} allowDecimals={false} hide />
              <Tooltip content={<ChartTooltip hasCompare={hasCompare} />} cursor={{ fill: cursorFill }} />

              {/* Năm so sánh (vẽ trước để nằm dưới) */}
              {hasCompare && (
                <Bar yAxisId="vnd" dataKey="cticket" name={`Tiền vé ${compareYear}`} fill={C.ticketC}
                  radius={[4, 4, 0, 0]} maxBarSize={26} hide={isHidden('cticket')}
                  isAnimationActive animationDuration={650} />
              )}
              {hasCompare && (
                <Area yAxisId="iss" dataKey="ciss" name={`Phí xuất vé ${compareYear}`} type="monotone"
                  stroke={C.issC} strokeWidth={2} strokeDasharray="5 4" fill="url(#gIssC)" dot={false}
                  hide={isHidden('ciss')} isAnimationActive animationDuration={650} />
              )}

              {/* Năm hiện tại */}
              <Bar yAxisId="vnd" dataKey="ticket" name="Tổng tiền vé bán" fill="url(#gTicket)"
                radius={[4, 4, 0, 0]} maxBarSize={30} hide={isHidden('ticket')}
                isAnimationActive animationDuration={700} />
              <Area yAxisId="iss" dataKey="iss" name="Tổng phí xuất vé" type="monotone"
                stroke={C.iss} strokeWidth={2.5} fill="url(#gIss)" dot={false}
                hide={isHidden('iss')} isAnimationActive animationDuration={700} />

              {/* Đường số vé (trục phải) */}
              {hasCompare && (
                <Line yAxisId="cnt" dataKey="ccount" name={`Số vé ${compareYear}`} type="monotone"
                  stroke={C.countC} strokeWidth={2} strokeDasharray="5 4" dot={{ r: 2 }}
                  hide={isHidden('ccount')} isAnimationActive animationDuration={650} />
              )}
              <Line yAxisId="cnt" dataKey="count" name="Tổng số vé bán" type="monotone"
                stroke={C.count} strokeWidth={2.75} dot={{ r: 3 }} activeDot={{ r: 5 }}
                hide={isHidden('count')} isAnimationActive animationDuration={750} />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
        </div>
      </div>

      {/* Trạng thái rỗng / loading */}
      {(loading || empty) && (
        <div className="px-4 pb-3 -mt-2 text-center text-xs text-gray-400">
          {loading ? 'Đang tải dữ liệu…' : 'Không có dữ liệu trong khoảng đang chọn.'}
        </div>
      )}

      {/* 2026-12-18: Click vào điểm → MODAL chi tiết (không expand container). */}
      <Modal open={!!sel} onClose={() => setSel(null)}
        title={sel ? `Chi tiết điểm: ${sel.label}${hasCompare && sel.cmpLabel ? ` ↔ ${sel.cmpLabel}` : ''}` : ''}
        size={hasCompare ? 'lg' : 'sm'}>
        {sel && (
          <div className={`grid gap-2 p-1 ${hasCompare ? 'sm:grid-cols-2 grid-cols-1' : 'grid-cols-1'}`}>
            <PointCol title={hasCompare ? `Năm nay (${sel.label})` : 'Giá trị'} tone="now"
              ticket={sel.ticket} iss={sel.iss} count={sel.count} />
            {hasCompare && (
              <PointCol title={`So sánh (${sel.cmpLabel || compareYear})`} tone="cmp"
                ticket={sel.cticket} iss={sel.ciss} count={sel.ccount} />
            )}
          </div>
        )}
      </Modal>

      <CompareYearModal open={modalOpen} onClose={() => setModalOpen(false)}
        baseYear={baseYear} current={compareYear} onPick={onSetCompare} />
    </div>
  )
}

function PointCol({ title, tone, ticket, iss, count }) {
  const head = tone === 'cmp' ? 'text-gray-500' : 'text-indigo-700'
  return (
    <div className="rounded-lg bg-white border border-gray-100 p-2.5">
      <div className={`text-[11px] font-semibold mb-1.5 ${head}`}>{title}</div>
      <Row label="Tổng tiền vé bán" value={fmtVnd(ticket)} color={tone === 'cmp' ? C.ticketC : C.ticket} />
      <Row label="Tổng phí xuất vé" value={fmtVnd(iss)} color={tone === 'cmp' ? C.issC : C.iss} />
      <Row label="Tổng số vé bán" value={`${count || 0} vé`} color={tone === 'cmp' ? C.countC : C.count} />
    </div>
  )
}
function Row({ label, value, color }) {
  return (
    <div className="flex items-center justify-between gap-3 text-[11px] py-0.5">
      <span className="inline-flex items-center gap-1.5 text-gray-600">
        <span className="w-2 h-2 rounded-sm" style={{ background: color }} />{label}
      </span>
      <b className="text-gray-900">{value}</b>
    </div>
  )
}