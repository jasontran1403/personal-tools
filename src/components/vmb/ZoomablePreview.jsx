import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { vmbFileUrl } from '../../services/api'

/**
 * Full-screen preview có zoom + rotate cho ẢNH và PDF.
 *
 * Props:
 *   filePath  — path tương đối như "/vmb-files/xxx.png" (BẮT BUỘC)
 *   fileName  — dùng để đoán loại (pdf vs image) và hiển thị (không bắt buộc)
 *   title     — tiêu đề toolbar
 *   onClose   — đóng preview
 *   onBack    — optional back button
 *   embedded  — nếu true thì render inline không full-screen (dùng cho panel bên
 *               trong modal khác)
 *
 * ── Phím tắt ──────────────────────────────────────────────
 *   +/=     zoom in
 *   -       zoom out
 *   0       reset zoom + rotate + pan về 0
 *   r       xoay 90° (cùng chiều kim đồng hồ)
 *   Esc     đóng
 *
 * ── Auth (2026-09-15) ────────────────────────────────────
 * Endpoint /vmb-files/** giờ PUBLIC (xem SecurityConfiguration ở BE). Không
 * cần fetch qua axios rồi tạo blob URL nữa — dùng thẳng URL cho <img>/<iframe>.
 * Đơn giản hơn nhiều so với bản cũ và tránh được vấn đề token bị đính sai
 * scope đã gây lỗi "signature does not match".
 */
