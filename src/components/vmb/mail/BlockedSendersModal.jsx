// src/components/vmb/mail/BlockedSendersModal.jsx
import { useEffect, useState } from 'react'
import toast from 'react-hot-toast'
import Modal from '../../common/Modal'
import { listBlockedSenders, unblockSender } from '../../../services/mailApi'
import { fmtFull } from './mailFormat'

export default function BlockedSendersModal({ onClose, onChanged }) {
  const [rows, setRows] = useState([])
  const [loading, setLoading] = useState(true)
  const [busyId, setBusyId] = useState(null)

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

  return (
    <Modal open onClose={onClose} title="Địa chỉ đang bị đánh dấu rác" size="lg" closeOnBackdrop>
      <div className="space-y-2">
        <p className="text-xs text-gray-500">
          Thư từ các địa chỉ dưới đây không được lưu vào hệ thống. Bỏ chặn thì thư mới
          sẽ được nhận lại từ lần đồng bộ kế tiếp.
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
                    {r.removedCount > 0 && <> · đã xóa {r.removedCount} thư</>}
                  </div>
                </div>
                <button type="button" onClick={() => remove(r)} disabled={busyId === r.id}
                  className="shrink-0 px-3 py-1.5 rounded-lg text-xs font-semibold
                    text-emerald-700 bg-emerald-50 hover:bg-emerald-100 disabled:opacity-50">
                  {busyId === r.id ? 'Đang bỏ…' : 'Bỏ chặn'}
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </Modal>
  )
}