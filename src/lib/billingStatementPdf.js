// src/lib/billingStatementPdf.js
import { numberToWordsVi, numberToWordsEn } from './numberWords'

export const BILLING_BANKS = {
  individual: {
    bankName: 'Ngân hàng Vietcombank – chi nhánh Biên Hoà',
    accountNumber: '0121000679126',
    accountName: 'Nguyễn Thị Kim Yến',
  },
  company: {
    bankName: 'Ngân hàng TMCP Phát triển Thành phố Hồ Chí Minh',
    accountNumber: '138704070005600',
    accountName: 'CÔNG TY TNHH DU LỊCH 247 CÙNG BAY',
  },
}

export const BILLING_GROUPS = [
  'Vé máy bay / Airline Tickets',
  'Tiền hoàn vé / Air Ticket Refund',
  'Tiền dịch vụ / Service Fee',
]

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December']

function ordinal(d) {
  if (d % 100 >= 11 && d % 100 <= 13) return 'th'
  return ['th', 'st', 'nd', 'rd'][d % 10] || 'th'
}

export function billingDateText(date = new Date()) {
  const d = date.getDate()
  return `${MONTHS[date.getMonth()]} ${String(d).padStart(2, '0')}${ordinal(d)},${date.getFullYear()}`
}

/**
 * Dòng ngày: "nd" của 02nd nhỏ lại và nhấc lên góc trên phải của số ngày,
 * năm viết liền sau dấu phẩy. pdfmake không có superscript nên ghép bằng
 * ba cột sát nhau, cột đuôi lệch lên trên.
 */
function billingDateLine(date) {
  const d = date.getDate()
  const italic = { italics: true, fontSize: 11 }
  return {
    columns: [
      { ...italic, text: `${MONTHS[date.getMonth()]} ${String(d).padStart(2, '0')}`, width: 'auto' },
      { ...italic, text: ordinal(d), fontSize: 7, width: 'auto', margin: [0, -2.5, 0, 0] },
      { ...italic, text: `,${date.getFullYear()}`, width: 'auto' },
      { text: '', width: '*' },
    ],
    columnGap: 0,
    width: '*',
  }
}

function money(n) {
  const v = Math.round(Number(n) || 0)
  const s = new Intl.NumberFormat('vi-VN').format(Math.abs(v))
  return `${v < 0 ? '-' : ''}${s} VND`
}

/** Gom các dòng liên tiếp cùng nhóm thành một cụm, giữ nguyên thứ tự nhập. */
function groupItems(items) {
  const out = []
  for (const it of items) {
    const label = (it.group || '').trim()
    const last = out[out.length - 1]
    if (last && last.label === label) last.items.push(it)
    else out.push({ label, items: [it] })
  }
  return out
}

function particularsCell(groups) {
  const stack = []
  for (const g of groups) {
    if (g.label) stack.push({ text: g.label, bold: true, margin: [0, 2, 0, 0] })
    for (const it of g.items) {
      stack.push({ text: `●  ${it.description || ''}`, margin: [10, 1, 0, 0] })
    }
  }
  return { stack, margin: [4, 3, 4, 5] }
}

function amountsCell(groups) {
  const stack = []
  for (const g of groups) {
    if (g.label) stack.push({ text: ' ', margin: [0, 2, 0, 0] })
    for (const it of g.items) {
      const note = (it.note || '').trim()
      stack.push({
        text: money(it.amount) + (note ? ` (${note})` : ''),
        alignment: 'right',
        margin: [0, 1, 0, 0],
      })
    }
  }
  return { stack, margin: [4, 3, 4, 5] }
}

