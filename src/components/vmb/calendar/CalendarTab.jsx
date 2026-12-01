// src/components/vmb/calendar/CalendarTab.jsx
import { useMemo, useState } from 'react'
import {
  solarToLunar, lunarToSolar, canChiNgay, canChiThang, canChiNam,
  tietKhiIndex, TIET_KHI, gioHoangDao, holidaysOf, moonPhase,
} from './lunar'

const WD_SHORT = ['Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7', 'CN']
const WD_FULL = ['Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy', 'Chủ Nhật']
const MONTHS = ['Tháng 1', 'Tháng 2', 'Tháng 3', 'Tháng 4', 'Tháng 5', 'Tháng 6',
  'Tháng 7', 'Tháng 8', 'Tháng 9', 'Tháng 10', 'Tháng 11', 'Tháng 12']

function todayParts() {
  const d = new Date()
  return { day: d.getDate(), month: d.getMonth() + 1, year: d.getFullYear() }
}

function sameDay(a, b) {
  return a && b && a.day === b.day && a.month === b.month && a.year === b.year
}

function buildMonth(month, year, today) {
  const first = new Date(year, month - 1, 1)
  const offset = (first.getDay() + 6) % 7
  const cells = []
  for (let i = 0; i < 42; i += 1) {
    const d = new Date(year, month - 1, 1 - offset + i)
    const solar = { day: d.getDate(), month: d.getMonth() + 1, year: d.getFullYear() }
    const lunar = solarToLunar(solar.day, solar.month, solar.year)
    cells.push({
      key: `${solar.year}-${solar.month}-${solar.day}`,
      solar,
      lunar,
      weekday: (d.getDay() + 6) % 7,
      inMonth: solar.month === month && solar.year === year,
      isToday: sameDay(solar, today),
      holidays: holidaysOf(solar, lunar),
    })
  }
  return cells
}

