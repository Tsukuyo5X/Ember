/** Starter ad and tracker domains. Subdomains match. Extend from Settings. */
export const SUFFIX_DOMAINS = [
  'doubleclick.net',
  'googlesyndication.com',
  'googleadservices.com',
  'googletagservices.com',
  'google-analytics.com',
  'googletagmanager.com',
  'app-measurement.com',
  'analytics.google.com',
  'adservice.google.com',
  'fundingchoicesmessages.google.com',
  'facebook.net',
  'scorecardresearch.com',
  'quantserve.com',
  'quantcount.com',
  'adnxs.com',
  'adsrvr.org',
  'amazon-adsystem.com',
  'criteo.com',
  'criteo.net',
  'taboola.com',
  'outbrain.com',
  'outbrainimg.com',
  'hotjar.com',
  'hotjar.io',
  'mixpanel.com',
  'segment.io',
  'api.segment.io',
  'cdn.segment.com',
  'moatads.com',
  'pubmatic.com',
  'rubiconproject.com',
  'openx.net',
  'casalemedia.com',
  'advertising.com',
  '2mdn.net',
  'serving-sys.com',
  'chartbeat.com',
  'chartbeat.net',
  'demdex.net',
  'omtrdc.net',
  'adsafeprotected.com',
  'moatpixel.com',
  'sharethrough.com',
  'smartadserver.com',
  'contextweb.com',
  'rlcdn.com',
  'bluekai.com',
  'exelator.com',
  'tapad.com',
  'agkn.com',
  'mathtag.com',
  'adform.net',
  'adroll.com',
  'bidswitch.net',
  'crwdcntrl.net',
  'dotomi.com',
  'eyeota.net',
  'lijit.com',
  'media.net',
  'mookie1.com',
  'nexac.com',
  'popads.net',
  'revcontent.com',
  'simpli.fi',
  'sitescout.com',
  'sonobi.com',
  'spotxchange.com',
  'spotx.tv',
  'teads.tv',
  'tribalfusion.com',
  'yieldmo.com',
  'zemanta.com',
  '3lift.com',
  '1rx.io',
  'adsymptotic.com',
  'doubleverify.com',
  'everesttech.net',
  'fastclick.net',
  'flashtalking.com',
  'fwmrm.net',
  'imrworldwide.com',
  'innovid.com',
  'krxd.net',
  'lfstmedia.com',
  'liveintent.com',
  'mgid.com',
  'nexage.com',
  'owneriq.net',
  'postrelease.com',
  'rfihub.com',
  'rhythmone.com',
  'sascdn.com',
  'sharethis.com',
  'smaato.net',
  'stickyadstv.com',
  'supersonicads.com',
  'tremorhub.com',
  'turn.com',
  'w55c.net',
  'yieldlab.net',
  'zedo.com',
  'zeotap.com',
  'clarity.ms',
  'mouseflow.com',
  'crazyegg.com',
  'fullstory.com',
  'cloudflareinsights.com',
  'nr-data.net',
  'optimizely.com',
  'atdmt.com',
  'bidr.io',
  'emxdgt.com',
  'districtm.io',
  'adtechus.com',
  'convertro.com',
  'bat.bing.com',
  'px.ads.linkedin.com',
  'px4.ads.linkedin.com',
  'analytics.tiktok.com',
  'ads.tiktok.com',
  'analytics.twitter.com',
  'ads-twitter.com',
  'static.ads-twitter.com',
  'ads-api.twitter.com',
  'api.amplitude.com',
  'api2.amplitude.com',
  'cdn.amplitude.com',
] as const

const PATH_RULES = [
  { host: 'facebook.com', path: '/tr' },
  { host: 'google.com', path: '/pagead' },
  { host: 'google.com', path: '/ccm/collect' },
] as const

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]'])
const BUILTIN_SET = new Set<string>(SUFFIX_DOMAINS)

function listed(hostname: string, domains: ReadonlySet<string>): boolean {
  let host = hostname
  while (host.length > 0) {
    if (domains.has(host)) return true
    const dot = host.indexOf('.')
    if (dot === -1) return false
    host = host.slice(dot + 1)
  }
  return false
}

let extraCache: { list: readonly string[]; set: Set<string> } | null = null

function extraSet(extra: readonly string[]): Set<string> {
  if (extraCache?.list === extra) return extraCache.set
  const set = new Set(extra)
  extraCache = { list: extra, set }
  return set
}

export const BUILTIN_DOMAIN_COUNT = SUFFIX_DOMAINS.length + PATH_RULES.length

function hostMatches(hostname: string, domain: string): boolean {
  return hostname === domain || hostname.endsWith(`.${domain}`)
}

function pathMatches(pathname: string, prefix: string): boolean {
  if (pathname === prefix) return true
  const withSlash = prefix.endsWith('/') ? prefix : `${prefix}/`
  return pathname.startsWith(withSlash)
}

export function matchTracker(rawUrl: string, extra: readonly string[] = []): string | null {
  let url: URL
  try {
    url = new URL(rawUrl)
  } catch {
    return null
  }
  if (
    url.protocol !== 'http:' &&
    url.protocol !== 'https:' &&
    url.protocol !== 'ws:' &&
    url.protocol !== 'wss:'
  ) {
    return null
  }
  const hostname = url.hostname.toLowerCase().replace(/\.$/, '')
  if (!hostname || LOCAL_HOSTS.has(hostname)) return null

  if (listed(hostname, extraSet(extra)) || listed(hostname, BUILTIN_SET)) return hostname
  for (const rule of PATH_RULES) {
    if (hostMatches(hostname, rule.host) && pathMatches(url.pathname, rule.path)) return hostname
  }
  return null
}

export function normalizeDomain(input: string): string | null {
  let value = input.trim().toLowerCase()
  if (!value || value.startsWith('#')) return null
  value = value.replace(/^https?:\/\//, '')
  value = value.split('/')[0]?.split('?')[0]?.replace(/:\d+$/, '') ?? ''
  value = value.replace(/^\*\./, '').replace(/\.$/, '')
  if (value.length > 253 || !value.includes('.')) return null
  if (!/^[a-z0-9.-]+$/.test(value) || value.includes('..')) return null
  const labels = value.split('.')
  if (labels.some((label) => label.length === 0 || label.length > 63)) return null
  if (labels.length === 2 && labels[0].length <= 2 && labels[1].length <= 2) return null
  if (value === 'localhost') return null
  return value
}

export function parseDomainList(text: string): string[] {
  const seen = new Set<string>()
  const domains: string[] = []
  for (const line of text.split(/\r?\n/)) {
    const domain = normalizeDomain(line)
    if (!domain || seen.has(domain)) continue
    seen.add(domain)
    domains.push(domain)
    if (domains.length >= 500) break
  }
  return domains
}
