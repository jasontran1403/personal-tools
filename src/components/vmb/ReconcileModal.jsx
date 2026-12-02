// src/components/vmb/ReconcileModal.jsx
import { useMemo, useState } from 'react'
import Modal from '../common/Modal'
import ZoomablePreview from './ZoomablePreview'
import { vmbFileUrl } from '../../services/api'
import { parseAmount, formatMoney, sumTicketFees } from '../../lib/money'
import { airlineName } from '../../lib/airlines'

const KIND_LABEL = { NEW: 'Vé mới', EXCHANGE: 'Đổi', REFUND: 'Hoàn', SERVICE: 'Dịch vụ' }

/**
 * Modal "Đối chiếu" — soi thông tin booking trong hệ thống cạnh chính tấm ảnh
 * chứng minh / mặt vé đã upload, khỏi phải mở hai cửa sổ rồi nhìn qua nhìn lại.
 *
 * Trái: dữ liệu đang lưu. Phải: ảnh, zoom bằng con lăn, kéo chuột để di chuyển.
 */
export default function ReconcileModal({ open, booking, onClose }) {
  const files = useMemo(() => collectFiles(booking), [booking])
  const [pick, setPick] = useState(0)

  if (!open || !booking) return null

  const index = Math.min(pick, Math.max(0, files.length - 1))
  const current = files[index]
  const cur = booking.currency || 'VND'
  const step = (d) => setPick(i => {
    const n = files.length
    if (n < 2) return i
    return (Math.min(i, n - 1) + d + n) % n
  })

  return (
    <Modal open onClose={onClose} size="huge"
      title={`Đối chiếu — ${booking.bookingCode || '(chưa có mã)'}`}>
      {/* Chiều cao chốt theo modal (96dvh) trừ đầu modal và padding thân:
          khung ảnh không được phép tự dài ra, nếu không cả modal sẽ cuộn và
          phần đầu bị đẩy khuất. Ảnh đã có zoom và kéo nên không cần chỗ thừa. */}
      <div className="flex flex-col lg:flex-row gap-3 min-h-0 overflow-hidden"
        style={{ height: 'calc(96dvh - 130px)', minHeight: 320 }}>

        {/* Trái — dữ liệu trong hệ thống */}
        <div className="lg:w-[553px] shrink-0 min-h-0 overflow-auto rounded-xl
          border border-gray-200 bg-white p-4 space-y-4">

          <Section title="Booking">
            <Row label="Mã booking" value={booking.bookingCode} mono bold />
            <Row label="Loại" value={KIND_LABEL[booking.kind] || booking.kind} />
            <Row label="Hãng bay" value={airlineName(booking.airlineCode)} />
            <Row label="Ngày bán" value={fmtDate(booking.saleDate)} mono />
            <Row label="Khách hàng" value={customerOf(booking)} />
          </Section>

          <Section title="Hành trình">
            {(booking.segments || []).length === 0
              ? <div className="text-[20px] font-bold text-gray-400">—</div>
              : (booking.segments || []).map((s, i) => (
                <div key={i} className="text-[20px] text-gray-900 font-bold">
                  {s.fromCode} — {s.toCode}
                  {s.departAt && (
                    <span className="ml-2 text-[16px] text-gray-500 font-mono font-bold">
                      {fmtDateTime(s.departAt)}
                    </span>
                  )}
                </div>
              ))}
          </Section>

          <Section title={`Hành khách (${(booking.tickets || []).length})`}>
            {(booking.tickets || []).map(t => {
              const n = ticketNumbers(t, booking)
              return (
                <div key={t.id} className="py-2 border-b border-dashed border-gray-100 last:border-0">
                  <div className="text-[20px] font-bold text-gray-900">{t.passengerName || '—'}</div>
                  <div className="text-[16px] font-mono font-bold text-gray-500">{t.ticketNumber || '—'}</div>
                  <div className="mt-1 space-y-0.5">
                    <Money label="Giá chưa thuế/phí" value={n.base} currency={cur} />
                    <Money label="Thuế/phí sân bay" value={n.tax} currency={cur} />
                    {n.other > 0 && <Money label="Phí khác" value={n.other} currency={cur} />}
                    <Money label="Phí xuất vé" value={n.issuance} currency={cur} />
                    <Money label="Giá bán" value={n.sell} currency={cur} bold />
                  </div>
                </div>
              )
            })}
          </Section>

          <Section title="Tổng booking">
            <div className="text-[29px] leading-tight font-bold text-gray-900 tabular-nums">
              {formatMoney(bookingTotal(booking), cur)}
            </div>
            {booking.exchangeRate && cur !== 'VND' && (
              <div className="text-[16px] font-bold text-gray-500">
                Tỷ giá {formatMoney(parseAmount(booking.exchangeRate) || 0, 'VND')}
              </div>
            )}
          </Section>

          {booking.note && (
            <Section title="Ghi chú">
              <div className="text-[18px] font-bold text-gray-700 whitespace-pre-wrap break-words">{booking.note}</div>
            </Section>
          )}
        </div>

        {/* Phải — ảnh đã upload */}
        <div className="flex-1 min-h-0 flex flex-col gap-2">
          {files.length > 1 && (
            <div className="shrink-0 flex items-center gap-1.5">
              <button type="button" onClick={() => step(-1)}
                title="File trước"
                className="shrink-0 w-8 h-8 rounded-lg bg-gray-100 text-gray-600 hover:bg-gray-200 font-bold">‹</button>
              <div className="flex-1 min-w-0 flex items-center gap-1.5 overflow-x-auto pb-1">
                {files.map((f, i) => (
                  <button key={i} type="button" onClick={() => setPick(i)}
                    title={`${f.hint ? f.hint + ' · ' : ''}${f.name}`}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition
                      ${i === index ? 'bg-blue-600 text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'}`}>
                    {f.label}
                  </button>
                ))}
              </div>
              <button type="button" onClick={() => step(1)}
                title="File sau"
                className="shrink-0 w-8 h-8 rounded-lg bg-gray-100 text-gray-600 hover:bg-gray-200 font-bold">›</button>
              <span className="shrink-0 text-[11px] text-gray-400 tabular-nums">
                {index + 1}/{files.length}
              </span>
            </div>
          )}

          <div className="flex-1 min-h-0 rounded-xl overflow-hidden bg-black/90">
            {current ? (
              <ZoomablePreview embedded
                key={current.url}
                filePath={current.url}
                fileName={current.name}
                initialZoom={current.zoom || 1}
                alignTop
                title={current.name} />
            ) : (
              <div className="h-full flex items-center justify-center text-sm text-white/60 px-6 text-center">
                Booking này chưa có ảnh chứng minh hay mặt vé nào được upload.
              </div>
            )}
          </div>
        </div>
      </div>
    </Modal>
  )
}

function Section({ title, children }) {
  return (
    <div>
      <div className="text-[16px] font-bold uppercase tracking-wide text-gray-400 mb-1.5">{title}</div>
      <div className="space-y-1">{children}</div>
    </div>
  )
}

/** Một dòng tiền: nhãn trái, số phải. Không có thì hiện 0 chứ không bỏ trống. */
function Money({ label, value, currency, bold }) {
  return (
    <div className="flex items-baseline justify-between gap-3 text-[18px] tabular-nums">
      <span className={`font-bold ${bold ? 'text-gray-700' : 'text-gray-500'}`}>{label}</span>
      <span className={`font-mono font-bold ${bold ? 'text-gray-900' : 'text-gray-700'}`}>
        {formatMoney(value || 0, currency)}
      </span>
    </div>
  )
}

function Row({ label, value, mono }) {
  if (!value) return null
  return (
    <div className="flex items-baseline justify-between gap-3 text-[20px]">
      <span className="shrink-0 font-bold text-gray-500">{label}</span>
      <span className={`min-w-0 break-words text-right font-bold text-gray-900 ${mono ? 'font-mono' : ''}`}>
        {value}
      </span>
    </div>
  )
}

/** Gom mọi file ảnh / pdf đã upload của booking, giữ thứ tự dễ đối chiếu. */
function collectFiles(booking) {
  if (!booking) return []
  const out = []

  // Đánh số liên tục trong từng nhóm: Bằng chứng 1..n rồi Mặt vé 1..n. Tên
  // khách để ở tooltip chứ không nhét vào nút, kẻo dải nút dài quá màn hình.
  let proofNo = 0
  for (const p of booking.bookingProofs || []) {
    const t = (booking.tickets || []).find(x => x.id === p.ticketId)
    proofNo++
    out.push({
      url: vmbFileUrl(p.url),
      name: p.originalName || 'Bằng chứng',
      label: `Bằng chứng ${proofNo}`,
      zoom: 1.2,
      hint: t ? `Riêng khách ${t.passengerName || ''}`.trim() : 'Chung cả booking',
    })
  }

  let faceNo = 0
  const push = (f, who) => {
    faceNo++
    out.push({
      url: vmbFileUrl(f.url),
      name: f.originalName || 'Mặt vé',
      label: `Mặt vé ${faceNo}`,
      zoom: 2.5,
      hint: who,
    })
  }
  for (const f of facesOf(booking.bookingFaces, booking.bookingFace)) push(f, 'Chung cả booking')
  for (const t of booking.tickets || []) {
    for (const f of facesOf(t.ticketFaces, t.ticketFace)) push(f, t.passengerName || 'khách')
  }
  return out
}

/** BE mới trả mảng; dữ liệu cũ chỉ có trường số ít — nhận cả hai. */
function facesOf(list, single) {
  if (Array.isArray(list) && list.length) return list
  return single ? [single] : []
}

function shortName(name) {
  const s = (name || '').trim()
  if (!s) return 'vé'
  const parts = s.split(/\s+/)
  return parts.length > 2 ? parts.slice(-2).join(' ') : s
}

function customerOf(booking) {
  const t = (booking.tickets || []).find(x => x.companyName && x.companyName.trim())
  return t ? t.companyName.trim() : 'Khách lẻ'
}

/**
 * Bóc giá một vé đúng như cột trong bảng: giá chưa thuế/phí, thuế và phí sân
 * bay thu hộ, các phí phát sinh khác, phí xuất vé, rồi giá bán là tổng của cả
 * bốn khoản. Khoản nào trống thì về 0 chứ không ẩn đi.
 */
function ticketNumbers(t, b) {
  const base = parseAmount(t.basePrice) || 0
  const tax = parseAmount(t.collectionFee) || 0
  const other = sumTicketFees(t.fees, b.currency, b.exchangeRate) || 0
  const issuance = parseAmount(t.issuanceFee) || 0
  return { base, tax, other, issuance, sell: base + tax + other + issuance }
}

function bookingTotal(b) {
  return (b.tickets || []).reduce((s, t) => s + ticketNumbers(t, b).sell, 0)
}

function fmtDate(ms) {
  if (!ms) return ''
  const d = new Date(ms)
  const p = x => String(x).padStart(2, '0')
  return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()}`
}

function fmtDateTime(ms) {
  if (!ms) return ''
  const d = new Date(ms)
  const p = x => String(x).padStart(2, '0')
  return `${p(d.getHours())}:${p(d.getMinutes())} ${p(d.getDate())}/${p(d.getMonth() + 1)}`
}
