// src/components/vmb/mail/MailTab.jsx
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import toast from 'react-hot-toast'
import VmbFilePreviewModal from '../VmbFilePreviewModal'
import ConfirmModal from '../../common/ConfirmModal'
import MailDetail from './MailDetail'
import MailBoxMenu, { BoxPicker } from './MailBoxMenu'
import MailComposeModal from './MailComposeModal'
import BlockedSendersModal from './BlockedSendersModal'
import DateRangePicker from '../../common/DateRangePicker'
import { fmtFull, senderFull, senderLabel } from './mailFormat'
import {
  listMails, listMailAccounts, getMail, setMailRead, setMailStar, blockSender, syncMailNow, backfillMailbox,
  getBackfillStatus, bulkSetRead, bulkSetStar, bulkBlockSenders, listMailBoxes, createMailBox, renameMailBox, deleteMailBox, bulkSetBox
} from '../../../services/mailApi'

/**
 * Tab Mail — hộp thư gộp của 2 địa chỉ Gmail.
 *
 * ── Bố cục ────────────────────────────────────────────────────────────
 * Danh sách: mỗi dòng là [chọn] [badge hộp nhận] người gửi | tiêu đề | giờ.
 *   - Có tên người gửi  → chỉ hiện tên.
 *   - Không có tên      → hiện địa chỉ rút gọn.
 *   - Rê chuột vào xem đầy đủ "Tên <email>" ở tooltip.
 *
 * Bấm vào dòng → trượt sang trang nội dung; nút ← quay lại ĐÚNG vị trí cuộn
 * trước đó (lưu scrollTop trước khi trượt, trả lại sau khi trượt về).
 *
 * ── Tải dần ───────────────────────────────────────────────────────────
 * Mỗi lượt lấy PAGE_SIZE thư mới nhất. Cuộn tới 80% chiều cao danh sách thì
 * lấy tiếp một lượt nữa và nối vào cuối; hết thư thì dừng.
 *
 * ── Chọn nhiều ────────────────────────────────────────────────────────
 * Ô chọn ở đầu mỗi dòng, ô ở thanh trên cùng chọn/bỏ chọn toàn bộ thư đang
 * tải. Giữ Shift khi bấm để chọn cả dải. Có thư được chọn thì thanh trên
 * đổi thành dãy nút thao tác hàng loạt.
 *
 * ── Sao & rác ─────────────────────────────────────────────────────────
 * Thư gắn sao có nền vàng + icon ⭐. "Đánh dấu rác" đưa địa chỉ vào danh
 * sách chặn dùng chung cho MỌI hộp thư; từ lần đồng bộ sau, hộp nào kéo về
 * gặp địa chỉ đó cũng bỏ qua, không ghi vào DB. Thư đã lưu giữ nguyên — nút
 * "Bộ lọc" mở danh sách đang chặn để bỏ chặn hoặc dọn thư cũ của địa chỉ đó.
 *
 * Theme sáng/tối theo cơ chế chung của dự án (html.dark + darkmode.css) nên
 * chỉ dùng các utility class đã được remap, không dùng màu arbitrary.
 */
const PAGE_SIZE = 200
const SCROLL_TRIGGER = 0.8
const SNIPPET_MAX = 70

function dayStart(iso) { return iso ? new Date(iso + 'T00:00:00').getTime() : null }
function dayEnd(iso) { return iso ? new Date(iso + 'T23:59:59').getTime() : null }

