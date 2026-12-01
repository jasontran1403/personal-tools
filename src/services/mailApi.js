// src/services/mailApi.js
import api from './api'

/**
 * API tab Mail. Toàn bộ nằm dưới /api/tools/vmb/mail nên dùng chung token
 * Tools như các endpoint VMB khác.
 */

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

export const unblockSender = (id) =>
  api.delete(`/api/tools/vmb/mail/blocked/${id}`)

export const syncMailNow = () =>
  api.post('/api/tools/vmb/mail/sync')