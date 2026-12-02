// src/components/vmb/TicketFaceModal.jsx
import { useEffect, useRef, useState } from 'react'
import toast from 'react-hot-toast'
import Modal from '../common/Modal'
import ConfirmModal from '../common/ConfirmModal'
import ZoomablePreview from './ZoomablePreview'
import {
  uploadBookingFace, uploadTicketFace, deleteFaceFile,
} from '../../services/vmbApi'

/**
 * Modal xem / upload mặt vé.
 *
 * Props:
 *   booking     — full BookingIO (cần sharedTicketFace, bookingFaces, tickets, bookingCode)
 *   ticketId    — null → scope BOOKING (mặt vé chung); có → scope TICKET
 *   onClose     — đóng modal
 *   onDirty     — gọi khi có thay đổi (upload/xoá) để tab list reload
 *
 * ── 2026-12-02: một scope giữ ĐƯỢC NHIỀU FILE ──────────────
 * Một vé hay có mấy trang: vé đi, vé về, biên lai phụ phí. Trước đây upload
 * file sau là ghi đè file trước nên phải ghép ảnh thủ công. Nay thêm bao
 * nhiêu file cũng được, xoá thì xoá đích danh từng file.
 */
export default function TicketFaceModal({ booking, ticketId, onClose, onDirty }) {
  const [busy, setBusy] = useState(false)
  const [confirmDel, setConfirmDel] = useState(null)   // file đang hỏi xoá
  const [pick, setPick] = useState(0)
  const fileInputRef = useRef(null)

  const shared = !!booking?.sharedTicketFace
  const targetTicket = ticketId ? (booking?.tickets || []).find(t => t.id === ticketId) : null

  const faces = shared
    ? facesOf(booking?.bookingFaces, booking?.bookingFace)
    : facesOf(targetTicket?.ticketFaces, targetTicket?.ticketFace)

  useEffect(() => {
    if (pick > faces.length - 1) setPick(Math.max(0, faces.length - 1))
  }, [faces.length, pick])

  // Click mã booking khi đang ở chế độ mặt vé riêng → phải chọn khách trước
  if (!shared && !targetTicket) {
    return (
      <Modal open onClose={onClose} title="Chọn hành khách" size="md" closeOnBackdrop>
        <div className="text-sm text-gray-600 mb-3">
          Booking này ở chế độ <b>mặt vé riêng từng khách</b>. Chọn hành khách để xem mặt vé:
        </div>
        <div className="grid grid-cols-1 gap-2">
          {(booking?.tickets || []).map(t => {
            const n = facesOf(t.ticketFaces, t.ticketFace).length
            return (
              <button key={t.id} type="button"
                onClick={() => {
                  onClose()
                  if (booking?._onPickTicket) booking._onPickTicket(t.id)
                }}
                className="flex items-center justify-between p-3 rounded-lg border border-gray-200
                  hover:border-blue-400 hover:bg-blue-50/60 text-left">
                <div className="min-w-0">
                  <div className="font-semibold text-gray-900 truncate">{t.passengerName || '—'}</div>
                  <div className="font-mono text-[11px] text-gray-500 truncate">
                    {t.ticketNumber || 'chưa có số vé'}
                  </div>
                </div>
                <div className="text-xs shrink-0 ml-2">
                  {n > 0
                    ? <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-700 font-semibold">{n} file</span>
                    : <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-700 font-semibold">Chưa có</span>}
                </div>
              </button>
            )
          })}
        </div>
      </Modal>
    )
  }

  const scopeLabel = shared
    ? `Mặt vé chung · ${booking?.bookingCode || 'booking'}`
    : `Mặt vé · ${targetTicket.passengerName || 'khách'} (${targetTicket.ticketNumber || 'chưa có số vé'})`

  const uploadOne = (f) => (shared
    ? uploadBookingFace(booking.id, f)
    : uploadTicketFace(targetTicket.id, f))

  const handlePickFiles = async (fileList) => {
    const list = Array.from(fileList || [])
    if (list.length === 0) return
    setBusy(true)
    let ok = 0
    try {
      for (const f of list) {
        try { await uploadOne(f); ok++ } catch (e) {
          toast.error(`${f.name}: ${e?.response?.data?.message || 'tải thất bại'}`)
        }
      }
      if (ok > 0) {
        toast.success(ok === list.length ? `Đã tải ${ok} file` : `Đã tải ${ok}/${list.length} file`)
        onDirty?.()
      }
    } finally {
      setBusy(false)
    }
  }

  const handleDelete = async () => {
    const file = confirmDel
    if (!file) return
    setBusy(true)
    try {
      await deleteFaceFile(file.id)
      toast.success('Đã xoá file')
      setConfirmDel(null)
      onDirty?.()
    } catch (e) {
      toast.error(e?.response?.data?.message || 'Xóa thất bại')
    } finally {
      setBusy(false)
    }
  }

  const current = faces[Math.min(pick, faces.length - 1)]

  return (
    <>
      <Modal open onClose={busy ? undefined : onClose} title={scopeLabel} size="xl" closeOnBackdrop={!busy}
        footer={
          <div className="flex items-center gap-2 flex-wrap">
            <div className="text-xs text-gray-500 truncate flex-1 min-w-[120px]">
              {faces.length === 0
                ? 'Chưa có file nào'
                : `${current?.originalName || 'file'} · ${formatSize(current?.sizeBytes)} · ${faces.length} file`}
            </div>
            <button type="button" onClick={() => fileInputRef.current?.click()} disabled={busy}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50">
              {busy ? 'Đang tải…' : '+ Thêm file'}
            </button>
            {current && (
              <button type="button" onClick={() => setConfirmDel(current)} disabled={busy}
                className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-white border border-rose-200 text-rose-600 hover:bg-rose-50 disabled:opacity-50">
                🗑 Xoá file này
              </button>
            )}
            <button type="button" onClick={onClose} disabled={busy}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-gray-200 hover:bg-gray-300 disabled:opacity-50">
              Đóng
            </button>
            <input ref={fileInputRef} type="file" hidden multiple accept="image/*,application/pdf"
              onChange={e => { handlePickFiles(e.target.files); e.target.value = '' }} />
          </div>
        }
      >
        {faces.length > 1 && (
          <div className="flex items-center gap-1.5 overflow-x-auto pb-2 mb-2">
            {faces.map((f, i) => (
              <button key={f.id ?? i} type="button" onClick={() => setPick(i)}
                title={f.originalName}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition
                  ${i === pick ? 'bg-blue-600 text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'}`}>
                {i + 1}. {shortName(f.originalName)}
              </button>
            ))}
          </div>
        )}

        <div style={{ height: '65vh' }}>
          {current ? (
            <ZoomablePreview
              filePath={current.url}
              fileName={current.originalName}
              title={scopeLabel}
              embedded
            />
          ) : (
            <button type="button" onClick={() => fileInputRef.current?.click()} disabled={busy}
              className="w-full h-full rounded-xl border-2 border-dashed border-blue-300 bg-blue-50/50
                text-blue-700 hover:bg-blue-50 hover:border-blue-500 disabled:opacity-50">
              <div className="text-4xl mb-2">📎</div>
              <div className="font-semibold text-sm">{busy ? 'Đang tải…' : 'Chọn file mặt vé'}</div>
              <div className="text-[11px] text-blue-500 mt-1">Chọn được nhiều file · PDF hoặc ảnh</div>
            </button>
          )}
        </div>
      </Modal>

      {confirmDel && (
        <ConfirmModal
          open title="Xóa mặt vé"
          message={`Xóa file "${confirmDel.originalName || 'mặt vé'}"?`}
          confirmLabel="Xóa" danger
          onConfirm={handleDelete}
          onCancel={() => setConfirmDel(null)}
        />
      )}
    </>
  )
}

/** BE mới trả mảng; dữ liệu cũ chỉ có trường số ít — nhận cả hai. */
function facesOf(list, single) {
  if (Array.isArray(list) && list.length) return list
  return single ? [single] : []
}

function shortName(name) {
  const s = (name || 'file').trim()
  return s.length > 18 ? s.slice(0, 16) + '…' : s
}

function formatSize(n) {
  if (!n) return ''
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  return `${(n / 1024 / 1024).toFixed(1)} MB`
}
