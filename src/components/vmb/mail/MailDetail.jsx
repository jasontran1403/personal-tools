// src/components/vmb/mail/MailDetail.jsx
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Modal from '../../common/Modal'
import { BoxPicker } from './MailBoxMenu'
import MailComposer from './MailComposer'
import { fmtFull, fmtAgo, isToday, fmtSize, senderFull } from './mailFormat'
import { vmbFileUrl } from '../../../services/api'

const FILE_BASE = vmbFileUrl('/vmb-files/')

// Outlook chèn một đống <br>, <p>&nbsp;</p>, <o:p></o:p> rỗng ở cuối thư —
// để nguyên thì khung nội dung thừa cả gang tay khoảng trắng dưới chữ ký.
const TAIL = new RegExp(
  '(?:\\s|&nbsp;|<br\\s*/?>' +
  '|<o:p>\\s*</o:p>' +
  '|<(p|div|span)[^>]*>\\s*(?:&nbsp;|<br\\s*/?>|<o:p>\\s*</o:p>)*\\s*</\\1>' +
  ')+$',
  'i',
)

function trimTail(part) {
  let out = part
  for (let i = 0; i < 30; i++) {
    const next = out.replace(TAIL, '')
    if (next === out) break
    out = next
  }
  return out
}

// Thân thư là HTML của người gửi, nền trắng chữ đen cố định. Lật màu cả tài
// liệu rồi lật ngược riêng ảnh là cách duy nhất phủ được mọi kiểu HTML lạ mà
// không phải đoán từng thẻ; hue-rotate kéo tông màu về gần như cũ.
// #e1e9fc là ảnh ngược của #0f172a (màu card ở theme tối) qua đúng bộ lọc
// dưới đây, nên nền thư ra đúng màu nền trang thay vì đen kịt.
const DARK_BG = '#0f172a'
const DARK_CSS = '<style>html{background:#e1e9fc;filter:invert(1) hue-rotate(180deg)}'
  + 'img,picture,video,svg,canvas,embed,object{filter:invert(1) hue-rotate(180deg)}</style>'

// Thư nào tự đặt nền trắng thì vẫn ra đen sau khi lật, vì nền của html bị
// phủ. Gỡ các nền gần trắng cho trong suốt để lộ nền đã tính ở trên; khối
// có màu thật (dải đỏ của vé chẳng hạn) giữ nguyên.
function clearWhiteBackgrounds(doc) {
  try {
    const view = doc.defaultView
    if (!view) return
    for (const node of doc.querySelectorAll('*')) {
      const bg = view.getComputedStyle(node).backgroundColor
      const m = /^rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)$/.exec(bg || '')
      if (!m) continue
      if (m[4] !== undefined && parseFloat(m[4]) === 0) continue
      if (+m[1] > 236 && +m[2] > 236 && +m[3] > 236) node.style.backgroundColor = 'transparent'
    }
  } catch (_) { }
}

/**
 * Giãn dòng của thư Outlook rất rộng: mỗi <p> mang lề riêng, ô bảng trong
 * chữ ký lại thêm padding, nên một chữ ký mười dòng kéo dài cả màn hình.
 * Ép lại cho gọn — phải dùng !important vì lề nằm ở thuộc tính style trên
 * từng thẻ, stylesheet thường không đè được.
 */
// Đúng bộ font của app (xem src/index.css) — thư Outlook hay đặt Times New
// Roman, đọc trên màn hình rất nhức mắt nên đè hết về font không chân.
const UI_FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,"
  + "'Be Vietnam Pro','Inter',system-ui,'Helvetica Neue',Arial,sans-serif"

const COMPACT_CSS = '<style>'
  + `html,body,p,div,span,td,th,li,a,b,i,u,em,strong,font,h1,h2,h3,h4,h5,h6,blockquote`
  + `{font-family:${UI_FONT}!important}`
  + 'pre,code,kbd,samp{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace!important}'
  + 'html{margin:0;padding:0}'
  + 'body{margin:0;padding:10px 14px}'
  + 'p{margin-top:0!important;margin-bottom:.35em!important;line-height:1.35!important}'
  + 'div,li,td,th,span{line-height:1.35}'
  + 'td,th{padding-top:0!important;padding-bottom:0!important}'
  + 'table{border-spacing:0!important}'
  + 'blockquote{margin:.3em 0 .3em .8em}'
  + 'img{margin-top:0!important;margin-bottom:0!important}'
  + '</style>'

