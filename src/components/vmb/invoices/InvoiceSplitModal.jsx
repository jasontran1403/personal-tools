// src/components/vmb/invoices/InvoiceSplitModal.jsx
import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import toast from 'react-hot-toast'
import { getInvoiceSplit, saveInvoiceSplit } from '../../../services/vmbApi'

const COLORS = [
  'bg-indigo-100 text-indigo-700 border-indigo-300',
  'bg-emerald-100 text-emerald-700 border-emerald-300',
  'bg-amber-100 text-amber-700 border-amber-300',
  'bg-rose-100 text-rose-700 border-rose-300',
  'bg-sky-100 text-sky-700 border-sky-300',
  'bg-violet-100 text-violet-700 border-violet-300',
  'bg-teal-100 text-teal-700 border-teal-300',
  'bg-orange-100 text-orange-700 border-orange-300',
]

const colorOf = n => COLORS[(n - 1) % COLORS.length]

export default function InvoiceSplitModal({ open, bookingId, kind = 'BOOKING', bookingCode, onClose, onSaved }) {
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [tickets, setTickets] = useState([])
  const [assign, setAssign] = useState({})

  useEffect(() => {
    if (!open || !bookingId) return
    let dead = false
    setLoading(true)
    getInvoiceSplit(bookingId, kind)
      .then(res => {
        if (dead) return
        const list = res.data?.data?.tickets || []
        setTickets(list)
        const init = {}
        for (const t of list) init[t.id] = t.splitNo || 1
        setAssign(init)
      })
      .catch(e => toast.error(e?.response?.data?.message || 'Không đọc được danh sách vé'))
      .finally(() => { if (!dead) setLoading(false) })
    return () => { dead = true }
  }, [open, bookingId, kind])

  useEffect(() => {
    if (!open) return
    const onKey = e => { if (e.key === 'Escape') onClose?.() }
    document.addEventListener('keydown', onKey)
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = prev }
  }, [open, onClose])

  // Số nhóm người dùng đang dùng, đánh lại liên tục 1..n để không hở số khi
  // bỏ trống một nhóm ở giữa.
  const groups = useMemo(() => {
    const used = [...new Set(Object.values(assign))].sort((a, b) => a - b)
    const remap = new Map(used.map((n, i) => [n, i + 1]))
    const out = []
    for (const t of tickets) {
      const g = remap.get(assign[t.id]) || 1
      if (!out[g - 1]) out[g - 1] = []
      out[g - 1].push(t)
    }
    return out.filter(Boolean)
  }, [assign, tickets])

  const setGroup = (id, n) => setAssign(a => ({ ...a, [id]: n }))

  const eachOwn = () => {
    const next = {}
    tickets.forEach((t, i) => { next[t.id] = i + 1 })
    setAssign(next)
  }

  const mergeAll = () => {
    const next = {}
    for (const t of tickets) next[t.id] = 1
    setAssign(next)
  }

  const save = async () => {
    setSaving(true)
    try {
      const payload = groups.map(g => g.map(t => t.id))
      const res = await saveInvoiceSplit(bookingId, kind, payload.length > 1 ? payload : [])
      toast.success(res.data?.message || 'Đã lưu cách tách hóa đơn')
      onSaved?.()
      onClose?.()
    } catch (e) {
      toast.error(e?.response?.data?.message || 'Lưu thất bại')
    } finally {
      setSaving(false)
    }
  }

  if (!open) return null

  return createPortal(
    <div className="fixed inset-0 z-[1000] flex items-center justify-center p-4 bg-black/40"
      onClick={onClose}>
      <div onClick={e => e.stopPropagation()}
        className="bg-white rounded-2xl shadow-2xl w-full max-w-3xl max-h-[92dvh] flex flex-col">

        <div className="shrink-0 flex items-center gap-3 px-5 py-4 border-b border-gray-100">
          <div className="min-w-0">
            <h3 className="text-base font-bold text-gray-900">Tách hóa đơn</h3>
            <p className="text-xs text-gray-500 mt-0.5">
              Booking {bookingCode || bookingId} · các vé cùng một nhóm sẽ nằm chung một hóa đơn
            </p>
          </div>
          <div className="flex-1" />
          <button onClick={onClose} className="w-8 h-8 rounded-lg text-gray-400 hover:bg-gray-100 text-xl leading-none">×</button>
        </div>

        <div className="shrink-0 flex flex-wrap items-center gap-2 px-5 py-3 border-b border-gray-100 bg-gray-50">
          <button onClick={eachOwn} disabled={loading}
            className="px-3 h-8 rounded-lg text-xs font-semibold bg-white border border-gray-300 text-gray-700 hover:bg-gray-100 disabled:opacity-40">
            Mỗi vé một hóa đơn
          </button>
          <button onClick={mergeAll} disabled={loading}
            className="px-3 h-8 rounded-lg text-xs font-semibold bg-white border border-gray-300 text-gray-700 hover:bg-gray-100 disabled:opacity-40">
            Gộp tất cả làm một
          </button>
          <div className="flex-1" />
          <span className="text-xs font-semibold text-gray-500">
            {groups.length} hóa đơn · {tickets.length} vé
          </span>
        </div>

        <div className="flex-1 min-h-0 overflow-auto px-5 py-4">
          {loading ? (
            <p className="py-12 text-center text-sm text-gray-400">Đang tải danh sách vé…</p>
          ) : tickets.length === 0 ? (
            <p className="py-12 text-center text-sm text-gray-400">Booking này chưa có vé nào.</p>
          ) : (
            <div className="space-y-2">
              {tickets.map(t => {
                const cur = groups.findIndex(g => g.includes(t)) + 1
                return (
                  <div key={t.id}
                    className={`flex flex-wrap items-center gap-3 px-3 py-2.5 rounded-xl border ${colorOf(cur)}`}>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-bold text-gray-900 truncate">
                        {t.passengerName || '(chưa có tên)'}
                      </p>
                      <p className="text-[11px] text-gray-500 font-mono">
                        {t.ticketNumber || '—'}
                        {t.companyName ? ` · ${t.companyName}` : ''}
                        {t.bookingCode && t.bookingCode !== bookingCode ? ` · ${t.bookingCode}` : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-1">
                      {Array.from({ length: Math.min(tickets.length, Math.max(groups.length + 1, 2)) }, (_, i) => i + 1).map(n => (
                        <button key={n} onClick={() => setGroup(t.id, n)}
                          title={`Hóa đơn ${n}`}
                          className={`w-8 h-8 rounded-lg text-xs font-bold border transition-colors
                            ${cur === n ? colorOf(n) + ' ring-2 ring-offset-1 ring-gray-400'
                                        : 'bg-white border-gray-200 text-gray-500 hover:bg-gray-100'}`}>
                          {n}
                        </button>
                      ))}
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>

        <div className="shrink-0 flex items-center gap-2 px-5 py-4 border-t border-gray-100">
          <p className="text-[11px] text-gray-400 flex-1">
            Bên mua của từng hóa đơn tự suy ra từ vé trong nhóm: có vé gắn công ty thì
            xuất cho công ty, không thì xuất cho khách lẻ theo hành khách của nhóm đó.
          </p>
          <button onClick={onClose}
            className="px-4 h-9 rounded-lg text-sm font-semibold text-gray-600 hover:bg-gray-100">
            Huỷ
          </button>
          <button onClick={save} disabled={saving || loading || tickets.length === 0}
            className="px-4 h-9 rounded-lg text-sm font-semibold bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-40">
            {saving ? 'Đang lưu…' : 'Lưu'}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}
