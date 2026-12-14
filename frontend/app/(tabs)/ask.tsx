import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { price } from '@failsafe/core'
import { CoinLogo, HolderBar, Rise, RiskBand } from '@/components/ui/bits'
import { RidgeChart } from '@/components/ui/chart'
import { Attribution, Notice, Screen, TopBar } from '@/components/ui/chrome'
import { Button, Card, Chip, ChipRow, DataRow, Field, Icon, Segmented } from '@/components/ui/controls'
import { T } from '@/components/ui/text'
import { color, radius, risk, space, type Risk } from '@/components/ui/theme'
import { short, useMoney } from '@/lib/guards'
import { cachedRelayNumbers, usePriceSeries, useTokenLookup, type ChartRange } from '@/lib/queries'
import { cg } from '@/lib/services'
import { useSettings } from '@/lib/settings'

const QUICK = ['BONK', 'WIF', 'JUP', 'POPCAT']
const RANGES = ['1H', '1D', '7D', '30D'] as const

const onOff = (v: string | null) => (v && v !== 'no' && v !== 'null' ? 'On' : 'Off')

export default function Ask() {
  const [input, setInput] = useState('')
  const [query, setQuery] = useState('')
  const [range, setRange] = useState<ChartRange>('1D')
  const lookup = useTokenLookup(query)
  const r = lookup.data
  const money = useMoney()
  const { fiat } = useSettings()
  const series = usePriceSeries(r?.token.topPool, range)
  const change = useQuery({
    queryKey: ['change', r?.address],
    enabled: !!r,
    queryFn: () => cg.prices([r!.address]),
  })
  const pull = useQuery({
    queryKey: ['pull', r?.token.topPool],
    enabled: !!r?.token.topPool,
    retry: false,
    queryFn: () => cg.liquidityEvents(r!.token.topPool!, 'remove', 1),
  })
  const numbers = useQuery({ queryKey: ['relayNumbers'], queryFn: cachedRelayNumbers, refetchInterval: 30_000 })

  const level: Risk = !r
    ? 'ok'
    : r.warnings.some((w) => /honeypot|freeze/i.test(w))
      ? 'danger'
      : r.warnings.length
        ? 'caution'
        : 'ok'
  const chg = r ? change.data?.[r.address]?.change24h : null
  const lastPull = pull.data?.[0]
  const pts = series.data?.points ?? []
  const rangeChg = pts.length > 1 ? ((pts[pts.length - 1].v - pts[0].v) / pts[0].v) * 100 : null

  const ask = (q: string) => {
    setInput(q)
    setQuery(q.trim())
  }

  return (
    <View style={{ flex: 1, backgroundColor: color.ground }}>
      <TopBar title="Ask" contour />
      <Screen>
        <View style={{ gap: space(1.5) }}>
          <Field
            label="Token"
            placeholder="Symbol, name or address"
            value={input}
            onChangeText={setInput}
            returnKeyType="search"
            onSubmitEditing={() => ask(input)}
            right={<Icon name="magnify" c={color.faint} />}
          />
          <ChipRow>
            {QUICK.map((q) => (
              <Chip key={q} label={q} selected={query.toUpperCase() === q} onPress={() => ask(q)} />
            ))}
          </ChipRow>
          {!r ? (
            <Button
              label="Get report"
              icon="text-search"
              disabled={input.trim().length < 2}
              busy={lookup.isFetching}
              onPress={() => ask(input)}
            />
          ) : null}
        </View>

        {lookup.error ? (
          <Notice
            level="danger"
            icon="cloud-off-outline"
            title="CoinGecko could not be reached"
            body="Check your connection, or text the question to a relay below."
          />
        ) : query && !lookup.isFetching && r === null ? (
          <Notice
            level="info"
            title={`Nothing found for “${query}”`}
            body="Try the token’s contract address. Only Solana tokens with a pool are covered."
          />
        ) : null}

        {r ? (
          <View style={{ gap: space(2.5) }}>
            <Rise>
              <View style={styles.idRow}>
                <CoinLogo uri={r.token.imageUrl} symbol={r.token.symbol} size={52} />
                <View style={{ flex: 1 }}>
                  <T v="headline" numberOfLines={1}>
                    {r.token.symbol.toUpperCase()}
                  </T>
                  <T v="small" c={color.muted} numberOfLines={1}>
                    {r.token.name} · {short(r.address)}
                  </T>
                </View>
              </View>
            </Rise>

            <Rise i={1}>
              <View style={styles.chartCard}>
                <View style={{ paddingHorizontal: space(2), paddingTop: space(2), gap: 2 }}>
                  <T
                    v="display"
                    accessibilityLabel={`Price ${r.token.priceUsd !== null ? money(r.token.priceUsd) : 'unknown'}`}
                  >
                    {r.token.priceUsd !== null ? money(r.token.priceUsd) : '—'}
                  </T>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(0.5), flexWrap: 'wrap' }}>
                    {chg != null ? (
                      <Icon
                        name={chg < 0 ? 'arrow-bottom-right' : 'arrow-top-right'}
                        size={18}
                        c={chg < 0 ? color.muted : color.safe}
                      />
                    ) : null}
                    <T v="smallStrong" c={chg == null ? color.muted : chg < 0 ? color.text : color.safe}>
                      {chg == null ? '24h change not reported' : `${Math.abs(chg).toFixed(1)}% today`}
                    </T>
                    {rangeChg !== null && range !== '1D' ? (
                      <T v="small" c={color.muted}>
                        {`· ${rangeChg >= 0 ? '+' : '−'}${Math.abs(rangeChg).toFixed(1)}% over ${range}`}
                      </T>
                    ) : null}
                    {fiat !== 'usd' && r.token.priceUsd !== null ? (
                      <T v="small" c={color.faint}>
                        {`· ${price(r.token.priceUsd)} USD`}
                      </T>
                    ) : null}
                  </View>
                </View>
                <View style={{ marginTop: space(2) }}>
                  {r.token.topPool && !series.isError ? (
                    <RidgeChart
                      points={pts}
                      height={190}
                      fmt={(v) => money(v)}
                      tone={color.ice}
                      floor={pts.length ? pts[pts.length - 1].v * 0.7 : null}
                      floorLabel="−30% guard fires here"
                    />
                  ) : (
                    <View style={styles.chartEmpty}>
                      <T v="small" c={color.muted}>
                        {r.token.topPool
                          ? 'Price history not available for this pool.'
                          : 'No trading pool, so no price history.'}
                      </T>
                    </View>
                  )}
                </View>
                <View style={{ padding: space(1.5) }}>
                  <Segmented options={RANGES} value={range} onChange={setRange} />
                </View>
              </View>
            </Rise>

            <Rise i={2}>
              <View style={styles.riskCard}>
                <View style={{ flex: 1, gap: space(1) }}>
                  <T v="headline" c={risk[level].fg}>
                    {level === 'ok' ? 'Low rug risk' : level === 'caution' ? 'Some rug risk' : 'High rug risk'}
                  </T>
                  <RiskBand level={level} />
                  <T v="small" c={color.muted}>
                    {r.warnings.length
                      ? `${r.warnings.length} warning${r.warnings.length > 1 ? 's' : ''} below`
                      : 'No warnings from CoinGecko'}
                  </T>
                </View>
              </View>
            </Rise>

            {r.info?.top10Pct != null ? (
              <Card style={{ paddingVertical: space(2) }}>
                <HolderBar pct={r.info.top10Pct} />
              </Card>
            ) : null}

            {r.warnings.length ? (
              <Card>
                {r.warnings.map((w, i) => {
                  const lvl = /honeypot|freeze/i.test(w) ? 'danger' : 'caution'
                  return (
                    <View key={w} style={[styles.warn, i < r.warnings.length - 1 && styles.hair]}>
                      <View style={[styles.warnIcon, { backgroundColor: risk[lvl].fg + '22' }]}>
                        <Icon
                          name={lvl === 'danger' ? 'alert-octagon-outline' : 'alert-outline'}
                          size={18}
                          c={risk[lvl].fg}
                        />
                      </View>
                      <T v="small" style={{ flex: 1 }}>
                        {w}
                      </T>
                    </View>
                  )
                })}
              </Card>
            ) : null}

            <Card>
              <DataRow icon="water-outline" k="Liquidity" v={money(r.token.reserveUsd, true)} />
              <DataRow icon="swap-horizontal" k="24h volume" v={money(r.token.volume24hUsd, true)} />
              <DataRow
                icon="account-group-outline"
                k="Holders"
                v={r.info?.holdersCount != null ? r.info.holdersCount.toLocaleString() : '—'}
              />
              <DataRow
                icon="printer-outline"
                k="Mint authority"
                v={r.info ? onOff(r.info.mintAuthority) : '—'}
                c={r.info && onOff(r.info.mintAuthority) === 'On' ? color.caution : color.text}
              />
              <DataRow
                icon="snowflake"
                k="Freeze authority"
                v={r.info ? onOff(r.info.freezeAuthority) : '—'}
                c={r.info && onOff(r.info.freezeAuthority) === 'On' ? color.rescue : color.text}
              />
              <DataRow
                icon="water-off-outline"
                k="Last liquidity pull"
                v={
                  lastPull
                    ? `${money(lastPull.volumeUsd, true)} · ${new Date(lastPull.at).toLocaleDateString([], { day: '2-digit', month: 'short' })}`
                    : pull.isError
                      ? 'Not covered'
                      : '—'
                }
                last
              />
            </Card>
            <Attribution at={lookup.dataUpdatedAt} />
          </View>
        ) : null}

        <View style={styles.sms}>
          <View style={styles.warnIcon}>
            <Icon name="message-text-outline" size={18} c={color.ice} />
          </View>
          <View style={{ flex: 1, gap: 2 }}>
            <T v="bodyStrong">No internet?</T>
            <T v="small" c={color.muted}>
              Text <T v="smallStrong">? {(r?.token.symbol ?? query) || 'BONK'}</T> to a relay and the same report comes
              back by SMS.
              {numbers.data?.length
                ? ` Relay${numbers.data.length > 1 ? 's' : ''}: ${numbers.data.slice(0, 3).join(', ')}`
                : ' No relay number is known yet.'}
            </T>
          </View>
        </View>
      </Screen>
    </View>
  )
}

const styles = StyleSheet.create({
  idRow: { flexDirection: 'row', alignItems: 'center', gap: space(1.5) },
  chartCard: {
    backgroundColor: color.surface,
    borderRadius: radius.lg,
    overflow: 'hidden',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: color.line,
  },
  chartEmpty: { height: 120, alignItems: 'center', justifyContent: 'center' },
  riskCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space(2),
    padding: space(2),
    backgroundColor: color.surface,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: color.line,
  },
  warn: { flexDirection: 'row', alignItems: 'center', gap: space(1.5), minHeight: 52, paddingVertical: space(1) },
  warnIcon: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: color.ice + '1F',
  },
  hair: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: color.line },
  sms: {
    flexDirection: 'row',
    gap: space(1.5),
    padding: space(2),
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: color.line,
    borderStyle: 'dashed',
  },
})
