// src/components/vmb/calendar/lunar.js
const PI = Math.PI
const TZ = 7

export const CAN = ['Giáp', 'Ất', 'Bính', 'Đinh', 'Mậu', 'Kỷ', 'Canh', 'Tân', 'Nhâm', 'Quý']
export const CHI = ['Tý', 'Sửu', 'Dần', 'Mão', 'Thìn', 'Tỵ', 'Ngọ', 'Mùi', 'Thân', 'Dậu', 'Tuất', 'Hợi']

export const TIET_KHI = [
  'Xuân phân', 'Thanh minh', 'Cốc vũ', 'Lập hạ', 'Tiểu mãn', 'Mang chủng',
  'Hạ chí', 'Tiểu thứ', 'Đại thứ', 'Lập thu', 'Xử thứ', 'Bạch lộ',
  'Thu phân', 'Hàn lộ', 'Sương giáng', 'Lập đông', 'Tiểu tuyết', 'Đại tuyết',
  'Đông chí', 'Tiểu hàn', 'Đại hàn', 'Lập xuân', 'Vũ thủy', 'Kinh trập',
]

const GIO_HOANG_DAO = [
  '110100101100', '001101001011', '110011010010',
  '101100110100', '001011001101', '010010110011',
]

const GIO_RANGE = [
  '23:00 – 01:00', '01:00 – 03:00', '03:00 – 05:00', '05:00 – 07:00',
  '07:00 – 09:00', '09:00 – 11:00', '11:00 – 13:00', '13:00 – 15:00',
  '15:00 – 17:00', '17:00 – 19:00', '19:00 – 21:00', '21:00 – 23:00',
]

export function jdFromDate(dd, mm, yy) {
  const a = Math.floor((14 - mm) / 12)
  const y = yy + 4800 - a
  const m = mm + 12 * a - 3
  let jd = dd + Math.floor((153 * m + 2) / 5) + 365 * y
    + Math.floor(y / 4) - Math.floor(y / 100) + Math.floor(y / 400) - 32045
  if (jd < 2299161) {
    jd = dd + Math.floor((153 * m + 2) / 5) + 365 * y + Math.floor(y / 4) - 32083
  }
  return jd
}

export function jdToDate(jd) {
  let a, b, c
  if (jd > 2299160) {
    a = jd + 32044
    b = Math.floor((4 * a + 3) / 146097)
    c = a - Math.floor((b * 146097) / 4)
  } else {
    b = 0
    c = jd + 32082
  }
  const d = Math.floor((4 * c + 3) / 1461)
  const e = c - Math.floor((1461 * d) / 4)
  const m = Math.floor((5 * e + 2) / 153)
  return {
    day: e - Math.floor((153 * m + 2) / 5) + 1,
    month: m + 3 - 12 * Math.floor(m / 10),
    year: b * 100 + d - 4800 + Math.floor(m / 10),
  }
}

function newMoon(k) {
  const T = k / 1236.85
  const T2 = T * T
  const T3 = T2 * T
  const dr = PI / 180
  let jd1 = 2415020.75933 + 29.53058868 * k + 0.0001178 * T2 - 0.000000155 * T3
  jd1 += 0.00033 * Math.sin((166.56 + 132.87 * T - 0.009173 * T2) * dr)
  const M = 359.2242 + 29.10535608 * k - 0.0000333 * T2 - 0.00000347 * T3
  const Mpr = 306.0253 + 385.81691806 * k + 0.0107306 * T2 + 0.00001236 * T3
  const F = 21.2964 + 390.67050646 * k - 0.0016528 * T2 - 0.00000239 * T3
  let c1 = (0.1734 - 0.000393 * T) * Math.sin(M * dr) + 0.0021 * Math.sin(2 * dr * M)
  c1 = c1 - 0.4068 * Math.sin(Mpr * dr) + 0.0161 * Math.sin(dr * 2 * Mpr)
  c1 = c1 - 0.0004 * Math.sin(dr * 3 * Mpr)
  c1 = c1 + 0.0104 * Math.sin(dr * 2 * F) - 0.0051 * Math.sin(dr * (M + Mpr))
  c1 = c1 - 0.0074 * Math.sin(dr * (M - Mpr)) + 0.0004 * Math.sin(dr * (2 * F + M))
  c1 = c1 - 0.0004 * Math.sin(dr * (2 * F - M)) - 0.0006 * Math.sin(dr * (2 * F + Mpr))
  c1 = c1 + 0.001 * Math.sin(dr * (2 * F - Mpr)) + 0.0005 * Math.sin(dr * (2 * Mpr + M))
  const deltat = T < -11
    ? 0.001 + 0.000839 * T + 0.0002261 * T2 - 0.00000845 * T3 - 0.000000081 * T * T3
    : -0.000278 + 0.000265 * T + 0.000262 * T2
  return jd1 + c1 - deltat
}

