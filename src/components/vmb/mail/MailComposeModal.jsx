// src/components/vmb/mail/MailComposeModal.jsx
import { useEffect } from 'react'
import { createPortal } from 'react-dom'
import MailComposer from './MailComposer'

/**
 * Khung modal cho thư mới. Phần soạn thảo nằm trong MailComposer và dùng
 * chung với ô trả lời ngay trong màn chi tiết — sửa một chỗ là cả hai nơi
 * cùng đổi.
 */
export default function MailComposeModal({
  open, mode = 'new', source = null, accounts = [], defaultAccount = '', onClose, onSent,
}) {
  useEffect(() => {
    if (!open) return
    const onKey = e => { if (e.key === 'Escape') onClose?.() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open, onClose])

  if (!open) return null

  return createPortal(
    <div className="fixed inset-0 z-[1000] flex items-center justify-center p-4 bg-black/40">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-3xl max-h-[94dvh] flex flex-col">
        <div className="shrink-0 flex items-center gap-3 px-5 py-3 border-b border-gray-100">
          <h3 className="text-base font-bold text-gray-900">Soạn thư</h3>
          <div className="flex-1" />
          <button type="button" onClick={onClose}
            className="w-8 h-8 rounded-lg text-gray-400 hover:bg-gray-100 text-xl leading-none">×</button>
        </div>

        <div className="flex-1 min-h-0 overflow-auto px-5 py-3">
          <MailComposer
            key={`${mode}-${source?.id || 'new'}`}
            mode={mode}
            source={source}
            accounts={accounts}
            defaultAccount={defaultAccount}
            onCancel={onClose}
            onSent={() => { onSent?.(); onClose?.() }}
          />
        </div>
      </div>
    </div>,
    document.body,
  )
}
