import { useRef, useState } from 'react'
import toast from 'react-hot-toast'
import Modal from '../common/Modal'
import ConfirmModal from '../common/ConfirmModal'
import { setRefundMoneyBack } from '../../services/vmbApi'

/**
 * ── "HÃNG ĐÃ HOÀN" — THAO TÁC 1 CHIỀU ───────────────────────────────────────
 * Bắt buộc upload biên bản (≥1, nhiều file). Bấm xác nhận → xử lý sổ sách:
 *   • VJ  → cộng lại ký quỹ VJ (thường 30–45 ngày sau).
 *   • HNH → giảm công nợ HNH.
 *   • Đã thanh toán → trừ tiền khách đã thu khỏi quỹ.
 * Đã lưu thì KHÔNG mở lại để sửa/thêm biên bản. Chỉ dùng để xác nhận lần đầu.
 */
export default function AirlinePaidBackModal({ booking: b, onClose, onSaved }) {
  const paid = (b?.paymentStatus || 'UNPAID') === 'PAID'
  const isVj = (b?.airlineCode || '').toUpperCase() === 'VJ'
  const acct = isVj ? 'cộng lại ký quỹ VJ' : 'giảm công nợ HNH'

  const [files, setFiles] = useState([])   // biên bản (ảnh/PDF), bắt buộc ≥1
  const [busy, setBusy] = useState(false)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const fileRef = useRef(null)

  const addFiles = (list) => {
    const arr = Array.from(list || []).filter(f => f)
    if (arr.length) setFiles(prev => [...prev, ...arr])
    if (fileRef.current) fileRef.current.value = ''
  }

  const submit = () => {
    if (files.length === 0) {
      toast.error('Cần upload ít nhất 1 biên bản.')
      return
    }
    setConfirmOpen(true)
  }

  const doSave = async () => {
    setBusy(true)
    const tid = toast.loading('Đang xử lý…')
    try {
      await setRefundMoneyBack(b.id, { records: files })
      toast.success('Đã đánh dấu hãng đã hoàn', { id: tid })
      setConfirmOpen(false)
      onSaved?.()
    } catch (e) {
      toast.error(e?.response?.data?.message || 'Cập nhật thất bại', { id: tid })
    } finally {
      setBusy(false)
    }
  }

  const isPdf = (f) => (f.type === 'application/pdf') || /\.pdf$/i.test(f.name || '')

  return (
    <>
    <Modal open onClose={busy ? undefined : onClose} title="✈ Hãng đã hoàn" size="md"
      closeOnBackdrop={!busy}
      footer={
        <div className="flex items-center justify-end gap-2">
          <button type="button" onClick={onClose} disabled={busy}
            className="px-4 py-2 rounded-lg text-sm font-semibold text-gray-600 hover:bg-gray-100 disabled:opacity-50">
            Đóng
          </button>
          <button type="button" onClick={submit} disabled={busy || files.length === 0}
            className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold disabled:opacity-40">
            {busy ? '⏳ Đang xử lý…' : '✓ Xác nhận hãng đã hoàn'}
          </button>
        </div>
      }
    >
      {/* Tóm tắt */}
      <div className="rounded-xl border border-gray-200 p-3 mb-3 text-sm flex items-center gap-2 flex-wrap">
        <span className="font-mono font-bold text-gray-900">{b.bookingCode || '(chưa có mã)'}</span>
        <span className="text-gray-400">·</span>
        <span className="text-gray-700">{b.airlineCode || '—'}</span>
        <span className={`ml-auto text-xs font-semibold px-2 py-0.5 rounded ${paid ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'}`}>
          {paid ? 'Đã thanh toán' : 'Chưa thanh toán'}
        </span>
      </div>

      {/* Hệ quả */}
      <ul className="mb-3 text-[12px] leading-relaxed text-gray-600 list-disc pl-5 space-y-0.5">
        <li>Khi xác nhận → <b>{acct}</b>.</li>
        {paid && <li>Khách đã thanh toán → <b>trừ tiền khách đã thu khỏi quỹ</b>.</li>}
        <li className="text-rose-600">Thao tác <b>1 chiều</b> — đã lưu thì không sửa / thêm biên bản được nữa.</li>
      </ul>

      {/* Biên bản (bắt buộc, nhiều file) */}
      <label className="block text-xs font-semibold text-gray-600 mb-1">
        Biên bản hãng hoàn <span className="text-rose-500">* (bắt buộc, có thể nhiều file)</span>
      </label>

      {files.length > 0 && (
        <div className="grid grid-cols-3 sm:grid-cols-4 gap-2 mb-2">
          {files.map((f, i) => (
            <div key={i} className="relative">
              {isPdf(f) ? (
                <div className="w-full h-20 rounded-lg border border-violet-300 bg-violet-50 flex items-center justify-center text-[11px] text-violet-700 font-semibold px-1 text-center break-all">📄 PDF</div>
              ) : (
                <img src={URL.createObjectURL(f)} alt={f.name}
                  className="w-full h-20 object-cover rounded-lg border border-violet-300" />
              )}
              <button type="button" disabled={busy}
                onClick={() => setFiles(prev => prev.filter((_, idx) => idx !== i))}
                className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-rose-600 text-white text-[11px] font-bold flex items-center justify-center shadow">✕</button>
            </div>
          ))}
        </div>
      )}

      <label className="flex items-center justify-center gap-2 px-4 py-3 rounded-lg border-2 border-dashed
        border-gray-300 bg-white text-sm text-gray-500 cursor-pointer hover:border-emerald-400 hover:text-emerald-700">
        <span>📎 Thêm biên bản (ảnh / PDF, chọn nhiều)…</span>
        <input ref={fileRef} type="file" accept="image/*,application/pdf" multiple className="hidden"
          onChange={e => addFiles(e.target.files)} />
      </label>
    </Modal>

    <ConfirmModal
      open={confirmOpen}
      title="Xác nhận hãng đã hoàn?"
      message={`Sẽ ${acct}${paid ? ' và trừ tiền khách đã thu khỏi quỹ' : ''}. Thao tác 1 chiều — đã lưu thì không sửa lại được.`}
      confirmLabel="Xác nhận"
      busy={busy}
      onConfirm={doSave}
      onCancel={() => setConfirmOpen(false)}
    />
    </>
  )
}
