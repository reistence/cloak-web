// localStorage that never throws: private windows, blocked site data and full
// quotas all fall back to the default value (reads) or do nothing (writes).

const PREFIX = 'cloak:'

export function load<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(PREFIX + key)
    return raw === null ? fallback : (JSON.parse(raw) as T)
  } catch {
    return fallback
  }
}

export function save(key: string, value: unknown) {
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(value))
  } catch {
    // not persisted: still valid until the page closes
  }
}