export default function CalendarTab() {
  const today = useMemo(todayParts, [])
  const [view, setView] = useState({ month: today.month, year: today.year })
  const [sel, setSel] = useState(today)
  const [convOpen, setConvOpen] = useState(false)
  const [conv, setConv] = useState({ day: '', month: '', year: String(today.year), leap: false })
  const [convOut, setConvOut] = useState(null)

  const cells = useMemo(() => buildMonth(view.month, view.year, today), [view, today])

  const detail = useMemo(() => {
    const lunar = solarToLunar(sel.day, sel.month, sel.year)
    const d = new Date(sel.year, sel.month - 1, sel.day)
    return {
      lunar,
      weekday: (d.getDay() + 6) % 7,
      ngay: canChiNgay(lunar.jd),
      thang: canChiThang(lunar.month, lunar.year),
      nam: canChiNam(lunar.year),
      tiet: TIET_KHI[tietKhiIndex(lunar.jd + 1)],
      gio: gioHoangDao(lunar.jd),
      holidays: holidaysOf(sel, lunar),
      moon: moonPhase(lunar.day),
    }
  }, [sel])

  const shift = (n) => {
    const m = view.month - 1 + n
    setView({ month: ((m % 12) + 12) % 12 + 1, year: view.year + Math.floor(m / 12) })
  }

  const goToday = () => {
    setView({ month: today.month, year: today.year })
    setSel(today)
  }

  const pick = (cell) => {
    setSel(cell.solar)
    if (!cell.inMonth) setView({ month: cell.solar.month, year: cell.solar.year })
  }

  const doConvert = (e) => {
    e.preventDefault()
    const d = Number(conv.day)
    const m = Number(conv.month)
    const y = Number(conv.year)
    if (!d || !m || !y || d < 1 || d > 30 || m < 1 || m > 12) {
      setConvOut({ error: 'Ngày âm không hợp lệ.' })
      return
    }
    const r = lunarToSolar(d, m, y, conv.leap)
    if (!r) {
      setConvOut({ error: `Năm ${y} không có tháng ${m} nhuận.` })
      return
    }
    setConvOut({ solar: r })
  }

  const jumpTo = (solar) => {
    setView({ month: solar.month, year: solar.year })
    setSel(solar)
  }

  return (
    <div className="h-full min-h-0 overflow-auto">
      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_360px] gap-3">

        <div className="rounded-2xl border border-gray-200 bg-white overflow-hidden flex flex-col">
          <div className="shrink-0 flex items-center gap-2 px-3 sm:px-4 py-3 border-b border-gray-100">
            <button type="button" onClick={() => shift(-1)} title="Tháng trước"
              className="w-9 h-9 rounded-xl border border-gray-300 bg-white text-gray-600
                hover:bg-gray-50 flex items-center justify-center text-lg leading-none">
              ‹
            </button>
            <button type="button" onClick={() => shift(1)} title="Tháng sau"
              className="w-9 h-9 rounded-xl border border-gray-300 bg-white text-gray-600
                hover:bg-gray-50 flex items-center justify-center text-lg leading-none">
              ›
            </button>

            <div className="ml-1 min-w-0">
              <div className="text-lg sm:text-xl font-bold text-gray-900 leading-tight truncate">
                {MONTHS[view.month - 1]} {view.year}
              </div>
              <div className="text-[11px] text-gray-500 truncate">
                {monthLunarSpan(view.month, view.year)}
              </div>
            </div>

            <div className="flex-1" />

            <select value={view.month} onChange={e => setView(v => ({ ...v, month: Number(e.target.value) }))}
              className="h-9 px-2 rounded-xl border border-gray-300 bg-white text-sm text-gray-700
                outline-none focus:border-blue-500">
              {MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
            </select>
            <input type="number" value={view.year}
              onChange={e => setView(v => ({ ...v, year: Number(e.target.value) || v.year }))}
              className="h-9 w-20 px-2 rounded-xl border border-gray-300 bg-white text-sm text-gray-700
                outline-none focus:border-blue-500" />
            <button type="button" onClick={goToday}
              className="h-9 px-3 rounded-xl text-xs font-semibold text-blue-700
                bg-blue-50 hover:bg-blue-100 whitespace-nowrap">
              Hôm nay
            </button>
          </div>

          <div className="grid grid-cols-7 border-b border-gray-100 bg-gray-50">
            {WD_SHORT.map((w, i) => (
              <div key={w}
                className={`py-2 text-center text-[11px] font-bold uppercase tracking-wide
                  ${i === 6 ? 'text-rose-700' : 'text-gray-500'}`}>
                {w}
              </div>
            ))}
          </div>

          <div className="grid grid-cols-7">
            {cells.map(cell => (
              <DayCell key={cell.key} cell={cell}
                selected={sameDay(cell.solar, sel)}
                onPick={() => pick(cell)} />
            ))}
          </div>
        </div>

        <div className="space-y-3 min-w-0">
          <DetailCard sel={sel} detail={detail} />

          <div className="rounded-2xl border border-gray-200 bg-white overflow-hidden">
            <button type="button" onClick={() => setConvOpen(v => !v)}
              className="w-full flex items-center gap-2 px-4 py-3 text-left hover:bg-gray-50">
              <span className="text-base">🔄</span>
              <span className="text-sm font-bold text-gray-900 flex-1">Đổi ngày âm sang dương</span>
              <span className="text-gray-400 text-xs">{convOpen ? '▲' : '▼'}</span>
            </button>

            {convOpen && (
              <form onSubmit={doConvert} className="px-4 pb-4 space-y-2 border-t border-gray-100 pt-3">
                <div className="grid grid-cols-3 gap-2">
                  <LabeledInput label="Ngày" value={conv.day}
                    onChange={v => setConv(c => ({ ...c, day: v }))} placeholder="15" />
                  <LabeledInput label="Tháng" value={conv.month}
                    onChange={v => setConv(c => ({ ...c, month: v }))} placeholder="8" />
                  <LabeledInput label="Năm" value={conv.year}
                    onChange={v => setConv(c => ({ ...c, year: v }))} placeholder="2026" />
                </div>
                <label className="flex items-center gap-2 text-xs text-gray-600 select-none">
                  <input type="checkbox" checked={conv.leap}
                    onChange={e => setConv(c => ({ ...c, leap: e.target.checked }))}
                    className="w-4 h-4 rounded border-gray-300" />
                  Tháng nhuận
                </label>
                <button type="submit"
                  className="w-full h-9 rounded-xl text-sm font-semibold text-white bg-blue-600
                    hover:bg-blue-700">
                  Đổi
                </button>

                {convOut?.error && (
                  <div className="rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-xs text-rose-700">
                    {convOut.error}
                  </div>
                )}
                {convOut?.solar && (
                  <button type="button" onClick={() => jumpTo(convOut.solar)}
                    className="w-full rounded-xl bg-emerald-50 border border-emerald-200 px-3 py-2.5
                      text-left hover:bg-emerald-100">
                    <div className="text-[11px] text-emerald-700 font-semibold uppercase tracking-wide">
                      Dương lịch
                    </div>
                    <div className="text-base font-bold text-emerald-800">
                      {pad(convOut.solar.day)}/{pad(convOut.solar.month)}/{convOut.solar.year}
                    </div>
                    <div className="text-[11px] text-emerald-700">Bấm để xem trên lịch</div>
                  </button>
                )}
              </form>
            )}
          </div>

          <div className="rounded-2xl border border-gray-200 bg-white px-4 py-3">
            <div className="text-[11px] font-bold uppercase tracking-wide text-gray-400 mb-2">
              Ngày lễ trong {MONTHS[view.month - 1].toLowerCase()}
            </div>
            <MonthHolidays cells={cells} onPick={jumpTo} selected={sel} />
          </div>
        </div>
      </div>
    </div>
  )
}