function sunLongitudeRad(jdn) {
  const T = (jdn - 2451545.0) / 36525
  const T2 = T * T
  const dr = PI / 180
  const M = 357.5291 + 35999.0503 * T - 0.0001559 * T2 - 0.00000048 * T * T2
  const L0 = 280.46645 + 36000.76983 * T + 0.0003032 * T2
  let dl = (1.9146 - 0.004817 * T - 0.000014 * T2) * Math.sin(dr * M)
  dl += (0.019993 - 0.000101 * T) * Math.sin(dr * 2 * M) + 0.00029 * Math.sin(dr * 3 * M)
  let L = (L0 + dl) * dr
  L -= PI * 2 * Math.floor(L / (PI * 2))
  return L
}

function sunLongitude12(dayNumber) {
  return Math.floor((sunLongitudeRad(dayNumber - 0.5 - TZ / 24) / PI) * 6)
}

export function tietKhiIndex(dayNumber) {
  return Math.floor((sunLongitudeRad(dayNumber - 0.5 - TZ / 24) / PI) * 12)
}

function newMoonDay(k) {
  return Math.floor(newMoon(k) + 0.5 + TZ / 24)
}

function lunarMonth11(yy) {
  const off = jdFromDate(31, 12, yy) - 2415021
  const k = Math.floor(off / 29.530588853)
  let nm = newMoonDay(k)
  if (sunLongitude12(nm) >= 9) nm = newMoonDay(k - 1)
  return nm
}

function leapMonthOffset(a11) {
  const k = Math.floor((a11 - 2415021.076998695) / 29.530588853 + 0.5)
  let last
  let i = 1
  let arc = sunLongitude12(newMoonDay(k + i))
  do {
    last = arc
    i += 1
    arc = sunLongitude12(newMoonDay(k + i))
  } while (arc !== last && i < 14)
  return i - 1
}

export function solarToLunar(dd, mm, yy) {
  const dayNumber = jdFromDate(dd, mm, yy)
  const k = Math.floor((dayNumber - 2415021.076998695) / 29.530588853)
  let monthStart = newMoonDay(k + 1)
  if (monthStart > dayNumber) monthStart = newMoonDay(k)
  let a11 = lunarMonth11(yy)
  let b11 = a11
  let lunarYear
  if (a11 >= monthStart) {
    lunarYear = yy
    a11 = lunarMonth11(yy - 1)
  } else {
    lunarYear = yy + 1
    b11 = lunarMonth11(yy + 1)
  }
  const lunarDay = dayNumber - monthStart + 1
  const diff = Math.floor((monthStart - a11) / 29)
  let leap = false
  let lunarMonth = diff + 11
  if (b11 - a11 > 365) {
    const offset = leapMonthOffset(a11)
    if (diff >= offset) {
      lunarMonth = diff + 10
      if (diff === offset) leap = true
    }
  }
  if (lunarMonth > 12) lunarMonth -= 12
  if (lunarMonth >= 11 && diff < 4) lunarYear -= 1
  return { day: lunarDay, month: lunarMonth, year: lunarYear, leap, jd: dayNumber }
}

export function lunarToSolar(lDay, lMonth, lYear, lLeap = false) {
  let a11, b11
  if (lMonth < 11) {
    a11 = lunarMonth11(lYear - 1)
    b11 = lunarMonth11(lYear)
  } else {
    a11 = lunarMonth11(lYear)
    b11 = lunarMonth11(lYear + 1)
  }
  const k = Math.floor(0.5 + (a11 - 2415021.076998695) / 29.530588853)
  let off = lMonth - 11
  if (off < 0) off += 12
  if (b11 - a11 > 365) {
    const leapOff = leapMonthOffset(a11)
    let leapMonth = leapOff - 2
    if (leapMonth < 0) leapMonth += 12
    if (lLeap && lMonth !== leapMonth) return null
    if (lLeap || off >= leapOff) off += 1
  }
  return jdToDate(newMoonDay(k + off) + lDay - 1)
}

