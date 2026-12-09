import { useEffect, useMemo, useRef, useState } from 'react'
import toast from 'react-hot-toast'
import Modal from '../common/Modal'
import CompanySearchSelect, { companyOptions, isWalkInCompany } from '../common/CompanySearchSelect'
import { createQuotePdf, listCompanies } from '../../services/vmbApi'
import { airlineName } from '../../lib/airlines'

/**
 * ── Tạo báo giá vé máy bay (xuất PDF) ───────────────────────────────────────
 *
 * Form nhập:
 *   - Tên người đặt + công ty (chọn từ danh sách — combobox search; khách lẻ → chỉ tên).
 *   - Tên rút gọn công ty (đặt tên file) — tự gợi ý, cho sửa.
 *   - Danh sách chuyến (mặc định 1, bấm "Thêm chuyến"): hãng bay (nhập mã → tự
 *     bung tên), hành trình (gõ "SGNHAN//DADSGN" → "SGN-HAN // DAD-SGN"),
 *     ngày hành trình (gõ "09DEC 06:55 12DEC 18:35" → nối " - "), giá vé
 *     (số + tiền tệ + số pax → "3.000.000VNĐ/pax"), điều kiện, ảnh.
 *
 * Mỗi chuyến = 1 trang PDF. Header/footer letterhead + font do BE lo.
 */

const CURRENCIES = ['VNĐ', 'USD', 'EUR']

// Gợi ý hành lý (gõ tự do, chọn nhanh từ datalist).
const BAGGAGE_PRESETS = [
  '7kg xách tay, không ký gửi',
  '7kg xách tay và 20kg ký gửi',
  '7kg xách tay và 1 kiện ký gửi (tối đa 23kg)',
  '7kg xách tay và 2 kiện ký gửi (tối đa 23kg mỗi kiện)',
  '10kg xách tay và 1 kiện ký gửi (tối đa 23kg)',
  '10kg xách tay và 2 kiện ký gửi (tối đa 23kg mỗi kiện)',
]

const emptyBooking = () => ({
  carrier: '',
  route: '',
  travelDate: '',
  priceAmount: '',
  currency: 'VNĐ',
  paxCount: 1,
  baggage: '',
  // ── Điều kiện vé: 2 dòng mặc định (bật/tắt), phí + tiền tệ riêng từng dòng ──
  changeOn: true,
  changeFee: '',
  changeCur: 'VNĐ',
  refundOn: true,
  refundFee: '',
  refundCur: 'VNĐ',
  extraConditions: '',
  file: null,
  previewUrl: '',
})

// Viết hoa chữ cái đầu mỗi từ đã hoàn tất (từ đứng trước 1 khoảng trắng). Từ
// đang gõ (chưa có khoảng trắng phía sau) giữ nguyên: "trần" → "trần",
// "trần " → "Trần ".
function capWords(s) {
  return String(s || '').replace(/(\S)(\S*)(\s)/g, (_, a, b, c) => a.toUpperCase() + b + c)
}
// Viết hoa chữ đầu MỌI từ (kể cả từ cuối) — dùng khi rời ô: "ms mai" → "Ms Mai".
function capWordsAll(s) {
  return String(s || '').replace(/\S+/g, w => w.charAt(0).toUpperCase() + w.slice(1))
}

// Lấy tối đa n từ cuối (gợi ý tên rút gọn công ty).
function lastWords(s, n = 3) {
  const parts = (s || '').trim().split(/\s+/).filter(Boolean)
  if (parts.length <= n) return parts.join(' ')
  return parts.slice(parts.length - n).join(' ')
}

// ── Format hành trình: "SGNHAN//DADSGN" → "SGN-HAN // DAD-SGN" ──────────────
// Chỉ format khi input là chuỗi mã sân bay (chữ cái + "/" + khoảng trắng) và số
// chữ cái mỗi chặng chia hết cho 3. Nếu không (vd đã gõ dạng "... (SGN) ...")
// thì giữ nguyên.
function formatRoute(s) {
  const t = (s || '').trim()
  if (!t || /[()]/.test(t)) return t
  const segs = t.split(/\s*\/\/\s*/)
  const out = []
  for (const seg of segs) {
    const letters = seg.replace(/[^A-Za-z]/g, '').toUpperCase()
    if (letters.length < 6 || letters.length % 3 !== 0) return t
    out.push(letters.match(/.{3}/g).join('-'))
  }
  return out.join(' // ')
}