function DayCell({ cell, selected, onPick }) {
  const { solar, lunar, weekday, inMonth, isToday, holidays } = cell
  const sunday = weekday === 6
  const hasHoliday = holidays.length > 0
  const moon = moonPhase(lunar.day)

  const tone = selected
    ? 'bg-blue-600 text-white shadow-lg z-10'
    : isToday
      ? 'bg-blue-50 hover:bg-blue-100'
      : hasHoliday && inMonth
        ? 'bg-rose-50 hover:bg-rose-100'
        : 'bg-white hover:bg-gray-50'

  const ring = isToday
    ? (selected ? 'ring-2 ring-inset ring-blue-200' : 'ring-2 ring-inset ring-blue-500')
    : ''

  const cls = [
    'relative border-b border-r border-gray-100 min-h-[68px] sm:min-h-[84px] p-1.5',
    'flex flex-col items-center justify-center gap-0.5',
    'transition-all duration-150 ease-out',
    'focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-400',
    tone,
    ring,
  ].join(' ')

  const numTone = selected
    ? 'text-white'
    : !inMonth
      ? 'text-gray-300'
      : sunday || hasHoliday
        ? 'text-rose-700'
        : 'text-gray-900'

  const lunarTone = selected
    ? 'text-white'
    : !inMonth
      ? 'text-gray-300'
      : lunar.day === 1
        ? 'text-blue-700'
        : 'text-gray-500'

  return (
    <button type="button" onClick={onPick} className={cls}
      title={[isToday ? 'Hôm nay' : null, ...holidays.map(h => h.name)]
        .filter(Boolean).join(' · ') || undefined}>
      {isToday && (
        <span className="absolute top-1.5 right-1.5 flex w-2 h-2">
          <span className={`absolute inline-flex w-full h-full rounded-full opacity-75 animate-ping
            ${selected ? 'bg-white' : 'bg-blue-500'}`} />
          <span className={`relative inline-flex w-2 h-2 rounded-full
            ${selected ? 'bg-white' : 'bg-blue-600'}`} />
        </span>
      )}
      {moon && (
        <span className={`absolute top-1 left-1.5 text-[9px] leading-none
          ${selected ? 'text-white' : 'text-gray-400'}`}>
          {moon.icon}
        </span>
      )}

      <span className={`text-lg sm:text-xl font-bold leading-none ${numTone}`}>
        {solar.day}
      </span>
      <span className={`text-[10px] sm:text-[11px] leading-none font-medium ${lunarTone}`}>
        {lunar.day === 1 ? `${lunar.day}/${lunar.month}${lunar.leap ? 'N' : ''}` : lunar.day}
      </span>

      {hasHoliday && inMonth ? (
        <span className={`hidden sm:block w-full truncate text-center text-[9px] leading-tight
          ${selected ? 'text-white' : 'text-rose-700'}`}>
          {holidays[0].name}
        </span>
      ) : isToday ? (
        <span className={`hidden sm:block text-[9px] leading-tight font-bold uppercase tracking-wide
          ${selected ? 'text-white' : 'text-blue-700'}`}>
          Hôm nay
        </span>
      ) : null}
    </button>
  )
}

