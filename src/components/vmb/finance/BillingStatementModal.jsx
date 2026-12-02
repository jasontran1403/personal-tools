// src/components/vmb/finance/BillingStatementModal.jsx
import { useMemo, useState } from 'react'
import toast from 'react-hot-toast'
import Modal from '../../common/Modal'
import { numberToWordsVi, numberToWordsEn } from '../../../lib/numberWords'
import { BILLING_BANKS, BILLING_GROUPS, billingDateText } from '../../../lib/billingStatementPdf'

const groupSigned = (v) => {
  const raw = String(v ?? '')
  const neg = raw.trim().startsWith('-')
  const d = raw.replace(/[^0-9]/g, '')
  if (!d) return neg ? '-' : ''
  return (neg ? '-' : '') + d.replace(/\B(?=(\d{3})+(?!\d))/g, '.')
}
const toNumber = (v) => {
  const raw = String(v ?? '').trim()
  const n = Number(raw.replace(/[^0-9]/g, ''))
  if (!Number.isFinite(n)) return 0
  return raw.startsWith('-') ? -n : n
}
const blankRow = (group = BILLING_GROUPS[0]) => ({ group, description: '', amount: '', note: '' })

export default function BillingStatementModal({ onClose }) {
  const [customerName, setCustomerName] = useState('')
  const [customerType, setCustomerType] = useState('company')
  const [bank, setBank] = useState(BILLING_BANKS.company)
  const [rows, setRows] = useState([blankRow()])
  const [busy, setBusy] = useState(false)

  const pickType = (type) => {
    setCustomerType(type)
    setBank(BILLING_BANKS[type])
  }

  const patch = (i, key, value) => setRows(prev =>
    prev.map((r, idx) => (idx === i ? { ...r, [key]: value } : r)))
  const addRow = () => setRows(prev => [...prev, blankRow(prev[prev.length - 1]?.group)])
  const dropRow = (i) => setRows(prev => (prev.length === 1 ? prev : prev.filter((_, idx) => idx !== i)))

  const total = useMemo(() => rows.reduce((s, r) => s + toNumber(r.amount), 0), [rows])

  const submit = async () => {
    if (!customerName.trim()) return toast.error('Chưa nhập tên người nhận phiếu')
    const items = rows
      .filter(r => r.description.trim() || toNumber(r.amount) !== 0)
      .map(r => ({
        group: r.group.trim(),
        description: r.description.trim(),
        amount: toNumber(r.amount),
        note: r.note.trim(),
      }))
    if (items.length === 0) return toast.error('Chưa có khoản thanh toán nào')
    setBusy(true)
    const tid = toast.loading('Đang tạo phiếu báo thu…')
    try {
      const mod = await import('../../../lib/billingStatementPdf')
      await mod.exportBillingStatement({ customerName: customerName.trim(), customerType, items, bank })
      toast.success('Đã tạo phiếu báo thu', { id: tid })
      onClose()
    } catch (e) {
      console.error('[Billing statement]', e)
      toast.error(e?.message || 'Tạo phiếu thất bại', { id: tid })
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal open onClose={onClose} title="Tạo phiếu báo thu" size="xl">
      <div className="space-y-5">
        <div className="text-xs text-gray-500">
          Ngày trên phiếu lấy theo hôm nay: <b>{billingDateText()}</b>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <label className="block">
            <span className="block text-xs font-semibold text-gray-600 mb-1">Kính gửi / To</span>
            <input value={customerName} onChange={e => setCustomerName(e.target.value)}
              placeholder="CÔNG TY TNHH CƠ KHÍ LAM GIANG"
              className="w-full px-3 py-2 rounded-xl border border-gray-300 bg-white text-sm" />
          </label>
          <div>
            <span className="block text-xs font-semibold text-gray-600 mb-1">Tài khoản nhận tiền</span>
            <div className="grid grid-cols-2 gap-2">
              <TypeButton active={customerType === 'individual'} onClick={() => pickType('individual')}
                title="Khách lẻ" sub="Tài khoản cá nhân" />
              <TypeButton active={customerType === 'company'} onClick={() => pickType('company')}
                title="Doanh nghiệp" sub="Tài khoản công ty" />
            </div>
          </div>
        </div>

        <div>
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-semibold text-gray-600">Khoản thanh toán</span>
            <button type="button" onClick={addRow}
              className="px-3 py-1.5 rounded-lg bg-gray-100 text-xs font-semibold text-gray-700 hover:bg-gray-200">
              + Thêm dòng
            </button>
          </div>
          <div className="space-y-2">
            {rows.map((r, i) => (
              <div key={i} className="grid grid-cols-12 gap-2 items-center">
                <GroupPicker value={r.group} onChange={v => patch(i, 'group', v)} />
                <input value={r.description} onChange={e => patch(i, 'description', e.target.value)}
                  placeholder="TNASGN - 3243983275387"
                  className="col-span-4 px-2.5 py-2 rounded-lg border border-gray-300 bg-white text-sm" />
                <input value={r.amount} onChange={e => patch(i, 'amount', groupSigned(e.target.value))}
                  inputMode="text" placeholder="4.266.900"
                  className="col-span-2 px-2.5 py-2 rounded-lg border border-gray-300 bg-white text-sm text-right font-mono" />
                <input value={r.note} onChange={e => patch(i, 'note', e.target.value)}
                  placeholder="ghi chú"
                  className="col-span-2 px-2.5 py-2 rounded-lg border border-gray-300 bg-white text-xs" />
                <button type="button" onClick={() => dropRow(i)} disabled={rows.length === 1}
                  className="col-span-1 py-2 rounded-lg text-sm text-rose-600 hover:bg-rose-50 disabled:opacity-30">
                  ✕
                </button>
              </div>
            ))}
          </div>
          <div className="mt-1 text-[11px] text-gray-500">
            Hoàn vé thì nhập số âm (gõ dấu trừ ở đầu). Các dòng liền nhau cùng nhóm sẽ gộp chung một cụm.
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
          <Field label="Ngân hàng" value={bank.bankName}
            onChange={v => setBank(b => ({ ...b, bankName: v }))} />
          <Field label="Số tài khoản" value={bank.accountNumber}
            onChange={v => setBank(b => ({ ...b, accountNumber: v }))} mono />
          <Field label="Chủ tài khoản" value={bank.accountName}
            onChange={v => setBank(b => ({ ...b, accountName: v }))} />
        </div>

        <div className="rounded-xl bg-gray-50 border border-gray-200 px-4 py-3">
          <div className="flex items-baseline justify-between gap-3">
            <span className="text-xs font-semibold text-gray-600">Tổng giá trị cần thanh toán</span>
            <span className="text-lg font-bold text-gray-900 font-mono">
              {new Intl.NumberFormat('vi-VN').format(total)} VND
            </span>
          </div>
          <div className="mt-1 text-[12px] text-gray-600">{numberToWordsVi(total)}</div>
          <div className="text-[12px] text-gray-500 italic">{numberToWordsEn(total)}</div>
        </div>

        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose}
            className="px-4 py-2 rounded-xl text-sm font-semibold text-gray-600 hover:bg-gray-100">
            Hủy
          </button>
          <button type="button" onClick={submit} disabled={busy}
            className="px-5 py-2 rounded-xl bg-amber-600 text-white text-sm font-semibold
                       hover:bg-amber-700 active:scale-95 transition disabled:opacity-60">
            {busy ? 'Đang tạo…' : '🧾 Tạo PDF'}
          </button>
        </div>
      </div>
    </Modal>
  )
}