function withCss(html, css) {
  if (!html) return html
  const lower = html.toLowerCase()
  const head = lower.indexOf('<head')
  if (head >= 0) {
    const close = html.indexOf('>', head)
    if (close > 0) return html.slice(0, close + 1) + css + html.slice(close + 1)
  }
  return css + html
}


// ── Cắt phần trích dẫn của thư trả lời ──────────────────────────────
// Mỗi lượt reply đều mang theo toàn bộ thư trước đó, nên một chuỗi 11 thư
// hiển thị ra là 11 lần lặp lại cùng một chữ ký. Ở đây chỉ giữ phần NỘI DUNG
// MỚI của từng thư, phần trích dẫn giấu sau một nút bấm.
const QUOTE_SELECTORS = [
  'blockquote[type="cite"]',
  'div.gmail_quote',
  'div.gmail_extra',
  'div.moz-cite-prefix',
  'div#divRplyFwdMsg',
  'div#appendonsend',
  'div.OutlookMessageHeader',
  'div[id^="mail-editor-reference-message"]',
]

// "Vào Thứ 6, 27 thg 11, 2026 lúc 15:35 X <y@z> đã viết:" / "On … wrote:"
const QUOTE_LINE = /^\s*(vào|on)\b[\s\S]{0,300}?(đã viết|wrote)\s*:?\s*$/i
// Khối tiêu đề kiểu Outlook: From: … Sent: … To: … Subject: …
const FWD_HEAD = /^\s*(from|từ)\s*:/i

const clean = (t) => (t || '').replace(/\u00a0/g, ' ').trim()

// Thẻ chỉ bẻ chữ chứ không tạo khối mới — dòng "Vào … <a>mail</a> đã viết:"
// vẫn phải được coi là một dòng chữ liền mạch.
const INLINE_TAG = /^(a|b|i|u|em|strong|span|font|small|sub|sup|br|img|wbr|code)$/i
const isTextBlock = (el) => [...el.children].every(c => INLINE_TAG.test(c.tagName))

function findQuoteStart(root) {
  // Lấy mốc ĐỨNG TRƯỚC NHẤT trong tài liệu, không phải mốc khớp selector đầu
  // tiên — blockquote hay nằm lồng trong div.gmail_quote, chọn nhầm thì dòng
  // "… đã viết:" vẫn còn lại.
  let first = null
  for (const sel of QUOTE_SELECTORS) {
    for (const hit of root.querySelectorAll(sel)) {
      if (!first) { first = hit; continue }
      if (first.compareDocumentPosition(hit) & Node.DOCUMENT_POSITION_PRECEDING) first = hit
    }
  }
  if (first) return first
  const walker = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_ELEMENT)
  while (walker.nextNode()) {
    const el = walker.currentNode
    if (!isTextBlock(el)) continue                // chỉ xét khối chứa chữ trực tiếp
    const text = clean(el.textContent)
    if (!text) continue
    if (QUOTE_LINE.test(text)) return el
    if (FWD_HEAD.test(text)) {
      // Outlook bọc "From:" trong <b><span>… nên chính thẻ chứa chữ chỉ có
      // mỗi "From:". Leo lên tới khối ngoài cùng vẫn MỞ ĐẦU bằng "From:" —
      // đó là nguyên khối tiêu đề, leo nữa sẽ chạm thẻ chứa cả nội dung mới.
      let block = el
      while (block.parentElement && block.parentElement !== root
        && FWD_HEAD.test(clean(block.parentElement.textContent))) {
        block = block.parentElement
      }
      const ctx = clean(block.textContent) + ' ' + clean(block.nextElementSibling?.textContent)
      if (/\b(sent|subject|to|cc)\s*:/i.test(ctx) || /\b(đã gửi|chủ đề|đến)\s*:/i.test(ctx)) return block
    }
  }
  return null
}

// Dòng mở đầu chữ ký — từ đây trở xuống mới được phép dọn dòng trống.
const SIG_START = /^(--\s*$|thanks?\b[\s\S]{0,24}regards|best\s+regards|kind\s+regards|regards\s*,|warm\s+regards|sincerely|trân trọng|thân mến|thanks?\s*[,&]?\s*$)/i

