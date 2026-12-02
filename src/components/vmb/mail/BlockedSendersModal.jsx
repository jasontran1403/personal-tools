// src/components/vmb/mail/BlockedSendersModal.jsx
import { useEffect, useState } from 'react'
import toast from 'react-hot-toast'
import Modal from '../../common/Modal'
import ConfirmModal from '../../common/ConfirmModal'
import { listBlockedSenders, unblockSender, purgeSenderMails } from '../../../services/mailApi'
import { fmtFull } from './mailFormat'

/**
 * Danh sách địa chỉ đang bị đánh dấu rác.
 *
 * Mở từ nút "Bộ lọc" trên thanh công cụ tab Mail — để soát lại và bỏ ra khi
 * chặn nhầm. Danh sách dùng chung cho MỌI hộp thư.
 *
 * 2026-12-02: chặn chỉ ngăn thư sắp tới, thư đã lưu vẫn còn nguyên. Muốn dọn
 * thì bấm "Xoá thư đã lưu" ở từng dòng — thao tác này không hoàn tác được.
 */
export default function BlockedSendersModal({ onClose, onChanged }) {
  const [rows, setRows] = useState([])
  const [loading, setLoading] = useState(true)
  const [busyId, setBusyId] = useState(null)
  const [confirmPurge, setConfirmPurge] = useState(null)

  const load = async () => {
    setLoading(true)
    try {
      const res = await listBlockedSenders()
      setRows(res.data?.data || [])
    } catch (e) {
      toast.error(e?.response?.data?.message || 'Không tải được danh sách chặn')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { load() }, [])

  const remove = async (row) => {
    setBusyId(row.id)
    try {
      await unblockSender(row.id)
      setRows(list => list.filter(r => r.id !== row.id))
      toast.success(`Đã bỏ chặn ${row.email}`)
      onChanged?.()
    } catch (e) {
      toast.error(e?.response?.data?.message || 'Bỏ chặn thất bại')
    } finally {
      setBusyId(null)
    }
  }

  const purge = async (row) => {
    setConfirmPurge(null)
    setBusyId(row.id)
    try {
      const res = await purgeSenderMails(row.email)
      const n = res.data?.data?.removed || 0
      toast.success(n > 0 ? `Đã xoá ${n} thư của ${row.email}` : 'Không còn thư nào để xoá')
      await load()
      onChanged?.()
    } catch (e) {
      toast.error(e?.response?.data?.message || 'Xoá thư thất bại')
    } finally {
      setBusyId(null)
    }
  }

  return (
    <Modal open onClose={onClose} title="Địa chỉ đang bị đánh dấu rác" size="lg" closeOnBackdrop>
      <div className="space-y-2">
        <p className="text-xs text-gray-500">
          Danh sách dùng chung cho mọi hộp thư: thư mới từ các địa chỉ này không được
          lưu vào hệ thống, dù kéo về từ hộp nào. Thư đã lưu trước đó vẫn giữ nguyên —
          muốn dọn thì bấm <b>Xoá thư đã lưu</b>. Bỏ chặn thì thư mới được nhận lại từ
          lần đồng bộ kế tiếp.
        </p>

        {loading ? (
          <div className="py-10 text-center text-sm text-gray-400">Đang tải…</div>
        ) : rows.length === 0 ? (
          <div className="py-10 text-center text-sm text-gray-400">
            Chưa chặn địa chỉ nào.
          </div>
        ) : (
          <div className="rounded-xl border border-gray-200 divide-y divide-gray-100 overflow-hidden">
            {rows.map(r => (
              <div key={r.id} className="flex items-center gap-3 px-3 py-2.5 bg-white">
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-semibold text-gray-900 truncate">
                    {r.displayName || r.email}
                  </div>
                  <div className="text-[11px] text-gray-500 truncate font-mono">{r.email}</div>
                  <div className="text-[11px] text-gray-400">
                    Chặn lúc {fmtFull(r.blockedAt)}
                    {r.storedCount > 0 && <> · còn {r.storedCount} thư đã lưu</>}
                    {r.removedCount > 0 && <> · đã xoá {r.removedCount} thư</>}
                  </div>
                </div>
                {r.storedCount > 0 && (
                  <button type="button" onClick={() => setConfirmPurge(r)} disabled={busyId === r.id}
                    className="shrink-0 px-3 py-1.5 rounded-lg text-xs font-semibold
                      text-rose-700 bg-rose-50 hover:bg-rose-100 disabled:opacity-50">
                    🗑 Xoá thư đã lưu
                  </button>
                )}
                <button type="button" onClick={() => remove(r)} disabled={busyId === r.id}
                  className="shrink-0 px-3 py-1.5 rounded-lg text-xs font-semibold
                    text-emerald-700 bg-emerald-50 hover:bg-emerald-100 disabled:opacity-50">
                  {busyId === r.id ? 'Đang xử lý…' : 'Bỏ chặn'}
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {confirmPurge && (
        <ConfirmModal
          open title="Xoá thư đã lưu"
          message={`Xoá ${confirmPurge.storedCount} thư đã lưu của ${confirmPurge.email}, kèm toàn bộ tệp đính kèm? Không hoàn tác được.`}
          confirmLabel="Xoá" danger
          onConfirm={() => purge(confirmPurge)}
          onCancel={() => setConfirmPurge(null)}
        />
      )}
    </Modal>
  )
}
