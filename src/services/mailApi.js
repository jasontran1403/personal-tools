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
