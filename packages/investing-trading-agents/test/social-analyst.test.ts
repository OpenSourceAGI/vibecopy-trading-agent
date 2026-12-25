import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getSocialData, ScriptedLLMClient, SocialMediaAnalyst, TradingAgentsGraph } from 'investing-trading-agents'
import type { AgentState, AnalystType } from 'investing-trading-agents'

// A 7-day response that ends the day before yesterday (trade date 2026-03-12).
// 2026-03-07 and 2026-03-08 are a weekend.
const DATES = ['2026-03-04', '2026-03-05', '2026-03-06', '2026-03-07', '2026-03-08', '2026-03-09', '2026-03-10']
const MENTIONS = [900, 950, 920, 300, 280, 910, 940]
const INDEX = [60, 62, null, 40, 44, 58, null]
const TRADE_DATE = '2026-03-12'

const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
const series = (values: (number | null)[]) =>
  reply({ success: true, data: { series: values.map((value, i) => ({ date: DATES[i], value })) } })
const kindOf = (url: unknown) => new URL(String(url)).searchParams.get('kind')

const fetchMock = vi.fn(async (url: unknown, _init?: RequestInit) =>
  series(kindOf(url) === 'mentions' ? MENTIONS : INDEX)
)

const state = { companyOfInterest: 'AAPL', tradeDate: TRADE_DATE, messages: [] } as unknown as AgentState

