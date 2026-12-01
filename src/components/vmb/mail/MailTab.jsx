// src/components/vmb/mail/MailTab.jsx
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import toast from 'react-hot-toast'
import VmbFilePreviewModal from '../VmbFilePreviewModal'
import ConfirmModal from '../../common/ConfirmModal'
import MailDetail from './MailDetail'
import BlockedSendersModal from './BlockedSendersModal'
import { fmtShort, senderFull, senderLabel } from './mailFormat'
import {
  listMails, getMail, setMailRead, blockSender, syncMailNow,
} from '../../../services/mailApi'

const PAGE_SIZE = 50

export default function MailTab({ unread = 0, signal = 0, onUnread }) {
  const [rows, setRows] = useState([])
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [page, setPage] = useState(0)
  const [totalPages, setTotalPages] = useState(1)
  const [total, setTotal] = useState(0)

  const [qInput, setQInput] = useState('')
  const [q, setQ] = useState('')
  const [mode, setMode] = useState('contains')
  const [attachOnly, setAttachOnly] = useState(false)
  const [unreadOnly, setUnreadOnly] = useState(false)
  const [account, setAccount] = useState('')

  const [openId, setOpenId] = useState(null)
  const [detail, setDetail] = useState(null)
  const [detailLoading, setDetailLoading] = useState(false)

  const [preview, setPreview] = useState(null)
  const [blockedOpen, setBlockedOpen] = useState(false)
  const [confirmBlock, setConfirmBlock] = useState(null)
  const [syncing, setSyncing] = useState(false)

  const listRef = useRef(null)
  const scrollMemo = useRef(0)
  const qTimer = useRef(null)

  const params = useMemo(() => ({
    q: q || undefined,
    mode,
    attachOnly,
    unreadOnly,
    account: account || undefined,
  }), [q, mode, attachOnly, unreadOnly, account])

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await listMails({ ...params, page: 0, size: PAGE_SIZE })
      const d = res.data?.data
      setRows(d?.content || [])
      setTotalPages(d?.totalPages || 1)
      setTotal(d?.totalElements || 0)
      setPage(0)
      if (typeof d?.unread === 'number') onUnread?.(d.unread)
      if (listRef.current) listRef.current.scrollTop = 0
    } catch (e) {
      toast.error(e?.response?.data?.message || 'Không tải được hộp thư')
    } finally {
      setLoading(false)
    }
  }, [params, onUnread])

  useEffect(() => { load() }, [load])

  const firstSignal = useRef(true)
  useEffect(() => {
    if (firstSignal.current) { firstSignal.current = false; return }
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signal])

  const loadMore = useCallback(async () => {
    if (loadingMore || loading || page >= totalPages - 1) return
    setLoadingMore(true)
    try {
      const next = page + 1
      const res = await listMails({ ...params, page: next, size: PAGE_SIZE })
      setRows(prev => [...prev, ...(res.data?.data?.content || [])])
      setPage(next)
    } catch (e) {
      toast.error(e?.response?.data?.message || 'Không tải thêm được')
    } finally {
      setLoadingMore(false)
    }
  }, [loadingMore, loading, page, totalPages, params])

  const onScroll = () => {
    const el = listRef.current
    if (el && el.scrollHeight - el.scrollTop - el.clientHeight < 240) loadMore()
  }

  const onSearchChange = (v) => {
    setQInput(v)
    if (qTimer.current) clearTimeout(qTimer.current)
    qTimer.current = setTimeout(() => setQ(v.trim()), 300)
  }

  const openMail = async (row) => {
    scrollMemo.current = listRef.current?.scrollTop || 0
    setOpenId(row.id)
    setDetailLoading(true)
    setDetail(null)
    try {
      const res = await getMail(row.id)
      setDetail(res.data?.data || null)
      if (!row.seen) await markRead(row, true, true)
    } catch (e) {
      toast.error(e?.response?.data?.message || 'Không mở được thư')
      setOpenId(null)
    } finally {
      setDetailLoading(false)
    }
  }

  const closeMail = () => {
    setOpenId(null)
    requestAnimationFrame(() => {
      if (listRef.current) listRef.current.scrollTop = scrollMemo.current
    })
  }

  const markRead = async (row, read, silent = false) => {
    try {
      const res = await setMailRead(row.id, read)
      const u = res.data?.data?.unread
      if (typeof u === 'number') onUnread?.(u)
      setRows(list => list.map(r => (r.id === row.id ? { ...r, seen: read } : r)))
      setDetail(d => (d && d.id === row.id ? { ...d, seen: read } : d))
      if (!silent) toast.success(read ? 'Đã đánh dấu đã đọc' : 'Đã đánh dấu chưa đọc')
    } catch (e) {
      toast.error(e?.response?.data?.message || 'Không đổi được trạng thái')
    }
  }

  const doBlock = async () => {
    const row = confirmBlock
    if (!row) return
    setConfirmBlock(null)
    try {
      const res = await blockSender(row.fromEmail, row.fromName)
      const removed = res.data?.data?.removedCount
      toast.success(`Đã đánh dấu rác ${row.fromEmail}${removed ? ` · xóa ${removed} thư` : ''}`)
      if (openId === row.id) setOpenId(null)
      load()
    } catch (e) {
      toast.error(e?.response?.data?.message || 'Không đánh dấu được')
    }
  }

  const doSync = async () => {
    setSyncing(true)
    try {
      const res = await syncMailNow()
      const added = res.data?.data?.added || 0
      toast.success(added > 0 ? `Đã nhận ${added} thư mới` : 'Không có thư mới')
      if (added > 0) load()
    } catch (e) {
      toast.error(e?.response?.data?.message || 'Đồng bộ thất bại')
    } finally {
      setSyncing(false)
    }
  }

  const accounts = useMemo(() => {
    const seen = new Map()
    rows.forEach(r => { if (r.accountEmail && !seen.has(r.accountEmail)) seen.set(r.accountEmail, r.accountLabel) })
    return [...seen.entries()].map(([email, label]) => ({ email, label }))
  }, [rows])

  return (
    <div className="h-full min-h-0 overflow-hidden">
      <div className="flex h-full w-[200%] transition-transform duration-300 ease-out"
        style={{ transform: openId ? 'translateX(-50%)' : 'translateX(0)' }}>

        <div className="w-1/2 h-full min-w-0 flex flex-col min-h-0">
          <div className="shrink-0 flex items-center gap-2 mb-2 flex-wrap">
            <div className="text-base font-bold text-gray-900 flex items-center gap-2">
              ✉️ Hộp thư
              {unread > 0 && (
                <span className="px-2 py-0.5 rounded-full bg-blue-100 text-blue-700 text-[11px] font-bold">
                  {unread} chưa đọc
                </span>
              )}
            </div>
            <div className="flex-1" />
            <button type="button" onClick={() => setBlockedOpen(true)}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold text-gray-600
                bg-white border border-gray-300 hover:bg-gray-50">
              🚫 Bộ lọc
            </button>
            <button type="button" onClick={doSync} disabled={syncing}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold text-blue-700
                bg-blue-50 hover:bg-blue-100 disabled:opacity-50">
              {syncing ? '⏳ Đang lấy…' : '🔄 Lấy thư mới'}
            </button>
          </div>

          <div className="shrink-0 flex flex-col gap-2 mb-2">
            <input value={qInput} onChange={e => onSearchChange(e.target.value)}
              placeholder="Tìm người gửi, tiêu đề, nội dung…"
              className="w-full px-3.5 py-2 rounded-lg border border-gray-300 bg-white text-sm
                outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-200
                placeholder:text-gray-400" />
            <div className="flex items-center gap-1.5 flex-wrap">
              <Chip active={mode === 'contains'} onClick={() => setMode('contains')}>Có chứa</Chip>
              <Chip active={mode === 'exact'} onClick={() => setMode('exact')}>Chính xác</Chip>
              <span className="w-px h-5 bg-gray-200 mx-1" />
              <Chip active={attachOnly} onClick={() => setAttachOnly(v => !v)}>📎 Có đính kèm</Chip>
              <Chip active={unreadOnly} onClick={() => setUnreadOnly(v => !v)}>Chưa đọc</Chip>
              {accounts.length > 1 && (
                <>
                  <span className="w-px h-5 bg-gray-200 mx-1" />
                  <Chip active={!account} onClick={() => setAccount('')}>Cả hai</Chip>
                  {accounts.map(a => (
                    <Chip key={a.email} active={account === a.email} onClick={() => setAccount(a.email)}>
                      {a.label}
                    </Chip>
                  ))}
                </>
              )}
            </div>
          </div>

          <div ref={listRef} onScroll={onScroll}
            className="flex-1 min-h-0 overflow-auto rounded-2xl border border-gray-200 bg-white">
            {loading ? (
              <div className="py-16 text-center text-sm text-gray-400">Đang tải hộp thư…</div>
            ) : rows.length === 0 ? (
              <div className="py-16 text-center text-sm text-gray-400">
                {q || attachOnly || unreadOnly ? 'Không có thư nào khớp.' : 'Hộp thư trống.'}
              </div>
            ) : (
              <div className="divide-y divide-gray-100">
                {rows.map(r => (
                  <MailRow key={r.id} row={r}
                    onOpen={() => openMail(r)}
                    onToggleRead={() => markRead(r, !r.seen)}
                    onBlock={() => setConfirmBlock(r)} />
                ))}
                {loadingMore && (
                  <div className="py-4 text-center text-xs text-gray-400">Đang tải thêm…</div>
                )}
              </div>
            )}
          </div>

          <div className="shrink-0 pt-1.5 text-[11px] text-gray-500">
            {loading ? 'Đang tải…' : `${rows.length}/${total} thư`}
          </div>
        </div>

        <div className="w-1/2 h-full min-w-0 overflow-hidden">
          {openId && (
            <MailDetail
              mail={detail}
              loading={detailLoading}
              onBack={closeMail}
              onToggleRead={(m, read) => markRead(m, read)}
              onBlock={(m) => setConfirmBlock(m)}
              onOpenFile={(a) => setPreview({ filePath: a.url, fileName: a.fileName })}
            />
          )}
        </div>
      </div>

      {preview && (
        <VmbFilePreviewModal
          open
          onClose={() => setPreview(null)}
          filePath={preview.filePath}
          fileName={preview.fileName}
        />
      )}

      {blockedOpen && (
        <BlockedSendersModal onClose={() => setBlockedOpen(false)} onChanged={load} />
      )}

      {confirmBlock && (
        <ConfirmModal
          open
          title="Đánh dấu rác"
          message={`Không lưu thư từ "${confirmBlock.fromEmail}" nữa? Các thư đã lưu của địa chỉ này cũng bị xóa khỏi hệ thống.`}
          confirmLabel="Đánh dấu rác"
          danger
          onConfirm={doBlock}
          onCancel={() => setConfirmBlock(null)}
        />
      )}
    </div>
  )
}