const isEmptyBlock = (el) =>
  clean(el.textContent) === '' && !el.querySelector('img, hr, table, iframe')

/** Cắt khối rỗng, <br>, đường kẻ còn lơ lửng ở cuối thư. */
function trimTrailing(body) {
  for (let i = 0; i < 30; i++) {
    const last = body.lastElementChild
    if (!last) break
    if (last.tagName === 'HR' || last.tagName === 'BR' || isEmptyBlock(last)) last.remove()
    else break
  }
}

function findSignatureStart(body) {
  const walker = body.ownerDocument.createTreeWalker(body, NodeFilter.SHOW_ELEMENT)
  while (walker.nextNode()) {
    const el = walker.currentNode
    if (!isTextBlock(el)) continue
    const text = clean(el.textContent)
    if (text && SIG_START.test(text)) return el
  }
  return null
}

/**
 * Chữ ký Outlook rải đầy <p class=MsoNormal><o:p>&nbsp;</o:p></p> — mỗi thẻ
 * rỗng như vậy ăn trọn một dòng cộng lề, nên khối chữ ký dài gấp đôi phần
 * chữ thật. Chỉ dọn TỪ DÒNG MỞ ĐẦU CHỮ KÝ trở xuống: dòng trống trong phần
 * nội dung là người viết cố ý xuống dòng, phải giữ nguyên.
 */
function compact(body) {
  trimTrailing(body)
  const from = findSignatureStart(body)
  if (!from) return

  const after = (el) =>
    !!(from.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING)

  for (const el of [...body.querySelectorAll('p, div')]) {
    if (!after(el)) continue
    if (isEmptyBlock(el)) el.remove()
  }
  for (const br of [...body.querySelectorAll('br')]) {
    if (!after(br)) continue
    let next = br.nextSibling
    while (next && next.nodeType === 3 && clean(next.textContent) === '') next = next.nextSibling
    if (next && next.nodeName === 'BR') next.remove()
  }
  trimTrailing(body)
}

/** @returns {{ main: string, full: string, hasQuote: boolean }} */
function splitQuoted(html) {
  if (!html) return { main: html, full: html, hasQuote: false }
  try {
    const doc = new DOMParser().parseFromString(html, 'text/html')
    compact(doc.body)
    const full = doc.body.innerHTML
    const start = findQuoteStart(doc.body)
    if (!start) return { main: full, full, hasQuote: false }

    // Xoá chính nút mốc và mọi thứ đứng sau nó, ở mọi cấp cho tới <body>.
    let node = start
    while (node && node !== doc.body) {
      let sib = node.nextSibling
      while (sib) { const next = sib.nextSibling; sib.remove(); sib = next }
      const parent = node.parentNode
      if (node === start) node.remove()
      node = parent
    }

    // Khối tiêu đề hay có đường kẻ ngang đứng trước; cắt xong thì đường kẻ
    // và các thẻ rỗng còn lại lơ lửng ở đáy thư.
    compact(doc.body)

    const left = (doc.body.textContent || '').trim()
    const hasImage = !!doc.body.querySelector('img')
    if (left.length < 2 && !hasImage) return { main: full, full, hasQuote: false }
    return { main: trimTail(doc.body.innerHTML), full, hasQuote: true }
  } catch (_) {
    return { main: html, full: html, hasQuote: false }
  }
}

/** Bản text: bỏ các dòng bắt đầu bằng ">" và mọi thứ sau dòng "… đã viết:". */
function splitQuotedText(text) {
  if (!text) return { main: text, hasQuote: false }
  const lines = text.split('\n')
  let cut = -1
  for (let i = 0; i < lines.length; i++) {
    const t = lines[i].trim()
    if (QUOTE_LINE.test(t) || (FWD_HEAD.test(t) && i > 0) || t.startsWith('>')) { cut = i; break }
  }
  if (cut < 0) return { main: text, hasQuote: false }
  const main = lines.slice(0, cut).join('\n').trimEnd()
  if (main.trim().length < 2) return { main: text, hasQuote: false }
  return { main, hasQuote: true }
}

