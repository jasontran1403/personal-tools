// src/components/vmb/mail/MailComposer.jsx
import { useEffect, useRef, useState } from 'react'
import toast from 'react-hot-toast'
import { sendMail, getSignature, saveSignature } from '../../../services/mailApi'

const MAX_TOTAL_BYTES = 20 * 1024 * 1024

const COLORS = [
  '#000000', '#434343', '#666666', '#999999', '#b7b7b7', '#ffffff',
  '#b71c1c', '#e53935', '#ef6c00', '#f9a825', '#2e7d32', '#43a047',
  '#0d47a1', '#1e88e5', '#00838f', '#4527a0', '#8e24aa', '#ad1457',
]

const fmtSize = n => (n < 1024 ? `${n} B`
  : n < 1024 * 1024 ? `${(n / 1024).toFixed(0)} KB`
    : `${(n / 1024 / 1024).toFixed(1)} MB`)

/** "A <a@x.com>, B <b@x.com>" → ["A <a@x.com>", "B <b@x.com>"] */
export function splitAddrs(raw) {
  if (!raw) return []
  return String(raw)
    .split(/,(?![^<]*>)/)
    .map(s => s.trim())
    .filter(Boolean)
}

export const emailOf = addr => {
  const m = /<([^>]+)>/.exec(addr || '')
  return (m ? m[1] : addr || '').trim().toLowerCase()
}

