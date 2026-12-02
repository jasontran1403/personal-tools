// src/components/vmb/pdf/ImageTools.jsx
import { useState } from 'react'
import ImageEditor from './ImageEditor'
import ImageMerger from './ImageMerger'

const MODES = [
  { key: 'cutout', icon: '✂️', label: 'Tách nền' },
  { key: 'merge', icon: '🧩', label: 'Ghép ảnh' },
]

export default function ImageTools() {
  const [mode, setMode] = useState('cutout')
  return (
    <div className="h-full min-h-0 flex flex-col gap-2">
      <div className="shrink-0 inline-flex self-start rounded-xl bg-gray-100 p-1">
        {MODES.map(m => (
          <button key={m.key} type="button" onClick={() => setMode(m.key)}
            className={`px-3.5 py-1.5 text-sm font-semibold rounded-lg whitespace-nowrap transition
              ${m.key === mode ? 'bg-white text-blue-700 shadow-sm' : 'text-gray-600 hover:text-gray-900'}`}>
            <span className="mr-1">{m.icon}</span>{m.label}
          </button>
        ))}
      </div>
      <div className="flex-1 min-h-0">
        {mode === 'cutout' ? <ImageEditor /> : <ImageMerger />}
      </div>
    </div>
  )
}
