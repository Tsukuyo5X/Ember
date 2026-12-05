const DEFAULT_SEARCH = 'https://duckduckgo.com/?q='

export function pageHost(value: string): string {
  try {
    return new URL(value).hostname.replace(/^www\./, '')
  } catch {
    return value
  }
}

export function isWebUrl(value: string): boolean {
  try {
    const url = new URL(value)
    return url.protocol === 'http:' || url.protocol === 'https:'
  } catch {
    return false
  }
}

export function isPrivateHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, '').replace(/^\[|\]$/g, '')
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host === '::1' ||
    host === '0.0.0.0'
  ) {
    return true
  }
  const match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host)
  if (!match) return false
  const parts = [match[1], match[2], match[3], match[4]].map((part) => Number(part))
  if (parts.some((part) => part > 255)) return false
  const a = parts[0] ?? 0
  const b = parts[1] ?? 0
  if (a === 10 || a === 127 || a === 0) return true
  if (a === 192 && b === 168) return true
  if (a === 172 && b >= 16 && b <= 31) return true
  if (a === 169 && b === 254) return true
  return false
}

export function upgradeHttps(raw: string, httpsOnly: boolean): string {
  if (!httpsOnly) return raw
  try {
    const url = new URL(raw)
    if (url.protocol !== 'http:' || isPrivateHost(url.hostname)) return raw
    url.protocol = 'https:'
    return url.toString()
  } catch {
    return raw
  }
}

export function isSafeExternal(value: string): boolean {
  if (value.length > 2000) return false
  try {
    const protocol = new URL(value).protocol
    return protocol === 'mailto:' || protocol === 'tel:' || protocol === 'sms:'
  } catch {
    return false
  }
}

export function resolveAddress(input: string, searchBase = DEFAULT_SEARCH, httpsOnly = false): string | null {
  if (typeof input !== 'string') return null
  const value = input.trim()
  if (!value || value.length > 8000) return null

  const finish = (resolved: string | null) => {
    if (!resolved || resolved.startsWith('ember://')) return resolved
    return upgradeHttps(resolved, httpsOnly)
  }

  if (/^ember:\/\//i.test(value)) {
    const page = value.toLowerCase()
    return page === 'ember://newtab' || page === 'ember://music' ? page : null
  }

  if (/^(javascript|data|file|vbscript|blob|chrome|chrome-extension|edge|about):/i.test(value)) {
    return null
  }

  if (/^https?:\/\//i.test(value)) {
    try {
      const url = new URL(value)
      if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
      return finish(url.toString())
    } catch {
      return null
    }
  }

  const search = () => searchBase + encodeURIComponent(value)
  if (/\s/.test(value)) return search()

  const isLocal = /^(localhost|(\d{1,3}\.){3}\d{1,3})(:\d+)?(\/.*)?$/i.test(value)
  const isHost = /^[\w-]+(\.[\w-]+)+(:\d+)?(\/[^\s]*)?$/.test(value)
  if (!isLocal && !isHost) return search()

  const withProtocol = isLocal ? `http://${value}` : `https://${value}`
  try {
    const url = new URL(withProtocol)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
    return finish(url.toString())
  } catch {
    return search()
  }
}
