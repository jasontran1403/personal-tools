import { useMemo, useState } from 'react'
import toast from 'react-hot-toast'
import Modal from '../common/Modal'
import { markAirlineRefund } from '../../services/vmbApi'

/**
 * ── HỦY VÉ (hãng hoàn/hủy, vd delay) ────────────────────────────────────────
 * KHÁC với booking kind=REFUND (hoàn vé của khách). Đây chỉ là đánh dấu booking
 * GỐC đã bị hủy → loại khỏi công nợ / doanh thu / tổng / báo cáo.
 *
 * Sổ sách (ký quỹ VJ / công nợ HNH + trừ tiền khách) xử lý ở bước "Hãng đã hoàn",
 * TRỪ vé hãng khác VJ xuất & hủy cùng ngày hôm nay → tự xử lý ngay lúc hủy.
 * Biên bản tùy chọn, làm sau được.
 */
export default function AirlineRefundModal({ booking: b, onClose, onSaved }) {
  const paid = (b?.paymentStatus || 'UNPAID') === 'PAID'
  const hasIssuedInvoice = useMemo(
    () => (b?.invoices || []).some(i => i.status === 'ISSUED' || i.status === 'ADJUSTED'),
    [b]
  )
  const isVj = (b?.airlineCode || '').toUpperCase() === 'VJ'
  // Vé xuất trong ngày hôm nay (hãng khác VJ) → tự xử lý sổ sách ngay khi hủy.
  const issuedToday = useMemo(() => {
    if (!b?.saleDate) return false
    const d = new Date(b.saleDate), n = new Date()
    return d.getFullYear() === n.getFullYear() && d.getMonth() === n.getMonth() && d.getDate() === n.getDate()
  }, [b])
  const sameDayHnh = !isVj && issuedToday

  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = async () => {
    setBusy(true)
    const tid = toast.loading('Đang đánh dấu hủy vé…')
    try {
      await markAirlineRefund(b.id, { note: note.trim() })
      toast.success('Đã đánh dấu hủy vé', { id: tid })
      onSaved?.()
    } catch (e) {
      toast.error(e?.response?.data?.message || 'Đánh dấu hủy vé thất bại', { id: tid })
    } finally {
      setBusy(false)
    }
  }

  const lblCls = 'block text-xs font-semibold text-gray-600 mb-1'

  return (
    <Modal open onClose={busy ? undefined : onClose} title="✕ Hủy vé (hãng hoàn/hủy)" size="md"
      closeOnBackdrop={!busy}
      footer={
        <div className="flex items-center justify-end gap-2">
          <button type="button" onClick={onClose} disabled={busy}
            className="px-4 py-2 rounded-lg text-sm font-semibold text-gray-600 hover:bg-gray-100 disabled:opacity-50">
            Hủy
          </button>
          <button type="button" onClick={submit} disabled={busy}
            className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-900 text-white text-sm font-semibold disabled:opacity-50">
            {busy ? '⏳ Đang xử lý…' : '✕ Đánh dấu đã hủy'}
          </button>
        </div>
      }
    >
      {/* Tóm tắt booking */}
      <div className="rounded-xl border border-gray-200 p-3 mb-3 text-sm">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="font-mono font-bold text-gray-900">{b.bookingCode || '(chưa có mã)'}</span>
          <span className="text-gray-400">·</span>
          <span className="text-gray-700">{b.airlineCode || '—'}</span>
          <span className={`ml-auto text-xs font-semibold px-2 py-0.5 rounded ${paid ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'}`}>
            {paid ? 'Đã thanh toán' : 'Chưa thanh toán'}
          </span>
          <span className={`text-xs font-semibold px-2 py-0.5 rounded ${hasIssuedInvoice ? 'bg-sky-50 text-sky-700' : 'bg-gray-100 text-gray-500'}`}>
            {hasIssuedInvoice ? 'Đã có hóa đơn' : 'Chưa có hóa đơn'}
          </span>
        </div>
      </div>

      {/* Hệ quả */}
      <ul className="mb-3 text-[12px] leading-relaxed text-gray-600 list-disc pl-5 space-y-0.5">
        <li>Booking sẽ <b>không tính</b> vào công nợ, doanh thu, tổng tiền và báo cáo.</li>
        {sameDayHnh ? (
          <>
            <li>Vé xuất trong ngày → <b>giảm công nợ HNH ngay</b> khi hủy.</li>
            {paid && <li>Khách đã thanh toán → <b>trừ tiền khách khỏi quỹ ngay</b>.</li>}
          </>
        ) : isVj ? (
          <li>Ký quỹ VJ <b>giữ nguyên</b>; cộng lại khi bấm <b>“Hãng đã hoàn”</b> (thường 30–45 ngày).</li>
        ) : (
          <li>Công nợ HNH <b>giữ nguyên</b>; giảm lại khi bấm <b>“Hãng đã hoàn”</b>.</li>
        )}
        {!sameDayHnh && paid && (
          <li>Tiền khách chỉ <b>trừ khỏi quỹ</b> khi bấm “Hãng đã hoàn”.</li>
        )}
        <li>Biên bản sẽ upload ở bước <b>“Hãng đã hoàn”</b> (bắt buộc).</li>
      </ul>

      {/* Ghi chú */}
      <div>
        <label className={lblCls}>Ghi chú (tùy chọn)</label>
        <textarea rows={2} value={note} onChange={e => setNote(e.target.value)}
          placeholder="Vd: Chuyến bị delay, hãng xác nhận hoàn…"
          className="w-full px-3 py-2 rounded-lg border border-gray-300 bg-white text-sm resize-y
            focus:border-blue-500 focus:ring-2 focus:ring-blue-200 outline-none" />
      </div>
    </Modal>
  )
}
