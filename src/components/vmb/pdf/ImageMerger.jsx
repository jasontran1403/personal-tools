// src/components/vmb/pdf/ImageMerger.jsx
import { useEffect, useMemo, useRef, useState } from 'react'
import toast from 'react-hot-toast'

const FITS = [
  { key: 'max', label: 'Theo ảnh lớn nhất' },
  { key: 'min', label: 'Theo ảnh nhỏ nhất' },
  { key: 'none', label: 'Giữ nguyên kích thước' },
]

let seq = 0

export default function ImageMerger() {
  const [items, setItems] = useState([])        // [{ id, name, url, w, h, img }]
  const [dir, setDir] = useState('vertical')    // vertical | horizontal
  const [fit, setFit] = useState('max')
  const [gap, setGap] = useState(0)
  const [bg, setBg] = useState('#ffffff')
  const [format, setFormat] = useState('image/png')
  const [outUrl, setOutUrl] = useState(null)
  const [busy, setBusy] = useState(false)
  const [dragOver, setDragOver] = useState(false)
  const inputRef = useRef(null)

  useEffect(() => () => { if (outUrl) URL.revokeObjectURL(outUrl) }, [outUrl])

  const add = async (files) => {
    const picked = Array.from(files || []).filter(f => f.type.startsWith('image/'))
    if (!picked.length) { toast.error('Chỉ nhận ảnh'); return }
    const loaded = []
    for (const f of picked) {
      try {
        loaded.push(await loadImage(f))
      } catch {
        toast.error(`Không đọc được ${f.name}`)
      }
    }
    if (loaded.length) setItems(prev => [...prev, ...loaded])
  }

  const move = (i, delta) => setItems(prev => {
    const j = i + delta
    if (j < 0 || j >= prev.length) return prev
    const next = [...prev]
    ;[next[i], next[j]] = [next[j], next[i]]
    return next
  })

  const remove = (i) => setItems(prev => {
    URL.revokeObjectURL(prev[i].url)
    return prev.filter((_, idx) => idx !== i)
  })

  const clearAll = () => {
    items.forEach(it => URL.revokeObjectURL(it.url))
    setItems([])
    if (outUrl) URL.revokeObjectURL(outUrl)
    setOutUrl(null)
  }

  // Kích thước tấm ảnh ghép, tính trước để hiện cho người dùng biết
  const plan = useMemo(() => computePlan(items, dir, fit, gap), [items, dir, fit, gap])

  const merge = async () => {
    if (items.length < 2) { toast.error('Cần ít nhất 2 ảnh'); return }
    setBusy(true)
    try {
      const canvas = document.createElement('canvas')
      canvas.width = plan.width
      canvas.height = plan.height
      const ctx = canvas.getContext('2d')
      ctx.fillStyle = format === 'image/png' && bg === 'transparent' ? 'rgba(0,0,0,0)' : bg
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      ctx.imageSmoothingQuality = 'high'
      plan.boxes.forEach((box, i) => {
        ctx.drawImage(items[i].img, box.x, box.y, box.w, box.h)
      })
      const blob = await new Promise(res =>
        canvas.toBlob(res, format, format === 'image/jpeg' ? 0.92 : undefined))
      if (!blob) throw new Error('Không tạo được ảnh')
      if (outUrl) URL.revokeObjectURL(outUrl)
      setOutUrl(URL.createObjectURL(blob))
      toast.success(`Đã ghép ${items.length} ảnh — ${plan.width}×${plan.height}`)
    } catch (e) {
      toast.error(e?.message || 'Ghép ảnh thất bại')
    } finally {
      setBusy(false)
    }
  }

  const download = () => {
    if (!outUrl) return
    const a = document.createElement('a')
    a.href = outUrl
    a.download = `anh-ghep-${items.length}.${format === 'image/jpeg' ? 'jpg' : 'png'}`
    document.body.appendChild(a); a.click(); a.remove()
  }

  return (
    <div className="h-full min-h-0 flex flex-col lg:flex-row gap-3">

      {/* Cột trái — danh sách ảnh theo thứ tự ghép */}
      <div className="lg:w-[360px] shrink-0 flex flex-col min-h-0 gap-3">
        <div
          onClick={() => inputRef.current?.click()}
          onDragOver={e => { e.preventDefault(); setDragOver(true) }}
          onDragLeave={() => setDragOver(false)}
          onDrop={e => { e.preventDefault(); setDragOver(false); add(e.dataTransfer.files) }}
          className={`shrink-0 rounded-2xl border-2 border-dashed px-4 py-6 text-center cursor-pointer
            transition ${dragOver ? 'border-blue-400 bg-blue-50' : 'border-gray-300 bg-white hover:bg-gray-50'}`}>
          <div className="text-3xl">🖼️</div>
          <div className="mt-1 text-sm font-semibold text-gray-800">Chọn hoặc kéo nhiều ảnh vào đây</div>
          <div className="text-[11px] text-gray-500">Ghép theo đúng thứ tự thêm vào</div>
          <input ref={inputRef} type="file" accept="image/*" multiple hidden
            onChange={e => { add(e.target.files); e.target.value = '' }} />
        </div>

        <div className="flex-1 min-h-0 overflow-auto rounded-2xl bg-white border border-gray-200 p-2 space-y-2">
          {items.length === 0 && (
            <div className="py-10 text-center text-sm text-gray-400">Chưa có ảnh nào</div>
          )}
          {items.map((it, i) => (
            <div key={it.id} className="flex items-center gap-2 p-2 rounded-xl border border-gray-200">
              <span className="w-6 shrink-0 text-center text-xs font-bold text-gray-400">{i + 1}</span>
              <img src={it.url} alt="" className="w-12 h-12 object-cover rounded-lg border border-gray-200 shrink-0" />
              <div className="min-w-0 flex-1">
                <div className="text-xs font-semibold text-gray-800 truncate">{it.name}</div>
                <div className="text-[11px] text-gray-500">{it.w}×{it.h}</div>
              </div>
              <div className="shrink-0 flex items-center gap-0.5">
                <button type="button" onClick={() => move(i, -1)} disabled={i === 0}
                  className="w-7 h-7 rounded-md text-gray-500 hover:bg-gray-100 disabled:opacity-30">↑</button>
                <button type="button" onClick={() => move(i, 1)} disabled={i === items.length - 1}
                  className="w-7 h-7 rounded-md text-gray-500 hover:bg-gray-100 disabled:opacity-30">↓</button>
                <button type="button" onClick={() => remove(i)}
                  className="w-7 h-7 rounded-md text-gray-500 hover:bg-rose-100 hover:text-rose-700">✕</button>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Cột phải — tuỳ chọn + kết quả */}
      <div className="flex-1 min-h-0 flex flex-col gap-3">
        <div className="shrink-0 rounded-2xl bg-white border border-gray-200 p-3
          flex flex-wrap items-end gap-3">
          <Seg label="Hướng ghép" value={dir} onChange={setDir}
            options={[['vertical', '⬇ Dọc'], ['horizontal', '➡ Ngang']]} />
          <label className="block">
            <span className="block text-[11px] font-semibold text-gray-500 mb-1">Cỡ ảnh</span>
            <select value={fit} onChange={e => setFit(e.target.value)}
              className="px-2.5 py-2 rounded-xl border border-gray-300 bg-white text-xs">
              {FITS.map(f => <option key={f.key} value={f.key}>{f.label}</option>)}
            </select>
          </label>
          <label className="block">
            <span className="block text-[11px] font-semibold text-gray-500 mb-1">Khoảng cách (px)</span>
            <input type="number" min="0" max="200" value={gap}
              onChange={e => setGap(Math.max(0, Math.min(200, Number(e.target.value) || 0)))}
              className="w-24 px-2.5 py-2 rounded-xl border border-gray-300 bg-white text-xs" />
          </label>
          <label className="block">
            <span className="block text-[11px] font-semibold text-gray-500 mb-1">Nền</span>
            <input type="color" value={bg === 'transparent' ? '#ffffff' : bg}
              onChange={e => setBg(e.target.value)}
              className="w-16 h-9 rounded-lg border border-gray-300 bg-white" />
          </label>
          <Seg label="Định dạng" value={format} onChange={setFormat}
            options={[['image/png', 'PNG'], ['image/jpeg', 'JPG']]} />

          <div className="ml-auto flex items-center gap-2">
            {items.length > 0 && (
              <span className="text-[11px] text-gray-500">
                Kết quả {plan.width}×{plan.height}
              </span>
            )}
            <button type="button" onClick={clearAll} disabled={!items.length}
              className="px-3 py-2 rounded-xl text-xs font-semibold text-gray-600 hover:bg-gray-100 disabled:opacity-40">
              Xoá hết
            </button>
            <button type="button" onClick={merge} disabled={busy || items.length < 2}
              className="px-4 py-2 rounded-xl bg-blue-600 text-white text-sm font-semibold
                hover:bg-blue-700 disabled:opacity-50">
              {busy ? 'Đang ghép…' : '🧩 Ghép ảnh'}
            </button>
            <button type="button" onClick={download} disabled={!outUrl}
              className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-sm font-semibold
                hover:bg-emerald-700 disabled:opacity-40">
              ⬇ Tải về
            </button>
          </div>
        </div>

        <div className="flex-1 min-h-0 overflow-auto rounded-2xl bg-gray-100 border border-gray-200 p-3">
          {outUrl ? (
            <img src={outUrl} alt="Ảnh đã ghép" className="mx-auto max-w-full shadow-lg bg-white" />
          ) : (
            <div className="h-full flex items-center justify-center text-sm text-gray-400 text-center px-6">
              Thêm ảnh rồi bấm <b className="mx-1">Ghép ảnh</b> — ảnh kết quả hiện ở đây.
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

function Seg({ label, value, onChange, options }) {
  return (
    <div>
      <span className="block text-[11px] font-semibold text-gray-500 mb-1">{label}</span>
      <div className="inline-flex rounded-xl bg-gray-100 p-1">
        {options.map(([v, text]) => (
          <button key={v} type="button" onClick={() => onChange(v)}
            className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition
              ${v === value ? 'bg-white text-blue-700 shadow-sm' : 'text-gray-600'}`}>
            {text}
          </button>
        ))}
      </div>
    </div>
  )
}

function loadImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => resolve({
      id: `img-${++seq}`, name: file.name, url, img,
      w: img.naturalWidth, h: img.naturalHeight,
    })
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('decode')) }
    img.src = url
  })
}

/**
 * Tính khung cho từng ảnh. Ghép dọc thì mọi ảnh về cùng bề ngang, ghép ngang
 * thì về cùng chiều cao — nếu không mỗi ảnh một cỡ, nhìn so le.
 */
function computePlan(items, dir, fit, gap) {
  if (!items.length) return { width: 0, height: 0, boxes: [] }
  const vertical = dir === 'vertical'
  const sizes = items.map(it => (vertical ? it.w : it.h))
  let target = null
  if (fit === 'max') target = Math.max(...sizes)
  else if (fit === 'min') target = Math.min(...sizes)

  const boxes = []
  let cursor = 0
  let cross = 0
  for (const it of items) {
    const base = vertical ? it.w : it.h
    const ratio = target ? target / base : 1
    const w = Math.round(it.w * ratio)
    const h = Math.round(it.h * ratio)
    boxes.push(vertical ? { x: 0, y: cursor, w, h } : { x: cursor, y: 0, w, h })
    cursor += (vertical ? h : w) + gap
    cross = Math.max(cross, vertical ? w : h)
  }
  const total = Math.max(0, cursor - gap)

  // Ảnh hẹp hơn khung thì đặt vào giữa cho cân
  for (const b of boxes) {
    if (vertical) b.x = Math.round((cross - b.w) / 2)
    else b.y = Math.round((cross - b.h) / 2)
  }

  return vertical
    ? { width: cross, height: total, boxes }
    : { width: total, height: cross, boxes }
}
