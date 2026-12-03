// src/components/vmb/mail/MailBoxMenu.jsx
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import toast from 'react-hot-toast'

function useAnchoredPanel(open, anchorRef, width) {
  const [pos, setPos] = useState(null)

  useEffect(() => {
    if (!open) return
    const place = () => {
      const el = anchorRef.current
      if (!el) return
      const r = el.getBoundingClientRect()
      setPos({
        top: Math.min(r.bottom + 6, window.innerHeight - 60),
        left: Math.max(8, Math.min(r.left, window.innerWidth - width - 8)),
      })
    }
    place()
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true)
    return () => {
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', place, true)
    }
  }, [open, anchorRef, width])

  return pos
}

function Panel({ open, anchorRef, width = 260, onClose, children }) {
  const pos = useAnchoredPanel(open, anchorRef, width)

  useEffect(() => {
    if (!open) return
    const onKey = e => { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open, onClose])

  if (!open || !pos) return null

  return createPortal(
    <>
      <div className="fixed inset-0 z-[1190]" onClick={onClose} />
      <div className="fixed z-[1200] bg-white rounded-xl shadow-xl border border-gray-200
        max-h-[60vh] overflow-auto py-1.5"
        style={{ top: pos.top, left: pos.left, width }}>
        {children}
      </div>
    </>,
    document.body,
  )
}

/**
 * Thanh chọn hộp ở hàng bộ lọc: lọc theo hộp, và quản lý hộp luôn tại chỗ —
 * tạo, đổi tên, xoá. Xoá hộp chỉ gỡ thư ra, không đụng tới thư.
 */
export default function MailBoxMenu({ boxes, boxId, onPick, onCreate, onRename, onDelete }) {
  const ref = useRef(null)
  const [open, setOpen] = useState(false)
  const [editing, setEditing] = useState(null)
  const [draft, setDraft] = useState('')
  const [adding, setAdding] = useState('')
  const [busy, setBusy] = useState(false)

  const current = boxes.find(b => b.id === boxId)

  const submitNew = async () => {
    const name = adding.trim()
    if (!name || busy) return
    setBusy(true)
    try {
      await onCreate(name)
      setAdding('')
      toast.success(`Đã tạo hộp ${name}`)
    } catch (e) {
      console.log(e);
      toast.error(e?.response?.data?.message || 'Không tạo được hộp')
    } finally {
      setBusy(false)
    }
  }

  const submitRename = async (id) => {
    const name = draft.trim()
    if (!name || busy) { setEditing(null); return }
    setBusy(true)
    try {
      await onRename(id, name)
      setEditing(null)
      toast.success('Đã đổi tên hộp')
    } catch (e) {
      toast.error(e?.response?.data?.message || 'Không đổi được tên')
    } finally {
      setBusy(false)
    }
  }

  const confirmDelete = async (box) => {
    if (!window.confirm(`Xoá hộp "${box.name}"? Thư bên trong chỉ bị gỡ ra, không mất.`)) return
    setBusy(true)
    try {
      await onDelete(box.id)
      toast.success('Đã xoá hộp')
    } catch (e) {
      toast.error(e?.response?.data?.message || 'Không xoá được hộp')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div ref={ref} className="inline-flex">
      <button type="button" onClick={() => setOpen(v => !v)}
        title="Lọc theo hộp phân loại"
        className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition-colors
          ${boxId
            ? 'bg-violet-100 border-violet-300 text-violet-700'
            : 'bg-white border-gray-300 text-gray-600 hover:bg-gray-100'}`}>
        📂 {current ? current.name : 'Tất cả'} ▾
      </button>

      <Panel open={open} anchorRef={ref} onClose={() => setOpen(false)}>
        <button type="button"
          onClick={() => { onPick(null); setOpen(false) }}
          className={`w-full text-left px-3 py-2 text-xs font-semibold hover:bg-gray-100
            ${boxId == null ? 'text-violet-700 bg-violet-50' : 'text-gray-700'}`}>
          Tất cả
        </button>

        <div className="h-px bg-gray-100 my-1" />

        {boxes.length === 0 && (
          <p className="px-3 py-2 text-[11px] text-gray-400">Chưa có hộp nào.</p>
        )}

        {boxes.map(b => (
          <div key={b.id} className="group flex items-center gap-1 px-1.5">
            {editing === b.id ? (
              <input autoFocus value={draft}
                onChange={e => setDraft(e.target.value)}
                onBlur={() => submitRename(b.id)}
                onKeyDown={e => {
                  if (e.key === 'Enter') { e.preventDefault(); submitRename(b.id) }
                  if (e.key === 'Escape') { e.preventDefault(); setEditing(null) }
                }}
                className="flex-1 min-w-0 px-2 py-1.5 rounded-lg border border-violet-400 text-xs outline-none" />
            ) : (
              <>
                <button type="button"
                  onClick={() => { onPick(b.id); setOpen(false) }}
                  className={`flex-1 min-w-0 text-left px-1.5 py-2 rounded-lg text-xs font-semibold truncate
                    hover:bg-gray-100 ${boxId === b.id ? 'text-violet-700 bg-violet-50' : 'text-gray-700'}`}>
                  {b.name}
                  <span className="ml-1.5 text-[10px] font-bold text-gray-400">{b.count}</span>
                </button>
                <button type="button" title="Đổi tên"
                  onClick={() => { setEditing(b.id); setDraft(b.name) }}
                  className="shrink-0 w-7 h-7 rounded-lg text-gray-400 hover:bg-gray-100 hover:text-gray-700">✎</button>
                <button type="button" title="Xoá hộp"
                  onClick={() => confirmDelete(b)}
                  className="shrink-0 w-7 h-7 rounded-lg text-gray-400 hover:bg-rose-50 hover:text-rose-600">🗑</button>
              </>
            )}
          </div>
        ))}

        <div className="h-px bg-gray-100 my-1" />

        <div className="flex items-center gap-1 px-1.5 pb-0.5">
          <input value={adding}
            onChange={e => setAdding(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); submitNew() } }}
            placeholder="Tên hộp mới…"
            className="flex-1 min-w-0 px-2 py-1.5 rounded-lg border border-gray-300 text-xs outline-none
              focus:border-violet-400" />
          <button type="button" onClick={submitNew} disabled={!adding.trim() || busy}
            className="shrink-0 px-2 py-1.5 rounded-lg text-xs font-bold bg-violet-600 text-white
              hover:bg-violet-700 disabled:opacity-40">
            +
          </button>
        </div>
      </Panel>
    </div>
  )
}

/**
 * Nút xếp một thư (hoặc một nhóm thư) vào hộp. Dùng ở dòng danh sách khi rê
 * chuột và ở thanh đầu màn chi tiết.
 */
export function BoxPicker({ boxes, currentBoxId, onAssign, label, className, title }) {
  const ref = useRef(null)
  const [open, setOpen] = useState(false)

  return (
    <span ref={ref} className="inline-flex">
      <button type="button"
        title={title || 'Xếp vào hộp'}
        onClick={e => { e.stopPropagation(); setOpen(v => !v) }}
        className={className}>
        {label}
      </button>

      <Panel open={open} anchorRef={ref} width={220} onClose={() => setOpen(false)}>
        {boxes.length === 0 && (
          <p className="px-3 py-2 text-[11px] text-gray-400">
            Chưa có hộp nào — tạo ở thanh lọc phía trên.
          </p>
        )}
        {boxes.map(b => (
          <button key={b.id} type="button"
            onClick={e => { e.stopPropagation(); setOpen(false); onAssign(b.id) }}
            className={`w-full text-left px-3 py-2 text-xs font-semibold truncate hover:bg-gray-100
              ${currentBoxId === b.id ? 'text-violet-700 bg-violet-50' : 'text-gray-700'}`}>
            {b.name}
          </button>
        ))}
        {currentBoxId != null && (
          <>
            <div className="h-px bg-gray-100 my-1" />
            <button type="button"
              onClick={e => { e.stopPropagation(); setOpen(false); onAssign(null) }}
              className="w-full text-left px-3 py-2 text-xs font-semibold text-rose-600 hover:bg-rose-50">
              Gỡ khỏi hộp
            </button>
          </>
        )}
      </Panel>
    </span>
  )
}
