/**
 * Social Media Analyst Agent
 * Reports daily mention counts and sentiment from AssetFeed. It does not call
 * an LLM: the researchers read the figures as they are.
 */

import { AgentState } from '../types'
import { getSocialData, type SocialData } from '../tools/assetfeed-data'

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

export function formatSocialReport(symbol: string, { days, errors }: SocialData): string {
  const rows = days.map(day => {
    const weekday = WEEKDAYS[new Date(`${day.date}T00:00:00Z`).getUTCDay()]
    return `${day.date} ${weekday} | ${day.mentions ?? 'not available'} | ${day.sentiment ?? 'no value'}`
  })
  const scores = days.flatMap(day => (day.sentiment === null ? [] : [day.sentiment]))
  const average = scores.length
    ? `Average sentiment index: ${(scores.reduce((sum, value) => sum + value, 0) / scores.length).toFixed(1)}, over the ${scores.length} day(s) that have a value.`
    : 'No sentiment index value is available for these days.'

  return [
    `Social media data for ${symbol} from AssetFeed. Latest day received: ${days[days.length - 1].date}.`,
    'Date | Mentions | Sentiment index (0 very bearish, 100 very bullish)',
    ...rows,
    average,
    'A day with no value is unknown, not zero and not neutral.',
    'Stock mentions are usually much lower on Saturdays and Sundays, so compare a day only with days of the same type.',
    'The data is delayed and is background information, not a trading signal.',
    ...errors.map(error => `Part of the data is missing: ${error}`)
  ].join('\n')
}

export class SocialMediaAnalyst {
  constructor(private apiKey: string) {}

  async analyze(state: AgentState): Promise<Partial<AgentState>> {
    const { companyOfInterest: ticker, tradeDate } = state

    // Social data is supplementary, so a failure is recorded as not required
    const failed = (message: string) => [
      ...(state.dataFailures ?? []),
      { analyst: 'social' as const, message: `social data fetch failed: ${message}`, required: false }
    ]

    try {
      const data = await getSocialData(ticker, tradeDate, this.apiKey)
      const report = data.days.length
        ? formatSocialReport(ticker, data)
        : [`AssetFeed returned no data for ${ticker} before ${tradeDate}.`, ...data.errors].join('\n')

      return {
        sentimentReport: report,
        sender: 'SocialMediaAnalyst',
        ...(data.errors.length ? { dataFailures: failed(data.errors.join('; ')) } : {})
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      console.error('Social Media Analyst error:', message)
      return {
        sentimentReport: `SOCIAL DATA UNAVAILABLE for ${ticker}: ${message}. Social media analysis could not be performed.`,
        sender: 'SocialMediaAnalyst',
        dataFailures: failed(message)
      }
    }
  }
}
