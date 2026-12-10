export interface Interaction {
  id: string
  supplierId: string
  type: 'call' | 'email' | 'meeting'
  date: string
  note: string
}

const STORAGE_KEY = 'supplier-interactions'

export function readInteractions(): Interaction[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]')
    if (!Array.isArray(value)) return []
    return value.filter((entry): entry is Interaction =>
      !!entry && typeof entry === 'object' &&
      typeof entry.id === 'string' && typeof entry.supplierId === 'string' &&
      ['call', 'email', 'meeting'].includes(entry.type) &&
      typeof entry.date === 'string' && typeof entry.note === 'string'
    )
  } catch {
    return []
  }
}

export function saveInteractions(interactions: Interaction[]): boolean {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(interactions))
    return true
  } catch {
    return false
  }
}
