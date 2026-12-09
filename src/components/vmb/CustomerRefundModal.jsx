import { useRef, useState } from 'react'
import toast from 'react-hot-toast'
import Modal from '../common/Modal'
import ConfirmModal from '../common/ConfirmModal'
import { setCustomerRefunded } from '../../services/vmbApi'

/**
 * ── "ĐÃ HOÀN KHÁCH" — THAO TÁC 1 CHIỀU ──────────────────────────────────────
 * Bắt buộc upload ảnh bằng chứng chuyển khoản (≥1, nhiều ảnh). Bấm xác nhận →
 * đánh dấu đã hoàn khách (cờ thuần, KHÔNG đụng sổ sách — đã xử lý ở "Hãng đã hoàn").
 * Đã lưu thì KHÔNG mở lại để sửa / thêm ảnh. Chỉ dùng để xác nhận lần đầu.
 */
export default function CustomerRefundModal({ booking: b, onClose, onSaved }) {
  const [files, setFiles] = useState([])   // ảnh bằng chứng, bắt buộc ≥1
  const [busy, setBusy] = useState(false)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const fileRef = useRef(null)

  const addFiles = (list) => {
    const arr = Array.from(list || []).filter(f => f && f.type?.startsWith('image/'))
    if (arr.length) setFiles(prev => [...prev, ...arr])
    if (fileRef.current) fileRef.current.value = ''
  }

  const submit = () => {
    if (files.length === 0) {
      toast.error('Cần upload ít nhất 1 ảnh bằng chứng.')
      return
    }
    setConfirmOpen(true)
  }

  const doSave = async () => {
    setBusy(true)
    const tid = toast.loading('Đang lưu…')
    try {
      await setCustomerRefunded(b.id, { proofs: files })
      toast.success('Đã đánh dấu hoàn khách', { id: tid })
      setConfirmOpen(false)
      onSaved?.()
    } catch (e) {
      toast.error(e?.response?.data?.message || 'Lưu thất bại', { id: tid })
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
    <Modal open onClose={busy ? undefined : onClose} title="💸 Đã hoàn tiền cho khách" size="md"
      closeOnBackdrop={!busy}
      footer={
        <div className="flex items-center justify-end gap-2">
          <button type="button" onClick={onClose} disabled={busy}
            className="px-4 py-2 rounded-lg text-sm font-semibold text-gray-600 hover:bg-gray-100 disabled:opacity-50">
            Đóng
          </button>
          <button type="button" onClick={submit} disabled={busy || files.length === 0}
            className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold disabled:opacity-40">
            {busy ? '⏳ Đang lưu…' : '✓ Đánh dấu đã hoàn khách'}
          </button>
        </div>
      }
    >
      <div className="rounded-xl border border-gray-200 p-3 mb-3 text-sm flex items-center gap-2 flex-wrap">
        <span className="font-mono font-bold text-gray-900">{b.bookingCode || '(chưa có mã)'}</span>
        <span className="text-gray-400">·</span>
        <span className="text-gray-700">{b.airlineCode || '—'}</span>
      </div>

      <ul className="mb-3 text-[12px] leading-relaxed text-gray-600 list-disc pl-5 space-y-0.5">
        <li>Chỉ là <b>đánh dấu</b> kế toán đã chuyển trả tiền cho khách — không đổi quỹ/công nợ.</li>
        <li>Upload ảnh biên lai/giao dịch để mọi người xem được, khỏi hỏi lại chi tiết.</li>
        <li className="text-rose-600">Thao tác <b>1 chiều</b> — đã lưu thì không sửa / thêm ảnh được nữa.</li>
      </ul>

      <label className="block text-xs font-semibold text-gray-600 mb-1">
        Ảnh bằng chứng đã hoàn tiền <span className="text-rose-500">* (bắt buộc, có thể nhiều ảnh)</span>
      </label>

      {files.length > 0 && (
        <div className="grid grid-cols-3 sm:grid-cols-4 gap-2 mb-2">
          {files.map((f, i) => (
            <div key={i} className="relative">
              <img src={URL.createObjectURL(f)} alt={f.name}
                className="w-full h-20 object-cover rounded-lg border border-emerald-300" />
              <button type="button" disabled={busy}
                onClick={() => setFiles(prev => prev.filter((_, idx) => idx !== i))}
                className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-rose-600 text-white text-[11px] font-bold flex items-center justify-center shadow">✕</button>
            </div>
          ))}
        </div>
      )}

      <label className="flex items-center justify-center gap-2 px-4 py-3 rounded-lg border-2 border-dashed
        border-gray-300 bg-white text-sm text-gray-500 cursor-pointer hover:border-emerald-400 hover:text-emerald-700">
        <span>📎 Thêm ảnh (chọn nhiều)…</span>
        <input ref={fileRef} type="file" accept="image/*" multiple className="hidden"
          onChange={e => addFiles(e.target.files)} />
      </label>
    </Modal>

    <ConfirmModal
      open={confirmOpen}
      title="Xác nhận đã hoàn tiền cho khách?"
      message="Đánh dấu kế toán đã chuyển trả tiền cho khách. Thao tác 1 chiều — đã lưu thì không sửa lại được."
      confirmLabel="Xác nhận"
      busy={busy}
      onConfirm={doSave}
      onCancel={() => setConfirmOpen(false)}
    />
    </>
  )
}