function MailRow({ row, onOpen, onToggleRead, onBlock }) {
  const unseen = !row.seen
  return (
    <div className={`group flex items-center gap-3 px-3 py-2.5 cursor-pointer
      ${unseen ? 'bg-blue-50/40' : 'bg-white'} hover:bg-blue-50/70`}
      onClick={onOpen}>

      <span className={`shrink-0 w-2 h-2 rounded-full ${unseen ? 'bg-blue-600' : 'bg-gray-200'}`} />

      <div className="shrink-0 w-[190px] sm:w-[230px] min-w-0 flex items-center gap-1.5"
        title={`${row.accountLabel} · ${senderFull(row.fromName, row.fromEmail)}`}>
        <span className="shrink-0 px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 text-[10px] font-bold">
          {row.accountLabel}
        </span>
        <span className={`truncate text-sm ${unseen ? 'font-bold text-gray-900' : 'text-gray-700'}`}>
          {senderLabel(row.fromName, row.fromEmail)}
        </span>
      </div>

      <div className="flex-1 min-w-0">
        <div className={`truncate text-sm ${unseen ? 'font-semibold text-gray-900' : 'text-gray-700'}`}>
          {row.hasAttachment && <span className="mr-1">📎</span>}
          {row.subject || '(Không có tiêu đề)'}
          {row.snippet && (
            <span className="ml-2 font-normal text-gray-400">— {row.snippet}</span>
          )}
        </div>
      </div>

      <div className="shrink-0 flex items-center gap-1">
        <button type="button" title={row.seen ? 'Đánh dấu chưa đọc' : 'Đánh dấu đã đọc'}
          onClick={e => { e.stopPropagation(); onToggleRead() }}
          className="hidden group-hover:flex w-7 h-7 rounded-lg items-center justify-center
            text-gray-500 hover:bg-gray-100 text-xs">
          {row.seen ? '📩' : '📭'}
        </button>
        <button type="button" title="Đánh dấu rác — không lưu thư từ địa chỉ này nữa"
          onClick={e => { e.stopPropagation(); onBlock() }}
          className="hidden group-hover:flex w-7 h-7 rounded-lg items-center justify-center
            text-rose-600 hover:bg-rose-50 text-xs">
          🚫
        </button>
        <span className="w-12 text-right text-[11px] text-gray-500 font-mono">
          {fmtShort(row.sentAt)}
        </span>
      </div>
    </div>
  )
}

function Chip({ active, onClick, children }) {
  return (
    <button type="button" onClick={onClick}
      className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition
        ${active
          ? 'bg-blue-600 text-white border-blue-600'
          : 'bg-white text-gray-600 border-gray-300 hover:bg-gray-50'}`}>
      {children}
    </button>
  )
}