export function buildBillingStatement({ customerName, customerType, items, bank, date }) {
  const groups = groupItems(items)
  const total = items.reduce((s, it) => s + (Number(it.amount) || 0), 0)
  const individual = customerType === 'individual'
  const acc = bank || BILLING_BANKS[customerType] || BILLING_BANKS.company

  const payLineVi = individual
    ? 'Vui lòng thanh toán bằng tiền mặt hoặc chuyển khoản thông qua một trong các tài khoản của chúng tôi như sau:'
    : 'Vui lòng thanh toán thông qua tài khoản bên dưới đây của chúng tôi như sau:'
  const payLineEn = individual
    ? 'Please make your payment by bank transfer through one of our banks as follow:'
    : 'Please make your payment by bank transfer to our bank accounts listed below:'

  const th = (text, alignment) => ({ text, bold: true, alignment, margin: [4, 4, 4, 4] })

  return {
    pageSize: 'A4',
    pageMargins: [60, 25, 55, 45],
    defaultStyle: { fontSize: 11, lineHeight: 1.15 },
    content: [
      {
        columns: [
          billingDateLine(date),
          {
            width: 'auto',
            alignment: 'right',
            stack: [
              { text: 'PHIẾU BÁO THU', bold: true, fontSize: 13 },
              { text: 'BILLING STATEMENT', bold: true, fontSize: 12, margin: [0, 2, 0, 0] },
            ],
          },
        ],
      },
      {
        text: [{ text: 'Kính gửi/To: ' }, { text: (customerName || '').toUpperCase(), bold: true }],
        margin: [0, 13, 0, 12],
      },
      {
        text: 'Công ty TNHH Du lịch 247 Cùng Bay, trân trọng gửi đến Quý Công ty phiếu báo thu cho '
          + 'các khoản thanh toán như sau:',
        margin: [0, 0, 0, 10],
      },
      {
        text: 'We, 247 Cung Bay Tourist Company, are pleased to submit our billing statement for your '
          + 'payment as follows:',
        italics: true,
        margin: [0, 0, 0, 12],
      },
      {
        table: {
          widths: ['*', 190],
          body: [
            [th('Khoản thanh toán/Particulars'), th('Số tiền/Amount', 'right')],
            [particularsCell(groups), amountsCell(groups)],
          ],
        },
        layout: {
          hLineWidth: () => 1,
          vLineWidth: () => 1,
          hLineColor: () => '#000',
          vLineColor: () => '#000',
        },
      },
      {
        text: [
          { text: 'Tổng giá trị cần thanh toán / Total amount payable: ', bold: true },
          { text: money(total), bold: true },
        ],
        margin: [0, 16, 0, 10],
      },
      {
        text: [
          { text: 'Bằng chữ / In words: ', bold: true },
          { text: numberToWordsVi(total), bold: true },
          { text: ' / ' },
          { text: numberToWordsEn(total), italics: true },
        ],
        margin: [0, 0, 0, 16],
      },
      { text: payLineVi, margin: [0, 0, 0, 8] },
      { text: payLineEn, italics: true, margin: [0, 0, 0, 10] },
      {
        table: {
          widths: ['*', 150, 160],
          body: [
            [th('Ngân hàng/Bank Name'), th('Số tài khoản/Account number'), th('Chủ tài khoản/Account name')],
            [
              { text: acc.bankName, margin: [4, 5, 4, 5] },
              { text: acc.accountNumber, margin: [4, 5, 4, 5] },
              { text: acc.accountName, margin: [4, 5, 4, 5] },
            ],
          ],
        },
        layout: {
          hLineWidth: () => 1,
          vLineWidth: () => 1,
          hLineColor: () => '#000',
          vLineColor: () => '#000',
        },
      },
      {
        text: '247 CUNG BAY TOURIST COMPANY',
        bold: true,
        alignment: 'right',
        margin: [0, 26, 0, 0],
      },
    ],
  }
}

export function billingFileName(customerName, date = new Date()) {
  const slug = (customerName || 'khach-hang')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/đ/gi, 'd')
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase()
  const pad = (x) => String(x).padStart(2, '0')
  return `phieu-bao-thu-${slug}-${pad(date.getDate())}${pad(date.getMonth() + 1)}${date.getFullYear()}.pdf`
}

export async function exportBillingStatement(form) {
  const date = new Date()
  const docDefinition = buildBillingStatement({ ...form, date })

  const pdfMakeMod = await import('pdfmake/build/pdfmake')
  const vfsMod = await import('pdfmake/build/vfs_fonts')
  const pdfMake = pdfMakeMod.default || pdfMakeMod
  pdfMake.vfs =
    vfsMod?.pdfMake?.vfs
    ?? vfsMod?.default?.pdfMake?.vfs
    ?? vfsMod?.default?.vfs
    ?? vfsMod?.vfs
    ?? vfsMod?.default
    ?? vfsMod

  pdfMake.createPdf(docDefinition).download(billingFileName(form.customerName, date))
}
