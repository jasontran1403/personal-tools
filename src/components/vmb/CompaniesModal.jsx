import { useCallback, useEffect, useMemo, useState } from 'react'
import toast from 'react-hot-toast'
import Modal from '../common/Modal'
import ConfirmModal from '../common/ConfirmModal'
import CompanyFormModal from './CompanyFormModal'
import { listCompanies, deleteCompany } from '../../services/vmbApi'

/**
 * Quản lý công ty — cây 2 tầng (Phase G).
 *
 * ── Cấu trúc dữ liệu ────────────────────────────────────
 * BE trả về danh sách PHẲNG (có {@code parentId}). FE tự dựng cây:
 *   companies gốc = parentId == null
 *   với mỗi gốc, đính chi nhánh (parentId === gốc.id)
 *
 * ── Layout ──────────────────────────────────────────────
 * Mỗi công ty gốc là 1 "card":
 *   - Header: tên + shortName + counts + nút Sửa / Xóa / + Chi nhánh
 *   - Chi nhánh: rows thụt vào 24px, mỗi row có Sửa / Xóa riêng
 *
 * Xóa công ty gốc → warning: sẽ xóa cả chi nhánh. Nếu có passenger/ticket
 * tham chiếu, BE chặn — FE hiển thị message từ server.
 *
 * ── 2026-11-30 ──────────────────────────────────────────
 * Modal 80dvw × 80dvh, chữ to hơn, và có ô tìm kiếm bỏ dấu theo tên / mã
 * công ty / MST. Khớp công ty mẹ → hiện kèm toàn bộ chi nhánh; khớp mỗi
 * chi nhánh → hiện card mẹ nhưng chỉ liệt kê chi nhánh khớp.
 */
export default function CompaniesModal({ onClose, onDirty }) {
  const [rows, setRows] = useState([])
  const [loading, setLoading] = useState(true)
  const [query, setQuery] = useState('')

  const [form, setForm] = useState(null)          // { mode, parent?, row?, existingBranchCount? }
  const [confirmDel, setConfirmDel] = useState(null)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await listCompanies()
      setRows(res.data?.data || [])
    } catch (e) {
      toast.error(e?.response?.data?.message || 'Không tải được danh sách công ty')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { load() }, [load])

  const tree = useMemo(() => buildTree(rows), [rows])
  const view = useMemo(() => filterTree(tree, query), [tree, query])

  const shownCount = useMemo(
    () => view.reduce((n, v) => n + 1 + v.branches.length, 0),
    [view]
  )

  const doDelete = async () => {
    if (!confirmDel) return
    try {
      await deleteCompany(confirmDel.id)
      toast.success('Đã xóa')
      setConfirmDel(null)
      onDirty?.()
      load()
    } catch (e) {
      toast.error(e?.response?.data?.message || 'Xóa thất bại')
    }
  }

  const searching = query.trim().length > 0

  return (
    <>
      <Modal open onClose={onClose} title="Quản lý công ty" size="company" closeOnBackdrop>
        <div className="flex flex-col h-full min-h-0">
          <div className="mb-3 flex items-center gap-2 flex-wrap">
            <div className="relative flex-1 min-w-[240px] max-w-xl">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none">
                <svg viewBox="0 0 20 20" className="w-4 h-4" fill="currentColor">
                  <path fillRule="evenodd" d="M9 3.5a5.5 5.5 0 1 0 3.473 9.77l3.128 3.129a.75.75 0 1 0 1.061-1.06l-3.128-3.13A5.5 5.5 0 0 0 9 3.5ZM5 9a4 4 0 1 1 8 0 4 4 0 0 1-8 0Z" clipRule="evenodd" />
                </svg>
              </span>
              <input
                value={query}
                onChange={e => setQuery(e.target.value)}
                onKeyDown={e => {
                  if (e.key === 'Escape' && query) { e.preventDefault(); e.stopPropagation(); setQuery('') }
                }}
                placeholder="Tìm theo tên công ty, mã công ty hoặc MST…"
                className="w-full pl-9 pr-10 py-2 text-sm rounded-lg border border-gray-200 bg-white
                           outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100
                           placeholder:text-gray-400"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  aria-label="Xóa từ khóa"
                  title="Xóa từ khóa"
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 w-7 h-7 rounded-md
                             text-gray-400 hover:bg-gray-100 hover:text-gray-700
                             flex items-center justify-center transition-colors"
                >
                  <svg viewBox="0 0 20 20" className="w-4 h-4" fill="currentColor">
                    <path d="M6.28 5.22a.75.75 0 0 0-1.06 1.06L8.94 10l-3.72 3.72a.75.75 0 1 0 1.06 1.06L10 11.06l3.72 3.72a.75.75 0 1 0 1.06-1.06L11.06 10l3.72-3.72a.75.75 0 0 0-1.06-1.06L10 8.94 6.28 5.22Z" />
                  </svg>
                </button>
              )}
            </div>

            <div className="text-xs text-gray-500 whitespace-nowrap">
              {loading
                ? 'Đang tải…'
                : searching
                  ? `${shownCount}/${rows.length} bản ghi khớp`
                  : `${rows.length} bản ghi (bao gồm chi nhánh)`}
            </div>

            <button type="button"
              onClick={() => setForm({ mode: 'create-root' })}
              className="px-3 py-1.5 rounded-md bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700">
              + Thêm công ty
            </button>
          </div>

          {view.length === 0 && !loading ? (
            <div className="py-12 text-center text-sm text-gray-400">
              {searching
                ? <>Không tìm thấy công ty nào khớp với “{query.trim()}”.</>
                : <>Chưa có công ty nào. Bấm "+ Thêm công ty" để tạo.</>}
            </div>
          ) : (
            <div className="flex-1 min-h-0 space-y-2 overflow-y-auto pr-1">
              {view.map(node => (
                <CompanyCard key={node.root.id} node={node}
                  hiddenBranches={node.hiddenBranches}
                  onEdit={(c) => setForm({ mode: 'edit', row: c })}
                  onAddBranch={() => setForm({
                    mode: 'create-branch', parent: node.root, existingBranchCount: node.totalBranches,
                  })}
                  onDelete={(c) => setConfirmDel(c)}
                />
              ))}
            </div>
          )}
        </div>
      </Modal>

      {form && (
        <CompanyFormModal
          mode={form.mode}
          parent={form.parent}
          row={form.row}
          existingBranchCount={form.existingBranchCount}
          onClose={() => setForm(null)}
          onSaved={() => { setForm(null); onDirty?.(); load() }}
        />
      )}

      {confirmDel && (
        <ConfirmModal
          open
          title={confirmDel.parentId ? 'Xóa chi nhánh' : 'Xóa công ty'}
          message={buildDeleteMessage(confirmDel, tree)}
          confirmLabel="Xóa"
          danger
          onConfirm={doDelete}
          onCancel={() => setConfirmDel(null)}
        />
      )}
    </>
  )
}