export default function MailTab({ unread = 0, signal = 0, onUnread }) {
  const [rows, setRows] = useState([])
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [page, setPage] = useState(0)
  const [totalPages, setTotalPages] = useState(1)
  const [total, setTotal] = useState(0)

  const [qInput, setQInput] = useState('')
  const [q, setQ] = useState('')
  const [mode, setMode] = useState('contains')     // contains | exact
  const [attachOnly, setAttachOnly] = useState(false)
  const [unreadOnly, setUnreadOnly] = useState(false)
  const [starredOnly, setStarredOnly] = useState(false)
  const [boxes, setBoxes] = useState([])
  const [boxId, setBoxId] = useState(null)        // null = Tất cả
  const [compose, setCompose] = useState(false)   // modal "Thư mới"; trả lời soạn ngay trong chi tiết
  const [account, setAccount] = useState('')
  const [accounts, setAccounts] = useState([])
  const [fromDate, setFromDate] = useState('')
  const [toDate, setToDate] = useState('')

  const [selected, setSelected] = useState(() => new Set())
  const [bulkBusy, setBulkBusy] = useState(false)
  const [confirmBulkBlock, setConfirmBulkBlock] = useState(false)

  const [openId, setOpenId] = useState(null)
  const [detail, setDetail] = useState(null)
  const [detailLoading, setDetailLoading] = useState(false)

  const [preview, setPreview] = useState(null)
  const [blockedOpen, setBlockedOpen] = useState(false)
  const [confirmBlock, setConfirmBlock] = useState(null)
  const [syncing, setSyncing] = useState(false)
  const [confirmRepair, setConfirmRepair] = useState(false)
  const [repairing, setRepairing] = useState(false)
  const [repairProgress, setRepairProgress] = useState('')

  const listRef = useRef(null)
  const scrollMemo = useRef(0)
  const qTimer = useRef(null)
  const anchorRef = useRef(null)
  const pollRef = useRef(null)
  const loadRef = useRef(null)
  const rowsRef = useRef([])
  const openIdRef = useRef(null)
  const reloadDetailRef = useRef(null)

  const params = useMemo(() => ({
    q: q || undefined,
    mode,
    attachOnly,
    unreadOnly,
    starredOnly,
    account: account || undefined,
    fromDate: dayStart(fromDate) || undefined,
    toDate: dayEnd(toDate) || undefined,
    boxId: boxId || undefined,
  }), [q, mode, attachOnly, unreadOnly, starredOnly, account, fromDate, toDate, boxId])

  const load = useCallback(async () => {
    // Chưa biết đang ở hộp nào thì chưa gọi — tránh một lượt tải gộp cả hai
    // hộp rồi bị thay ngay bằng lượt tải của hộp mặc định.
    if (!account) return
    setLoading(true)
    try {
      const res = await listMails({ ...params, page: 0, size: PAGE_SIZE })
      const d = res.data?.data
      setRows(d?.content || [])
      setTotalPages(d?.totalPages || 1)
      setTotal(d?.totalElements || 0)
      setPage(0)
      setSelected(new Set())
      anchorRef.current = null
      // Danh sách luôn thuộc về một hộp thư nên con số trả về là của riêng
      // hộp đó; badge chung trên thanh điều hướng giữ tổng của mọi hộp.
      if (listRef.current) listRef.current.scrollTop = 0
    } catch (e) {
      toast.error(e?.response?.data?.message || 'Không tải được hộp thư')
    } finally {
      setLoading(false)
    }
  }, [params, account])

  /**
   * Nạp lại trang đầu rồi trộn vào danh sách đang có, không bật cờ `loading`.
   * Khác `load()` ở chỗ không xoá danh sách, không nhảy về đầu, không mất
   * các trang đã cuộn thêm và không bỏ các dòng đang tick chọn — bấm "Lấy
   * thư mới" chỉ thấy thư mới chèn lên, phần còn lại đứng yên.
   *
   * Trộn theo `id` của dòng, chính là thư đại diện của chuỗi và không đổi khi
   * chuỗi có thêm thư trả lời: dòng cũ được thay bằng bản mới (giờ, số thư
   * trong chuỗi, trạng thái đã đọc), chuỗi hoàn toàn mới thì thêm vào.
   */
  const refreshSilent = useCallback(async () => {
    if (!account) return 0
    try {
      const res = await listMails({ ...params, page: 0, size: PAGE_SIZE })
      const d = res.data?.data
      const fresh = d?.content || []
      const prev = rowsRef.current
      const known = new Set(prev.map(r => r.id))
      const added = fresh.filter(r => !known.has(r.id)).length

      const byId = new Map(prev.map(r => [r.id, r]))
      for (const r of fresh) byId.set(r.id, r)
      const merged = [...byId.values()].sort(
        (a, b) => (b.sentAt || 0) - (a.sentAt || 0) || (b.id - a.id)
      )
      // Gán thẳng vào ref chứ không đợi vòng vẽ lại: nhịp tự nạp bên dưới so
      // sánh ngay sau lệnh await này.
      rowsRef.current = merged
      setRows(merged)
      setTotal(d?.totalElements || 0)
      setTotalPages(d?.totalPages || 1)
      return added
    } catch (_) {
      return 0
    }
  }, [params, account])

  /**
   * Nạp lại danh sách theo nhịp, không đợi tín hiệu WebSocket.
   *
   * Thư mới về máy chủ đúng giờ nhưng giao diện chỉ biết khi nhận được bản tin
   * đẩy; bản tin ấy rớt là màn hình đứng yên tới lúc bấm tay. Một lần gọi trang
   * đầu mỗi 20 giây rẻ hơn nhiều so với việc ngồi nhìn hộp thư cũ. Tab ẩn thì
   * nghỉ, hiện lại thì nạp ngay.
   */
  useEffect(() => {
    const tick = async () => {
      if (document.visibilityState !== 'visible') return
      const id = openIdRef.current
      const before = id == null ? null : rowsRef.current.find(r => r.id === id)
      await refreshSilent()
      if (id == null) return
      const after = rowsRef.current.find(r => r.id === id)
      // Chuỗi đang mở vừa có thêm thư → nạp lại phần chi tiết luôn
      if (before && after
        && (after.sentAt !== before.sentAt || after.threadCount !== before.threadCount)) {
        reloadDetailRef.current?.()
      }
    }
    const timer = setInterval(tick, 20000)
    document.addEventListener('visibilitychange', tick)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', tick)
    }
  }, [refreshSilent])

  const loadBoxes = useCallback(async () => {
    try {
      const res = await listMailBoxes()
      setBoxes(res.data?.data || [])
    } catch (_) { /* thanh hộp hỏng thì danh sách thư vẫn chạy */ }
  }, [])

  useEffect(() => { loadBoxes() }, [loadBoxes])

  /** Xếp các thư vào hộp, hoặc gỡ ra khi boxId = null. */
  const assignBox = async (ids, toBox) => {
    if (!ids.length) return
    try {
      const res = await bulkSetBox(ids, toBox)
      const name = boxes.find(b => b.id === toBox)?.name
      setRows(list => list.map(r => (ids.includes(r.id)
        ? { ...r, boxId: toBox, boxName: toBox ? name : null }
        : r)))
      setDetail(d => (d && ids.includes(d.id)
        ? { ...d, boxId: toBox, boxName: toBox ? name : null }
        : d))
      // Đang xem một hộp mà gỡ thư ra thì dòng đó phải biến khỏi danh sách
      if (boxId && toBox !== boxId) setRows(list => list.filter(r => !ids.includes(r.id)))
      loadBoxes()
      toast.success(res.data?.message || (toBox ? 'Đã xếp vào hộp' : 'Đã gỡ khỏi hộp'))
    } catch (e) {
      toast.error(e?.response?.data?.message || 'Không xếp được hộp')
    }
  }

  const addBox = async (name) => {
    const res = await createMailBox(name)
    await loadBoxes()
    return res.data?.data
  }

  const editBox = async (id, name) => {
    await renameMailBox(id, name)
    await loadBoxes()
    setRows(list => list.map(r => (r.boxId === id ? { ...r, boxName: name } : r)))
  }

  const removeBox = async (id) => {
    await deleteMailBox(id)
    if (boxId === id) setBoxId(null)
    await loadBoxes()
    setRows(list => list.map(r => (r.boxId === id ? { ...r, boxId: null, boxName: null } : r)))
  }

  const loadAccounts = useCallback(async () => {
    try {
      const res = await listMailAccounts()
      const list = res.data?.data || []
      setAccounts(list)
      // Không có mục "Tất cả" nữa — vào trang là đứng sẵn ở hộp đầu tiên.
      setAccount(cur => (cur && list.some(a => a.email === cur)) ? cur : (list[0]?.email || ''))
    } catch (_) { /* không có hộp nào thì thanh chọn tự ẩn */ }
  }, [])

  /**
   * Nạp lại riêng phần chi tiết của thư đang mở, không chớp màn hình, không
   * đụng tới vị trí cuộn — dùng khi chuỗi đang xem vừa có thêm thư trả lời.
   */
  const reloadDetail = useCallback(async () => {
    const id = openIdRef.current
    if (id == null) return
    try {
      const res = await getMail(id)
      setDetail(res.data?.data || null)
    } catch (_) { /* lượt sau nạp lại */ }
  }, [])

  useEffect(() => { rowsRef.current = rows }, [rows])
  useEffect(() => { openIdRef.current = openId }, [openId])
  useEffect(() => { reloadDetailRef.current = reloadDetail }, [reloadDetail])
  useEffect(() => { load() }, [load])
  // Mỗi lần danh sách đổi (đọc thư, đồng bộ, đánh dấu hàng loạt) thì cập
  // nhật lại con số trên từng hộp thư.
  useEffect(() => { loadAccounts() }, [loadAccounts, rows])
  useEffect(() => { loadRef.current = load }, [load])

  // Vá dữ liệu chạy ở nền hàng phút — hỏi tiến độ mỗi 3 giây cho tới khi xong
  const stopPolling = () => {
    if (pollRef.current) { clearInterval(pollRef.current); pollRef.current = null }
  }

  const startPolling = () => {
    if (pollRef.current) return
    pollRef.current = setInterval(async () => {
      try {
        const d = (await getBackfillStatus()).data?.data || {}
        if (d.running) {
          setRepairProgress(`${d.scanned || 0}/${d.total || 0}`)
          return
        }
        stopPolling()
        setRepairing(false)
        setRepairProgress('')
        toast.success(`Nạp lại xong — ${d.added || 0} thư mới, ${d.updated || 0} thư cập nhật`)
        loadRef.current?.()
      } catch (_) { /* im lặng, lượt sau hỏi lại */ }
    }, 3000)
  }

  // Mở lại trang giữa chừng vẫn thấy tiến độ
  useEffect(() => {
    getBackfillStatus()
      .then(res => {
        if (res.data?.data?.running) { setRepairing(true); startPolling() }
      })
      .catch(() => {})
    return stopPolling
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Có thư mới đẩy về qua WebSocket → chèn thêm, không dựng lại cả danh sách
  const firstSignal = useRef(true)
  useEffect(() => {
    if (firstSignal.current) { firstSignal.current = false; return }
    refreshSilent()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signal])

  const loadMore = useCallback(async () => {
    if (loadingMore || loading || page >= totalPages - 1) return
    setLoadingMore(true)
    try {
      const next = page + 1
      const res = await listMails({ ...params, page: next, size: PAGE_SIZE })
      const more = res.data?.data?.content || []
      setRows(prev => [...prev, ...more])
      setPage(next)
      return more
    } catch (e) {
      toast.error(e?.response?.data?.message || 'Không tải thêm được')
    } finally {
      setLoadingMore(false)
    }
  }, [loadingMore, loading, page, totalPages, params])

  // Cuộn qua 80% chiều cao danh sách thì lấy lượt tiếp theo
  const onScroll = () => {
    const el = listRef.current
    if (!el) return
    if (el.scrollTop + el.clientHeight >= el.scrollHeight * SCROLL_TRIGGER) loadMore()
  }

  const clearSearch = () => {
    if (qTimer.current) clearTimeout(qTimer.current)
    setQInput('')
    setQ('')
  }

  const onSearchChange = (v) => {
    setQInput(v)
    if (qTimer.current) clearTimeout(qTimer.current)
    qTimer.current = setTimeout(() => setQ(v.trim()), 300)
  }

  // ── Chọn nhiều ──────────────────────────────────────────────────

  const allSelected = rows.length > 0 && selected.size === rows.length

  const toggleAll = () => {
    anchorRef.current = null
    setSelected(allSelected ? new Set() : new Set(rows.map(r => r.id)))
  }

  const toggleOne = (row, index, shift) => {
    setSelected(prev => {
      const next = new Set(prev)
      if (shift && anchorRef.current != null) {
        const [a, b] = [anchorRef.current, index].sort((x, y) => x - y)
        const turnOn = !next.has(row.id)
        for (let i = a; i <= b; i++) {
          if (turnOn) next.add(rows[i].id)
          else next.delete(rows[i].id)
        }
      } else if (next.has(row.id)) {
        next.delete(row.id)
      } else {
        next.add(row.id)
      }
      return next
    })
    anchorRef.current = index
  }

  const selectedIds = useMemo(() => [...selected], [selected])

  const doBulkRead = async (read) => {
    if (!selectedIds.length) return
    setBulkBusy(true)
    try {
      const res = await bulkSetRead(selectedIds, read)
      const u = res.data?.data?.unread
      if (typeof u === 'number') onUnread?.(u)
      setRows(list => list.map(r => (selected.has(r.id) ? { ...r, seen: read } : r)))
      setDetail(d => (d && selected.has(d.id) ? { ...d, seen: read } : d))
      toast.success(`Đã đánh dấu ${selectedIds.length} thư ${read ? 'đã đọc' : 'chưa đọc'}`)
      setSelected(new Set())
    } catch (e) {
      toast.error(e?.response?.data?.message || 'Không đổi được trạng thái')
    } finally {
      setBulkBusy(false)
    }
  }

  const doBulkStar = async (starred) => {
    if (!selectedIds.length) return
    setBulkBusy(true)
    try {
      await bulkSetStar(selectedIds, starred)
      setRows(list => list.map(r => (selected.has(r.id) ? { ...r, starred } : r)))
      toast.success(`Đã ${starred ? 'gắn sao' : 'bỏ sao'} ${selectedIds.length} thư`)
      setSelected(new Set())
    } catch (e) {
      toast.error(e?.response?.data?.message || 'Không gắn sao được')
    } finally {
      setBulkBusy(false)
    }
  }

  const doBulkBlock = async () => {
    setConfirmBulkBlock(false)
    if (!selectedIds.length) return
    setBulkBusy(true)
    try {
      const res = await bulkBlockSenders(selectedIds)
      const d = res.data?.data || {}
      toast.success(`Đã chặn ${d.senders || 0} địa chỉ — thư mới từ các địa chỉ này sẽ không được lưu`)
      setSelected(new Set())
      setOpenId(null)
      load()
    } catch (e) {
      toast.error(e?.response?.data?.message || 'Không đánh dấu được')
    } finally {
      setBulkBusy(false)
    }
  }

  // ── Mở / đóng thư ───────────────────────────────────────────────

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

  /**
   * Đi tới thư liền trước / liền sau ngay trong màn chi tiết, khỏi phải lùi ra
   * danh sách rồi bấm vào dòng khác. Tới cuối danh sách đã tải mà còn trang
   * nữa thì nạp thêm rồi mới nhảy.
   */
  const openIndex = openId == null ? -1 : rows.findIndex(r => r.id === openId)
  const hasPrev = openIndex > 0
  const hasNext = openIndex >= 0 && (openIndex < rows.length - 1 || page < totalPages - 1)

  const goPrev = () => { if (hasPrev) openMail(rows[openIndex - 1]) }

  const goNext = async () => {
    if (openIndex < 0) return
    if (openIndex < rows.length - 1) { openMail(rows[openIndex + 1]); return }
    if (page >= totalPages - 1) return
    const more = await loadMore()
    if (more && more.length) openMail(more[0])
  }

  const closeMail = () => {
    setOpenId(null)
    // Trả lại đúng chỗ đang đứng trước khi mở thư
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

  const markStar = async (row, starred) => {
    setRows(list => list.map(r => (r.id === row.id ? { ...r, starred } : r)))
    try {
      await setMailStar(row.id, starred)
    } catch (e) {
      setRows(list => list.map(r => (r.id === row.id ? { ...r, starred: !starred } : r)))
      toast.error(e?.response?.data?.message || 'Không gắn sao được')
    }
  }

  const doBlock = async () => {
    const row = confirmBlock
    if (!row) return
    setConfirmBlock(null)
    try {
      const res = await blockSender(row.fromEmail, row.fromName)
      toast.success(`Đã chặn ${row.fromEmail} — thư đã lưu vẫn giữ, thư mới sẽ không được nhận`)
      if (openId === row.id) setOpenId(null)
      load()
    } catch (e) {
      toast.error(e?.response?.data?.message || 'Không đánh dấu được')
    }
  }

  const doSync = async () => {
    setSyncing(true)
    try {
      // Máy chủ đang bận một lượt khác thì tự chờ rồi gọi lại, chứ không bắt
      // người dùng đứng bấm lại nút.
      let data = {}
      for (let i = 0; i < 4; i++) {
        const res = await syncMailNow()
        data = res.data?.data || {}
        if (!data.skipped) break
        await refreshSilent()
        await new Promise(r => setTimeout(r, 2500))
      }
      const added = data.added || 0
      if (data.skipped) {
        toast('Máy chủ còn đang lấy thư, danh sách đã được làm mới — thử lại sau ít giây')
        return
      }
      const shown = await refreshSilent()
      await reloadDetail()
      if (added > 0) {
        toast.success(shown > 0
          ? `Đã nhận ${added} thư mới`
          : `Đã nhận ${added} thư mới (ở hộp khác hoặc không khớp bộ lọc)`)
      } else {
        toast.success(shown > 0 ? `Đã nhận ${shown} thư mới` : 'Không có thư mới')
      }
    } catch (e) {
      toast.error(e?.response?.data?.message || 'Đồng bộ thất bại')
    } finally {
      setSyncing(false)
    }
  }

  const doRepair = async () => {
    setConfirmRepair(false)
    setRepairing(true)
    try {
      const res = await backfillMailbox(30)
      const d = res.data?.data || {}
      if (d.started || d.busy) {
        toast.success('Đang nạp lại ở nền — nút sẽ hiện tiến độ')
        startPolling()
        return
      }
      setRepairing(false)
      toast.error('Chưa nạp lại được')
    } catch (e) {
      setRepairing(false)
      toast.error(e?.response?.data?.message || 'Nạp lại thất bại')
    }
  }



  return (
    <div className="h-full min-h-0 overflow-hidden">
      <div className="flex h-full w-[200%] transition-transform duration-300 ease-out"
        style={{ transform: openId ? 'translateX(-50%)' : 'translateX(0)' }}>

        {/* ── Nửa trái: danh sách ── */}
        <div className="w-1/2 h-full min-w-0 flex flex-col min-h-0">
          <div className="shrink-0 flex items-center gap-2 mb-2 flex-wrap">
            <div className="text-base font-bold text-gray-900 flex items-center gap-2">
              ✉️ Hộp thư
            </div>

            <button type="button" onClick={() => setCompose(true)}
              className="px-3 py-1.5 rounded-lg text-xs font-bold bg-blue-600 text-white
                hover:bg-blue-700">
              ✍️ Soạn thư
            </button>

            {/* Mỗi địa chỉ là một hộp thư riêng — đổi hộp thì nạp lại danh sách
                của đúng hộp đó, không trộn chung rồi gắn nhãn từng dòng nữa. */}
            {accounts.length > 0 && (
              <div className="inline-flex items-center rounded-xl bg-gray-100 p-1 gap-0.5 overflow-x-auto">
                {accounts.map(a => (
                  <MailboxTab key={a.email} active={account === a.email}
                    onClick={() => setAccount(a.email)}
                    label={a.label} title={a.email} unread={a.unread} />
                ))}
              </div>
            )}
            <div className="flex-1" />
            <button type="button" onClick={() => setBlockedOpen(true)}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold text-gray-600
                bg-white border border-gray-300 hover:bg-gray-50">
              🚫 Bộ lọc
            </button>
            <button type="button" onClick={() => setConfirmRepair(true)} disabled={repairing}
              title="Kéo lại 30 ngày gần nhất, ghi đè nội dung thư cũ, giữ trạng thái đã đọc và sao"
              className="px-3 py-1.5 rounded-lg text-xs font-semibold text-amber-800
                bg-amber-50 hover:bg-amber-100 disabled:opacity-50">
              {repairing ? `⏳ Đang nạp lại ${repairProgress}` : '♻️ Nạp lại'}
            </button>
            <button type="button" onClick={doSync} disabled={syncing}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold text-blue-700
                bg-blue-50 hover:bg-blue-100 disabled:opacity-50">
              {syncing ? '⏳ Đang lấy…' : '🔄 Lấy thư mới'}
            </button>
          </div>

          {/* Thanh tìm kiếm */}
          <div className="shrink-0 flex flex-col gap-2 mb-2">
            <div className="flex items-center gap-2">
              <div className="relative min-w-0" style={{ flex: '7 1 0%' }}>
                <input value={qInput} onChange={e => onSearchChange(e.target.value)}
                  placeholder="Tìm người gửi, tiêu đề, nội dung…"
                  className="w-full pl-3.5 pr-9 py-2 rounded-lg border border-gray-300
                    bg-white text-sm outline-none focus:border-blue-500 focus:ring-2
                    focus:ring-blue-200 placeholder:text-gray-400" />
                {qInput && (
                  <button type="button" onClick={clearSearch} title="Xóa từ khóa"
                    className="absolute right-[10px] top-1/2 -translate-y-1/2 w-5 h-5 rounded
                      flex items-center justify-center text-gray-400 hover:text-rose-600
                      hover:bg-rose-50">
                    ×
                  </button>
                )}
              </div>
              <div className="min-w-0" style={{ flex: '3 1 0%' }}>
                <DateRangePicker value={{ from: fromDate, to: toDate }}
                  onChange={({ from, to }) => { setFromDate(from); setToDate(to) }}
                  placeholder="Tất cả" />
              </div>
            </div>
            <div className="flex items-center gap-1.5 flex-wrap">
              <Chip active={mode === 'contains'} onClick={() => setMode('contains')}>Có chứa</Chip>
              <Chip active={mode === 'exact'} onClick={() => setMode('exact')}>Chính xác</Chip>
              <span className="w-px h-5 bg-gray-200 mx-1" />
              <Chip active={attachOnly} onClick={() => setAttachOnly(v => !v)}>📎 Có đính kèm</Chip>
              <Chip active={unreadOnly} onClick={() => setUnreadOnly(v => !v)}>Chưa đọc</Chip>
              <Chip active={starredOnly} onClick={() => setStarredOnly(v => !v)}>⭐ Có sao</Chip>
              <MailBoxMenu
                boxes={boxes}
                boxId={boxId}
                onPick={setBoxId}
                onCreate={addBox}
                onRename={editBox}
                onDelete={removeBox}
              />
            </div>
          </div>

          {/* Danh sách */}
          <div ref={listRef} onScroll={onScroll}
            className="flex-1 min-h-0 overflow-auto rounded-2xl border border-gray-200 bg-white">

            <div className="sticky top-0 z-10 flex items-center gap-3 px-3 py-2
              bg-gray-50 border-b border-gray-200">
              <input type="checkbox" className="w-4 h-4 shrink-0 cursor-pointer"
                checked={allSelected} disabled={rows.length === 0}
                onChange={toggleAll}
                title={allSelected ? 'Bỏ chọn tất cả' : 'Chọn tất cả thư đang tải'} />

              {selected.size === 0 ? (
                <span className="text-[11px] text-gray-500">
                  {rows.length > 0 ? 'Chọn tất cả thư đang tải' : 'Không có thư'}
                </span>
              ) : (
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-[11px] font-bold text-gray-700">
                    Đã chọn {selected.size}
                  </span>
                  <BulkBtn onClick={() => doBulkRead(true)} disabled={bulkBusy}>📩 Đã đọc</BulkBtn>
                  <BulkBtn onClick={() => doBulkRead(false)} disabled={bulkBusy}>📭 Chưa đọc</BulkBtn>
                  <BulkBtn onClick={() => doBulkStar(true)} disabled={bulkBusy} tone="amber">⭐ Gắn sao</BulkBtn>
                  <BulkBtn onClick={() => doBulkStar(false)} disabled={bulkBusy} tone="amber">☆ Bỏ sao</BulkBtn>
                  <BulkBtn onClick={() => setConfirmBulkBlock(true)} disabled={bulkBusy} tone="rose">
                    🚫 Đánh dấu rác
                  </BulkBtn>
                  <BulkBtn onClick={() => setSelected(new Set())} disabled={bulkBusy}>Bỏ chọn</BulkBtn>
                </div>
              )}
            </div>

            {loading ? (
              <div className="py-16 text-center text-sm text-gray-400">Đang tải hộp thư…</div>
            ) : rows.length === 0 ? (
              <div className="py-16 text-center text-sm text-gray-400">
                {q || attachOnly || unreadOnly || starredOnly || fromDate || toDate
                  ? 'Không có thư nào khớp.' : 'Hộp thư trống.'}
              </div>
            ) : (
              <div className="divide-y divide-gray-100">
                {rows.map((r, i) => (
                  <MailRow key={r.id} row={r}
                    checked={selected.has(r.id)}
                    onCheck={(shift) => toggleOne(r, i, shift)}
                    onOpen={() => openMail(r)}
                    onToggleRead={() => markRead(r, !r.seen)}
                    onToggleStar={() => markStar(r, !r.starred)}
                    onBlock={() => setConfirmBlock(r)}
                    boxes={boxes}
                    onAssignBox={(toBox) => assignBox([r.id], toBox)} />
                ))}
                {loadingMore && (
                  <div className="py-4 text-center text-xs text-gray-400">Đang tải thêm…</div>
                )}
              </div>
            )}
          </div>

          <div className="shrink-0 pt-1.5 text-[11px] text-gray-500">
            {loading
              ? 'Đang tải…'
              : `${rows.length}/${total} thư${page >= totalPages - 1 ? ' · đã tải hết' : ''}`}
          </div>
        </div>

        {/* ── Nửa phải: nội dung thư ── */}
        <div className="w-1/2 h-full min-w-0 overflow-hidden">
          {openId && (
            <MailDetail
              mail={detail}
              loading={detailLoading}
              onBack={closeMail}
              boxes={boxes}
              onAssignBox={(toBox) => assignBox([detail.id], toBox)}
              accounts={accounts}
              defaultAccount={account || accounts[0]?.email || ''}
              onSent={() => { reloadDetail(); refreshSilent() }}
              onPrev={goPrev}
              onNext={goNext}
              hasPrev={hasPrev}
              hasNext={hasNext}
              position={openIndex >= 0 ? `${openIndex + 1}/${total || rows.length}` : ''}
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

      <MailComposeModal
        open={compose}
        mode="new"
        source={null}
        accounts={accounts}
        defaultAccount={account || accounts[0]?.email || ''}
        onClose={() => setCompose(false)}
        onSent={() => { refreshSilent(); reloadDetail() }}
      />

      {confirmRepair && (
        <ConfirmModal
          open
          title="Nạp lại hộp thư"
          message="Kéo lại 30 ngày gần nhất của cả hộp đến và hộp đã gửi, ghi đè nội dung thư đã lưu để lấy đủ chuỗi hội thoại và ảnh trong chữ ký. Trạng thái đã đọc, gắn sao và danh sách chặn giữ nguyên."
          confirmLabel="Nạp lại"
          onConfirm={doRepair}
          onCancel={() => setConfirmRepair(false)}
        />
      )}

      {confirmBulkBlock && (
        <ConfirmModal
          open
          title="Đánh dấu rác hàng loạt"
          message={`Chặn toàn bộ địa chỉ người gửi của ${selected.size} thư đang chọn, ở tất cả các hộp thư? Thư đã lưu vẫn giữ nguyên.`}
          confirmLabel="Đánh dấu rác"
          danger
          onConfirm={doBulkBlock}
          onCancel={() => setConfirmBulkBlock(false)}
        />
      )}

      {confirmBlock && (
        <ConfirmModal
          open
          title="Đánh dấu rác"
          message={`Không lưu thư từ "${confirmBlock.fromEmail}" nữa, ở tất cả các hộp thư? Thư đã lưu vẫn giữ nguyên — muốn dọn thì vào Bộ lọc bấm "Xoá thư đã lưu".`}
          confirmLabel="Đánh dấu rác"
          danger
          onConfirm={doBlock}
          onCancel={() => setConfirmBlock(null)}
        />
      )}
    </div>
  )
}

/**
 * 1 dòng thư: ô chọn, người gửi (kèm badge hộp nhận), tiêu đề, giờ.
 * Thư chưa đọc in đậm + có chấm xanh; thư gắn sao nền vàng + ⭐.
 */
function MailRow({ row, checked, onCheck, onOpen, onToggleRead, onToggleStar, onBlock,
  boxes, onAssignBox }) {
  const unseen = !row.seen
  const files = row.attachmentNames || []
  const snippet = (row.snippet || '').length > SNIPPET_MAX
    ? row.snippet.slice(0, SNIPPET_MAX).trimEnd() + '…'
    : row.snippet

  const tone = checked
    ? 'bg-blue-100 hover:bg-blue-100'
    : row.starred
      ? 'bg-amber-50 hover:bg-amber-100'
      : unseen
        ? 'bg-blue-50/40 hover:bg-blue-50/70'
        : 'bg-white hover:bg-blue-50/70'

  return (
    <div className={`group flex items-start gap-2.5 px-3 py-2.5 cursor-pointer transition-colors ${tone}`}
      onClick={onOpen}>

      <input type="checkbox" checked={checked}
        onClick={e => { e.stopPropagation(); onCheck(e.shiftKey) }}
        onChange={() => {}}
        className="shrink-0 mt-1 w-4 h-4 cursor-pointer" />

      <span className={`shrink-0 mt-1.5 w-2 h-2 rounded-full
        ${unseen ? 'bg-blue-600' : 'bg-gray-200'}`} />

      <button type="button" title={row.starred ? 'Bỏ sao' : 'Gắn sao'}
        onClick={e => { e.stopPropagation(); onToggleStar() }}
        className={`shrink-0 w-6 h-6 rounded flex items-center justify-center text-sm
          ${row.starred ? 'text-amber-800' : 'text-gray-300 hover:text-amber-800'}`}>
        {row.starred ? '⭐' : '☆'}
      </button>

      <div className="shrink-0 w-[290px] sm:w-[330px] min-w-0 flex items-center gap-1.5"
        title={senderFull(row.fromName, row.fromEmail)}>
        <span className={`truncate text-sm ${unseen ? 'font-bold text-gray-900' : 'text-gray-700'}`}>
          {senderLabel(row.fromName, row.fromEmail, 52)}
        </span>
        {/* Số thư trong chuỗi nằm ngay sau tên người gửi, không chen vào phần
            trích nội dung nữa */}
        {row.threadCount > 1 && (
          <span className="shrink-0 px-1.5 py-0.5 rounded-full bg-blue-100 text-blue-700
            text-[10px] font-bold">
            💬 {row.threadCount}
          </span>
        )}
        {row.boxName && (
          <span title={`Đang nằm trong hộp ${row.boxName}`}
            className="shrink-0 max-w-[110px] truncate px-1.5 py-0.5 rounded-full
              bg-violet-100 text-violet-700 text-[10px] font-bold">
            📂 {row.boxName}
          </span>
        )}
      </div>

      <div className="flex-1 min-w-0">
        <div className={`truncate text-sm ${unseen ? 'font-semibold text-gray-900' : 'text-gray-700'}`}>
          {row.hasAttachment && <span className="mr-1">📎</span>}
          {row.subject || '(Không có tiêu đề)'}
          {snippet && (
            <span className="ml-2 font-normal text-gray-400">— {snippet}</span>
          )}
        </div>

        {files.length > 0 && (
          <div className="mt-1 flex flex-wrap gap-1">
            {files.map((name, i) => (
              <span key={`${name}-${i}`} title={name}
                className="max-w-[260px] truncate px-1.5 py-0.5 rounded bg-gray-100
                  text-[10px] text-gray-600 border border-gray-200">
                📎 {name}
              </span>
            ))}
          </div>
        )}
      </div>

      <div className="shrink-0 flex items-center gap-1">
        {row.boxId != null && (
          <button type="button" title={`Gỡ khỏi hộp ${row.boxName || ''}`}
            onClick={e => { e.stopPropagation(); onAssignBox(null) }}
            className="w-7 h-7 rounded-lg flex items-center justify-center text-xs
              text-violet-700 hover:bg-violet-50 opacity-0 group-hover:opacity-100 transition-opacity">
            📂✕
          </button>
        )}
        <BoxPicker
          boxes={boxes}
          currentBoxId={row.boxId}
          onAssign={onAssignBox}
          label="📂"
          title="Xếp thư này vào hộp"
          className="w-7 h-7 rounded-lg flex items-center justify-center text-xs
            text-gray-500 hover:bg-gray-100 opacity-0 group-hover:opacity-100 transition-opacity" />
        <button type="button" title={row.seen ? 'Đánh dấu chưa đọc' : 'Đánh dấu đã đọc'}
          onClick={e => { e.stopPropagation(); onToggleRead() }}
          className="w-7 h-7 rounded-lg flex items-center justify-center text-xs
            text-gray-500 hover:bg-gray-100 opacity-0 group-hover:opacity-100 transition-opacity">
          {row.seen ? '📩' : '📭'}
        </button>
        <button type="button" title="Đánh dấu rác — không lưu thư từ địa chỉ này nữa"
          onClick={e => { e.stopPropagation(); onBlock() }}
          className="w-7 h-7 rounded-lg flex items-center justify-center text-xs
            text-rose-600 hover:bg-rose-50 opacity-0 group-hover:opacity-100 transition-opacity">
          🚫
        </button>
        <span className="w-[132px] text-right text-[11px] text-gray-500 font-mono">
          {fmtFull(row.sentAt)}
        </span>
      </div>
    </div>
  )
}

function BulkBtn({ onClick, disabled, tone, children }) {
  const skin = tone === 'rose'
    ? 'text-rose-700 bg-rose-50 hover:bg-rose-100'
    : tone === 'amber'
      ? 'text-amber-800 bg-amber-50 hover:bg-amber-100'
      : 'text-gray-700 bg-white border border-gray-300 hover:bg-gray-50'
  return (
    <button type="button" onClick={onClick} disabled={disabled}
      className={`px-2 py-1 rounded-lg text-[11px] font-semibold disabled:opacity-50 ${skin}`}>
      {children}
    </button>
  )
}

/** Một hộp thư trong thanh chọn — tên hộp + số thư chưa đọc của riêng nó. */
function MailboxTab({ active, onClick, label, title, unread }) {
  return (
    <button type="button" onClick={onClick} title={title || label}
      className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition
        inline-flex items-center gap-1.5
        ${active ? 'bg-white text-blue-700 shadow-sm' : 'text-gray-600 hover:text-gray-900'}`}>
      {label}
      {unread > 0 && (
        <span className={`px-1.5 rounded-full text-[10px] font-bold
          ${active ? 'bg-blue-100 text-blue-700' : 'bg-gray-200 text-gray-600'}`}>
          {unread}
        </span>
      )}
    </button>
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