beforeEach(() => {
  fetchMock.mockClear()
  vi.stubGlobal('fetch', fetchMock)
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

describe('getSocialData', () => {
  it('asks for 7 days of mentions and index for the stock, with the key in a header', async () => {
    await getSocialData('AAPL', TRADE_DATE, 'test-key')

    const urls = fetchMock.mock.calls.map(([url]) => new URL(String(url)))
    expect(urls.map(url => url.origin + url.pathname)).toEqual(
      Array(2).fill('https://api.assetfeed.com/api/v2/get_chart_data')
    )
    expect(urls.map(url => Object.fromEntries(url.searchParams))).toEqual([
      { class: 'stock', identifier: 'AAPL', kind: 'mentions', days: '7' },
      { class: 'stock', identifier: 'AAPL', kind: 'index', days: '7' }
    ])
    expect(fetchMock.mock.calls[0][1]?.headers).toEqual({ Authorization: 'Bearer test-key' })
  })

  it('drops the trade date and later days', async () => {
    const data = await getSocialData('AAPL', '2026-03-09', 'test-key')

    expect(data.days.map(day => day.date)).toEqual(DATES.slice(0, 5))
  })
})

describe('SocialMediaAnalyst', () => {
  it('reports each day and leaves null sentiment out of the average', async () => {
    const { sentimentReport, dataFailures } = await new SocialMediaAnalyst('test-key').analyze(state)

    expect(sentimentReport).toContain('Latest day received: 2026-03-10.')
    expect(sentimentReport).toContain('2026-03-07 Sat | 300 | 40')
    expect(sentimentReport).toContain('2026-03-06 Fri | 920 | no value')
    expect(sentimentReport).toContain('2026-03-10 Tue | 940 | no value')
    // (60 + 62 + 40 + 44 + 58) / 5
    expect(sentimentReport).toContain('Average sentiment index: 52.8, over the 5 day(s)')
    expect(dataFailures).toBeUndefined()
  })

  it('states that there is no index when every day is null', async () => {
    fetchMock.mockImplementation(async url =>
      series(kindOf(url) === 'mentions' ? MENTIONS : Array(7).fill(null))
    )

    const { sentimentReport } = await new SocialMediaAnalyst('test-key').analyze(state)

    expect(sentimentReport).toContain('No sentiment index value is available for these days.')
    expect(sentimentReport).not.toContain('Average sentiment index')
    fetchMock.mockImplementation(async url => series(kindOf(url) === 'mentions' ? MENTIONS : INDEX))
  })

  it('keeps the mentions when only the index request fails', async () => {
    fetchMock.mockImplementationOnce(async () => series(MENTIONS))
    fetchMock.mockImplementationOnce(async () => reply({ success: false, error: { message: 'No index data' } }, 422))

    const { sentimentReport, dataFailures } = await new SocialMediaAnalyst('test-key').analyze(state)

    expect(sentimentReport).toContain('2026-03-10 Tue | 940 | no value')
    expect(sentimentReport).toContain('HTTP 422): No index data')
    expect(dataFailures).toEqual([expect.objectContaining({ analyst: 'social', required: false })])
  })

  it('reports an outage as unavailable data that is not required', async () => {
    fetchMock.mockImplementationOnce(async () => reply({ success: false }, 401))
    fetchMock.mockImplementationOnce(async () => new Response('<html>', { status: 502 }))

    const { sentimentReport, dataFailures } = await new SocialMediaAnalyst('test-key').analyze(state)

    expect(sentimentReport).toContain('SOCIAL DATA UNAVAILABLE for AAPL')
    expect(sentimentReport).not.toContain('test-key')
    expect(dataFailures).toEqual([expect.objectContaining({ analyst: 'social', required: false })])
  })

  it('asks for the history set in ASSETFEED_DAYS and ignores a value the API does not take', async () => {
    vi.stubEnv('ASSETFEED_DAYS', '30')
    await getSocialData('AAPL', TRADE_DATE, 'test-key')
    vi.stubEnv('ASSETFEED_DAYS', '45')
    await getSocialData('AAPL', TRADE_DATE, 'test-key')

    const asked = fetchMock.mock.calls.map(([url]) => new URL(String(url)).searchParams.get('days'))
    expect(asked).toEqual(['30', '30', '7', '7'])
  })

  it.each([
    [401, 'invalid_api_key', 'Invalid or revoked API key.', 'did not accept the key, check ASSETFEED_API_KEY'],
    [403, 'tier_restricted', 'Your plan includes up to 7 days.', 'does not include that many days, set ASSETFEED_DAYS'],
    [429, 'credits_exhausted', 'All credits are used.', 'has no requests left for now']
  ])('tells the user what to do after HTTP %i', async (status, code, message, expected) => {
    fetchMock.mockImplementationOnce(async () => reply({ success: false, error: { code, message } }, status))
    fetchMock.mockImplementationOnce(async () => reply({ success: false, error: { code, message } }, status))

    const { sentimentReport, dataFailures } = await new SocialMediaAnalyst('test-key').analyze(state)

    expect(sentimentReport).toContain('SOCIAL DATA UNAVAILABLE for AAPL')
    expect(sentimentReport).toContain(expected)
    expect(sentimentReport).not.toContain(message)
    expect(sentimentReport?.match(/HTTP/g)).toHaveLength(1)
    expect(dataFailures).toHaveLength(1)
  })

  it('says so when no day precedes the trade date', async () => {
    const { sentimentReport } = await new SocialMediaAnalyst('test-key').analyze({
      ...state,
      tradeDate: '2026-01-15'
    })

    expect(sentimentReport).toBe('AssetFeed returned no data for AAPL before 2026-01-15.')
  })
})

describe('TradingAgentsGraph', () => {
  const run = async (analysts: AnalystType[]) => {
    const llm = new ScriptedLLMClient([
      { name: 'bull', match: 'You are a Bull Analyst', response: 'Bull case.' },
      { name: 'bear', match: 'You are a Bear Analyst', response: 'Bear case.' },
      { name: 'judge', match: 'You are an Investment Judge', response: 'FINAL DECISION: NOT INVEST' },
      { name: 'trader', match: 'You are a trading agent', response: 'FINAL TRANSACTION PROPOSAL: HOLD' }
    ])
    const invoke = vi.spyOn(llm, 'invoke')
    const graph = new TradingAgentsGraph(analysts, false, undefined, { llm: { deep: llm, quick: llm } })
    const { state: result } = await graph.propagate('AAPL', TRADE_DATE)
    return { result, prompts: JSON.stringify(invoke.mock.calls) }
  }

  it('gives the figures to the researchers when the key is set', async () => {
    vi.stubEnv('ASSETFEED_API_KEY', 'test-key')

    const { result, prompts } = await run(['social'])

    expect(result.sentimentReport).toContain('2026-03-10 Tue | 940 | no value')
    expect(prompts).toContain('2026-03-10 Tue | 940 | no value')
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it.each([
    ['there is no key', '', ['social']],
    ['the social analyst is not selected', 'test-key', []]
  ] as [string, string, AnalystType[]][])('behaves as before when %s', async (_case, key, analysts) => {
    vi.stubEnv('ASSETFEED_API_KEY', key)

    const { result } = await run(analysts)

    expect(result.sentimentReport).toBe('No social media analysis performed.')
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