// ── Format ngày hành trình (format ngay khi 1 chặng đủ thông tin) ────────────
// "09dec 2020" → "09DEC 20:20"; "09dec 0920 09dec 2120" → "09DEC 09:20 - 09DEC
// 21:20". Giờ nhập 4 số (có/không dấu ":") đều được. Chặng đang gõ dở (chưa đủ)
// giữ nguyên ở cuối.
function formatTravelDate(s) {
  const str = String(s || '')
  if (!str.trim()) return str
  const re = /(\d{1,2})\s*([A-Za-z]{3})\s*(\d{2}):?(\d{2})/g
  const legs = []
  let last = 0, m
  while ((m = re.exec(str))) {
    legs.push(`${String(m[1]).padStart(2, '0')}${m[2].toUpperCase()} ${m[3]}:${m[4]}`)
    last = re.lastIndex
  }
  if (!legs.length) return str
  // Chặng đang gõ dở: nối bằng khoảng trắng (KHÔNG thêm " - ") và bỏ dấu "-"/
  // khoảng trắng thừa ở đầu — tránh dồn dấu "-" vô hạn & kẹt không xóa được.
  const rest = str.slice(last).replace(/^[\s-]+/, '')
  const done = legs.join(' - ')
  return rest ? `${done} ${rest}` : done
}

// ── Format giá vé: 3000000 + VNĐ + 1 → "3.000.000VNĐ/pax" ───────────────────
function groupVN(digits) {
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, '.')
}
function formatPrice({ priceAmount, currency, paxCount }) {
  const digits = String(priceAmount || '').replace(/\D/g, '')
  if (!digits) return ''
  const pax = Number(paxCount) || 1
  // 1 khách: chỉ số tiền; nhiều khách: ".../{n} hành khách".
  return pax > 1
    ? `${groupVN(digits)}${currency}/${pax} hành khách`
    : `${groupVN(digits)}${currency}`
}

// ── Điều kiện vé ────────────────────────────────────────────────────────────
// Hai dòng mặc định (đổi / hoàn), mỗi dòng bật-tắt + phí + tiền tệ riêng.
//   - Phí > 0  → "phí 870.000VNĐ ..."; nếu nhiều pax thêm "/ hành khách".
//   - Phí = 0  → "miễn phí phí đổi / phí hoàn" (không thêm per-pax).
//   - Tắt dòng → gộp thành "Vé không đổi" / "Vé không hoàn" / "Vé không hoàn/đổi".
function buildConditionLines(b) {
  const manyPax = Number(b.paxCount) > 1

  const feePart = (fee, cur, zeroLabel) => {
    const digits = String(fee || '').replace(/\D/g, '')
    const n = digits ? Number(digits) : 0
    if (n === 0) return { text: `miễn phí ${zeroLabel}`, perPax: false }
    return { text: `phí ${groupVN(digits)}${cur}`, perPax: true }
  }
  const sfx = (perPax) => (manyPax && perPax) ? '/ hành khách' : ''

  let changeLine = null, refundLine = null
  if (b.changeOn) {
    const f = feePart(b.changeFee, b.changeCur, 'phí đổi')
    changeLine = `Thay đổi ngày/giờ (trước ngày khởi hành) ${f.text} + chênh lệch giá vé mới (nếu có)${sfx(f.perPax)}`
  }
  if (b.refundOn) {
    const f = feePart(b.refundFee, b.refundCur, 'phí hoàn')
    refundLine = `Hoàn vé (trước ngày khởi hành) ${f.text}${sfx(f.perPax)}`
  }

  const lines = []
  if (b.changeOn && b.refundOn) lines.push(changeLine, refundLine)
  else if (b.changeOn && !b.refundOn) lines.push(changeLine, 'Vé không hoàn')
  else if (!b.changeOn && b.refundOn) lines.push('Vé không đổi', refundLine)
  else lines.push('Vé không hoàn/đổi')

  for (const l of String(b.extraConditions || '').split(/\r?\n/)) {
    const t = l.trim()
    if (t) lines.push(t)
  }
  return lines
}

// Tách mã sân bay 3 ký tự (cho preview tên file — khớp logic BE).
function extractCodes(route) {
  const out = []
  if (!route) return out
  const paren = [...route.matchAll(/\(\s*([A-Za-z]{3})\s*\)/g)]
  if (paren.length) { for (const m of paren) out.push(m[1].toUpperCase()); return out }
  const bare = [...route.matchAll(/\b([A-Za-z]{3})\b/g)]
  for (const m of bare) out.push(m[1].toUpperCase())
  return out
}

