/** Removes API keys from anything about to be logged (a URL or a parsed query string). */
export function scrubKeys<T>(value: T): T {
  if (typeof value === 'string') return value.replace(/wh_(live|cal)_[\w-]+/g, 'wh_$1_[redacted]') as T;
  if (Array.isArray(value)) return value.map(scrubKeys) as T;
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, scrubKeys(v)])) as T;
  }
  return value;
}