function DetailCard({ sel, detail }) {
  const { lunar, weekday, ngay, thang, nam, tiet, gio, holidays, moon } = detail
  return (
    <div className="rounded-2xl border border-gray-200 bg-white overflow-hidden">
      <div className="px-4 py-4 bg-gray-50 border-b border-gray-100 flex items-center gap-4">
        <div className="shrink-0 w-[72px] text-center">
          <div className={`text-4xl font-bold leading-none
            ${weekday === 6 || holidays.length ? 'text-rose-700' : 'text-gray-900'}`}>
            {sel.day}
          </div>
          <div className="mt-1 text-[11px] font-semibold text-gray-500">
            {WD_FULL[weekday]}
          </div>
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-sm font-semibold text-gray-700">
            {pad(sel.day)}/{pad(sel.month)}/{sel.year}
          </div>
          <div className="mt-0.5 text-lg font-bold text-gray-900 leading-tight">
            {lunar.day}/{lunar.month}{lunar.leap ? ' nhuận' : ''} âm lịch
          </div>
          <div className="text-[11px] text-gray-500">Năm {nam}</div>
        </div>
      </div>

      {holidays.length > 0 && (
        <div className="px-4 pt-3 flex flex-wrap gap-1.5">
          {holidays.map(h => (
            <span key={h.name}
              className={`px-2 py-1 rounded-lg text-[11px] font-semibold
                ${h.kind === 'am'
                  ? 'bg-amber-50 text-amber-800'
                  : 'bg-rose-50 text-rose-700'}`}>
              {h.name}
            </span>
          ))}
        </div>
      )}

      <dl className="px-4 py-3 grid grid-cols-1 gap-y-2 text-[13px]">
        <Row label="Ngày" value={ngay} />
        <Row label="Tháng" value={thang} />
        <Row label="Năm" value={nam} />
        <Row label="Tiết khí" value={tiet} />
        {moon && <Row label="Trăng" value={`${moon.icon} ${moon.label}`} />}
      </dl>

      <div className="px-4 pb-4">
        <div className="text-[11px] font-bold uppercase tracking-wide text-gray-400 mb-1.5">
          Giờ hoàng đạo
        </div>
        <div className="flex flex-wrap gap-1.5">
          {gio.map(g => (
            <span key={g.name}
              className="px-2 py-1 rounded-lg bg-emerald-50 border border-emerald-200
                text-[11px] text-emerald-800">
              <span className="font-semibold">{g.chi}</span>
              <span className="ml-1 text-emerald-700">{g.range}</span>
            </span>
          ))}
        </div>
      </div>
    </div>
  )
}

function MonthHolidays({ cells, onPick, selected }) {
  const list = cells.filter(c => c.inMonth && c.holidays.length > 0)
  if (list.length === 0) {
    return <div className="text-xs text-gray-400 py-2">Không có ngày lễ nào.</div>
  }
  return (
    <div className="divide-y divide-gray-100 -mx-1">
      {list.map(c => (
        <button key={c.key} type="button" onClick={() => onPick(c.solar)}
          className={`w-full flex items-center gap-3 px-1 py-2 text-left rounded-lg
            ${sameDay(c.solar, selected) ? 'bg-blue-50' : 'hover:bg-gray-50'}`}>
          <span className="shrink-0 w-9 text-center">
            <span className="block text-sm font-bold text-rose-700 leading-none">{c.solar.day}</span>
            <span className="block text-[9px] text-gray-400">{c.lunar.day}/{c.lunar.month}</span>
          </span>
          <span className="min-w-0 flex-1 text-xs text-gray-700 truncate">
            {c.holidays.map(h => h.name).join(' · ')}
          </span>
        </button>
      ))}
    </div>
  )
}

function Row({ label, value }) {
  return (
    <div className="flex gap-3 min-w-0">
      <dt className="shrink-0 w-16 text-gray-400">{label}</dt>
      <dd className="min-w-0 break-words font-semibold text-gray-800">{value}</dd>
    </div>
  )
}

function LabeledInput({ label, value, onChange, placeholder }) {
  return (
    <label className="block">
      <span className="block text-[10px] font-semibold uppercase tracking-wide text-gray-400 mb-1">
        {label}
      </span>
      <input type="number" value={value} placeholder={placeholder}
        onChange={e => onChange(e.target.value)}
        className="w-full h-9 px-2 rounded-xl border border-gray-300 bg-white text-sm text-gray-700
          outline-none focus:border-blue-500 placeholder:text-gray-400" />
    </label>
  )
}

function monthLunarSpan(month, year) {
  const last = new Date(year, month, 0).getDate()
  const a = solarToLunar(1, month, year)
  const b = solarToLunar(last, month, year)
  const fmt = l => `${l.day}/${l.month}${l.leap ? ' nhuận' : ''}`
  return `Âm lịch ${fmt(a)} — ${fmt(b)} · năm ${canChiNam(b.year)}`
}

function pad(n) {
  return String(n).padStart(2, '0')
}