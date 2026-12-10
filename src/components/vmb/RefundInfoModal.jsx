import { useState } from 'react'
import Modal from '../common/Modal'
import { vmbFileUrl } from '../../services/api'
import { parseAmount } from '../../lib/money'
import VmbFilePreviewModal from './VmbFilePreviewModal'

/**
 * ── XEM THÔNG TIN HOÀN VÉ (read-only) ───────────────────────────────────────
 * Hiện sau khi đã "hoàn khách". Gom mọi thông tin của luồng hủy/hoàn:
 *   • Trạng thái (đã hủy → hãng đã hoàn → đã hoàn khách)
 *   • Ghi chú hủy vé
 *   • Biên bản hãng hoàn (preview)
 *   • Ảnh bằng chứng đã chuyển tiền cho khách (preview)
 * → ai xem cũng lấy được chi tiết, khỏi hỏi lẫn nhau.
 * Có 2 nút "Sửa…" để mở lại modal tương ứng khi cần chỉnh / hoàn tác.
 */
export default function RefundInfoModal({ booking: b, onClose }) {
  const [preview, setPreview] = useState(null) // { url, name }
  const records = b?.refundRecordUrls || (b?.refundRecordUrl ? [b.refundRecordUrl] : [])
  const isImg = (u) => /\.(png|jpe?g|gif|webp|bmp|heic)$/i.test(u || '')
  const proofs = b?.refundProofUrls || []
  const nameOf = (u) => (u || '').split('/').pop()
  // 2026-12-09: Vé CHƯA thu tiền khách → không có bước "Đã hoàn khách".
  //   Bước này chỉ dành cho booking đã thu tiền (cần hoàn lại phần đã thu).
  const needsCustomerRefund = (parseAmount(b?.paidAmount) || 0) > 0.5 || !!b?.customerRefunded

  const fmtDate = (ms) => {
    if (!ms) return ''
    try {
      return new Date(ms).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric' })
    } catch { return '' }
  }

  const Step = ({ done, label }) => (
    <span className={`text-xs font-semibold px-2 py-0.5 rounded ${done ? 'bg-emerald-50 text-emerald-700' : 'bg-gray-100 text-gray-400'}`}>
      {done ? '✓ ' : '○ '}{label}
    </span>
  )

  return (
    <>
    <Modal open onClose={onClose} title="👁 Thông tin hoàn vé" size="md"
      footer={
        <div className="flex items-center justify-end">
          <button type="button" onClick={onClose}
            className="px-4 py-2 rounded-lg text-sm font-semibold text-gray-600 hover:bg-gray-100">
            Đóng
          </button>
        </div>
      }
    >
      {/* Tóm tắt */}
      <div className="rounded-xl border border-gray-200 p-3 mb-3 text-sm flex items-center gap-2 flex-wrap">
        <span className="font-mono font-bold text-gray-900">{b.bookingCode || '(chưa có mã)'}</span>
        <span className="text-gray-400">·</span>
        <span className="text-gray-700">{b.airlineCode || '—'}</span>
        {b.refundedAt ? <span className="ml-auto text-[11px] text-gray-400">Hủy: {fmtDate(b.refundedAt)}</span> : null}
      </div>

      {/* Trạng thái */}
      <div className="flex items-center gap-1.5 flex-wrap mb-3">
        <Step done={!!b.airlineRefunded} label="Đã hủy" />
        <span className="text-gray-300">›</span>
        <Step done={!!b.refundMoneyBack} label="Hãng đã hoàn" />
        {needsCustomerRefund && (
          <>
            <span className="text-gray-300">›</span>
            <Step done={!!b.customerRefunded} label="Đã hoàn khách" />
          </>
        )}
      </div>

      {/* Ghi chú */}
      {b.refundNote && (
        <div className="mb-3">
          <div className="text-xs font-semibold text-gray-600 mb-1">Ghi chú hủy vé</div>
          <div className="text-sm text-gray-700 whitespace-pre-wrap rounded-lg bg-gray-50 border border-gray-200 p-2">{b.refundNote}</div>
        </div>
      )}

      {/* Biên bản (nhiều file) */}
      <div className="mb-3">
        <div className="text-xs font-semibold text-gray-600 mb-1">Biên bản hãng hoàn</div>
        {records.length > 0 ? (
          <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
            {records.map((u) => (
              <button key={u} type="button" title="Xem biên bản"
                onClick={() => setPreview({ url: u, name: nameOf(u) })}>
                {isImg(u) ? (
                  <img src={vmbFileUrl(u)} alt="biên bản"
                    className="w-full h-20 object-cover rounded-lg border border-gray-200 hover:ring-2 hover:ring-sky-300" />
                ) : (
                  <div className="w-full h-20 rounded-lg border border-sky-300 bg-sky-50 flex items-center justify-center text-[11px] text-sky-700 font-semibold hover:ring-2 hover:ring-sky-300">📄 PDF</div>
                )}
              </button>
            ))}
          </div>
        ) : (
          <div className="text-sm text-gray-400 italic">Chưa có biên bản.</div>
        )}
      </div>

      {/* Bằng chứng đã hoàn khách — chỉ khi vé đã thu tiền (cần hoàn khách) */}
      {needsCustomerRefund && (
      <div>
        <div className="text-xs font-semibold text-gray-600 mb-1">Bằng chứng đã chuyển tiền cho khách</div>
        {proofs.length > 0 ? (
          <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
            {proofs.map((u) => (
              <button key={u} type="button" title="Xem ảnh"
                onClick={() => setPreview({ url: u, name: nameOf(u) })}>
                <img src={vmbFileUrl(u)} alt="bằng chứng"
                  className="w-full h-20 object-cover rounded-lg border border-gray-200 hover:ring-2 hover:ring-emerald-300" />
              </button>
            ))}
          </div>
        ) : (
          <div className="text-sm text-gray-400 italic">Chưa có ảnh bằng chứng.</div>
        )}
      </div>
      )}
    </Modal>

    <VmbFilePreviewModal
      open={!!preview}
      onClose={() => setPreview(null)}
      filePath={preview?.url}
      fileName={preview?.name}
      title="Xem file hoàn vé"
    />
    </>
  )
}
