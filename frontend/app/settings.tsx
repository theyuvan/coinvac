import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useMobileWallet } from '@wallet-ui/react-native-web3js'
import * as Clipboard from 'expo-clipboard'
import { router } from 'expo-router'
import { useState } from 'react'
import { View } from 'react-native'
import { ATTRIBUTION } from '@failsafe/core'
import { Screen, TopBar, useSnack } from '@/components/ui/chrome'
import { Button, Card, DataRow, ListItem, Section } from '@/components/ui/controls'
import { T } from '@/components/ui/text'
import { color, space } from '@/components/ui/theme'
import { FailsafeSms, requestSmsPermissions } from '@/modules/failsafe-sms'
import { PROGRAM, PROXY_URL } from '@/lib/config'
import { getTestFunds } from '@/lib/funds'
import { short } from '@/lib/guards'
import { getPhoneKey } from '@/lib/keys'
import { smsAvailable } from '@/lib/killswitch'
import { useBackendStatus, useHoldings, useRelays } from '@/lib/queries'
import { useSettings } from '@/lib/settings'
import { humanError } from '@/lib/tx'

export default function Settings() {
  const { account, connect, disconnect } = useMobileWallet()
  const owner = account?.publicKey ?? null
  const holdings = useHoldings(owner)
  const backend = useBackendStatus()
  const relays = useRelays()
  const { fiat, setOnboarded } = useSettings()
  const snack = useSnack()
  const qc = useQueryClient()
  const phone = useQuery({
    queryKey: ['phoneKey'],
    queryFn: async () => (await getPhoneKey()).publicKey.toBase58(),
    staleTime: Infinity,
  })
  const [funding, setFunding] = useState(false)
  const [smsOn, setSmsOn] = useState(!!FailsafeSms?.hasPermissions())

  const copy = (v: string, what: string) => void Clipboard.setStringAsync(v).then(() => snack(`${what} copied.`))
  const be = backend.data

  return (
    <View style={{ flex: 1 }}>
      <TopBar title="Settings" back />
      <Screen>
        <Section title="Wallet">
          <Card>
            <ListItem
              icon="wallet-outline"
              title={owner ? short(owner, 6) : 'Not connected'}
              sub={
                holdings.data ? `${holdings.data.sol.toFixed(4)} SOL · ${holdings.data.tokens.length} tokens` : 'Devnet'
              }
              onPress={owner ? () => copy(owner.toBase58(), 'Address') : undefined}
              trailing={
                owner ? (
                  <T v="label" c={color.rescue}>
                    Copy
                  </T>
                ) : undefined
              }
              last
            />
          </Card>
          {!owner ? (
            <Button
              label="Connect wallet"
              icon="wallet-outline"
              big
              onPress={() => void connect().catch((e: unknown) => snack(humanError(e)))}
            />
          ) : null}
          <View style={{ flexDirection: 'row', gap: space(1), flexWrap: 'wrap', display: owner ? 'flex' : 'none' }}>
            <Button
              kind="tonal"
              label="Get test funds"
              icon="water-plus-outline"
              busy={funding}
              disabled={!owner}
              onPress={async () => {
                setFunding(true)
                const r = await getTestFunds(owner!)
                setFunding(false)
                snack(r.message)
                if (r.ok) setTimeout(() => void qc.invalidateQueries({ queryKey: ['holdings'] }), 4000)
              }}
            />
            <Button
              kind="outlined"
              label="Disconnect"
              icon="logout"
              disabled={!owner}
              onPress={async () => {
                await disconnect()
                setOnboarded(false)
                router.replace('/onboarding')
              }}
            />
          </View>
        </Section>

        <Section title="Display">
          <Card>
            <ListItem
              icon="cash-multiple"
              title="Currency"
              sub={`${fiat.toUpperCase()} · prices convert from CoinGecko`}
              onPress={() => router.push('/currency')}
              last
            />
          </Card>
        </Section>

        <Section title="Offline">
          <Card>
            <ListItem
              icon="message-lock-outline"
              title="SMS kill switch"
              sub={
                !smsAvailable()
                  ? 'This device cannot send SMS'
                  : smsOn
                    ? 'On: you can turn guards off with no internet'
                    : 'Off: kill switch needs internet'
              }
              trailing={
                smsAvailable() && !smsOn ? (
                  <Button kind="text" label="Allow" onPress={() => void requestSmsPermissions().then(setSmsOn)} />
                ) : smsOn ? (
                  <T v="data" c={color.safe}>
                    ON
                  </T>
                ) : undefined
              }
            />
            <ListItem
              icon="radio-tower"
              title="Relays reachable by SMS"
              sub={
                relays.data
                  ? `${relays.data.filter((r) => r.smsNumber).length} of ${relays.data.length} relays`
                  : 'Checking…'
              }
              last
            />
          </Card>
        </Section>

        <Section title="Phone key">
          <Card>
            <ListItem
              icon="cellphone-key"
              title={phone.data ? short(phone.data, 6) : '…'}
              sub="Signs STOP and the kill switch from this phone. Kept in the Android keystore. It can turn guards off; it can never move funds."
              last
            />
          </Card>
        </Section>

        <Section title="About">
          <Card>
            <DataRow k="Network" v="Solana devnet" />
            <DataRow
              k="Server"
              v={be ? (be.proxy ? 'Reachable' : 'Unreachable') : 'Checking…'}
              c={be && !be.proxy ? color.error : color.text}
            />
            <DataRow
              k="Program"
              v={be?.program ? short(PROGRAM, 6) : be ? 'Not deployed' : '…'}
              c={be && !be.program ? color.rescue : color.text}
            />
            <DataRow k="Relays registered" v={be ? String(be.relays) : '…'} />
            <DataRow k="Market data" v={ATTRIBUTION.replace('Data: ', '')} />
            <DataRow k="Endpoint" v={PROXY_URL.replace(/^https?:\/\//, '')} last />
          </Card>
        </Section>
      </Screen>
    </View>
  )
}