/** Ba nhóm quen dùng, vẫn cho tự nhập nhóm khác. */
function GroupPicker({ value, onChange }) {
  const known = BILLING_GROUPS.includes(value)
  return (
    <div className="col-span-3 space-y-1">
      <select value={known ? value : '__other'}
        onChange={e => onChange(e.target.value === '__other' ? '' : e.target.value)}
        className="w-full px-2 py-2 rounded-lg border border-gray-300 bg-white text-xs">
        {BILLING_GROUPS.map(g => <option key={g} value={g}>{g}</option>)}
        <option value="__other">Nhóm khác…</option>
      </select>
      {!known && (
        <input value={value} onChange={e => onChange(e.target.value)} autoFocus
          placeholder="Tên nhóm tự đặt"
          className="w-full px-2 py-1.5 rounded-lg border border-gray-300 bg-white text-xs" />
      )}
    </div>
  )
}

function TypeButton({ active, onClick, title, sub }) {
  return (
    <button type="button" onClick={onClick}
      className={`px-3 py-2 rounded-xl border-2 text-left transition ${active
        ? 'border-amber-400 bg-amber-50'
        : 'border-gray-200 bg-white hover:border-gray-300'}`}>
      <div className="text-sm font-bold text-gray-900">{title}</div>
      <div className="text-[11px] text-gray-500">{sub}</div>
    </button>
  )
}

function Field({ label, value, onChange, mono }) {
  return (
    <label className="block">
      <span className="block text-xs font-semibold text-gray-600 mb-1">{label}</span>
      <input value={value} onChange={e => onChange(e.target.value)}
        className={`w-full px-3 py-2 rounded-xl border border-gray-300 bg-white text-sm ${mono ? 'font-mono' : ''}`} />
    </label>
  )
}