export function canChiNgay(jd) {
  return `${CAN[(jd + 9) % 10]} ${CHI[(jd + 1) % 12]}`
}

export function canChiThang(lMonth, lYear) {
  return `${CAN[(lYear * 12 + lMonth + 3) % 10]} ${CHI[(lMonth + 1) % 12]}`
}

export function canChiNam(lYear) {
  return `${CAN[(lYear + 6) % 10]} ${CHI[(lYear + 8) % 12]}`
}

export function gioHoangDao(jd) {
  const chiDay = (jd + 1) % 12
  const mask = GIO_HOANG_DAO[chiDay % 6]
  const canTy = ((jd - 1) * 2) % 10
  const out = []
  for (let i = 0; i < 12; i += 1) {
    if (mask.charAt(i) === '1') {
      out.push({
        name: `${CAN[(canTy + i) % 10]} ${CHI[i]}`,
        chi: CHI[i],
        range: GIO_RANGE[i],
      })
    }
  }
  return out
}

const LE_DUONG = {
  '1-1': 'Tết Dương lịch',
  '14-2': 'Lễ Tình nhân',
  '27-2': 'Ngày Thầy thuốc Việt Nam',
  '8-3': 'Quốc tế Phụ nự',
  '26-3': 'Thành lập Đoàn TNCS',
  '30-4': 'Giải phóng miền Nam',
  '1-5': 'Quốc tế Lao động',
  '7-5': 'Chiến thắng Điện Biên Phủ',
  '19-5': 'Sinh nhật Chủ tịch Hồ Chí Minh',
  '1-6': 'Quốc tế Thiếu nhi',
  '28-6': 'Ngày Gia đình Việt Nam',
  '27-7': 'Thương binh — Liệt sĩ',
  '19-8': 'Cách mạng tháng Tám',
  '2-9': 'Quốc khánh',
  '10-10': 'Giải phóng Thủ đô',
  '13-10': 'Ngày Doanh nhân Việt Nam',
  '20-10': 'Phụ nự Việt Nam',
  '20-11': 'Nhà giáo Việt Nam',
  '23-11': 'Ngày Di sản Văn hóa',
  '19-12': 'Toàn quốc kháng chiến',
  '22-12': 'Quân đội Nhân dân Việt Nam',
  '24-12': 'Đêm Giáng sinh',
  '25-12': 'Giáng sinh',
}

const LE_AM = {
  '1-1': 'Tết Nguyên Đán',
  '2-1': 'Mùng 2 Tết',
  '3-1': 'Mùng 3 Tết',
  '15-1': 'Tết Nguyên Tiêu',
  '3-3': 'Tết Hàn thực',
  '10-3': 'Giỗ tổ Hùng Vương',
  '15-4': 'Lễ Phật Đản',
  '5-5': 'Tết Đoan Ngọ',
  '15-7': 'Lễ Vu Lan',
  '15-8': 'Tết Trung Thu',
  '9-9': 'Tết Trùng Cửu',
  '10-10': 'Tết Thường Tân',
  '15-10': 'Tết Hạ Nguyên',
  '23-12': 'Ông Công Ông Táo',
}

export function holidaysOf(solar, lunar) {
  const out = []
  const d = LE_DUONG[`${solar.day}-${solar.month}`]
  if (d) out.push({ name: d, kind: 'duong' })
  if (!lunar.leap) {
    const a = LE_AM[`${lunar.day}-${lunar.month}`]
    if (a) out.push({ name: a, kind: 'am' })
    if (lunar.month === 12 && (lunar.day === 29 || lunar.day === 30)) {
      const next = solarToLunar(solar.day + 1, solar.month, solar.year)
      if (next.day === 1 && next.month === 1) out.push({ name: 'Tất niên', kind: 'am' })
    }
  }
  return out
}

export function moonPhase(lunarDay) {
  if (lunarDay === 1) return { icon: '○', label: 'Không trăng (sóc)' }
  if (lunarDay === 15) return { icon: '●', label: 'Trăng tròn (vọng)' }
  if (lunarDay === 8) return { icon: '◐', label: 'Thượng tuần' }
  if (lunarDay === 23) return { icon: '◑', label: 'Hạ tuần' }
  return null
}