function useIsDark() {
  const read = useCallback(
    () => typeof document !== 'undefined'
      && document.documentElement.classList.contains('dark'),
    [],
  )
  const [dark, setDark] = useState(read)
  useEffect(() => {
    if (typeof MutationObserver !== 'function') return
    const obs = new MutationObserver(() => setDark(read()))
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
    return () => obs.disconnect()
  }, [read])
  return dark
}

function absolutize(html) {
  if (!html) return html
  const abs = html.split('/vmb-files/').join(FILE_BASE)
  const end = abs.toLowerCase().lastIndexOf('</body>')
  return end < 0 ? trimTail(abs) : trimTail(abs.slice(0, end)) + abs.slice(end)
}

export default function MailDetail({ mail, loading, onBack, onToggleRead, onBlock, onOpenFile,
  onPrev, onNext, hasPrev, hasNext, position, boxes = [], onAssignBox,
  accounts = [], defaultAccount = '', onSent }) {
  const [infoOpen, setInfoOpen] = useState(false)
  const [collapsed, setCollapsed] = useState(() => new Set())
  // Trả lời ngay trong chuỗi: ô soạn thư hiện ra ngay dưới thư được bấm,
  // không bật modal che mất nội dung đang đọc.
  const [replyTo, setReplyTo] = useState(null)

  // API trả theo thứ tự thời gian tăng dần; đảo lại để thư mới nhất nằm trên
  // cùng — mở thư ra là thấy ngay diễn biến gần nhất.
  const thread = useMemo(() => {
    if (!mail) return []
    if (Array.isArray(mail.thread) && mail.thread.length > 0) return [...mail.thread].reverse()
    return [{
      id: mail.id,
      fromName: mail.fromName,
      fromEmail: mail.fromEmail,
      toList: mail.toList,
      ccList: mail.ccList,
      sentAt: mail.sentAt,
      outgoing: false,
      seen: mail.seen !== false,
      bodyHtml: mail.bodyHtml,
      bodyText: mail.bodyText,
      attachments: mail.attachments || [],
    }]
  }, [mail])

  // Mở thư là gập sẵn mọi thư cũ, chỉ chừa thư mới nhất. Chỉ chạy khi đổi
  // sang thư khác — nạp lại cùng một thư không được gập lại những gì người
  // dùng vừa mở.
  useEffect(() => {
    const list = Array.isArray(mail?.thread) ? mail.thread : []
    setCollapsed(new Set(list.slice(0, -1).map(it => it.id)))
    setReplyTo(null)
  }, [mail?.id])

  const foldable = thread.length > 1
  const folded = useMemo(
    () => foldable && thread.slice(1).every(it => collapsed.has(it.id)),
    [foldable, thread, collapsed],
  )

  const toggleOne = useCallback(id => setCollapsed(prev => {
    const next = new Set(prev)
    if (next.has(id)) next.delete(id); else next.add(id)
    return next
  }), [])

  const toggleAll = useCallback(() => {
    setCollapsed(folded ? new Set() : new Set(thread.slice(1).map(it => it.id)))
  }, [folded, thread])

  /** Ô trả lời vừa hiện ra thì kéo luôn vào tầm mắt, khỏi phải tự cuộn tìm. */
  const scrollHere = useCallback(node => {
    if (node) node.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [])

  // Phím tắt J / K cho người quen lướt thư bằng bàn phím. Bỏ qua khi con trỏ
  // đang ở trong ô nhập và khi đang giữ phím tổ hợp. Hai hàm điều hướng đổi
  // danh tính mỗi lần vẽ lại nên giữ qua ref, khỏi gỡ rồi gắn lại listener
  // liên tục.
  const navRef = useRef({})
  navRef.current = { onPrev, onNext, hasPrev, hasNext }

  useEffect(() => {
    const onKey = e => {
      if (e.ctrlKey || e.metaKey || e.altKey) return
      const el = document.activeElement
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)) return
      const nav = navRef.current
      const k = e.key.toLowerCase()
      if (k === 'j' && nav.hasNext) { e.preventDefault(); nav.onNext?.() }
      if (k === 'k' && nav.hasPrev) { e.preventDefault(); nav.onPrev?.() }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  if (loading || !mail) {
    return (
      <div className="h-full flex flex-col">
        <BackBar onBack={onBack} onPrev={onPrev} onNext={onNext}
          hasPrev={hasPrev} hasNext={hasNext} position={position} />
        <div className="flex-1 flex items-center justify-center text-sm text-gray-400">
          {loading ? 'Đang mở thư…' : 'Chưa chọn thư'}
        </div>
      </div>
    )
  }

  return (
    <div className="h-full flex flex-col min-h-0">
      <BackBar onBack={onBack} onPrev={onPrev} onNext={onNext}
        hasPrev={hasPrev} hasNext={hasNext} position={position}
        right={
          <div className="flex items-center gap-1.5">
            {foldable && (
              <button type="button" onClick={toggleAll}
                title={folded ? 'Mở lại tất cả thư trong chuỗi' : 'Chỉ mở thư mới nhất'}
                className="px-2.5 py-1.5 rounded-lg text-xs font-semibold text-gray-600 hover:bg-gray-100">
                {folded ? '🔽 Mở hết' : '🔼 Thu gọn hết'}
              </button>
            )}
            {onAssignBox && (
              <>
                {mail.boxName && (
                  <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg
                    bg-violet-100 text-violet-700 text-[11px] font-bold">
                    📂 {mail.boxName}
                    <button type="button" title="Gỡ khỏi hộp"
                      onClick={() => onAssignBox(null)}
                      className="text-violet-500 hover:text-rose-600 font-bold">×</button>
                  </span>
                )}
                <BoxPicker
                  boxes={boxes}
                  currentBoxId={mail.boxId}
                  onAssign={onAssignBox}
                  label={mail.boxName ? '📂 Đổi hộp' : '📂 Xếp vào hộp'}
                  title="Xếp thư này vào hộp"
                  className="px-2.5 py-1.5 rounded-lg text-xs font-semibold text-gray-600 hover:bg-gray-100" />
              </>
            )}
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

      <div className="flex-1 min-h-0 overflow-auto space-y-3">
        <div className="bg-white border border-gray-200 rounded-2xl px-4 py-3 sm:px-5
          flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <h1 className="text-lg sm:text-xl font-bold text-gray-900 leading-snug break-words">
              {mail.subject || '(Không có tiêu đề)'}
            </h1>
            <div className="mt-1 flex items-center gap-2 flex-wrap">
              <span className="px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-700 text-[11px] font-bold">
                {mail.accountLabel}
              </span>
              <span className="text-[12px] text-gray-500 font-mono break-all">{mail.accountEmail}</span>
            </div>
          </div>

          <div className="shrink-0 flex items-center gap-2">
            {thread.length > 1 && (
              <span className="px-2 py-1 rounded-full bg-blue-50 text-blue-700 text-[11px] font-bold">
                💬 {thread.length} thư
              </span>
            )}
            <button type="button" onClick={() => setInfoOpen(true)}
              className="px-2.5 py-1.5 rounded-lg text-[11px] font-semibold text-blue-700
                bg-blue-50 hover:bg-blue-100 whitespace-nowrap">
              Chi tiết thư
            </button>
          </div>
        </div>

        {thread.map((item, i) => (
          <Fragment key={item.id}>
            <ThreadCard item={item} index={i} total={thread.length}
              collapsed={collapsed.has(item.id) && thread.length > 1}
              onToggle={() => toggleOne(item.id)}
              onOpenFile={onOpenFile}
              onReply={(src, all) => setReplyTo({ mode: all ? 'replyAll' : 'reply', source: src })}
              accountEmail={mail.accountEmail}
              subject={mail.subject} />

            {replyTo?.source?.id === item.id && (
              <div ref={scrollHere}
                className="bg-white border-2 border-blue-300 rounded-2xl px-4 py-3 shadow-sm">
                <MailComposer
                  key={`${replyTo.mode}-${item.id}`}
                  inline
                  mode={replyTo.mode}
                  source={replyTo.source}
                  accounts={accounts}
                  defaultAccount={defaultAccount || mail.accountEmail}
                  onCancel={() => setReplyTo(null)}
                  onSent={() => { setReplyTo(null); onSent?.() }}
                />
              </div>
            )}
          </Fragment>
        ))}
      </div>

      {infoOpen && (
        <Modal open onClose={() => setInfoOpen(false)} title="Chi tiết thư" size="lg" closeOnBackdrop>
          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2 text-[13px]">
            <Row label="Tiêu đề" value={mail.subject} />
            <Row label="Từ" value={senderFull(mail.fromName, mail.fromEmail)} mono />
            <Row label="Đến" value={mail.toList} mono />
            <Row label="Cc" value={mail.ccList} mono />
            <Row label="Bcc" value={mail.bccList} mono />
            <Row label="Thời gian" value={fmtFull(mail.sentAt)} mono />
            <Row label="Hộp nhận" value={`${mail.accountLabel} · ${mail.accountEmail}`} mono />
            <Row label="Số thư" value={`${thread.length} thư trong chuỗi`} />
            <Row label="Mã hóa" value={mail.encryption} />
            <Row label="Bảo mật" value={mail.security} />
            <Row label="Xác thực" value={mail.authentication} />
          </dl>
        </Modal>
      )}
    </div>
  )
}

function previewOf(item) {
  const src = item.bodyText
    || (item.bodyHtml || '')
      .replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<[^>]*>/g, ' ')
  return src.replace(/&nbsp;/g, ' ').replace(/&[a-z]+;/gi, ' ')
    .replace(/\s+/g, ' ').trim().slice(0, 160)
}

function ThreadCard({ item, index, total, collapsed, onToggle, onOpenFile, onReply,
  accountEmail, subject }) {
  const frameRef = useRef(null)
  const dark = useIsDark()
  const [plain, setPlain] = useState(false)
  const [showQuote, setShowQuote] = useState(false)
  const html = useMemo(() => absolutize(item.bodyHtml), [item.bodyHtml])
  const cut = useMemo(() => splitQuoted(html), [html])
  const cutText = useMemo(() => splitQuotedText(item.bodyText), [item.bodyText])
  const body = cut.hasQuote && !showQuote ? cut.main : cut.full
  const inverted = dark && !plain
  const doc = useMemo(
    () => withCss(body, inverted ? COMPACT_CSS + DARK_CSS : COMPACT_CSS),
    [body, inverted],
  )
  const files = item.attachments || []
  const preview = useMemo(() => previewOf(item), [item])
  // Trạng thái lúc mở chuỗi: mở xong BE đánh dấu cả chuỗi đã đọc, nhưng dữ
  // liệu chi tiết đã lấy trước đó nên vẫn biết thư nào vừa nãy còn chưa đọc.
  const unread = item.seen === false

  useEffect(() => {
    if (collapsed) return
    const el = frameRef.current
    if (!el || !doc) return
    let observer = null

    /**
     * Đo chiều cao THẬT của nội dung. Không dùng scrollHeight của tài liệu:
     * nó không bao giờ nhỏ hơn chính khung iframe, nên thu gọn phần trích dẫn
     * xong vẫn ra con số cũ. Cũng không ép khung về 0 rồi đo lại — làm vậy
     * trang bị hụt chiều cao trong một nhịp, trình duyệt kéo thanh cuộn về
     * trên, nhìn như không cuộn xuống được.
     *
     * Range bọc toàn bộ nội dung <body> cho ra khung bao của chính nội dung,
     * không bị khung iframe kéo dãn.
     */
    const measure = (inner) => {
      try {
        const range = inner.createRange()
        range.selectNodeContents(inner.body)
        const bottom = range.getBoundingClientRect().bottom
        const mb = parseFloat(inner.defaultView.getComputedStyle(inner.body).marginBottom) || 0
        const h = Math.ceil(bottom + mb)
        if (h > 0) return h
      } catch (_) { }
      return inner.body?.scrollHeight || 0
    }

    const fit = () => {
      try {
        const inner = el.contentDocument
        if (!inner?.body) return
        const want = Math.min((measure(inner) || 120) + 8, 40000)
        const cur = parseFloat(el.style.height) || 0
        if (Math.abs(cur - want) > 2) el.style.height = want + 'px'
      } catch (_) { }
    }

    const onLoad = () => {
      if (inverted) {
        try { clearWhiteBackgrounds(el.contentDocument) } catch (_) { }
      }
      fit()
      try {
        // Theo dõi <body> chứ không phải <html>: <html> cao bằng chính khung
        // iframe nên mỗi lần đặt chiều cao lại kích hoạt một vòng đo mới.
        const target = el.contentDocument?.body
        if (target && typeof ResizeObserver === 'function') {
          observer = new ResizeObserver(fit)
          observer.observe(target)
        }
      } catch (_) { }
    }
    el.addEventListener('load', onLoad)
    const t1 = setTimeout(fit, 150)
    const t2 = setTimeout(fit, 900)
    return () => {
      el.removeEventListener('load', onLoad)
      clearTimeout(t1); clearTimeout(t2)
      if (observer) observer.disconnect()
    }
  }, [item.id, doc, inverted, collapsed])

  const hasQuote = html ? cut.hasQuote : cutText.hasQuote

  return (
    <div className={`border-2 rounded-2xl overflow-hidden
      ${unread ? 'border-l-[6px] border-l-amber-400' : ''}
      ${item.outgoing
        ? 'bg-blue-50/60 border-blue-300'
        : 'bg-white border-gray-200'}`}>

      <div className={`flex items-start gap-3 px-4 py-3 ${collapsed ? '' : 'border-b border-gray-100'}`}>
        {total > 1 && (
          <span className="shrink-0 mt-0.5 text-[10px] font-bold text-gray-400">
            {/* Đánh số theo thời gian: #1 là thư đầu tiên của chuỗi */}
            #{total - index}
          </span>
        )}
        <button type="button" onClick={onToggle}
          title={collapsed ? 'Mở thư này' : 'Thu gọn thư này'}
          className="min-w-0 flex-1 text-left group">
          <div className="text-sm font-semibold text-gray-900 break-words">
            <span className="mr-1 text-gray-400 group-hover:text-blue-600">
              {collapsed ? '▸' : '▾'}
            </span>
            {unread && (
              <span title="Thư này chưa đọc khi bạn mở chuỗi"
                className="mr-1.5 inline-block w-2 h-2 rounded-full bg-amber-500 align-middle" />
            )}
            <span className={`group-hover:text-blue-700 ${unread ? 'font-extrabold' : ''}`}>
              {item.fromName || item.fromEmail}
            </span>
            {item.fromName && (
              <span className="ml-1.5 font-normal text-gray-500 font-mono text-[12px]">
                &lt;{item.fromEmail}&gt;
              </span>
            )}
          </div>
          {collapsed ? (
            <div className="text-[12px] text-gray-500 break-words line-clamp-1">
              {preview || 'đến ' + (item.toList || '—')}
            </div>
          ) : (
            <div className="text-[12px] text-gray-500 break-words">
              đến {item.toList || '—'}
            </div>
          )}
        </button>
        <div className="shrink-0 flex items-center gap-2">
          {files.length > 0 && (
            <span className="text-[11px] text-gray-500">📎 {files.length}</span>
          )}
          {dark && html && !collapsed && (
            <button type="button" onClick={() => setPlain(v => !v)}
              title={plain ? 'Xem theo nền tối' : 'Xem đúng màu gốc của thư'}
              className="px-2 py-0.5 rounded-md text-[11px] font-semibold
                text-gray-600 bg-gray-100 hover:bg-blue-50">
              {plain ? '🌙 Nền tối' : '☀️ Màu gốc'}
            </button>
          )}
          <SentAt ms={item.sentAt} />
        </div>
      </div>

      {/* Trả lời ngay tại thư đang xem: chuỗi dài thì người dùng thường muốn
          đáp lại đúng thư đó chứ không phải thư mới nhất. */}
      {onReply && !collapsed && (
        <div className="px-4 pb-3 pt-1 flex items-center gap-2">
          <button type="button" onClick={() => onReply(replySource(item, accountEmail, subject), false)}
            className="px-3 py-1.5 rounded-lg text-xs font-semibold border border-gray-300
              bg-white text-gray-700 hover:bg-gray-50">
            ↩ Trả lời
          </button>
          <button type="button" onClick={() => onReply(replySource(item, accountEmail, subject), true)}
            className="px-3 py-1.5 rounded-lg text-xs font-semibold border border-gray-300
              bg-white text-gray-700 hover:bg-gray-50">
            ↩↩ Trả lời tất cả
          </button>
        </div>
      )}

      {files.length > 0 && !collapsed && (
        <div className="px-4 py-3 border-b border-dashed border-gray-200">
          <div className="text-[11px] uppercase tracking-wide text-gray-400 mb-2">
            {files.length} tệp đính kèm
          </div>
          <div className="flex flex-wrap gap-2">
            {files.map(a => (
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

      {!collapsed && (
        <div className={`px-4 pt-3 ${hasQuote ? 'pb-0' : 'pb-3'}`}>
          {html ? (
            <iframe
              ref={frameRef}
              title={`Nội dung thư ${item.id}`}
              sandbox="allow-same-origin"
              srcDoc={doc}
              scrolling="no"
              className="w-full block rounded-xl overflow-hidden"
              style={{ border: 0, minHeight: 120, backgroundColor: inverted ? DARK_BG : '#fff' }}
            />
          ) : (
            <pre className="whitespace-pre-wrap break-words text-sm text-gray-800 font-sans">
              {(cutText.hasQuote && !showQuote ? cutText.main : item.bodyText)
                || '(Thư không có nội dung)'}
            </pre>
          )}

          {hasQuote && (
            <div className="flex justify-center" style={{ paddingTop: 10, paddingBottom: 10 }}>
              <button type="button" onClick={() => setShowQuote(v => !v)}
                title={showQuote ? 'Ẩn phần thư cũ được trích lại' : 'Hiện phần thư cũ được trích lại'}
                className="px-3 py-1 rounded-md bg-gray-100 hover:bg-gray-200
                  text-gray-500 text-xs font-bold tracking-widest leading-none">
                {showQuote ? '⌃⌃⌃' : '• • •'}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

/**
 * Giờ gửi; thư trong ngày kèm "… trước" và tự nhảy mỗi 30 giây, khỏi phải
 * tải lại trang mới thấy số đúng.
 */
/** Gói một thư trong chuỗi thành nguồn cho màn soạn thư. */
function replySource(item, accountEmail, subject) {
  return {
    id: item.id,
    accountEmail,
    fromName: item.fromName,
    fromEmail: item.fromEmail,
    toList: item.toList,
    ccList: item.ccList,
    subject: subject,
    sentAt: item.sentAt,
    bodyHtml: item.bodyHtml,
    bodyText: item.bodyText,
  }
}

function SentAt({ ms }) {
  const today = isToday(ms)
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!today) return
    const t = setInterval(() => setNow(Date.now()), 30_000)
    return () => clearInterval(t)
  }, [today])
  return (
    <span className="text-[12px] text-gray-500 font-mono whitespace-nowrap">
      {fmtFull(ms)}
      {today && <span className="ml-1.5 text-gray-400">({fmtAgo(ms, now)})</span>}
    </span>
  )
}

function BackBar({ onBack, onPrev, onNext, hasPrev, hasNext, position, right }) {
  const arrow = 'w-9 h-9 rounded-lg bg-white border border-gray-300 text-gray-700 text-xl leading-none '
    + 'font-semibold shrink-0 flex items-center justify-center hover:bg-gray-50 '
    + 'disabled:opacity-30 disabled:cursor-not-allowed'

  return (
    <div className="shrink-0 flex items-center gap-3 mb-3">
      <button type="button" onClick={onBack}
        className="px-3 py-2 rounded-lg bg-white border border-gray-300 text-gray-700 text-sm
          font-semibold hover:bg-gray-50 shrink-0 flex items-center gap-1.5">
        <span className="text-base leading-none">←</span>
        <span className="hidden sm:inline">Hộp thư</span>
      </button>

      {/* Đi thẳng sang thư kế bên, khỏi lùi ra danh sách rồi bấm lại */}
      {onPrev && (
        <div className="flex items-center gap-1 shrink-0">
          <button type="button" onClick={onPrev} disabled={!hasPrev}
            title="Thư trước (phím K)" className={arrow}>‹</button>
          <button type="button" onClick={onNext} disabled={!hasNext}
            title="Thư sau (phím J)" className={arrow}>›</button>
          {position && (
            <span className="ml-1 text-[11px] font-semibold text-gray-400 tabular-nums">{position}</span>
          )}
        </div>
      )}

      <div className="flex-1" />
      {right}
    </div>
  )
}

function Row({ label, value, mono }) {
  if (!value) return null
  return (
    <div className="flex gap-2 min-w-0">
      <dt className="shrink-0 w-24 text-gray-400">{label}</dt>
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
