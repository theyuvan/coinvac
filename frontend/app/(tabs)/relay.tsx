import { useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { StyleSheet, Switch, View } from 'react-native'
import { Notice, Screen, TopBar, useSnack } from '@/components/ui/chrome'
import { Button, Card, DataRow, Field, ListItem, Section } from '@/components/ui/controls'
import { Flap } from '@/components/ui/flap'
import { T } from '@/components/ui/text'
import { color, space } from '@/components/ui/theme'
import { FailsafeSms, requestNotificationPermission, requestSmsPermissions } from '@/modules/failsafe-sms'
import { getRelayKey } from '@/lib/keys'
import { short } from '@/lib/guards'
import { smsAvailable } from '@/lib/killswitch'
import { startRelay, stopRelay, useRelayState } from '@/lib/relay'
import { prefs } from '@/lib/storage'
import { humanError } from '@/lib/tx'

export default function Relay() {
  const s = useRelayState()
  const snack = useSnack()
  const key = useQuery({ queryKey: ['relayKey'], queryFn: async () => (await getRelayKey()).publicKey.toBase58(), staleTime: Infinity })
  const [number, setNumber] = useState('')
  const readPerm = () => ({ sms: !!FailsafeSms?.hasPermissions(), battery: !!FailsafeSms?.isIgnoringBatteryOptimizations() })
  const [perm, setPerm] = useState(readPerm)
  const hasSms = smsAvailable()
  const refreshPerm = () => setPerm(readPerm())
  useEffect(() => {
    void prefs.get('relaySmsNumber').then((n) => setNumber(n ?? ''))
  }, [])

  async function toggle(on: boolean) {
    try {
      if (on) {
        await requestNotificationPermission()
        if (hasSms) await requestSmsPermissions()
        refreshPerm()
        await startRelay()
        snack('Relay mode is on. This phone now watches guards.')
      } else {
        await stopRelay()
        snack('Relay mode is off.')
      }
    } catch (e) {
      snack(humanError(e))
    }
  }

  const word = s.starting ? 'START' : s.on ? (Object.keys(s.armed).length ? 'ARMED' : 'WATCH') : 'OFF'
  const fg = word === 'ARMED' ? color.armed : word === 'OFF' ? color.retired : color.moved

  return (
    <View style={{ flex: 1 }}>
      <TopBar title="Relay" />
      <Screen>
        <Card>
          <View style={styles.toggle}>
            <View style={{ flex: 1, gap: 2 }}>
              <T v="bodyStrong">Relay mode</T>
              <T v="small" c={color.muted}>
                This phone watches every guard, warns owners and moves funds to their safe wallets.
              </T>
            </View>
            <Switch
              value={s.on || s.starting}
              disabled={s.starting}
              onValueChange={(v) => void toggle(v)}
              accessibilityLabel="Relay mode"
              trackColor={{ false: color.line, true: color.shell }}
              thumbColor={s.on ? color.onShell : color.muted}
            />
          </View>
        </Card>

        {s.lastError ? <Notice level="danger" title="Relay hit a problem" body={s.lastError} /> : null}

        <View style={{ gap: space(2) }}>
          <Flap word={word} fg={fg} bg={color.row} size="large" />
          <View style={styles.stats}>
            <Stat n={s.guardsWatched} label="guards watched" />
            <Stat n={s.rescues} label="rescues" />
            <Stat n={Object.keys(s.armed).length} label="pending" c={Object.keys(s.armed).length ? color.armed : undefined} />
          </View>
        </View>

        <Section title="This relay">
          <Card>
            <DataRow k="Relay key" v={key.data ? short(key.data, 6) : '…'} />
            <DataRow k="Registered" v={s.registered === null ? 'Not yet' : s.registered ? 'Yes, onchain' : 'No'} />
            <DataRow k="Checks" v="Every 15 s" last />
          </Card>
          <T v="small" c={color.muted}>
            The relay key only pays fees and signs rescues. The program decides where funds go.
          </T>
        </Section>

        {hasSms ? (
          <Section title="SMS">
            <Field
              label="This phone's number"
              placeholder="+91 98765 43210"
              keyboardType="phone-pad"
              value={number}
              onChangeText={setNumber}
              onEndEditing={() => void prefs.set('relaySmsNumber', number.trim())}
              help="Published with the relay so owners can send kill switch, STOP and Ask by SMS. Set it before turning Relay mode on."
            />
            <Card>
              <ListItem
                icon="message-processing-outline"
                title="SMS permission"
                sub={perm.sms ? 'On: receives commands, sends alerts' : 'Off: owners cannot reach this relay by SMS'}
                trailing={perm.sms ? <T v="data" c={color.moved}>ON</T> : <Button kind="text" label="Allow" onPress={() => void requestSmsPermissions().then(refreshPerm)} />}
              />
              <ListItem
                icon="battery-heart-variant"
                title="Run in the background"
                sub={perm.battery ? 'Battery optimisation is off for Failsafe' : 'Android may pause the relay to save battery'}
                trailing={perm.battery ? <T v="data" c={color.moved}>ON</T> : <Button kind="text" label="Allow" onPress={() => FailsafeSms?.requestIgnoreBatteryOptimizations()} />}
                last
              />
            </Card>
          </Section>
        ) : (
          <Notice level="info" icon="cellphone-off" title="No SMS on this device" body="Relay mode still works over the internet." />
        )}

        <Section title="Log">
          {s.log.length ? (
            <Card>
              {s.log.slice(0, 20).map((l, i, a) => (
                <View key={`${l.at}-${i}`} style={[styles.logRow, i < a.length - 1 && styles.hair]}>
                  <T v="data" c={color.faint} style={{ width: 72 }}>
                    {new Date(l.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })}
                  </T>
                  <T v="small" style={{ flex: 1 }}>
                    {l.text}
                  </T>
                </View>
              ))}
            </Card>
          ) : (
            <T v="small" c={color.muted}>
              Nothing yet. Events show here once Relay mode is on.
            </T>
          )}
        </Section>
      </Screen>
    </View>
  )
}

function Stat({ n, label, c = color.text }: { n: number; label: string; c?: string }) {
  return (
    <View style={{ flex: 1 }}>
      <T v="headline" c={c} style={{ fontFamily: 'OverpassMono_700Bold' }}>
        {n}
      </T>
      <T v="small" c={color.muted}>
        {label}
      </T>
    </View>
  )
}

const styles = StyleSheet.create({
  toggle: { flexDirection: 'row', alignItems: 'center', gap: space(2), minHeight: 72, paddingVertical: space(1) },
  stats: { flexDirection: 'row', gap: space(2) },
  logRow: { flexDirection: 'row', gap: space(1), paddingVertical: space(1) },
  hair: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: color.line },
})
