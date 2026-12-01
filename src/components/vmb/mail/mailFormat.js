// src/components/vmb/mail/mailFormat.js

/** Tiện ích hiển thị dùng chung cho tab Mail. */

const pad = n => String(n).padStart(2, '0')

/** "14:05:09 01/12/2026" — định dạng đầy đủ dùng ở trang nội dung thư. */
export function fmtFull(ms) {
  if (!ms) return '—'
  const d = new Date(ms)
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())} `
    + `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`
}

/** Danh sách: hôm nay chỉ cần giờ, khác ngày thì dd/MM, khác năm thì dd/MM/yy. */
export function fmtShort(ms) {
  if (!ms) return ''
  const d = new Date(ms)
  const now = new Date()
  const sameDay = d.getDate() === now.getDate()
    && d.getMonth() === now.getMonth()
    && d.getFullYear() === now.getFullYear()
  if (sameDay) return `${pad(d.getHours())}:${pad(d.getMinutes())}`
  if (d.getFullYear() === now.getFullYear()) return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}`
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${String(d.getFullYear()).slice(-2)}`
}

/**
 * Tên hiển thị của người gửi theo đúng quy ước:
 *   - có tên  → chỉ hiện tên, KHÔNG kèm địa chỉ
 *   - không   → hiện địa chỉ rút gọn cho đủ chỗ (an@rat-dai-ten-mien.com → an@rat-dai…)
 * Thông tin đầy đủ luôn nằm ở tooltip (title).
 */
export function senderLabel(fromName, fromEmail, max = 28) {
  const name = (fromName || '').trim()
  if (name) return name.length <= max ? name : name.slice(0, max - 1) + '…'
  const mail = (fromEmail || '').trim()
  if (mail.length <= max) return mail
  const at = mail.indexOf('@')
  if (at > 0) {
    const local = mail.slice(0, at)
    const domain = mail.slice(at)
    const keep = Math.max(4, max - domain.length - 1)
    if (domain.length < max - 4) return local.slice(0, keep) + '…' + domain
  }
  return mail.slice(0, max - 1) + '…'
}

/** Tooltip: "Tên <email>" hoặc chỉ email nếu không có tên. */
export function senderFull(fromName, fromEmail) {
  const name = (fromName || '').trim()
  return name ? `${name} <${fromEmail}>` : (fromEmail || '')
}

export function fmtSize(bytes) {
  const n = Number(bytes) || 0
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`
  return `${(n / 1024 / 1024).toFixed(1)} MB`
}