function buildRouteCode(bookings) {
  const per = bookings.map(b => extractCodes(formatRoute(b.route))).filter(c => c.length)
  if (!per.length) return 'HANHTRINH'
  let sb = per[0].join('-')
  let prevLast = per[0][per[0].length - 1]
  for (let i = 1; i < per.length; i++) {
    const codes = per[i]
    if (codes[0] === prevLast) sb += '-' + codes.slice(1).join('-')
    else sb += '//' + codes.join('-')
    prevLast = codes[codes.length - 1]
  }
  return sb.replace(/-+$/, '')
}

function dd_MM_yy(d = new Date()) {
  const p = n => String(n).padStart(2, '0')
  return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${String(d.getFullYear()).slice(-2)}`
}

export default function QuoteFormModal({ open, onClose }) {
  const [recipientName, setRecipientName] = useState('')
  const [companies, setCompanies] = useState([])
  const [companyId, setCompanyId] = useState(null)
  const [fileShortName, setFileShortName] = useState('')
  const shortTouched = useRef(false)
  const [bookings, setBookings] = useState([emptyBooking()])
  const [busy, setBusy] = useState(false)

  // Nạp danh sách công ty 1 lần.
  useEffect(() => {
    listCompanies()
      .then(res => setCompanies(res.data?.data || []))
      .catch(() => { })
  }, [])

  const companyOpts = useMemo(() => companyOptions(companies), [companies])

  // Công ty đang chọn (object gốc) + tên hiển thị (rỗng nếu khách lẻ).
  const selectedCompany = useMemo(
    () => companies.find(c => String(c.id) === String(companyId)) || null,
    [companies, companyId]
  )
  const companyName = (selectedCompany && !isWalkInCompany(selectedCompany))
    ? (selectedCompany.name || '') : ''

  // Giữ nguyên dữ liệu đã nhập khi đóng modal (component không unmount) — chỉ xóa
  // khi bấm "Xóa form". State này độc lập với state danh sách vé máy bay.
  const resetForm = () => {
    bookings.forEach(b => b.previewUrl && URL.revokeObjectURL(b.previewUrl))
    setRecipientName(''); setCompanyId(null); setFileShortName('')
    shortTouched.current = false
    setBookings([emptyBooking()])
    setBusy(false)
  }

  // Dọn object URL khi unmount.
  useEffect(() => () => {
    bookings.forEach(b => b.previewUrl && URL.revokeObjectURL(b.previewUrl))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Gợi ý tên rút gọn theo công ty đã chọn (nếu user chưa tự sửa).
  useEffect(() => {
    if (shortTouched.current) return
    if (companyName) setFileShortName(selectedCompany?.shortName || lastWords(companyName, 3))
    else setFileShortName('')
  }, [companyName, selectedCompany])

  const patchBooking = (i, patch) =>
    setBookings(list => list.map((b, idx) => idx === i ? { ...b, ...patch } : b))

  const addBooking = () => setBookings(list => [...list, emptyBooking()])

  const removeBooking = (i) => setBookings(list => {
    const b = list[i]
    if (b?.previewUrl) URL.revokeObjectURL(b.previewUrl)
    return list.filter((_, idx) => idx !== i)
  })

  const setImage = (i, file) => {
    setBookings(list => list.map((b, idx) => {
      if (idx !== i) return b
      if (b.previewUrl) URL.revokeObjectURL(b.previewUrl)
      return { ...b, file: file || null, previewUrl: file ? URL.createObjectURL(file) : '' }
    }))
  }

  // Preview tên file (đồng bộ với BE).
  const filenamePreview = useMemo(() => {
    const code = buildRouteCode(bookings)
    const nameSeg = (fileShortName.trim())
      || (companyName.trim() ? lastWords(companyName, 3) : recipientName.trim())
      || '—'
    return `Báo_giá_${code}_${nameSeg}_${dd_MM_yy()}.pdf`
  }, [bookings, fileShortName, companyName, recipientName])

  const canSubmit = recipientName.trim() && bookings.length > 0 &&
    bookings.every(b => b.carrier.trim() || b.route.trim() || b.travelDate.trim() || b.priceAmount.trim())

  const submit = async () => {
    if (!recipientName.trim()) { toast.error('Nhập tên người đặt.'); return }
    setBusy(true)
    const tid = toast.loading('Đang tạo báo giá…')
    try {
      // Gom ảnh + gán imageIndex + chuẩn hóa dữ liệu từng chuyến.
      const images = []
      const payloadBookings = bookings.map(b => {
        let imageIndex = null
        if (b.file instanceof File) { imageIndex = images.length; images.push(b.file) }
        return {
          carrier: airlineName(b.carrier.trim()),
          route: formatRoute(b.route),
          travelDate: formatTravelDate(b.travelDate),
          price: formatPrice(b),
          baggage: b.baggage.trim(),
          conditions: buildConditionLines(b).join('\n'),
          imageIndex,
        }
      })
      const payload = {
        recipientName: recipientName.trim(),
        companyName: companyName.trim(),
        fileShortName: fileShortName.trim(),
        bookings: payloadBookings,
      }

      const { blob, filename } = await createQuotePdf(payload, images)
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = filename
      document.body.appendChild(a); a.click(); a.remove()
      setTimeout(() => URL.revokeObjectURL(url), 10000)

      toast.success('Đã tạo báo giá', { id: tid })
      onClose?.()
    } catch (e) {
      console.error('[Quote]', e)
      toast.error(e?.message || 'Tạo báo giá thất bại', { id: tid })
    } finally {
      setBusy(false)
    }
  }

  // Base không kèm width — dùng cho ô cần chỉ định width riêng (giá vé, phí).
  const ctrlCls = 'px-3 py-2 rounded-lg border border-gray-300 bg-white text-sm ' +
    'focus:border-blue-500 focus:ring-2 focus:ring-blue-200 outline-none ' +
    'disabled:bg-gray-100 disabled:text-gray-400'
  const inputCls = 'w-full ' + ctrlCls
  const labelCls = 'block text-xs font-semibold text-gray-600 mb-1'

  return (
    <Modal
      open={open}
      onClose={busy ? undefined : onClose}
      title="🧾 Tạo báo giá vé máy bay"
      size="xl"
      closeOnBackdrop={!busy}
      footer={
        <div className="flex items-center gap-3 flex-wrap">
          <div className="flex-1 min-w-0 text-xs text-gray-500 truncate">
            Tên file: <span className="font-mono text-gray-700">{filenamePreview}</span>
          </div>
          <button type="button" onClick={resetForm} disabled={busy}
            className="px-4 py-2 rounded-lg text-sm font-semibold text-rose-600 hover:bg-rose-50 disabled:opacity-50">
            🗑 Xóa form
          </button>
          <button type="button" onClick={onClose} disabled={busy}
            className="px-4 py-2 rounded-lg text-sm font-semibold text-gray-600 hover:bg-gray-100 disabled:opacity-50">
            Đóng
          </button>
          <button type="button" onClick={submit} disabled={busy || !canSubmit}
            className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold
              shadow-md shadow-emerald-500/20 disabled:opacity-50">
            {busy ? '⏳ Đang tạo…' : '📄 Tạo & tải PDF'}
          </button>
        </div>
      }
    >
      {/* ── Thông tin khách ── */}
      <div className="rounded-xl border border-gray-200 p-4 mb-4">
        <div className="text-sm font-bold text-gray-800 mb-3">Thông tin khách hàng (Kính gửi)</div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className={labelCls}>Tên người đặt <span className="text-rose-500">*</span></label>
            <input className={inputCls} value={recipientName}
              onChange={e => setRecipientName(capWords(e.target.value))}
              onBlur={e => setRecipientName(capWordsAll(e.target.value.trim()))}
              placeholder="Vd: Ms Mai" />
          </div>
          <div>
            <label className={labelCls}>Công ty (để trống / chọn Khách lẻ nếu khách lẻ)</label>
            <CompanySearchSelect
              value={companyId}
              options={companyOpts}
              onChange={id => setCompanyId(id)}
              placeholder="— Chọn công ty —"
              portal
            />
          </div>
          <div className="sm:col-span-2">
            <label className={labelCls}>Tên rút gọn (dùng đặt tên file) — tự gợi ý, có thể sửa</label>
            <input className={inputCls} value={fileShortName}
              onChange={e => { shortTouched.current = true; setFileShortName(e.target.value) }}
              placeholder="Vd: VI NA ÚC" />
          </div>
        </div>
        <div className="mt-3 text-xs text-gray-500">
          Kính gửi:&nbsp;
          <span className="font-semibold text-gray-700">
            {recipientName || '—'}{companyName ? ` - ${companyName}` : ''}
          </span>
        </div>
      </div>

      {/* ── Danh sách chuyến ── */}
      <div className="space-y-4">
        {bookings.map((b, i) => {
          const carrierHint = b.carrier.trim() ? airlineName(b.carrier.trim()) : ''
          const showCarrierHint = carrierHint && carrierHint !== b.carrier.trim()
          const routePreview = formatRoute(b.route)
          const datePreview = formatTravelDate(b.travelDate)
          const pricePreview = formatPrice(b)
          return (
            <div key={i} className="rounded-xl border border-gray-200 p-4 bg-gray-50/50">
              <div className="flex items-center justify-between mb-3">
                <div className="text-sm font-bold text-gray-800">✈️ Chuyến {i + 1} <span className="text-gray-400 font-normal">(trang {i + 1})</span></div>
                {bookings.length > 1 && (
                  <button type="button" onClick={() => removeBooking(i)}
                    className="text-xs px-2.5 py-1 rounded-md text-rose-600 hover:bg-rose-50 font-semibold">
                    ✕ Xóa chuyến
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className={labelCls}>Hãng vận chuyển (nhập mã: VJ, VN…)</label>
                  <input className={inputCls} value={b.carrier} maxLength={2}
                    onChange={e => patchBooking(i, { carrier: e.target.value.replace(/[^A-Za-z]/g, '').toUpperCase().slice(0, 2) })}
                    placeholder="Vd: VJ" />
                  {showCarrierHint && (
                    <div className="mt-1 text-xs text-emerald-600">→ {carrierHint}</div>
                  )}
                </div>
                <div>
                  <label className={labelCls}>Ngày hành trình (mỗi chặng cách nhau khoảng trắng)</label>
                  <input className={inputCls} value={b.travelDate}
                    onChange={e => patchBooking(i, { travelDate: formatTravelDate(e.target.value) })}
                    placeholder="Vd: 09DEC 06:55 12DEC 18:35" />
                  {datePreview && datePreview !== b.travelDate.trim() && (
                    <div className="mt-1 text-xs text-emerald-600">→ {datePreview}</div>
                  )}
                </div>
                <div className="sm:col-span-2">
                  <label className={labelCls}>Hành trình (gõ mã: SGNHAN//DADSGN)</label>
                  <input className={inputCls} value={b.route}
                    onChange={e => patchBooking(i, { route: e.target.value })}
                    onBlur={e => patchBooking(i, { route: formatRoute(e.target.value) })}
                    placeholder="Vd: SGNHAN//DADSGN" />
                  {routePreview && routePreview !== b.route.trim() && (
                    <div className="mt-1 text-xs text-emerald-600">→ {routePreview}</div>
                  )}
                </div>

                {/* Giá vé: số + tiền tệ + số pax */}
                <div className="sm:col-span-2">
                  <label className={labelCls}>Giá vé</label>
                  <div className="flex items-center gap-2">
                    <input className={ctrlCls + ' flex-1 min-w-0'} value={b.priceAmount} inputMode="numeric"
                      onChange={e => patchBooking(i, { priceAmount: groupVN(e.target.value.replace(/\D/g, '')) })}
                      placeholder="Vd: 3.000.000" />
                    <select className={ctrlCls + ' w-20 shrink-0'} value={b.currency}
                      onChange={e => patchBooking(i, { currency: e.target.value })}>
                      {CURRENCIES.map(c => <option key={c} value={c}>{c}</option>)}
                    </select>
                    <input type="number" min={1} className={ctrlCls + ' w-16 shrink-0 text-center'} value={b.paxCount}
                      onChange={e => patchBooking(i, { paxCount: Math.max(1, Number(e.target.value) || 1) })} />
                    <span className="text-sm text-gray-500 shrink-0">pax</span>
                  </div>
                  {pricePreview && (
                    <div className="mt-1 text-xs text-emerald-600">→ {pricePreview}</div>
                  )}
                </div>

                <div className="sm:col-span-2">
                  <label className={labelCls}>Hành lý (gõ tự do hoặc chọn gợi ý)</label>
                  <input className={inputCls} list={`baggage-presets-${i}`} value={b.baggage}
                    onChange={e => patchBooking(i, { baggage: e.target.value })}
                    placeholder="Vd: 7kg xách tay và 20kg ký gửi" />
                  <datalist id={`baggage-presets-${i}`}>
                    {BAGGAGE_PRESETS.map(p => <option key={p} value={p} />)}
                  </datalist>
                </div>

                <div className="sm:col-span-2">
                  <label className={labelCls}>Điều kiện vé</label>
                  <div className="space-y-2">
                    {/* Dòng 1: Thay đổi ngày/giờ */}
                    <div className="flex flex-wrap items-center gap-2">
                      <label className="flex items-center gap-1.5 text-sm text-gray-700 select-none w-full sm:w-56 sm:shrink-0 whitespace-nowrap">
                        <input type="checkbox" checked={b.changeOn}
                          onChange={e => patchBooking(i, { changeOn: e.target.checked })} />
                        Thay đổi ngày/giờ — phí
                      </label>
                      <input className={ctrlCls + ' flex-1 min-w-0 sm:w-40 sm:flex-none'} inputMode="numeric" disabled={!b.changeOn}
                        value={b.changeFee} onChange={e => patchBooking(i, { changeFee: e.target.value })}
                        placeholder="0 = miễn phí" />
                      <select className={ctrlCls + ' w-20 shrink-0'} disabled={!b.changeOn}
                        value={b.changeCur} onChange={e => patchBooking(i, { changeCur: e.target.value })}>
                        <option value="VNĐ">VNĐ</option>
                        <option value="USD">USD</option>
                      </select>
                    </div>
                    {/* Dòng 2: Hoàn vé */}
                    <div className="flex flex-wrap items-center gap-2">
                      <label className="flex items-center gap-1.5 text-sm text-gray-700 select-none w-full sm:w-56 sm:shrink-0 whitespace-nowrap">
                        <input type="checkbox" checked={b.refundOn}
                          onChange={e => patchBooking(i, { refundOn: e.target.checked })} />
                        Hoàn vé — phí
                      </label>
                      <input className={ctrlCls + ' flex-1 min-w-0 sm:w-40 sm:flex-none'} inputMode="numeric" disabled={!b.refundOn}
                        value={b.refundFee} onChange={e => patchBooking(i, { refundFee: e.target.value })}
                        placeholder="0 = miễn phí" />
                      <select className={ctrlCls + ' w-20 shrink-0'} disabled={!b.refundOn}
                        value={b.refundCur} onChange={e => patchBooking(i, { refundCur: e.target.value })}>
                        <option value="VNĐ">VNĐ</option>
                        <option value="USD">USD</option>
                      </select>
                    </div>
                    {/* Điều kiện thêm (tùy chọn) */}
                    <textarea className={inputCls + ' resize-y'} value={b.extraConditions}
                      onChange={e => patchBooking(i, { extraConditions: e.target.value })}
                      placeholder="Điều kiện thêm (tùy chọn) — mỗi dòng 1 điều kiện" rows={2} />
                    {/* Preview */}
                    <div className="rounded-lg bg-white border border-gray-200 px-3 py-2 text-xs text-gray-700">
                      {buildConditionLines(b).map((l, k) => (
                        <div key={k} className="italic font-semibold">+ {l}</div>
                      ))}
                    </div>
                  </div>
                </div>
                <div className="sm:col-span-2">
                  <label className={labelCls}>Ảnh mặt vé / booking / chuyến bay</label>
                  {b.previewUrl ? (
                    <div className="relative inline-block">
                      <img src={b.previewUrl} alt="preview"
                        className="max-h-48 rounded-lg border border-gray-200" />
                      <button type="button" onClick={() => setImage(i, null)}
                        className="absolute -top-2 -right-2 w-6 h-6 rounded-full bg-rose-600 text-white text-xs
                          flex items-center justify-center shadow hover:bg-rose-700">✕</button>
                    </div>
                  ) : (
                    <label className="flex items-center justify-center gap-2 px-4 py-6 rounded-lg border-2 border-dashed
                      border-gray-300 bg-white text-sm text-gray-500 cursor-pointer hover:border-blue-400 hover:text-blue-600">
                      <span>📎 Chọn ảnh…</span>
                      <input type="file" accept="image/*" className="hidden"
                        onChange={e => setImage(i, e.target.files?.[0] || null)} />
                    </label>
                  )}
                </div>
              </div>
            </div>
          )
        })}
      </div>

      <button type="button" onClick={addBooking}
        className="mt-4 w-full px-4 py-2.5 rounded-lg border-2 border-dashed border-blue-300 text-blue-600
          text-sm font-semibold hover:bg-blue-50 hover:border-blue-400">
        ＋ Thêm chuyến
      </button>
    </Modal>
  )
}
