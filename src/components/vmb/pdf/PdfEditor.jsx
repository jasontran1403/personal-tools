import { useEffect, useMemo, useRef, useState } from 'react'
import toast from 'react-hot-toast'
import { getPdfjs } from './pdfjsLoader'
import useContainerSize from './useContainerSize'
import ZoomBar from './ZoomBar'
import FilePicker from './FilePicker'
import { extractLines, cssFont, renderTextCanvas } from '../../../lib/pdfTextLines'

// Tỉ lệ render trang để xem và để tính toạ độ; mọi toạ độ trong state đều
// tính theo pixel của bản render này.
const RENDER_SCALE = 1.5

/**
 * PdfEditor — upload PDF → sửa (whiteout vùng · sửa chữ · xoá trang) → lưu file mới.
 *
 * ── Luồng ──────────────────────────────────────────────────
 *   1. User chọn file PDF. Giữ ArrayBuffer gốc để pass sang pdf-lib khi save.
 *   2. pdfjs-dist render từng trang ra <canvas> ở độ phân giải vừa đủ cho
 *      màn hình (scale 1.5).
 *   3. Mỗi canvas được bọc 1 overlay <div> absolute cùng kích thước. User
 *      click-drag trên overlay để tạo "hộp trắng" (white rect). Click vào
 *      hộp đã vẽ để xoá.
 *   4. Mỗi trang có nút "Xoá trang" toggle. Trang bị xoá sẽ bị bỏ qua khi
 *      save.
 *   5. Save: dùng pdf-lib
 *      - load lại từ ArrayBuffer gốc
 *      - với mỗi trang không xoá: vẽ rect màu trắng ở toạ độ user đã chọn
 *        (convert từ CSS px → PDF point theo scale)
 *      - với mỗi trang bị xoá: removePage(index) (đi ngược từ cuối tránh
 *        shift index)
 *      - trả về Uint8Array → tạo Blob và trigger download.
 *
 * Toạ độ:
 *   - Canvas pdfjs: Y chạy TOP → BOTTOM
 *   - PDF point: Y chạy BOTTOM → TOP (origin bottom-left)
 *   → khi vẽ rect PDF cần đổi Y: pdfY = pageHeight - overlayY - rectH
 */
