// src/components/vmb/mail/MailDetail.jsx
import { useEffect, useRef, useState } from 'react'
import { fmtFull, fmtSize, senderFull } from './mailFormat'

export default function MailDetail({ mail, loading, onBack, onToggleRead, onBlock, onOpenFile }) {
  const [showDetails, setShowDetails] = useState(false)
  const frameRef = useRef(null)

  useEffect(() => {
    const el = frameRef.current
    if (!el || !mail?.bodyHtml) return
    const fit = () => {
      try {
        const h = el.contentDocument?.body?.scrollHeight
        if (h) el.style.height = Math.min(h + 32, 20000) + 'px'
      } catch (_) { }
    }
    el.addEventListener('load', fit)
    const t = setTimeout(fit, 300)
    return () => { el.removeEventListener('load', fit); clearTimeout(t) }
  }, [mail?.id, mail?.bodyHtml])

  if (loading || !mail) {
    return (
      <div className="h-full flex flex-col">
        <BackBar onBack={onBack} />
        <div className="flex-1 flex items-center justify-center text-sm text-gray-400">
          {loading ? 'Đang mở thư…' : 'Chưa chọn thư'}
        </div>
      </div>
    )
  }

  return (
    <div className="h-full flex flex-col min-h-0">
      <BackBar onBack={onBack}
        right={
          <div className="flex items-center gap-1.5">
            <button type="button" onClick={() => onToggleRead(mail, !mail.seen)}
              className="px-2.5 py-1.5 rounded-lg text-xs font-semibold text-gray-600 hover:bg-gray-100">
              {mail.seen ? '📩 Đánh dấu chưa đọc' : '📭 Đánh dấu đã đọc'}
            </button>
            <button type="button" onClick={() => onBlock(mail)}
              title="Không lưu thư từ địa chỉ này nữa"
              className="px-2.5 py-1.5 rounded-lg text-xs font-semibold text-rose-700 hover:bg-rose-50">
              🚫 Đánh dấu rác
            </button>
          </div>
        } />

      <div className="flex-1 min-h-0 overflow-auto">
        <div className="bg-white border border-gray-200 rounded-2xl p-4 sm:p-5">
          <h1 className="text-lg sm:text-xl font-bold text-gray-900 leading-snug break-words">
            {mail.subject || '(Không có tiêu đề)'}
          </h1>

          <div className="mt-3 flex items-start gap-3 flex-wrap">
            <span className="px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-700 text-[11px] font-bold shrink-0">
              {mail.accountLabel}
            </span>
            <div className="min-w-0 flex-1">
              <div className="text-sm font-semibold text-gray-900 break-words">
                {mail.fromName || mail.fromEmail}
                {mail.fromName && (
                  <span className="ml-1.5 font-normal text-gray-500 font-mono text-[12px]">
                    &lt;{mail.fromEmail}&gt;
                  </span>
                )}
              </div>
              <div className="text-[12px] text-gray-500 break-words">
                đến {mail.toList || mail.accountEmail}
              </div>
            </div>
            <div className="text-[12px] text-gray-500 font-mono shrink-0">{fmtFull(mail.sentAt)}</div>
          </div>

          <button type="button" onClick={() => setShowDetails(v => !v)}
            className="mt-2 text-[11px] font-semibold text-blue-700 hover:text-blue-800">
            {showDetails ? 'Ẩn chi tiết ▲' : 'Chi tiết thư ▼'}
          </button>

          {showDetails && (
            <dl className="mt-2 grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1.5
              rounded-xl bg-gray-50 border border-gray-200 p-3 text-[12px]">
              <Row label="Từ" value={senderFull(mail.fromName, mail.fromEmail)} mono />
              <Row label="Đến" value={mail.toList} mono />
              <Row label="Cc" value={mail.ccList} mono />
              <Row label="Bcc" value={mail.bccList} mono />
              <Row label="Thời gian" value={fmtFull(mail.sentAt)} mono />
              <Row label="Hộp nhận" value={`${mail.accountLabel} · ${mail.accountEmail}`} mono />
              <Row label="Mã hóa" value={mail.encryption} />
              <Row label="Bảo mật" value={mail.security} />
              <Row label="Xác thực" value={mail.authentication} />
            </dl>
          )}

          {mail.attachments?.length > 0 && (
            <div className="mt-4 pt-3 border-t border-dashed border-gray-200">
              <div className="text-[11px] uppercase tracking-wide text-gray-400 mb-2">
                {mail.attachments.length} tệp đính kèm
              </div>
              <div className="flex flex-wrap gap-2">
                {mail.attachments.map(a => (
                  <button key={a.id} type="button" onClick={() => onOpenFile(a)}
                    className="flex items-center gap-2 px-3 py-2 rounded-xl border border-gray-200
                      bg-gray-50 hover:bg-blue-50 hover:border-blue-200 text-left max-w-[260px]">
                    <span className="text-lg shrink-0">{iconOf(a.fileName)}</span>
                    <span className="min-w-0">
                      <span className="block text-xs font-semibold text-gray-800 truncate">{a.fileName}</span>
                      <span className="block text-[10px] text-gray-500">{fmtSize(a.sizeBytes)}</span>
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="mt-4 pt-4 border-t border-gray-100">
            {mail.bodyHtml ? (
              <iframe
                ref={frameRef}
                title="Nội dung thư"
                sandbox=""
                srcDoc={mail.bodyHtml}
                className="w-full rounded-xl bg-white"
                style={{ border: 0, minHeight: 240 }}
              />
            ) : (
              <pre className="whitespace-pre-wrap break-words text-sm text-gray-800 font-sans">
                {mail.bodyText || '(Thư không có nội dung)'}
              </pre>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

function BackBar({ onBack, right }) {
  return (
    <div className="shrink-0 flex items-center gap-3 mb-3">
      <button type="button" onClick={onBack}
        className="px-3 py-2 rounded-lg bg-white border border-gray-300 text-gray-700 text-sm
          font-semibold hover:bg-gray-50 shrink-0 flex items-center gap-1.5">
        <span className="text-base leading-none">←</span>
        <span className="hidden sm:inline">Hộp thư</span>
      </button>
      <div className="flex-1" />
      {right}
    </div>
  )
}

function Row({ label, value, mono }) {
  if (!value) return null
  return (
    <div className="flex gap-2 min-w-0">
      <dt className="shrink-0 w-20 text-gray-400">{label}</dt>
      <dd className={`min-w-0 break-words text-gray-700 ${mono ? 'font-mono' : ''}`}>{value}</dd>
    </div>
  )
}

function iconOf(name) {
  const n = (name || '').toLowerCase()
  if (n.endsWith('.pdf')) return '📕'
  if (/\.(png|jpe?g|gif|webp|bmp|heic)$/.test(n)) return '🖼️'
  if (/\.(xlsx?|csv)$/.test(n)) return '📊'
  if (/\.(docx?|rtf)$/.test(n)) return '📄'
  if (/\.(zip|rar|7z)$/.test(n)) return '🗜️'
  return '📎'
}