const escapeHtml = s => String(s || '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/**
 * Khối trích dẫn dựng theo đúng kiểu Gmail: lớp gmail_quote bọc ngoài, bên
 * trong là blockquote. Bộ lọc nội dung của mình đã biết cắt đúng khối này nên
 * thư trả lời hiện ra vẫn gọn, không lặp lại cả chuỗi cũ.
 */
export function quoteBlock(src) {
  const when = src.sentAt ? new Date(src.sentAt).toLocaleString('vi-VN') : ''
  const who = escapeHtml(src.fromName || src.fromEmail || '')
  const mail = escapeHtml(src.fromEmail || '')
  const body = src.bodyHtml || `<pre>${escapeHtml(src.bodyText || '')}</pre>`
  return `<br><div class="gmail_quote">`
    + `<div dir="ltr" class="gmail_attr">Vào ${escapeHtml(when)}, ${who} &lt;${mail}&gt; đã viết:</div>`
    + `<blockquote class="gmail_quote" style="margin:0 0 0 .8ex;border-left:1px solid #ccc;padding-left:1ex">`
    + body
    + `</blockquote></div>`
}

/**
 * Thanh định dạng dùng chung cho ô soạn thư và ô chữ ký.
 *
 * Nút nào cũng chặn mousedown: bấm chuột vào nút là trình duyệt dời con trỏ
 * ra khỏi vùng đang soạn và xoá vùng bôi đen, lệnh định dạng sau đó không còn
 * biết phải tô vào đâu.
 */
export function RichToolbar({ targetRef, children }) {
  const [palette, setPalette] = useState(false)
  const wrapRef = useRef(null)

  useEffect(() => {
    if (!palette) return
    const away = e => { if (!wrapRef.current?.contains(e.target)) setPalette(false) }
    document.addEventListener('mousedown', away)
    return () => document.removeEventListener('mousedown', away)
  }, [palette])

  const run = (cmd, value = null) => {
    targetRef.current?.focus()
    try { document.execCommand('styleWithCSS', false, true) } catch (_) { /* Safari cũ */ }
    document.execCommand(cmd, false, value)
  }

  const btn = 'w-8 h-8 rounded-lg text-sm text-gray-600 hover:bg-gray-100 shrink-0'

  return (
    <div className="flex items-center gap-1 flex-wrap">
      <button type="button" title="In đậm (Ctrl+B)"
        onMouseDown={e => e.preventDefault()} onClick={() => run('bold')}
        className={`${btn} font-bold`}>B</button>
      <button type="button" title="In nghiêng (Ctrl+I)"
        onMouseDown={e => e.preventDefault()} onClick={() => run('italic')}
        className={`${btn} italic`}>I</button>

      <div ref={wrapRef} className="relative">
        <button type="button" title="Màu chữ"
          onMouseDown={e => e.preventDefault()} onClick={() => setPalette(v => !v)}
          className={`${btn} flex flex-col items-center justify-center gap-0.5`}>
          <span className="leading-none font-bold">A</span>
          <span className="block w-4 h-1 rounded-sm bg-gradient-to-r from-rose-500 to-blue-600" />
        </button>
        {palette && (
          <div className="absolute z-30 left-0 top-full mt-1 p-2 rounded-xl bg-white
            border border-gray-200 shadow-xl grid grid-cols-6 gap-1.5 w-[172px]">
            {COLORS.map(c => (
              <button key={c} type="button" title={c}
                onMouseDown={e => e.preventDefault()}
                onClick={() => { run('foreColor', c); setPalette(false) }}
                style={{ background: c }}
                className="w-6 h-6 rounded-md border border-gray-300 hover:scale-110 transition" />
            ))}
            <button type="button" onMouseDown={e => e.preventDefault()}
              onClick={() => { run('removeFormat'); setPalette(false) }}
              className="col-span-6 mt-0.5 px-2 py-1 rounded-lg text-[11px] font-semibold
                text-gray-600 hover:bg-gray-100">
              Bỏ định dạng
            </button>
          </div>
        )}
      </div>

      {children}
    </div>
  )
}

/**
 * Ô soạn thư dùng chung cho cả thư mới (trong modal) lẫn trả lời ngay trong
 * màn chi tiết.
 *
 * Chữ ký và chuỗi thư cũ nằm ở một vùng riêng, mặc định gập lại sau nút "•••"
 * — phần người dùng thật sự gõ luôn nằm gọn trên đầu, không phải cuộn qua mấy
 * chục dòng trích dẫn. Lúc gửi thì nối lại thành một khối HTML duy nhất.
 */
export default function MailComposer({
  mode = 'new', source = null, accounts = [], defaultAccount = '',
  inline = false, autoFocus = true, onCancel, onSent,
}) {
  const initialAccount = (mode === 'new' ? defaultAccount : source?.accountEmail) || defaultAccount || ''

  const [account, setAccount] = useState(initialAccount)
  const [to, setTo] = useState('')
  const [cc, setCc] = useState('')
  const [bcc, setBcc] = useState('')
  const [showCc, setShowCc] = useState(false)
  const [showSubject, setShowSubject] = useState(mode === 'new')
  const [subject, setSubject] = useState('')
  const [files, setFiles] = useState([])
  const [sending, setSending] = useState(false)
  const [sigOpen, setSigOpen] = useState(false)
  const [sig, setSig] = useState('')
  const [tailHtml, setTailHtml] = useState('')
  const [showTail, setShowTail] = useState(false)

  const bodyRef = useRef(null)
  const tailRef = useRef(null)
  const fileRef = useRef(null)
  const sigRef = useRef(null)

  useEffect(() => {
    const acc = (mode === 'new' ? defaultAccount : source?.accountEmail) || defaultAccount || ''
    setAccount(acc)
    setFiles([])
    setSending(false)
    setShowTail(false)

    const mine = acc.toLowerCase()
    if (mode === 'new' || !source) {
      setTo(''); setCc(''); setBcc(''); setShowCc(false); setSubject(''); setShowSubject(true)
    } else {
      const sender = source.fromName
        ? `${source.fromName} <${source.fromEmail}>`
        : source.fromEmail || ''
      setTo(sender)

      if (mode === 'replyAll') {
        const others = [...splitAddrs(source.toList), ...splitAddrs(source.ccList)]
          .filter(a => {
            const e = emailOf(a)
            return e && e !== mine && e !== emailOf(sender)
          })
        const seen = new Set()
        const uniq = others.filter(a => {
          const e = emailOf(a)
          if (seen.has(e)) return false
          seen.add(e)
          return true
        })
        setCc(uniq.join(', '))
        setShowCc(uniq.length > 0)
      } else {
        setCc(''); setShowCc(false)
      }
      setBcc('')
      setShowSubject(false)

      const subj = source.subject || ''
      setSubject(/^re:/i.test(subj.trim()) ? subj : `Re: ${subj}`)
    }

    const quoted = mode === 'new' || !source ? '' : quoteBlock(source)
    let dead = false
    setTailHtml(quoted)
    getSignature(acc)
      .then(res => {
        if (dead) return
        const html = res.data?.data?.html || ''
        setSig(html)
        setTailHtml(`${html ? `<div>${html}</div>` : ''}${quoted}`)
      })
      .catch(() => { /* không lấy được chữ ký thì vẫn gửi được thư */ })

    if (bodyRef.current) bodyRef.current.innerHTML = '<div><br></div>'
    if (autoFocus) requestAnimationFrame(() => placeCaretAtStart(bodyRef.current))
    return () => { dead = true }
  }, [mode, source, defaultAccount, autoFocus])

  const addFiles = list => {
    const next = [...files, ...Array.from(list || [])]
    if (next.reduce((n, f) => n + f.size, 0) > MAX_TOTAL_BYTES) {
      toast.error('Tổng đính kèm vượt 20 MB — Gmail sẽ chặn thư.')
      return
    }
    setFiles(next)
  }

  const send = async () => {
    const toList = splitAddrs(to)
    if (toList.length === 0) return toast.error('Chưa có người nhận.')
    if (!subject.trim() && !window.confirm('Thư chưa có tiêu đề. Gửi luôn?')) return

    setSending(true)
    try {
      const html = (bodyRef.current?.innerHTML || '') + (tailRef.current?.innerHTML || '')
      const res = await sendMail({
        account,
        to: toList,
        cc: splitAddrs(cc),
        bcc: splitAddrs(bcc),
        subject,
        html,
        replyToId: mode === 'new' ? null : source?.id || null,
      }, files)
      toast.success(res.data?.message || 'Đã gửi thư')
      onSent?.()
    } catch (e) {
      toast.error(e?.response?.data?.message || 'Gửi thư thất bại')
    } finally {
      setSending(false)
    }
  }

  const storeSignature = async () => {
    try {
      const html = sigRef.current?.innerHTML || ''
      await saveSignature(account, html)
      setSig(html)
      setSigOpen(false)
      toast.success('Đã lưu chữ ký')
    } catch (e) {
      toast.error(e?.response?.data?.message || 'Không lưu được chữ ký')
    }
  }

  const field = 'w-full px-2 py-1.5 rounded-lg border border-gray-200 text-sm outline-none '
    + 'focus:border-blue-400 selectable bg-white'

  return (
    <div className={inline ? '' : 'space-y-2'}>
      <div className="flex items-center gap-2 pb-2">
        <span className="text-xs font-bold text-gray-700">
          {mode === 'reply' ? '↩ Trả lời' : mode === 'replyAll' ? '↩↩ Trả lời tất cả' : 'Thư mới'}
        </span>
        <div className="flex-1" />
        <button type="button" onClick={() => setSigOpen(v => !v)}
          className="px-2.5 py-1 rounded-lg text-[11px] font-semibold text-gray-600 hover:bg-gray-100">
          ✒️ Chữ ký
        </button>
      </div>

      {sigOpen && (
        <div className="mb-2 px-3 py-2.5 rounded-xl bg-amber-50/70 border border-amber-200">
          <p className="text-[11px] text-gray-600 mb-2">
            Chữ ký đặt trong Gmail chỉ áp dụng khi soạn trên giao diện Gmail — thư gửi từ đây đi
            thẳng qua SMTP nên phải lưu một bản ở đây. Bôi đen rồi dùng thanh dưới để chỉnh đậm,
            nghiêng, màu chữ; mỗi địa chỉ gửi một chữ ký riêng.
          </p>
          <div className="mb-1.5">
            <RichToolbar targetRef={sigRef} />
          </div>
          <div ref={sigRef} contentEditable suppressContentEditableWarning
            dangerouslySetInnerHTML={{ __html: sig }}
            className="min-h-[90px] max-h-[200px] overflow-auto px-3 py-2 rounded-lg bg-white
              border border-amber-300 text-sm outline-none selectable" />
          <div className="mt-2 flex gap-2">
            <button type="button" onClick={storeSignature}
              className="px-3 py-1.5 rounded-lg text-xs font-bold bg-amber-600 text-white hover:bg-amber-700">
              Lưu chữ ký
            </button>
            <button type="button" onClick={() => setSigOpen(false)}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold text-gray-600 hover:bg-gray-100">
              Đóng
            </button>
          </div>
        </div>
      )}

      <div className="space-y-1.5">
        {(mode === 'new' || accounts.length > 1) && (
          <Row label="Từ">
            <select value={account} onChange={e => setAccount(e.target.value)}
              className={field}>
              {accounts.map(a => (
                <option key={a.email} value={a.email}>
                  {a.label ? `${a.label} — ${a.email}` : a.email}
                </option>
              ))}
            </select>
          </Row>
        )}

        <Row label="Đến" right={
          <button type="button" onClick={() => setShowCc(v => !v)}
            className="text-[11px] font-semibold text-gray-500 hover:text-gray-700">
            {showCc ? 'Ẩn Cc/Bcc' : 'Cc/Bcc'}
          </button>
        }>
          <input value={to} onChange={e => setTo(e.target.value)}
            placeholder="a@example.com, b@example.com" className={field} />
        </Row>

        {showCc && (
          <>
            <Row label="Cc">
              <input value={cc} onChange={e => setCc(e.target.value)} className={field} />
            </Row>
            <Row label="Bcc">
              <input value={bcc} onChange={e => setBcc(e.target.value)} className={field} />
            </Row>
          </>
        )}

        {showSubject ? (
          <Row label="Tiêu đề">
            <input value={subject} onChange={e => setSubject(e.target.value)}
              className={`${field} font-semibold`} />
          </Row>
        ) : (
          <Row label="Tiêu đề">
            <button type="button" onClick={() => setShowSubject(true)}
              className="w-full text-left px-2 py-1 text-sm font-semibold text-gray-700
                truncate hover:text-blue-700">
              {subject || '(Không có tiêu đề)'}
            </button>
          </Row>
        )}
      </div>

      <div className="pt-1.5">
        <RichToolbar targetRef={bodyRef}>
          <span className="w-px h-5 bg-gray-200 mx-1" />
          <button type="button" onClick={() => fileRef.current?.click()}
            className="px-2.5 h-8 rounded-lg text-xs font-semibold text-gray-600 hover:bg-gray-100">
            📎 Đính kèm
          </button>
          <input ref={fileRef} type="file" multiple hidden
            onChange={e => { addFiles(e.target.files); e.target.value = '' }} />
        </RichToolbar>
      </div>

      <div ref={bodyRef} contentEditable suppressContentEditableWarning
        className={`mt-1.5 px-3 py-2 rounded-xl border border-gray-200 text-sm outline-none
          focus:border-blue-400 overflow-auto selectable bg-white
          ${inline ? 'min-h-[120px] max-h-[320px]' : 'min-h-[200px]'}`}
        style={{ fontFamily: 'Arial, Helvetica, sans-serif', lineHeight: 1.5 }} />

      {/* Chữ ký + chuỗi thư cũ: gập lại cho gọn, cần thì bấm "•••" mở ra sửa. */}
      <div className="mt-1.5">
        <button type="button" onClick={() => setShowTail(v => !v)}
          title={showTail ? 'Thu gọn chữ ký và nội dung đã trích dẫn'
            : 'Hiện chữ ký và nội dung đã trích dẫn'}
          className={`px-2.5 py-1 rounded-md border text-xs font-bold leading-none
            ${showTail
              ? 'bg-gray-200 border-gray-300 text-gray-700'
              : 'bg-gray-100 border-gray-200 text-gray-500 hover:bg-gray-200'}`}>
          •••
        </button>
        <span className="ml-2 text-[11px] text-gray-400">
          Chữ ký và nội dung trích dẫn vẫn được gửi kèm
        </span>
        <div ref={tailRef} contentEditable suppressContentEditableWarning
          dangerouslySetInnerHTML={{ __html: tailHtml }}
          style={{
            display: showTail ? 'block' : 'none',
            fontFamily: 'Arial, Helvetica, sans-serif',
            lineHeight: 1.5,
          }}
          className="mt-1.5 px-3 py-2 rounded-xl border border-dashed border-gray-300 text-sm
            outline-none max-h-[320px] overflow-auto selectable bg-gray-50/60" />
      </div>

      {files.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {files.map((f, i) => (
            <span key={`${f.name}-${i}`}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-gray-100
                border border-gray-200 text-[11px] text-gray-700">
              📎 <span className="max-w-[220px] truncate">{f.name}</span>
              <span className="text-gray-400">{fmtSize(f.size)}</span>
              <button type="button" onClick={() => setFiles(list => list.filter((_, k) => k !== i))}
                className="text-gray-400 hover:text-rose-600 font-bold">×</button>
            </span>
          ))}
        </div>
      )}

      <div className="mt-2.5 flex items-center gap-2">
        <button type="button" onClick={send} disabled={sending}
          className="px-4 py-2 rounded-lg text-sm font-bold bg-blue-600 text-white
            hover:bg-blue-700 disabled:opacity-50">
          {sending ? 'Đang gửi…' : '➤ Gửi'}
        </button>
        <button type="button" onClick={onCancel} disabled={sending}
          className="px-3 py-2 rounded-lg text-sm font-semibold text-gray-600 hover:bg-gray-100">
          Hủy
        </button>
        <p className="flex-1 text-right text-[11px] text-gray-400">
          Thư gửi đi được Gmail lưu vào Sent, vòng đồng bộ sẽ nhận lại đúng chuỗi.
        </p>
      </div>
    </div>
  )
}

function Row({ label, right, children }) {
  return (
    <div className="flex items-center gap-2">
      <span className="shrink-0 w-14 text-xs font-semibold text-gray-500">{label}</span>
      <div className="flex-1 min-w-0">{children}</div>
      {right}
    </div>
  )
}

function placeCaretAtStart(el) {
  if (!el) return
  el.focus()
  try {
    const range = document.createRange()
    range.setStart(el, 0)
    range.collapse(true)
    const sel = window.getSelection()
    sel.removeAllRanges()
    sel.addRange(range)
  } catch (_) { /* trình duyệt cũ thì thôi, con trỏ nằm đâu cũng gõ được */ }
}