export default function PdfEditor() {
  const [fileBuf, setFileBuf] = useState(null)         // ArrayBuffer gốc
  const [fileName, setFileName] = useState('')
  const [pages, setPages] = useState([])               // [{ index, viewport, canvasEl, deleted, rects: [{x,y,w,h}] }]
  const [busy, setBusy] = useState(false)
  const [renderedCount, setRenderedCount] = useState(0)
  const [saving, setSaving] = useState(false)
  // zoom = 1 → fit page (mỗi trang fit WIDTH viewport, giữ aspect). > 1 phóng
  // to, viewport scroll. Nhiều trang stack dọc → fit page có nghĩa fit chiều
  // ngang viewport cho mỗi trang.
  // ── 2026-11-07: mặc định 60% để nhiều trang vào 1 màn hình, dễ scan ──
  const [zoom, setZoom] = useState(0.6)
  // ── 2026-11-07: Trang đã xoá bị bỏ khỏi UI; trash giữ lại để hoàn tác ──
  // Mỗi phần tử trong trash giữ nguyên object page + vị trí (idx) ban đầu
  // trong `pages` để khi undo có thể chèn lại đúng chỗ.
  const [trash, setTrash] = useState([])    // [{ page, atIdx }]
  // 2026-12-02: 'rect' = kéo hộp trắng che như cũ · 'text' = sửa chữ sẵn có
  const [tool, setTool] = useState('rect')
  // File đã ký số: chữ ký là một widget nằm ngoài nội dung trang, hộp trắng
  // không che được, phải gỡ hẳn khỏi tài liệu.
  const [removeSign, setRemoveSign] = useState(false)

  const fileInputRef = useRef(null)
  // callback-ref API — xem useContainerSize.js
  const [vpRef, vp] = useContainerSize()

  // Chiều rộng render của mỗi trang (fit page = fit WIDTH viewport, trừ chút
  // padding). Zoom > 1 → nhân thẳng.
  const pageRenderW = useMemo(() => {
    if (!vp.w) return 0
    // Trừ 32px cho padding + scrollbar reserve
    return Math.max(100, (vp.w - 32) * zoom)
  }, [vp.w, zoom])

  const openFile = (f) => {
    if (!f) return
    if (!f.type.includes('pdf') && !f.name.toLowerCase().endsWith('.pdf')) {
      toast.error('Chỉ nhận file PDF')
      return
    }
    const reader = new FileReader()
    reader.onload = () => {
      setFileBuf(reader.result)
      setFileName(f.name)
      setPages([])
      setRenderedCount(0)
    }
    reader.onerror = () => toast.error('Không đọc được file')
    reader.readAsArrayBuffer(f)
  }

  // Render tất cả trang khi fileBuf thay đổi
  useEffect(() => {
    if (!fileBuf) return
    let cancelled = false
    ;(async () => {
      setBusy(true)
      try {
        const pdfjs = await getPdfjs()
        // Clone buffer vì pdfjs sẽ transfer / neuter nó
        const doc = await pdfjs.getDocument({ data: fileBuf.slice(0) }).promise
        const next = []
        for (let i = 1; i <= doc.numPages; i++) {
          if (cancelled) return
          const page = await doc.getPage(i)
          const viewport = page.getViewport({ scale: RENDER_SCALE })
          const canvas = document.createElement('canvas')
          canvas.width = viewport.width
          canvas.height = viewport.height
          const ctx = canvas.getContext('2d')
          await page.render({ canvasContext: ctx, viewport }).promise

          // Lấy chữ ngay sau khi render: lúc này font đã nạp xong nên đọc
          // được tên font thật, và ảnh đã có để dò màu nét chữ.
          let lines = []
          try {
            const tc = await page.getTextContent()
            const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height)
            lines = extractLines(pdfjs, tc, viewport, imageData, page)
          } catch (err) {
            console.warn('[PdfEditor] không đọc được chữ của trang', i, err)
          }

          next.push({
            index: i - 1,
            width: viewport.width,
            height: viewport.height,
            pageWidthPt: page.view[2] - page.view[0],   // PDF point W
            pageHeightPt: page.view[3] - page.view[1],  // PDF point H
            canvasDataUrl: canvas.toDataURL('image/png'),
            deleted: false,
            rects: [],
            lines,
            edits: {},        // { [lineId]: chuỗi mới }
          })
          setRenderedCount(i)
        }
        if (!cancelled) setPages(next)
      } catch (e) {
        console.error(e)
        toast.error('Không mở được PDF: ' + (e?.message || e))
      } finally {
        if (!cancelled) setBusy(false)
      }
    })()
    return () => { cancelled = true }
  }, [fileBuf])

  // ── 2026-11-07 rework: xoá trang = bỏ hẳn khỏi `pages` (UI collapse để
  // user không phải scroll qua ảnh grey mờ). Trang bị xoá được push vào
  // `trash` kèm vị trí cũ, user có thể hoàn tác (LIFO) hoặc "restore all".
  const deletePage = (idx) => {
    setPages(ps => {
      const at = ps.findIndex(p => p.index === idx)
      if (at < 0) return ps
      const removed = ps[at]
      setTrash(tr => [...tr, { page: { ...removed, deleted: true }, atIdx: at }])
      return ps.filter((_, i) => i !== at)
    })
  }

  const undoDelete = () => {
    setTrash(tr => {
      if (tr.length === 0) return tr
      const last = tr[tr.length - 1]
      setPages(ps => {
        const copy = [...ps]
        // Chèn lại gần đúng vị trí cũ (clamp vào bounds).
        const at = Math.min(last.atIdx, copy.length)
        const restored = { ...last.page, deleted: false }
        copy.splice(at, 0, restored)
        return copy
      })
      return tr.slice(0, -1)
    })
  }

  const restoreAllDeleted = () => {
    setTrash(tr => {
      if (tr.length === 0) return tr
      setPages(ps => {
        let copy = [...ps]
        // Hoàn tác theo đúng thứ tự FIFO để vị trí gần như nguyên vẹn.
        for (const item of [...tr].sort((a, b) => a.atIdx - b.atIdx)) {
          const at = Math.min(item.atIdx, copy.length)
          copy.splice(at, 0, { ...item.page, deleted: false })
        }
        return copy
      })
      return []
    })
  }

  const addRect = (idx, rect) => {
    setPages(ps => ps.map(p => p.index === idx ? { ...p, rects: [...p.rects, rect] } : p))
  }

  const setEdit = (idx, lineId, value) => {
    setPages(ps => ps.map(p => {
      if (p.index !== idx) return p
      const edits = { ...p.edits }
      const original = p.lines.find(l => l.id === lineId)?.str ?? ''
      if (value == null || value === original) delete edits[lineId]
      else edits[lineId] = value
      return { ...p, edits }
    }))
  }

  const editCount = pages.reduce((n, p) => n + Object.keys(p.edits || {}).length, 0)

  const removeRect = (idx, rectIdx) => {
    setPages(ps => ps.map(p => p.index === idx
      ? { ...p, rects: p.rects.filter((_, i) => i !== rectIdx) }
      : p))
  }

  const download = (bytes) => {
    const blob = new Blob([bytes], { type: 'application/pdf' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = suggestOutputName(fileName)
    document.body.appendChild(a); a.click(); a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  const save = async () => {
    if (!fileBuf) return
    // 2026-11-07: `pages` giờ chỉ chứa trang CÒN LẠI; trang bị xoá nằm trong `trash`.
    const kept = pages
    if (kept.length === 0) {
      toast.error('Phải giữ lại ít nhất 1 trang')
      return
    }
    setSaving(true)
    try {
      const pdfLib = await import('pdf-lib')
      const { PDFDocument, rgb } = pdfLib

      const doc = await PDFDocument.load(fileBuf.slice(0), { ignoreEncryption: true })

      // Chú thích (annotation) và ô biểu mẫu LUÔN vẽ đè lên nội dung trang,
      // nên hộp trắng mình vẽ không che nổi chúng — có trình xem hiện chữ cũ
      // xuyên qua, có trình thì không, tùy cách nó dựng trang. Gỡ chữ ký và
      // nung phần còn lại thành nội dung trang TRƯỚC khi vẽ đè thì trình xem
      // nào cũng cho ra một kết quả.
      const strippedSigns = removeSign ? stripSignatures(pdfLib, doc) : 0
      flattenAnnotations(doc)

      // Vẽ hộp trắng trên các trang GIỮ LẠI (dùng index gốc)
      for (const p of kept) {
        if (!p.rects || p.rects.length === 0) continue
        const page = doc.getPage(p.index)
        const { width: pw, height: ph } = page.getSize()
        const sx = pw / p.width
        const sy = ph / p.height
        for (const r of p.rects) {
          const x = r.x * sx
          const w = r.w * sx
          const h = r.h * sy
          // Đổi Y: trong overlay Y chạy từ top xuống, PDF chạy từ bottom lên
          const y = ph - (r.y * sy) - h
          page.drawRectangle({
            x, y, width: w, height: h,
            color: rgb(1, 1, 1),
            borderWidth: 0,
          })
        }
      }

      // Chữ đã sửa: che dòng cũ bằng hộp trắng rồi dán chữ mới dưới dạng ảnh
      // PNG nền trong suốt, đặt đúng chỗ dòng cũ đứng.
      for (const p of kept) {
        const ids = Object.keys(p.edits || {})
        if (ids.length === 0) continue
        const page = doc.getPage(p.index)
        const { width: pw, height: ph } = page.getSize()
        const sx = pw / p.width
        const sy = ph / p.height
        for (const id of ids) {
          const line = p.lines.find(l => String(l.id) === String(id))
          if (!line) continue
          const text = p.edits[id]
          const padX = line.fontSize * 0.15
          // Nới hộp che cả trên lẫn dưới: khung dòng tính theo cỡ chữ nên
          // phần nhô lên của dấu tiếng Việt và phần thòng xuống của g, y hay
          // lọt ra ngoài, che hụt thì nét cũ còn sót lại phía sau chữ mới,
          // nhìn ra thành chữ bị nhòe.
          // Nới xuống nhiều hơn nới lên: phần thòng của g, y, ị nằm dưới,
          // còn nới lên quá tay thì ăn vào phần thòng của DÒNG TRÊN.
          const padTop = line.fontSize * 0.06
          const padBottom = line.fontSize * 0.2

          page.drawRectangle({
            x: (line.x - padX) * sx,
            y: ph - ((line.y + line.h + padBottom) * sy),
            width: (line.w + padX * 2) * sx,
            height: (line.h + padTop + padBottom) * sy,
            color: rgb(1, 1, 1),
            borderWidth: 0,
          })

          if (!text.trim()) continue
          const { canvas, width, height, offsetX } = renderTextCanvas(line, text)
          const png = await doc.embedPng(canvas.toDataURL('image/png'))
          page.drawImage(png, {
            x: (line.x - (offsetX || 0)) * sx,
            y: ph - (line.y * sy) - height * sy,
            width: width * sx,
            height: height * sy,
          })
        }
      }

      // Xoá trang — đi NGƯỢC từ cuối để index không shift
      const toRemove = trash.map(t => t.page.index).sort((a, b) => b - a)
      for (const idx of toRemove) doc.removePage(idx)

      download(await doc.save())
      toast.success(strippedSigns > 0
        ? `Đã lưu PDF — gỡ ${strippedSigns} chữ ký số`
        : 'Đã lưu PDF')
    } catch (e) {
      console.error(e)
      toast.error('Lưu PDF thất bại: ' + (e?.message || e))
    } finally {
      setSaving(false)
    }
  }

  const reset = () => {
    setFileBuf(null)
    setFileName('')
    setPages([])
    setTrash([])
    setRenderedCount(0)
    if (fileInputRef.current) fileInputRef.current.value = ''
  }

  const hasFile = !!fileBuf

  return (
    <div className="bg-white rounded-2xl shadow border border-gray-100 p-3 sm:p-4 flex flex-col"
      style={{ height: 'calc(100dvh - 170px)', minHeight: 420 }}>
      {/* Toolbar — chỉ render khi đã có file; chưa có file thì FilePicker
          chiếm toàn bộ card. */}
      {hasFile && (
        <div className="flex flex-wrap items-center gap-2 mb-3 pb-3 border-b border-gray-100 flex-none">
          {fileName && (
            <span className="text-xs text-gray-600 truncate max-w-[260px]" title={fileName}>
              📄 {fileName}
            </span>
          )}
          <div className="inline-flex rounded-lg bg-gray-100 p-0.5">
            <button type="button" onClick={() => setTool('rect')}
              className={`px-2.5 py-1 text-xs font-semibold rounded-md transition
                ${tool === 'rect' ? 'bg-white text-blue-700 shadow-sm' : 'text-gray-600'}`}>
              ⬜ Hộp trắng
            </button>
            <button type="button" onClick={() => setTool('text')}
              className={`px-2.5 py-1 text-xs font-semibold rounded-md transition
                ${tool === 'text' ? 'bg-white text-blue-700 shadow-sm' : 'text-gray-600'}`}>
              ✍️ Sửa chữ
            </button>
          </div>
          <label title="File đã ký số: chữ ký nằm ngoài nội dung trang nên hộp trắng không che được, phải gỡ hẳn"
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold cursor-pointer
              ${removeSign ? 'bg-rose-50 text-rose-700' : 'text-gray-500 hover:bg-gray-100'}`}>
            <input type="checkbox" checked={removeSign} onChange={e => setRemoveSign(e.target.checked)}
              className="w-3.5 h-3.5 accent-rose-600" />
            🔏 Gỡ chữ ký số
          </label>
          <div className="flex-1" />
          {editCount > 0 && (
            <span className="text-[11px] font-semibold text-violet-700 bg-violet-50 px-2 py-1 rounded-md">
              {editCount} dòng đã sửa
            </span>
          )}
          {(pages.length > 0 || trash.length > 0) && (
            <>
              <span className="text-[11px] text-gray-500">
                Giữ lại {pages.length}/{pages.length + trash.length} trang
              </span>
              {/* ── 2026-11-07: Undo xoá trang ── */}
              {trash.length > 0 && (
                <>
                  <button type="button" onClick={undoDelete}
                    title="Hoàn tác xoá trang gần nhất"
                    className="px-2.5 py-1.5 text-xs font-semibold rounded-md bg-amber-100 text-amber-800 hover:bg-amber-200 border border-amber-200">
                    ↶ Hoàn tác ({trash.length})
                  </button>
                  <button type="button" onClick={restoreAllDeleted}
                    title="Khôi phục tất cả trang đã xoá"
                    className="px-2.5 py-1.5 text-xs font-semibold rounded-md text-amber-700 hover:bg-amber-50">
                    Khôi phục tất cả
                  </button>
                </>
              )}
              <ZoomBar zoom={zoom} onZoom={setZoom} />
              <button type="button" onClick={reset}
                className="px-3 py-1.5 text-sm font-semibold rounded-lg text-gray-600 hover:bg-gray-100">
                Huỷ
              </button>
              <button type="button" onClick={save} disabled={saving || pages.length === 0}
                className="px-3 py-1.5 text-sm font-semibold rounded-lg bg-emerald-600 text-white
                  hover:bg-emerald-700 disabled:opacity-50">
                {saving ? 'Đang lưu…' : '💾 Lưu PDF'}
              </button>
            </>
          )}
        </div>
      )}

      {/* Content area — flex-1 lấp phần còn lại. Khi chưa có file: FilePicker
          full-fill. Khi có file: viewport scroll. */}
      <div className="flex-1 min-h-0 flex flex-col">
        {!hasFile ? (
          <FilePicker
            icon="📄"
            title="Chọn 1 file PDF để bắt đầu chỉnh sửa"
            description={'Vẽ hộp trắng che thông tin · sửa chữ sẵn có trong file · xoá bớt trang.\nMọi xử lý local.'}
            accept="application/pdf,.pdf"
            onPick={openFile}
          />
        ) : (
          <div ref={vpRef}
            className="relative bg-slate-50 rounded-lg border border-gray-200 overflow-auto flex-1 min-h-0">
            {pages.length === 0 && (
              <div className="absolute inset-0 flex items-center justify-center text-gray-400 text-sm">
                Đang render trang… ({renderedCount})
              </div>
            )}

            {pages.length > 0 && (
              <div className="p-4 space-y-4 flex flex-col items-center">
                {pages.map(p => (
                  <PageEditor key={p.index} page={p} renderWidth={pageRenderW}
                    tool={tool}
                    onDelete={() => deletePage(p.index)}
                    onAddRect={(r) => addRect(p.index, r)}
                    onRemoveRect={(ri) => removeRect(p.index, ri)}
                    onEdit={(lineId, value) => setEdit(p.index, lineId, value)}
                  />
                ))}
              </div>
            )}

            {busy && pages.length > 0 && (
              <div className="text-center text-xs text-gray-400 mt-2">Đang render…</div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

/**
 * Gỡ chữ ký số: xoá widget chữ ký khỏi trang và xoá trường chữ ký khỏi
 * AcroForm. Không làm vậy thì hộp trắng vô dụng — widget luôn vẽ đè lên nội
 * dung trang. Dù sao mọi chỉnh sửa cũng đã làm chữ ký mất hiệu lực, nên gỡ
 * hẳn còn sạch hơn là để lại một chữ ký báo lỗi.
 */
function stripSignatures(pdfLib, doc) {
  const { PDFName, PDFDict, PDFArray } = pdfLib
  const nameOf = (v) => (typeof v?.asString === 'function' ? v.asString() : '')
  const isSig = (dict) => {
    if (!(dict instanceof PDFDict)) return false
    if (nameOf(dict.lookup(PDFName.of('FT'))) === '/Sig') return true
    const parent = dict.lookup(PDFName.of('Parent'))
    return parent instanceof PDFDict && nameOf(parent.lookup(PDFName.of('FT'))) === '/Sig'
  }

  let removed = 0
  for (const page of doc.getPages()) {
    const annots = page.node.Annots()
    if (!annots) continue
    for (let i = annots.size() - 1; i >= 0; i--) {
      try {
        if (isSig(page.node.context.lookup(annots.get(i)))) { annots.remove(i); removed++ }
      } catch (_) { }
    }
  }

  try {
    const { PDFName: N } = pdfLib
    const acro = doc.catalog.lookup(N.of('AcroForm'))
    if (acro instanceof PDFDict) {
      acro.delete(N.of('SigFlags'))
      const fields = acro.lookup(N.of('Fields'))
      if (fields instanceof PDFArray) {
        for (let i = fields.size() - 1; i >= 0; i--) {
          if (isSig(acro.context.lookup(fields.get(i)))) { fields.remove(i); removed++ }
        }
      }
    }
  } catch (_) { }

  return removed
}

/**
 * Nung ô biểu mẫu thành nội dung trang. Sau bước này cái gì nhìn thấy cũng
 * nằm trong luồng nội dung, nên hộp trắng vẽ sau sẽ che được thật.
 */
function flattenAnnotations(doc) {
  try {
    doc.getForm().flatten()
  } catch (_) {
    // Biểu mẫu thiếu hình dạng hiển thị thì pdf-lib ném lỗi — bỏ qua, phần
    // còn lại của file vẫn lưu được bình thường.
  }
}

// ═══════════════════════════════════════════════════════════════
//  PageEditor — 1 trang: thumbnail + overlay vẽ hộp
// ═══════════════════════════════════════════════════════════════

function PageEditor({ page, renderWidth, tool, onDelete, onAddRect, onRemoveRect, onEdit }) {
  const [drag, setDrag] = useState(null)  // { x0, y0, x1, y1 } đang vẽ
  const [editingId, setEditingId] = useState(null)
  const [draft, setDraft] = useState('')
  const inputRef = useRef(null)
  const wrapRef = useRef(null)
  const textMode = tool === 'text'

  const relCoords = (e) => {
    const rect = wrapRef.current.getBoundingClientRect()
    const clientX = e.touches ? e.touches[0].clientX : e.clientX
    const clientY = e.touches ? e.touches[0].clientY : e.clientY
    // Tính theo coords CSS px của chính overlay (bằng với kích thước render canvas đã scale theo max-width)
    // Để map đúng về PDF point, ta normalize ratio theo canvas natural (page.width/height),
    // vì CSS size có thể bị fit-container.
    const ratioX = page.width / rect.width
    const ratioY = page.height / rect.height
    return {
      x: (clientX - rect.left) * ratioX,
      y: (clientY - rect.top) * ratioY,
    }
  }

  const onPointerDown = (e) => {
    if (textMode) return
    // 2026-11-07: trang bị xoá đã bị bỏ khỏi `pages` → không còn flag deleted
    // Ignore if clicking on an existing rect (handled by rect's own click)
    if (e.target.dataset.rectIdx !== undefined) return
    e.preventDefault()
    const { x, y } = relCoords(e)
    setDrag({ x0: x, y0: y, x1: x, y1: y })
  }
  const onPointerMove = (e) => {
    if (textMode || !drag) return
    e.preventDefault()
    const { x, y } = relCoords(e)
    setDrag(d => ({ ...d, x1: x, y1: y }))
  }
  const onPointerUp = () => {
    if (!drag) return
    const x = Math.min(drag.x0, drag.x1)
    const y = Math.min(drag.y0, drag.y1)
    const w = Math.abs(drag.x1 - drag.x0)
    const h = Math.abs(drag.y1 - drag.y0)
    if (w > 4 && h > 4) onAddRect({ x, y, w, h })
    setDrag(null)
  }

  // Preview hộp đang vẽ
  const previewRect = drag && {
    x: Math.min(drag.x0, drag.x1),
    y: Math.min(drag.y0, drag.y1),
    w: Math.abs(drag.x1 - drag.x0),
    h: Math.abs(drag.y1 - drag.y0),
  }

  // Tỉ lệ hiển thị: khung dòng chữ lưu theo pixel canvas, trên màn hình
  // trang có thể đang thu nhỏ nên mọi cỡ chữ phải nhân lại cho khớp.
  const shown = renderWidth && page.width ? renderWidth / page.width : 1

  // Tự lấy focus sau khi ô nhập đã nằm trong cây DOM, chắc ăn hơn autoFocus,
  // và đặt con trỏ ở cuối dòng cho dễ gõ thêm.
  useEffect(() => {
    if (editingId == null) return
    const el = inputRef.current
    if (!el) return
    el.focus()
    try { el.setSelectionRange(el.value.length, el.value.length) } catch (_) { }
  }, [editingId])

  const openLine = (line) => {
    setEditingId(line.id)
    setDraft(page.edits?.[line.id] ?? line.str)
  }

  const commitLine = (line) => {
    onEdit(line.id, draft)
    // Bấm thẳng sang dòng khác: dòng mới đã mở trước khi dòng này mất focus,
    // nên chỉ đóng khi dòng đang mở vẫn đúng là dòng này.
    setEditingId(cur => (cur === line.id ? null : cur))
  }

  // Chiều cao thực tế = width × tỷ lệ gốc (giữ aspect page)
  const renderHeight = renderWidth && page.width
    ? Math.round(renderWidth * (page.height / page.width))
    : 0

  return (
    <div className="rounded-xl border border-gray-200 bg-white p-2"
      style={{ width: renderWidth || 'auto' }}>
      <div className="flex items-center gap-2 mb-2">
        <span className="text-xs font-bold text-gray-700">Trang {page.index + 1}</span>
        {page.rects.length > 0 && (
          <span className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-blue-100 text-blue-700">
            {page.rects.length} hộp trắng
          </span>
        )}
        {Object.keys(page.edits || {}).length > 0 && (
          <span className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-violet-100 text-violet-700">
            {Object.keys(page.edits).length} dòng đã sửa
          </span>
        )}
        <div className="flex-1" />
        {/* 2026-11-07: Xoá = loại luôn khỏi UI, dùng Undo toolbar để hoàn tác */}
        <button type="button" onClick={onDelete}
          className="text-xs px-2.5 py-1 rounded-md font-semibold bg-white border border-gray-300 text-gray-700 hover:bg-rose-50 hover:text-rose-700 hover:border-rose-300">
          🗑 Xoá trang này
        </button>
      </div>

      <div className="flex justify-center">
        <div ref={wrapRef}
          onMouseDown={onPointerDown}
          onMouseMove={onPointerMove}
          onMouseUp={onPointerUp}
          onMouseLeave={() => drag && onPointerUp()}
          onTouchStart={onPointerDown}
          onTouchMove={onPointerMove}
          onTouchEnd={onPointerUp}
          style={{
            position: 'relative',
            width: renderWidth || page.width,
            height: renderHeight || 'auto',
            cursor: textMode ? 'default' : 'crosshair',
            userSelect: 'none',
            touchAction: 'none',
          }}>
          <img src={page.canvasDataUrl} alt=""
            style={{
              display: 'block', width: '100%', height: '100%',
              border: '1px solid #e5e7eb',
            }} draggable={false} />

          {/* rects đã vẽ */}
          {page.rects.map((r, i) => (
            <div key={i} data-rect-idx={i}
              onClick={(e) => { e.stopPropagation(); onRemoveRect(i) }}
              title="Click để xoá hộp này"
              style={{
                position: 'absolute',
                left:   `${(r.x / page.width) * 100}%`,
                top:    `${(r.y / page.height) * 100}%`,
                width:  `${(r.w / page.width) * 100}%`,
                height: `${(r.h / page.height) * 100}%`,
                background: 'white',
                border: '1.5px dashed #2563EB',
                cursor: 'pointer',
                boxSizing: 'border-box',
              }}
            />
          ))}

          {/* Lớp sửa chữ — mỗi dòng chữ trong trang là một ô bấm được */}
          {textMode && (page.lines || []).map(line => {
            const edited = page.edits?.[line.id] != null
            const isEditing = editingId === line.id
            const box = {
              position: 'absolute',
              left: line.x * shown,
              top: line.y * shown,
              height: line.h * shown,
              boxSizing: 'border-box',
            }
            if (isEditing) {
              return (
                <input key={line.id} ref={inputRef} value={draft}
                  onChange={e => setDraft(e.target.value)}
                  onBlur={() => commitLine(line)}
                  onKeyDown={e => {
                    if (e.key === 'Enter') { e.preventDefault(); commitLine(line) }
                    if (e.key === 'Escape') { e.preventDefault(); setEditingId(null) }
                  }}
                  onMouseDown={e => e.stopPropagation()}
                  style={{
                    ...box,
                    minWidth: Math.max(line.w * shown, 40),
                    width: 'auto',
                    padding: 0,
                    border: '1.5px solid #7c3aed',
                    outline: 'none',
                    background: '#fff',
                    color: line.color,
                    font: cssFont(line, line.fontSize * shown),
                    lineHeight: `${line.h * shown}px`,
                    zIndex: 30,
                  }} />
              )
            }
            return (
              <div key={line.id}
                onMouseDown={e => {
                  // preventDefault là bắt buộc: nếu để trình duyệt chạy hành vi
                  // mặc định của mousedown, nó dời focus sang thẻ vừa bấm (một
                  // thẻ div không nhận focus) ngay SAU khi ô nhập vừa mở và tự
                  // lấy focus — ô nhập bị blur tức thì rồi đóng lại, nhìn như
                  // bấm vào không có gì xảy ra.
                  e.preventDefault()
                  e.stopPropagation()
                  openLine(line)
                }}
                title="Bấm để sửa dòng này"
                style={{
                  ...box,
                  width: edited ? 'auto' : line.w * shown,
                  minWidth: line.w * shown,
                  whiteSpace: 'pre',
                  cursor: 'text',
                  background: edited ? '#fff' : 'transparent',
                  border: edited ? '1px dashed #7c3aed' : '1px dashed transparent',
                  color: edited ? line.color : 'transparent',
                  font: cssFont(line, line.fontSize * shown),
                  lineHeight: `${line.h * shown}px`,
                  zIndex: 20,
                }}
                onMouseEnter={e => { if (!edited) e.currentTarget.style.background = 'rgba(124,58,237,0.12)' }}
                onMouseLeave={e => { if (!edited) e.currentTarget.style.background = 'transparent' }}>
                {edited ? page.edits[line.id] : ''}
              </div>
            )
          })}

          {/* rect đang vẽ (preview) */}
          {previewRect && (
            <div style={{
              position: 'absolute',
              left:   `${(previewRect.x / page.width) * 100}%`,
              top:    `${(previewRect.y / page.height) * 100}%`,
              width:  `${(previewRect.w / page.width) * 100}%`,
              height: `${(previewRect.h / page.height) * 100}%`,
              background: 'rgba(255,255,255,0.9)',
              border: '1.5px dashed #10B981',
              pointerEvents: 'none',
              boxSizing: 'border-box',
            }} />
          )}
        </div>
      </div>
      <div className="text-[10px] text-gray-500 text-center mt-1">
        {textMode
          ? 'Bấm vào một dòng chữ để sửa · Enter để chốt, Esc để bỏ · chữ mới giữ đúng font, cỡ và màu của dòng đó'
          : 'Kéo chuột để vẽ hộp trắng che thông tin · click hộp để xoá'}
      </div>
    </div>
  )
}

function suggestOutputName(name) {
  if (!name) return 'edited.pdf'
  return name.replace(/\.pdf$/i, '') + '_edited.pdf'
}