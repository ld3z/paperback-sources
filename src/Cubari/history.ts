import type { HistoryEntry } from './model.js'

const HISTORY_KEY = 'Cubari.history'
const MAX_HISTORY = 100

function isEntry(value: unknown): value is HistoryEntry {
  if (!value || typeof value !== 'object') return false
  const entry = value as Partial<HistoryEntry>
  return (
    typeof entry.id === 'string' &&
    typeof entry.title === 'string' &&
    typeof entry.cover === 'string' &&
    typeof entry.pinned === 'boolean'
  )
}

export function loadHistory(): HistoryEntry[] {
  const saved = Application.getState(HISTORY_KEY)
  if (!Array.isArray(saved)) return []
  return saved.filter(isEntry)
}

export function saveHistory(entries: HistoryEntry[]): void {
  Application.setState(entries.slice(0, MAX_HISTORY), HISTORY_KEY)
}

export function recordSeries(entry: Omit<HistoryEntry, 'pinned' | 'lastViewed'>): void {
  const existing = loadHistory()
  const previous = existing.find((item) => item.id === entry.id)
  const next: HistoryEntry = {
    ...entry,
    pinned: previous?.pinned ?? false,
    lastViewed: Date.now(),
  }
  saveHistory([next, ...existing.filter((item) => item.id !== entry.id)])
}

export function setPinned(id: string, pinned: boolean): void {
  saveHistory(
    loadHistory().map((item) => (item.id === id ? { ...item, pinned } : item))
  )
}

export function clearHistory(): void {
  saveHistory([])
}
