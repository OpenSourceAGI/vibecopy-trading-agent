/**
 * AssetFeed data tool
 * Daily mention counts and sentiment index for one stock ticker.
 */

const CHART_URL = 'https://api.assetfeed.com/api/v2/get_chart_data'

/** History lengths the API accepts */
const DAY_OPTIONS = [3, 7, 14, 30, 90, 180, 365]

/** ASSETFEED_DAYS when the API accepts it, otherwise 7 */
function historyDays(): number {
  const days = Number(process.env.ASSETFEED_DAYS)
  return DAY_OPTIONS.includes(days) ? days : 7
}

/** What to tell the user when the key is the reason a request was refused */
function keyProblem(status: number, code: unknown): string | null {
  if (status === 401) return 'AssetFeed did not accept the key, check ASSETFEED_API_KEY'
  if (status === 403 && code === 'tier_restricted') {
    return 'This AssetFeed key does not include that many days, set ASSETFEED_DAYS to 7 or fewer'
  }
  if (status === 429) return 'This AssetFeed key has no requests left for now, try again later'
  return null
}

export interface SocialDay {
  /** UTC day, YYYY-MM-DD */
  date: string
  /** null when the API has no figure for the day */
  mentions: number | null
  /** 0 (very bearish) to 100 (very bullish); null is a day with too few posts to tell */
  sentiment: number | null
}

export interface SocialData {
  days: SocialDay[]
  /** Requests that failed while the other one succeeded */
  errors: string[]
}

async function getSeries(
  symbol: string,
  kind: 'mentions' | 'index',
  apiKey: string,
  days: number
): Promise<Map<string, number | null>> {
  const query = new URLSearchParams({ class: 'stock', identifier: symbol, kind, days: String(days) })
  const response = await fetch(`${CHART_URL}?${query}`, {
    headers: { Authorization: `Bearer ${apiKey}` },
    signal: AbortSignal.timeout(10_000)
  })
  const body: any = await response.json().catch(() => null)
  const series = body?.data?.series
  if (!response.ok || body?.success !== true || !Array.isArray(series)) {
    const problem = keyProblem(response.status, body?.error?.code)
    if (problem) throw new Error(`${problem} (HTTP ${response.status})`)
    const reason = body?.error?.message ?? 'unexpected response'
    throw new Error(`AssetFeed ${kind} request for ${symbol} failed (HTTP ${response.status}): ${reason}`)
  }
  return new Map(
    series
      .filter((point: any) => typeof point?.date === 'string')
      .map((point: any) => [point.date, Number.isFinite(point.value) ? point.value : null])
  )
}

/**
 * Get the days before `tradeDate` from the last 7 days of AssetFeed data
 * (ASSETFEED_DAYS asks for a longer history).
 * The trade date itself is left out so a run never reads a day that is not over.
 */
export async function getSocialData(symbol: string, tradeDate: string, apiKey: string): Promise<SocialData> {
  const length = historyDays()
  const results = await Promise.allSettled([
    getSeries(symbol, 'mentions', apiKey, length),
    getSeries(symbol, 'index', apiKey, length)
  ])
  const errors = results.flatMap(result =>
    result.status === 'rejected'
      ? [result.reason instanceof Error ? result.reason.message : String(result.reason)]
      : []
  )
  if (errors.length === results.length) throw new Error([...new Set(errors)].join('; '))

  const [mentions, sentiment] = results.map(result =>
    result.status === 'fulfilled' ? result.value : new Map<string, number | null>()
  )
  const cutoff = tradeDate.slice(0, 10)
  const days = [...new Set([...mentions.keys(), ...sentiment.keys()])]
    .filter(date => date < cutoff)
    .sort()
    .map(date => ({
      date,
      mentions: mentions.get(date) ?? null,
      sentiment: sentiment.get(date) ?? null
    }))

  return { days, errors }
}
