/**
 * AssetFeed data tool
 * Daily mention counts and sentiment index for one stock ticker.
 */

const CHART_URL = 'https://api.assetfeed.com/api/v2/get_chart_data'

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
  apiKey: string
): Promise<Map<string, number | null>> {
  const query = new URLSearchParams({ class: 'stock', identifier: symbol, kind, days: '7' })
  const response = await fetch(`${CHART_URL}?${query}`, {
    headers: { Authorization: `Bearer ${apiKey}` },
    signal: AbortSignal.timeout(10_000)
  })
  const body: any = await response.json().catch(() => null)
  const series = body?.data?.series
  if (!response.ok || body?.success !== true || !Array.isArray(series)) {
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
 * Get the days before `tradeDate` from the last 7 days of AssetFeed data.
 * The trade date itself is left out so a run never reads a day that is not over.
 */
export async function getSocialData(symbol: string, tradeDate: string, apiKey: string): Promise<SocialData> {
  const results = await Promise.allSettled([
    getSeries(symbol, 'mentions', apiKey),
    getSeries(symbol, 'index', apiKey)
  ])
  const errors = results.flatMap(result =>
    result.status === 'rejected'
      ? [result.reason instanceof Error ? result.reason.message : String(result.reason)]
      : []
  )
  if (errors.length === results.length) throw new Error(errors.join('; '))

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
