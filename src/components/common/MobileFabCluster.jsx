import { useRef, useState } from 'react'
import { createPortal } from 'react-dom'

/**
 * Cụm nút nổi (FAB) cho MOBILE — chỉ hiện dưới breakpoint lg.
 *
 * - Mặc định nằm góc phải dưới, KÉO ĐƯỢC đi bất kỳ đâu qua tay cầm ⠿.
 * - Vị trí được nhớ trong localStorage theo `storageKey`.
 * - children = các nút FAB (dùng <Fab/> bên dưới hoặc tự truyền).
 *
 * Desktop/laptop: component tự ẩn (lg:hidden) nên không ảnh hưởng layout cũ.
 *
 * ── 2026-12-08: THU GỌN THÀNH SPEED-DIAL ───────────────────────────────
 * Trước đây xếp DỌC tất cả nút → cột nút cao đè lên mép phải nhiều thẻ
 * (nút Upload, tổng tiền, chip ngày… bị che). Nay chỉ hiện 1 nút chính ở
 * góc; bấm vào mới bung các nút hành động lên trên. Đóng lại = bấm nút
 * chính (✕) hoặc chạm ra ngoài. → khi đóng chỉ chiếm đúng 1 nút ở góc.
 *
 * ── 2026-11-15: portal ra document.body ────────────────────────────────
 * Khi cụm FAB nằm BÊN TRONG 1 ancestor có `transform` (VD slider ở VmbPage
 * dùng translateX), `position: fixed` bị neo theo ancestor → nút "trôi" sang
 * nửa kia. Giải pháp: portal thẳng ra <body> để `fixed` luôn neo theo viewport.
 *
 * ── prop `hidden` ──
 * Cho phép cha tạm ẩn cụm FAB (VD khi đã trượt sang trang Quản lý hóa đơn).
 */
export default function MobileFabCluster({ children, storageKey = 'fabPos', hidden = false }) {
  const ref = useRef(null)
  const latest = useRef(null)
  const drag = useRef(null)
  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState(() => {
    try { const s = localStorage.getItem(storageKey); if (s) return JSON.parse(s) } catch { /* ignore */ }
    return null // null → dùng vị trí mặc định (góc phải dưới)
  })

  const onDown = (e) => {
    const el = ref.current; if (!el) return
    const r = el.getBoundingClientRect()
    drag.current = { sx: e.clientX, sy: e.clientY, ox: r.left, oy: r.top, w: r.width, h: r.height, moved: false }
    e.currentTarget.setPointerCapture?.(e.pointerId)
  }
  const onMove = (e) => {
    const d = drag.current; if (!d) return
    const maxX = window.innerWidth - d.w - 6
    const maxY = window.innerHeight - d.h - 6
    const left = Math.max(6, Math.min(d.ox + (e.clientX - d.sx), maxX))
    const top  = Math.max(6, Math.min(d.oy + (e.clientY - d.sy), maxY))
    d.moved = true
    const p = { left, top }
    latest.current = p
    setPos(p)
  }
  const onUp = () => {
    const d = drag.current; drag.current = null
    if (d && d.moved && latest.current) {
      try { localStorage.setItem(storageKey, JSON.stringify(latest.current)) } catch { /* ignore */ }
    }
  }

  if (hidden) return null

  const style = pos
    ? { left: pos.left, top: pos.top, right: 'auto', bottom: 'auto' }
    : { right: 16, bottom: 24 }

  return createPortal(
    <>
      {/* Chạm ra ngoài để đóng khi đang bung. */}
      {open && (
        <div className="fixed inset-0 z-30 lg:hidden" aria-hidden
          onClick={() => setOpen(false)} />
      )}

      {/* class `vmb-fab`: cho phép ẩn cụm bằng CSS khi body có class
          `vmb-invoices-open` (VmbPage bật khi trượt sang trang Quản lý hóa đơn). */}
      <div ref={ref} style={style}
        className="vmb-fab fixed z-40 lg:hidden flex flex-col items-center gap-3">
        {open && (
          <>
            <div onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}
              title="Kéo để di chuyển"
              className="w-10 h-5 flex items-center justify-center text-gray-400 cursor-grab active:cursor-grabbing
                         select-none [touch-action:none] rounded bg-white/70 shadow-sm">
              ⠿
            </div>
            {/* Bấm 1 nút hành động xong thì tự đóng cụm. */}
            <div className="flex flex-col items-center gap-3" onClick={() => setOpen(false)}>
              {children}
            </div>
          </>
        )}

        {/* Nút chính: bung / thu cụm. Khi đóng chỉ còn đúng nút này ở góc. */}
        <button type="button" onClick={() => setOpen(o => !o)}
          title={open ? 'Thu gọn' : 'Mở menu thao tác'}
          className="w-[52px] h-[52px] rounded-full shadow-lg shadow-black/25 flex items-center
                     justify-center active:scale-95 transition bg-gray-900 text-white text-2xl">
          {open ? '✕' : '☰'}
        </button>
      </div>
    </>,
    document.body
  )
}

/**
 * Nút FAB tròn dùng trong cụm. `tone` quyết định màu.
 */
export function Fab({ tone = 'blue', onClick, title, children }) {
  const TONES = {
    blue:    'bg-blue-600 text-white text-xl',
    filter:  'bg-gradient-to-br from-blue-600 to-indigo-600 text-white text-xl',
    add:     'bg-blue-600 text-white text-2xl',
    sum:     'bg-sky-500 text-white text-xl',
    export:  'bg-emerald-600 text-white text-xl',
    toggle:  'bg-white text-blue-700 border-2 border-blue-600 text-sm font-extrabold',
  }
  return (
    <button type="button" onClick={onClick} title={title}
      className={`w-[52px] h-[52px] rounded-full shadow-lg shadow-black/20 flex items-center
                  justify-center active:scale-95 transition ${TONES[tone] || TONES.blue}`}>
      {children}
    </button>
  )
}