// ─────────────────────────────────────────────────────────

function CompanyCard({ node, hiddenBranches = 0, onEdit, onAddBranch, onDelete }) {
  const { root, branches } = node
  const totalBranches = node.totalBranches ?? branches.length
  return (
    <div className="rounded-xl border border-gray-200 bg-white overflow-hidden">
      <div className="p-3 flex items-start gap-3 border-b border-gray-100 bg-gradient-to-r from-slate-50 to-blue-50/60">
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap mb-1">
            <span className="text-[18px] leading-snug font-bold text-gray-900">{root.name}</span>
            {root.shortName && (
              <span className="text-[13px] font-bold px-2 py-0.5 rounded bg-blue-100 text-blue-700">
                {root.shortName}
              </span>
            )}
            {totalBranches > 0 && (
              <span className="text-[11.6px] text-gray-500">· {totalBranches} chi nhánh</span>
            )}
          </div>
          <CompanyMeta c={root} />
        </div>
        <div className="flex gap-1 shrink-0">
          <button type="button" onClick={onAddBranch}
            className="px-2.5 py-1 text-[11px] font-semibold rounded-md bg-green-100 text-green-700 hover:bg-green-200">
            + Chi nhánh
          </button>
          <button type="button" onClick={() => onEdit(root)}
            className="px-2.5 py-1 text-[11px] font-semibold rounded-md text-blue-600 hover:bg-blue-50">
            Sửa
          </button>
          <button type="button" onClick={() => onDelete(root)}
            className="px-2.5 py-1 text-[11px] font-semibold rounded-md text-rose-600 hover:bg-rose-50">
            Xóa
          </button>
        </div>
      </div>

      {branches.length > 0 && (
        <div className="divide-y divide-gray-100">
          {branches.map(b => (
            <div key={b.id} className="p-2.5 pl-8 flex items-start gap-3 bg-gray-50/50">
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-[11.6px] text-gray-400">⌞</span>
                  <span className="text-[18px] leading-snug text-gray-800">{b.name}</span>
                  {b.shortName && (
                    <span className="text-[13px] font-bold px-2 py-0.5 rounded bg-emerald-100 text-emerald-700">
                      {b.shortName}
                    </span>
                  )}
                </div>
                <CompanyMeta c={b} inheritFrom={root} />
              </div>
              <div className="flex gap-1 shrink-0">
                <button type="button" onClick={() => onEdit(b)}
                  className="px-2 py-1 text-[10px] font-semibold rounded-md text-blue-600 hover:bg-blue-50">
                  Sửa
                </button>
                <button type="button" onClick={() => onDelete(b)}
                  className="px-2 py-1 text-[10px] font-semibold rounded-md text-rose-600 hover:bg-rose-50">
                  Xóa
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {hiddenBranches > 0 && (
        <div className="px-3 py-1.5 text-[11.6px] text-gray-400 bg-gray-50/50 border-t border-gray-100">
          Còn {hiddenBranches} chi nhánh khác không khớp từ khóa — xóa từ khóa để xem đầy đủ.
        </div>
      )}
    </div>
  )
}

/**
 * Hiển thị MST / SĐT / email / address gọn 1 dòng. Nếu là chi nhánh và
 * field null, hiển thị "(theo mẹ)" mờ để user biết đang thừa hưởng.
 */
function CompanyMeta({ c, inheritFrom }) {
  const items = [
    { label: 'MST', v: c.taxId,   inh: inheritFrom?.taxId,   mono: true  },
    { label: 'ĐT',  v: c.phone,   inh: inheritFrom?.phone,   mono: true  },
    { label: 'Email', v: c.email, inh: inheritFrom?.email,   mono: false },
  ].filter(x => x.v || x.inh)

  return (
    <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[12.8px]">
      {items.map((x, i) => (
        <span key={i} className="text-gray-500">
          <span className="text-gray-400">{x.label}:</span>{' '}
          {x.v ? (
            <span className={`${x.mono ? 'font-mono' : ''} text-gray-700`}>{x.v}</span>
          ) : (
            <span className="italic text-gray-400" title={x.inh}>(theo mẹ)</span>
          )}
        </span>
      ))}
      {(c.address || inheritFrom?.address) && (
        <span className="text-gray-500 basis-full">
          <span className="text-gray-400">Đ/c:</span>{' '}
          {c.address
            ? <span className="text-gray-700">{c.address}</span>
            : <span className="italic text-gray-400" title={inheritFrom.address}>(theo mẹ)</span>}
        </span>
      )}
    </div>
  )
}

// ─────────────────────────────────────────────────────────

function buildTree(rows) {
  const roots = rows.filter(r => !r.parentId)
  const byParent = new Map()
  for (const r of rows) {
    if (r.parentId) {
      if (!byParent.has(r.parentId)) byParent.set(r.parentId, [])
      byParent.get(r.parentId).push(r)
    }
  }
  return roots.map(root => ({
    root,
    branches: (byParent.get(root.id) || []).sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0)),
  }))
}

function buildDeleteMessage(c, tree) {
  if (!c.parentId) {
    const node = tree.find(n => n.root.id === c.id)
    const nBranches = node?.branches?.length || 0
    if (nBranches > 0) {
      return `Xóa "${c.name}" và ${nBranches} chi nhánh của nó? Chỉ xóa được nếu không có hành khách/vé nào tham chiếu.`
    }
    return `Xóa "${c.name}"? Chỉ xóa được nếu không có hành khách/vé nào tham chiếu.`
  }
  return `Xóa chi nhánh "${c.name}"? Chỉ xóa được nếu không có hành khách/vé nào tham chiếu.`
}

// ═════════════════════════════════════════════════════════
// Tìm kiếm
// ═════════════════════════════════════════════════════════

/** Bỏ dấu tiếng Việt + hạ chữ thường để "cty vi na" khớp "CÔNG TY VI NA ÚC". */
function normalizeText(s) {
  return String(s ?? '')
    .normalize('NFD')
    .replace(/\\p{M}/gu, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .replace(/\\s+/g, ' ')
    .trim()
}

const digitsOf = s => String(s ?? '').replace(/\\D/g, '')

/**
 * Chuẩn bị một chuỗi để so khớp: bản bỏ dấu, bản bỏ luôn khoảng trắng và dấu
 * câu, cùng vị trí bắt đầu của từng từ trong bản đã bỏ đó.
 */
function prepHay(text) {
  const norm = normalizeText(text)
  const words = norm.split(/[^a-z0-9]+/).filter(Boolean)
  const starts = new Set()
  let n = 0
  for (const w of words) { starts.add(n); n += w.length }
  return { norm, squished: words.join(''), starts }
}

/**
 * Điểm khớp giữa một chuỗi và một từ khóa.
 *
 * Chỉ nhận ĐOẠN LIỀN NHAU, có bỏ qua khoảng trắng: "vina" ra "VI NA ÚC"
 * nhưng KHÔNG ra "VIỆT NAM CREATE" — khớp rời rạc kiểu v…i…n…a nằm rải rác
 * trong câu cho ra quá nhiều bản ghi vô nghĩa. Trả 0 khi không khớp.
 */
function matchScore(hay, needle, wordStartOnly = false) {
  if (!needle) return 1
  if (!hay.squished) return 0

  if (hay.norm.startsWith(needle) || hay.squished.startsWith(needle)) return 1000

  // Bắt đầu từ đầu một từ nào đó: "vi na uc" → "vinauc" khớp "vina"
  for (let i = hay.squished.indexOf(needle); i >= 0; i = hay.squished.indexOf(needle, i + 1)) {
    if (hay.starts.has(i)) return 900 - Math.min(i, 80) * 0.5
  }

  // Rơi vào giữa một từ: "hyst" trong "amethyst". Từ khóa quá ngắn thì bỏ,
  // không thì gõ "vi" là ra sạch danh sách.
  if (wordStartOnly) return 0
  const mid = hay.squished.indexOf(needle)
  return mid < 0 ? 0 : 700 - Math.min(mid, 80) * 0.5
}

/**
 * Bộ chấm điểm của một công ty: trả về hàm nhận từ khóa → điểm.
 * Tìm trên tên, mã công ty, email; từ khóa toàn số thì tra thêm MST / SĐT.
 */
function companyScorer(c) {
  const fields = [
    { hay: prepHay(c.name), weight: 1 },
    { hay: prepHay(c.shortName), weight: 1.05 },
    { hay: prepHay(c.email), weight: 0.7 },
  ]
  const tax = digitsOf(c.taxId)
  const phone = digitsOf(c.phone)

  return (needle, wordStartOnly) => {
    // Chỉ tra MST / SĐT khi từ khóa toàn số — "xyz123" mà khớp MST chứa 123 thì vô lý
    let best = 0
    if (/^\\d{3,}$/.test(needle)) {
      if (tax.startsWith(needle)) best = 1050
      else if (tax.includes(needle)) best = 880
      else if (phone.includes(needle)) best = 820
    }
    for (const f of fields) {
      best = Math.max(best, matchScore(f.hay, needle, wordStartOnly) * f.weight)
    }
    return best
  }
}

/** Khớp nguyên cụm sau khi bỏ khoảng trắng: "vi na" vẫn chỉ ra "VI NA ÚC" */
const scorePhrase = (c, phrase) => companyScorer(c)(phrase, false)

/** Khớp rời từng từ — mọi từ đều phải khớp thì mới nhận */
function scoreTokens(c, tokens) {
  const score = companyScorer(c)
  let total = 0
  for (const t of tokens) {
    const s = score(t, t.length < 3)
    if (s <= 0) return 0
    total += s
  }
  return total / tokens.length
}

/**
 * Lọc cây theo từ khóa.
 *   - khớp công ty mẹ  → giữ nguyên TOÀN BỘ chi nhánh của nó
 *   - chỉ khớp chi nhánh → giữ card mẹ, chỉ liệt kê chi nhánh khớp
 */
function filterTree(tree, query) {
  const q = normalizeText(query)
  if (!q) {
    return tree.map(n => ({ ...n, totalBranches: n.branches.length, hiddenBranches: 0 }))
  }

  const tokens = q.split(/[^a-z0-9]+/).filter(Boolean)
  if (!tokens.length) {
    return tree.map(n => ({ ...n, totalBranches: n.branches.length, hiddenBranches: 0 }))
  }

  // Cụm trước, từ rời sau: chỉ khi không công ty nào khớp cả cụm mới nới ra
  // thành "mọi từ đều phải khớp", để "vi na" không kéo theo "VIỆT NAM ...".
  const phrase = tokens.join('')
  return pick(tree, c => scorePhrase(c, phrase))
      || pick(tree, c => scoreTokens(c, tokens))
      || []
}

/** Lọc cây theo một hàm chấm điểm; trả null nếu không có gì khớp */
function pick(tree, score) {
  const out = []

  for (const node of tree) {
    const rootScore = score(node.root)
    const hits = node.branches
      .map(b => ({ b, s: score(b) }))
      .filter(x => x.s > 0)
    const bestHit = hits.length ? Math.max(...hits.map(x => x.s)) : 0

    if (rootScore > 0) {
      out.push({
        node: {
          root: node.root,
          branches: node.branches,
          totalBranches: node.branches.length,
          hiddenBranches: 0,
        },
        score: rootScore + bestHit * 0.01,
      })
    } else if (hits.length) {
      out.push({
        node: {
          root: node.root,
          branches: hits.map(x => x.b),
          totalBranches: node.branches.length,
          hiddenBranches: node.branches.length - hits.length,
        },
        score: bestHit * 0.9,
      })
    }
  }

  if (!out.length) return null
  return out.sort((a, b) => b.score - a.score).map(x => x.node)
}