export default function ZoomablePreview({ filePath, fileName, title, onClose, onBack, embedded = false, initialZoom = 1, alignTop = false }) {
  const isPdf = (fileName || filePath || '').toLowerCase().endsWith('.pdf')
  const src = filePath ? vmbFileUrl(filePath) : ''

  const [scale, setScale] = useState(initialZoom)
  const [rotate, setRotate] = useState(0)
  const [pan, setPan]     = useState({ x: 0, y: 0 })
  const dragRef = useRef(null)
  const stageRef = useRef(null)

  const zoomIn  = () => setScale(s => Math.min(6, s * 1.2))
  const zoomOut = () => setScale(s => Math.max(0.15, s / 1.2))
  const rotateCW  = () => setRotate(r => (r + 90) % 360)
  const rotateCCW = () => setRotate(r => (r + 270) % 360)
  const reset = () => { setScale(initialZoom); setRotate(0); setPan({ x: 0, y: 0 }) }

  useEffect(() => {
    if (embedded) return
    const onKey = (e) => {
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return
      if (e.key === 'Escape' && onClose) onClose()
      else if (e.key === '+' || e.key === '=') zoomIn()
      else if (e.key === '-')       zoomOut()
      else if (e.key === '0')       reset()
      else if (e.key === 'r' || e.key === 'R') rotateCW()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose, embedded])

  /**
   * React gắn listener wheel ở gốc cây theo kiểu passive, preventDefault bên
   * trong onWheel không có tác dụng nên trang phía sau vẫn cuộn theo. Phải tự
   * gắn listener với passive: false ngay trên khung ảnh thì con lăn mới chỉ
   * phóng to thu nhỏ mà không kéo cả modal.
   */
  useEffect(() => {
    const el = stageRef.current
    if (!el || isPdf) return
    const onWheel = (e) => {
      e.preventDefault()
      e.stopPropagation()
      const delta = e.deltaY < 0 ? 1.1 : 1 / 1.1
      setScale(s => Math.max(0.15, Math.min(6, s * delta)))
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [isPdf])

  const onMouseDown = (e) => {
    if (isPdf || scale <= 1) return
    dragRef.current = { startX: e.clientX, startY: e.clientY, startPan: pan }
    e.preventDefault()
  }
  const onMouseMove = (e) => {
    if (!dragRef.current) return
    const dx = e.clientX - dragRef.current.startX
    const dy = e.clientY - dragRef.current.startY
    setPan({ x: dragRef.current.startPan.x + dx, y: dragRef.current.startPan.y + dy })
  }
  const onMouseUp = () => { dragRef.current = null }

  // 2026-11-19: overlay z-[2000] để nổi TRÊN mọi modal (Modal thường z ~1000),
  //   và portal ra body (tránh bị lệch/khuất khi nằm trong ancestor có transform).
  const wrapCls = embedded
    ? 'flex flex-col w-full h-full bg-black/85'
    : 'fixed inset-0 z-[2000] bg-black/85 flex flex-col'

  // 2026-10-09: Với PDF, trình duyệt đã có toolbar zoom thật (render lại
  // theo DPI thực) ngay trong iframe. Toolbar ngoài dùng CSS transform:
  // scale() → chữ vỡ/nhòe khi zoom lên. Vì vậy ẩn toolbar ngoài khi là
  // PDF — chỉ giữ cho ảnh (ảnh raster không có zoom native, cần CSS zoom).
  const showOuterToolbar = !isPdf || !embedded

  const content = (
    <div className={wrapCls}
      onMouseMove={onMouseMove} onMouseUp={onMouseUp} onMouseLeave={onMouseUp}>
      {/* Toolbar — ẩn khi embedded + PDF (trùng với toolbar native của iframe) */}
      {showOuterToolbar && (
      <div className="flex items-center gap-2 px-4 py-2 bg-black/60 text-white shrink-0 flex-wrap">
        {onBack && (
          <button onClick={onBack}
            className="px-2.5 py-1 rounded-md text-xs bg-white/10 hover:bg-white/20">
            ← Đổi loại
          </button>
        )}
        <div className="flex-1 min-w-0 text-sm font-semibold truncate">{title}</div>

        <div className="flex items-center gap-1">
          <button onClick={zoomOut} title="Thu nhỏ (−)"
            className="w-8 h-8 rounded-md bg-white/10 hover:bg-white/20 font-bold text-lg">−</button>
          <span className="min-w-[50px] text-center font-mono text-xs tabular-nums">
            {Math.round(scale * 100)}%
          </span>
          <button onClick={zoomIn} title="Phóng to (+)"
            className="w-8 h-8 rounded-md bg-white/10 hover:bg-white/20 font-bold text-lg">+</button>
        </div>

        <div className="flex items-center gap-1 ml-1 pl-2 border-l border-white/20">
          <button onClick={rotateCCW} title="Xoay trái 90°"
            className="w-8 h-8 rounded-md bg-white/10 hover:bg-white/20 text-sm">↺</button>
          <button onClick={rotateCW} title="Xoay phải 90° (R)"
            className="w-8 h-8 rounded-md bg-white/10 hover:bg-white/20 text-sm">↻</button>
          {rotate !== 0 && (
            <span className="text-[10px] font-mono text-white/60 min-w-[36px] text-center">
              {rotate}°
            </span>
          )}
        </div>

        <button onClick={reset} title="Đưa về ban đầu (0)"
          className="ml-1 px-2 h-8 rounded-md bg-white/10 hover:bg-white/20 text-xs">Reset</button>
        {onClose && !embedded && (
          <button onClick={onClose} title="Đóng (Esc)"
            className="ml-2 w-8 h-8 rounded-md bg-white/10 hover:bg-white/20 text-lg font-bold">×</button>
        )}
      </div>
      )}

      {/* Preview area */}
      <div ref={stageRef}
        className={`flex-1 overflow-hidden flex justify-center select-none
          ${alignTop ? 'items-start' : 'items-center'}`}
        style={{ overscrollBehavior: 'contain' }}>
        {!src ? (
          <div className="text-white/60 text-sm">Không có file để hiển thị</div>
        ) : isPdf ? (
          embedded ? (
            // Embedded PDF: iframe chiếm 100% không cần wrapper CSS transform.
            // Toolbar native của trình duyệt (bên trong iframe) lo zoom thật.
            <iframe src={src} title={title}
              className="w-full h-full bg-white"
              style={{ border: 0 }} />
          ) : (
            // Full-screen PDF: giữ CSS transform cho rotate (dùng ít)
            <div className="w-full h-full overflow-auto flex items-center justify-center p-4">
              <div style={{
                width: '80vw',
                height: '85vh',
                transform: `rotate(${rotate}deg) scale(${scale})`,
                transformOrigin: 'center center',
                transition: dragRef.current ? 'none' : 'transform 0.15s ease',
              }}>
                <iframe src={src} title={title}
                  className="w-full h-full bg-white rounded shadow-2xl"
                  style={{ border: 0 }} />
              </div>
            </div>
          )
        ) : (
          <img src={src} alt={title}
            draggable={false}
            onMouseDown={onMouseDown}
            style={{
              transform: `translate(${pan.x}px, ${pan.y}px) scale(${scale}) rotate(${rotate}deg)`,
              transformOrigin: alignTop && rotate % 180 === 0 ? 'top center' : 'center center',
              cursor: scale > 1 ? (dragRef.current ? 'grabbing' : 'grab') : 'default',
              maxWidth: rotate % 180 === 0 ? '95%' : '85%',
              maxHeight: rotate % 180 === 0 ? '85%' : '85%',
              transition: dragRef.current ? 'none' : 'transform 0.15s ease',
            }}
          />
        )}
      </div>

      {!embedded && src && (
        <div className="px-4 py-1.5 bg-black/60 text-white/60 text-[11px] text-center shrink-0">
          {isPdf
            ? 'Nút +/− để zoom · ↺/↻ để xoay · Phím R để xoay · 0 để reset · Esc để đóng'
            : 'Cuộn chuột để zoom · Kéo để di chuyển khi đã zoom · Phím +/−/R/0/Esc'}
        </div>
      )}
    </div>
  )
  // embedded → inline; overlay → portal ra body để không bị transform ancestor che.
  return embedded ? content : createPortal(content, document.body)
}