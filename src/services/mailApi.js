// src/services/mailApi.js
import api from './api'

/**
 * API tab Mail. Toàn bộ nằm dưới /api/tools/vmb/mail nên dùng chung token
 * Tools như các endpoint VMB khác.
 */

// 2026-12-02: mỗi địa chỉ là một hộp thư riêng — thanh chọn cần tên + số thư
export const listMailAccounts = () =>
  api.get('/api/tools/vmb/mail/accounts')

export const listMails = (params = {}) =>
  api.get('/api/tools/vmb/mail', { params })

export const getMail = (id) =>
  api.get(`/api/tools/vmb/mail/${id}`)

export const setMailRead = (id, read) =>
  api.post(`/api/tools/vmb/mail/${id}/read`, { read })

export const getUnreadCount = () =>
  api.get('/api/tools/vmb/mail/unread-count')

export const listBlockedSenders = () =>
  api.get('/api/tools/vmb/mail/blocked')

export const blockSender = (email, displayName) =>
  api.post('/api/tools/vmb/mail/blocked', { email, displayName })

// 2026-12-02: chặn không còn xoá thư cũ — dọn thư là thao tác riêng
export const purgeSenderMails = (email) =>
  api.post('/api/tools/vmb/mail/blocked/purge', { email })

export const unblockSender = (id) =>
  api.delete(`/api/tools/vmb/mail/blocked/${id}`)

export const syncMailNow = () =>
  api.post('/api/tools/vmb/mail/sync')

export const resetMailbox = () =>
  api.post('/api/tools/vmb/mail/reset')

export const backfillMailbox = (days = 30) =>
  api.post('/api/tools/vmb/mail/backfill', null, { params: { days } })

export const getBackfillStatus = () =>
  api.get('/api/tools/vmb/mail/backfill/status')

export const setMailStar = (id, starred) =>
  api.post(`/api/tools/vmb/mail/${id}/star`, { starred })

export const bulkSetRead = (ids, read) =>
  api.post('/api/tools/vmb/mail/bulk/read', { ids, read })

export const bulkSetStar = (ids, starred) =>
  api.post('/api/tools/vmb/mail/bulk/star', { ids, starred })

export const bulkBlockSenders = (ids) =>
  api.post('/api/tools/vmb/mail/bulk/block', { ids })

// ── Hộp phân loại thư (2026-12-03) ───────────────────────────────────
export const listMailBoxes = () =>
  api.get('/api/tools/vmb/mail/boxes')

export const createMailBox = (name) =>
  api.post('/api/tools/vmb/mail/boxes', { name })

export const renameMailBox = (id, name) =>
  api.put(`/api/tools/vmb/mail/boxes/${id}`, { name })

export const deleteMailBox = (id) =>
  api.delete(`/api/tools/vmb/mail/boxes/${id}`)

/** boxId = null → gỡ thư khỏi hộp đang chứa nó */
export const bulkSetBox = (ids, boxId) =>
  api.post('/api/tools/vmb/mail/bulk/box', { ids, boxId })

// ── Soạn và gửi thư (2026-12-03) ─────────────────────────────────────

/**
 * Gửi thư. Dùng multipart vì có đính kèm: phần "payload" là JSON, phần
 * "files" là các tệp. Blob phải mang type application/json thì Spring mới
 * dựng được SendRequest từ nó.
 */
export const sendMail = (payload, files = []) => {
  const form = new FormData()
  form.append('payload', new Blob([JSON.stringify(payload)], { type: 'application/json' }))
  for (const f of files) form.append('files', f)
  return api.post('/api/tools/vmb/mail/send', form)
}

export const getSignature = (account) =>
  api.get('/api/tools/vmb/mail/signature', { params: { account } })

export const saveSignature = (account, html) =>
  api.put('/api/tools/vmb/mail/signature', { account, html })
