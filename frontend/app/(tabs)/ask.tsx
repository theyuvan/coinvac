import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { View } from 'react-native'
import { price } from '@failsafe/core'
import { Attribution, Notice, Screen, TopBar } from '@/components/ui/chrome'
import { Button, Card, Chip, ChipRow, DataRow, Field, Icon } from '@/components/ui/controls'
import { Flap } from '@/components/ui/flap'
import { T } from '@/components/ui/text'
import { color, risk, space, type Risk } from '@/components/ui/theme'
import { short, useMoney } from '@/lib/guards'
import { cachedRelayNumbers, useTokenLookup } from '@/lib/queries'
import { cg } from '@/lib/services'
import { useSettings } from '@/lib/settings'

const QUICK = ['BONK', 'WIF', 'JUP', 'POPCAT']

const onOff = (v: string | null) => (v && v !== 'no' && v !== 'null' ? 'ON' : 'OFF')

export default function Ask() {
  const [input, setInput] = useState('')
  const [query, setQuery] = useState('')
  const lookup = useTokenLookup(query)
  const r = lookup.data
  const money = useMoney()
  const { fiat } = useSettings()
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
  const numbers = useQuery({ queryKey: ['relayNumbers'], queryFn: cachedRelayNumbers })

  const level: Risk = !r ? 'ok' : r.warnings.some((w) => /honeypot|freeze/i.test(w)) ? 'danger' : r.warnings.length ? 'caution' : 'ok'
  const chg = r ? change.data?.[r.address]?.change24h : null
  const lastPull = pull.data?.[0]

  const ask = (q: string) => {
    setInput(q)
    setQuery(q.trim())
  }

  return (
    <View style={{ flex: 1 }}>
      <TopBar title="Ask" />
      <Screen>
        <View style={{ gap: space(1.5) }}>
          <Field
            label="Token"
            placeholder="Symbol, name or address"
            value={input}
            onChangeText={setInput}
            returnKeyType="search"
            onSubmitEditing={() => ask(input)}
          />
          <ChipRow>
            {QUICK.map((q) => (
              <Chip key={q} mono label={q} selected={query.toUpperCase() === q} onPress={() => ask(q)} />
            ))}
          </ChipRow>
          <Button label="Get report" icon="magnify" disabled={input.trim().length < 2} busy={lookup.isFetching} onPress={() => ask(input)} />
        </View>

        {lookup.error ? (
          <Notice level="danger" icon="cloud-off-outline" title="CoinGecko could not be reached" body="Check your connection, or text the question to a relay below." />
        ) : query && !lookup.isFetching && r === null ? (
          <Notice level="info" title={`Nothing found for “${query}”`} body="Try the token’s contract address. Only Solana tokens with a pool are covered." />
        ) : null}

        {r ? (
          <View style={{ gap: space(2) }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <View style={{ flex: 1 }}>
                <T v="headline">{r.token.symbol.toUpperCase()}</T>
                <T v="small" c={color.muted} numberOfLines={1}>
                  {r.token.name} · {short(r.address)}
                </T>
              </View>
              <Flap word={risk[level].label} width={risk[level].label.length} fg={risk[level].fg} bg={color.row} />
            </View>
            <View>
              <T v="display" accessibilityLabel={`Price ${r.token.priceUsd !== null ? money(r.token.priceUsd) : 'unknown'}`}>
                {r.token.priceUsd !== null ? money(r.token.priceUsd) : '—'}
              </T>
              <T v="data" c={chg == null ? color.muted : chg < 0 ? color.armed : color.moved}>
                {chg == null ? '24h change not reported' : `${chg >= 0 ? '+' : '−'}${Math.abs(chg).toFixed(1)}% in 24h${fiat !== 'usd' && r.token.priceUsd !== null ? ` · ${price(r.token.priceUsd)} USD` : ''}`}
              </T>
            </View>

            {r.warnings.length ? (
              <Card>
                {r.warnings.map((w, i) => {
                  const lvl = /honeypot|freeze/i.test(w) ? 'danger' : 'caution'
                  return (
                    <View key={w} style={{ flexDirection: 'row', alignItems: 'center', gap: space(1), minHeight: 40, borderBottomWidth: i < r.warnings.length - 1 ? 0.5 : 0, borderBottomColor: color.line }}>
                      <Icon name={lvl === 'danger' ? 'alert-octagon-outline' : 'alert-outline'} size={20} c={risk[lvl].fg} />
                      <T v="small" style={{ flex: 1 }}>
                        {w}
                      </T>
                    </View>
                  )
                })}
              </Card>
            ) : null}

            <Card>
              <DataRow k="Liquidity" v={money(r.token.reserveUsd, true)} />
              <DataRow k="24h volume" v={money(r.token.volume24hUsd, true)} />
              <DataRow k="Top 10 holders" v={r.info?.top10Pct != null ? `${r.info.top10Pct.toFixed(0)}%` : '—'} />
              <DataRow k="Holders" v={r.info?.holdersCount != null ? r.info.holdersCount.toLocaleString() : '—'} />
              <DataRow k="Mint authority" v={r.info ? onOff(r.info.mintAuthority) : '—'} c={r.info && onOff(r.info.mintAuthority) === 'ON' ? color.shell : color.text} />
              <DataRow k="Freeze authority" v={r.info ? onOff(r.info.freezeAuthority) : '—'} c={r.info && onOff(r.info.freezeAuthority) === 'ON' ? color.armed : color.text} />
              <DataRow
                k="Last liquidity pull"
                v={lastPull ? `${money(lastPull.volumeUsd, true)} · ${new Date(lastPull.at).toLocaleDateString([], { day: '2-digit', month: 'short' })}` : pull.isError ? 'Not covered for this pool' : '—'}
                last
              />
            </Card>
            <Attribution at={lookup.dataUpdatedAt} />
          </View>
        ) : null}

        <Card>
          <View style={{ paddingVertical: space(1), gap: space(0.5) }}>
            <T v="bodyStrong">No internet?</T>
            <T v="small" c={color.muted}>
              Text <T v="data">? {(r?.token.symbol ?? query) || 'BONK'}</T> to a relay and the same report comes back by SMS.
              {numbers.data?.length ? ` Relay: ${numbers.data[0]}` : ' No relay number is known yet.'}
            </T>
          </View>
        </Card>
      </Screen>
    </View>
  )
}
