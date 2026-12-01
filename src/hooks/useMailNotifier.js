// src/hooks/useMailNotifier.js
import { useCallback, useEffect, useRef, useState } from 'react'
import { Client } from '@stomp/stompjs'
import { getUnreadCount } from '../services/mailApi'

/**
 * Theo dõi thư chưa đọc cho toàn trang /vmb.
 *
 * Chạy ở VmbPage (không phải trong tab Mail) nên vẫn nhận thông báo kể cả khi
 * người dùng đang đứng ở tab khác. Khi có thư mới:
 *   • badge số trên tab Mail tăng
 *   • tiêu đề trang thành "(3) …" — thấy được ngay trên thanh tab trình duyệt
 *     dù người dùng đang mở tab web khác
 *
 * Kết nối STOMP thẳng tới /ws-native (endpoint không SockJS mà BE đã mở sẵn),
 * nên chỉ cần 1 dependency: npm i @stomp/stompjs
 */
const TOPIC = '/topic/vmb/mail'

function wsUrl() {
  const base = import.meta.env.VITE_API_URL || 'http://localhost:9009'
  return base.replace(/^http/, 'ws').replace(/\/+$/, '') + '/ws-native'
}

export default function useMailNotifier() {
  const [unread, setUnread] = useState(0)
  const [signal, setSignal] = useState(0)
  const baseTitle = useRef(typeof document !== 'undefined' ? document.title : '')

  useEffect(() => {
    let cancel = false
    getUnreadCount()
      .then(res => { if (!cancel) setUnread(Number(res.data?.data?.unread) || 0) })
      .catch(() => {})
    return () => { cancel = true }
  }, [])

  useEffect(() => {
    if (typeof document === 'undefined') return
    document.title = unread > 0 ? `(${unread}) ${baseTitle.current}` : baseTitle.current
  }, [unread])

  useEffect(() => {
    const client = new Client({
      brokerURL: wsUrl(),
      reconnectDelay: 5000,
      heartbeatIncoming: 10000,
      heartbeatOutgoing: 10000,
      onConnect: () => {
        client.subscribe(TOPIC, frame => {
          try {
            const body = JSON.parse(frame.body || '{}')
            if (typeof body.unread === 'number') setUnread(body.unread)
            setSignal(x => x + 1)
          } catch (_) {
            setSignal(x => x + 1)
          }
        })
      },
    })
    client.activate()
    return () => { client.deactivate() }
  }, [])

  const refreshUnread = useCallback(async () => {
    try {
      const res = await getUnreadCount()
      setUnread(Number(res.data?.data?.unread) || 0)
    } catch (_) { /* im lặng */ }
  }, [])

  return { unread, setUnread, signal, refreshUnread }
}