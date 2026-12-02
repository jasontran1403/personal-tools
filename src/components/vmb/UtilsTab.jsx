// src/components/vmb/UtilsTab.jsx
import { useSearchParams } from 'react-router-dom'
import PdfEditor from './pdf/PdfEditor'
import ImageToPdfScanner from './pdf/ImageToPdfScanner'
import ImageTools from './pdf/ImageTools'
import OfficeWorkspace from '../office/OfficeWorkspace'
import FilesBrowser from '../files/FilesBrowser'

/**
 * Tab "Tiện ích" — 2026-12-01.
 *
 * Gộp 3 tab cũ (Pdf · Office · Tệp) thành MỘT trang, chuyển qua lại bằng
 * tab con ở trên cùng:
 *
 *   🖊️ Sửa PDF   — che thông tin, xoá trang, xuất PDF mới   (PdfEditor)
 *   📸 Scan ảnh   — ảnh chụp → PDF phẳng                      (ImageToPdfScanner)
 *   🎨 Sửa ảnh    — tách nền · ghép nhiều ảnh thành một           (ImageTools)
 *   📊 Office     — mở / sửa xlsx · docx · csv                (OfficeWorkspace)
 *   📁 Tệp        — kho file của hệ thống                     (FilesBrowser)
 *
 * Tab con lưu trong query `?tab=utils&u=<key>` nên F5 không mất chỗ đang đứng,
 * và link cũ (?tab=pdf|office|files) được VmbPage map thẳng vào đây.
 *
 * 3 tiện ích đầu chạy HOÀN TOÀN trong trình duyệt — file không upload lên server.
 */
const SUBS = [
  { key: 'pdf',    icon: '🖊️', label: 'Sửa PDF',  local: true },
  { key: 'scan',   icon: '📸', label: 'Scan ảnh', local: true },
  { key: 'image',  icon: '🎨', label: 'Sửa ảnh',  local: true },
  { key: 'office', icon: '📊', label: 'Office' },
  { key: 'files',  icon: '📁', label: 'Tệp' },
]

export default function UtilsTab({ onNotify }) {
  const [params, setParams] = useSearchParams()
  const raw = params.get('u')
  const sub = SUBS.some(s => s.key === raw) ? raw : 'pdf'
  const current = SUBS.find(s => s.key === sub)

  const setSub = (k) => {
    const next = new URLSearchParams(params)
    next.set('u', k)
    setParams(next, { replace: true })
  }

  return (
    <div className="h-full min-h-0 flex flex-col">
      {/* Tab con */}
      <div className="shrink-0 flex items-center gap-2 flex-wrap mb-2">
        <div className="inline-flex rounded-xl bg-gray-100 p-1 overflow-x-auto no-scrollbar">
          {SUBS.map(s => (
            <button key={s.key} type="button" onClick={() => setSub(s.key)}
              className={`px-3 sm:px-4 py-1.5 text-sm font-semibold rounded-lg whitespace-nowrap transition
                ${s.key === sub ? 'bg-white text-blue-700 shadow-sm' : 'text-gray-600 hover:text-gray-900'}`}>
              <span className="mr-1">{s.icon}</span>{s.label}
            </button>
          ))}
        </div>
        {current?.local && (
          <div className="hidden sm:block text-[11px] text-gray-500 italic">
            Mọi xử lý chạy trong trình duyệt — file KHÔNG upload lên server.
          </div>
        )}
      </div>

      {/* Nội dung — Office tự quản layout (flex-1 bên trong), phần còn lại cuộn dọc */}
      <div className={`flex-1 min-h-0 ${sub === 'office' ? 'overflow-hidden' : 'overflow-auto'}`}>
        {sub === 'pdf'    && <PdfEditor />}
        {sub === 'scan'   && <ImageToPdfScanner />}
        {sub === 'image'  && <ImageTools />}
        {sub === 'office' && <OfficeWorkspace onNotify={onNotify} />}
        {sub === 'files'  && <FilesBrowser onNotify={onNotify} />}
      </div>
    </div>
  )
}
