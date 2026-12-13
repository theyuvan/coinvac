import { useQuery, useQueryClient } from '@tanstack/react-query'
import { router } from 'expo-router'
import { useEffect, useState } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'
import { Notice, Screen, TopBar, useSnack } from '@/components/ui/chrome'
import { Button, Card, DataRow, Field, Icon, ListItem, M3Switch, Section } from '@/components/ui/controls'
import { Contours } from '@/components/ui/art'
import { Beacon } from '@/components/ui/bits'
import { T } from '@/components/ui/text'
import { color, radius, space } from '@/components/ui/theme'
import { FailsafeSms, requestNotificationPermission, requestSmsPermissions } from '@/modules/failsafe-sms'
import { getRelayKey } from '@/lib/keys'
import { short } from '@/lib/guards'
import { smsAvailable } from '@/lib/killswitch'
import { publishedSmsNumber, saveSmsNumber, startRelay, stopRelay, useRelayState } from '@/lib/relay'
import { flagOf, joinNumber, setSmsCountry, splitNumber, useSmsCountry } from '@/lib/countries'
import { prefs } from '@/lib/storage'
import { humanError } from '@/lib/tx'
import { cloudRelayStatus } from '@/lib/services'

export default function Relay() {
  const s = useRelayState()
  const snack = useSnack()
  const key = useQuery({
    queryKey: ['relayKey'],
    queryFn: async () => (await getRelayKey()).publicKey.toBase58(),
    staleTime: Infinity,
  })
  const [national, setNational] = useState('')
  const country = useSmsCountry()
  const fullNumber = joinNumber(country, national)
  const [saving, setSaving] = useState(false)
  const qc = useQueryClient()
  const published = useQuery({ queryKey: ['relaySmsPublished'], queryFn: publishedSmsNumber })
  const readPerm = () => ({
    sms: !!FailsafeSms?.hasPermissions(),
    battery: !!FailsafeSms?.isIgnoringBatteryOptimizations(),
  })
  const [perm, setPerm] = useState(readPerm)
  const hasSms = smsAvailable()
  const refreshPerm = () => setPerm(readPerm())
  useEffect(() => {
    void prefs.get('relaySmsNumber').then((n) => {
      const parts = n ? splitNumber(n) : null
      if (!parts) return
      setSmsCountry(parts.country)
      setNational(parts.national)
    })
  }, [])

  async function saveNumber() {
    setSaving(true)
    try {
      const r = await saveSmsNumber(fullNumber)
      await qc.invalidateQueries({ queryKey: ['relaySmsPublished'] })
      await qc.invalidateQueries({ queryKey: ['relays'] })
      snack(
        !r.number
          ? 'Number removed. Owners reach this relay over the internet only.'
          : r.published
            ? 'Number saved and published. Owners can now reach this relay by SMS.'
            : 'Number saved. It is published when you turn Relay mode on.',
      )
    } catch (e) {
      snack(humanError(e))
    } finally {
      setSaving(false)
    }
  }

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

  const pending = Object.keys(s.armed).length
  const word = s.starting
    ? 'Starting relay'
    : s.on
      ? pending
        ? 'Rescue pending'
        : 'Relay is watching'
      : 'Relay is off'
  const fg = pending ? color.rescue : s.on || s.starting ? color.safe : color.retired

  return (
    <View style={{ flex: 1 }}>
      <TopBar title="Relay" contour />
      <Screen>
        <View style={styles.hero}>
          <Contours opacity={0.35} />
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <Beacon active={s.on} c={fg} size={64} />
            <M3Switch
              value={s.on || s.starting}
              disabled={s.starting}
              onChange={(v) => void toggle(v)}
              label="Relay mode"
            />
          </View>
          <View style={{ gap: 2, marginTop: space(1.5) }}>
            <T v="title" c={fg} style={{ fontSize: 22, lineHeight: 28 }}>
              {word}
            </T>
            <T v="small" c={color.muted}>
              {s.on
                ? 'Checks CoinGecko every 15 s for every guard on the network.'
                : 'Turn on to watch other people’s guards, warn them and carry out their rescues.'}
            </T>
          </View>
          <T v="smallStrong" c={color.muted} style={{ marginTop: space(2) }}>
            <T v="smallStrong" c={color.text}>
              {s.guardsWatched}
            </T>{' '}
            watched ·{' '}
            <T v="smallStrong" c={s.rescues ? color.safe : color.text}>
              {s.rescues}
            </T>{' '}
            rescued ·{' '}
            <T v="smallStrong" c={pending ? color.rescue : color.text}>
              {pending}
            </T>{' '}
            pending
          </T>
        </View>

        {s.lastError ? <Notice level="danger" title="Relay hit a problem" body={s.lastError} /> : null}

        <CloudRelayCard />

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
              placeholder="98765 43210"
              keyboardType="phone-pad"
              textContentType="telephoneNumber"
              autoComplete="tel"
              value={national}
              onChangeText={setNational}
              left={
                <Pressable
                  onPress={() => router.push('/country')}
                  accessibilityRole="button"
                  accessibilityLabel={`Country code ${country.name}, plus ${country.dial}. Change`}
                  hitSlop={8}
                  style={styles.dial}
                >
                  <T v="body">{flagOf(country.iso)}</T>
                  <T v="dataStrong">+{country.dial}</T>
                  <Icon name="menu-down" c={color.muted} />
                </Pressable>
              }
              help={
                published.data
                  ? `Published: ${published.data}. Owners can send kill switch, STOP and Ask to it by SMS. Replies must go as plain SMS, not RCS chat.`
                  : published.data === ''
                    ? 'No number published yet. Owners can reach this relay over the internet only.'
                    : 'Published with the relay so owners can send kill switch, STOP and Ask by SMS.'
              }
            />
            <Button
              label={published.data === null || published.data === undefined ? 'Save number' : 'Save and publish'}
              icon="content-save-outline"
              busy={saving}
              disabled={saving || fullNumber === (published.data ?? undefined)}
              onPress={() => void saveNumber()}
            />
            <Card>
              <ListItem
                icon="message-processing-outline"
                title="SMS permission"
                sub={perm.sms ? 'On: receives commands, sends alerts' : 'Off: owners cannot reach this relay by SMS'}
                trailing={
                  perm.sms ? (
                    <T v="label" c={color.safe}>
                      On
                    </T>
                  ) : (
                    <Button kind="text" label="Allow" onPress={() => void requestSmsPermissions().then(refreshPerm)} />
                  )
                }
              />
              <ListItem
                icon="battery-heart-variant"
                title="Run in the background"
                sub={
                  perm.battery
                    ? 'Battery optimisation is off for Coinvac'
                    : 'Android may pause the relay to save battery'
                }
                trailing={
                  perm.battery ? (
                    <T v="label" c={color.safe}>
                      On
                    </T>
                  ) : (
                    <Button
                      kind="text"
                      label="Allow"
                      onPress={() => FailsafeSms?.requestIgnoreBatteryOptimizations()}
                    />
                  )
                }
                last
              />
            </Card>
          </Section>
        ) : (
          <Notice
            level="info"
            icon="cellphone-off"
            title="No SMS on this device"
            body="Relay mode still works over the internet."
          />
        )}

        <Section title="Log">
          {s.log.length ? (
            <Card>
              {s.log.slice(0, 20).map((l, i, a) => (
                <View key={`${l.at}-${i}`} style={[styles.logRow, i < a.length - 1 && styles.hair]}>
                  <T v="data" c={color.faint} style={{ width: 72, fontSize: 13 }}>
                    {new Date(l.at).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                      second: '2-digit',
                      hour12: false,
                    })}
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

const styles = StyleSheet.create({
  dial: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space(0.5),
    minHeight: 48,
    paddingRight: space(1.5),
    marginRight: space(1.5),
    borderRightWidth: StyleSheet.hairlineWidth,
    borderRightColor: color.line,
  },
  toggle: { flexDirection: 'row', alignItems: 'center', gap: space(2), minHeight: 72, paddingVertical: space(1) },
  stats: { flexDirection: 'row', gap: space(1.5) },
  stat: {
    flex: 1,
    gap: 2,
    padding: space(1.5),
    borderRadius: radius.md,
    backgroundColor: color.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: color.line,
  },
  hero: {
    padding: space(2.5),
    borderRadius: radius.lg,
    backgroundColor: '#0E1C28',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: color.line,
    overflow: 'hidden',
  },
  logRow: { flexDirection: 'row', gap: space(1), paddingVertical: space(1) },
  hair: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: color.line },
})

/** The always-on cloud relay: watches every guard and alerts by push, even when no phone relay is on. */
function CloudRelayCard() {
  const q = useQuery({ queryKey: ['cloud-relay'], queryFn: cloudRelayStatus, refetchInterval: 30_000 })
  const st = q.data
  if (!st?.configured) return null
  const ago = st.lastRoundAt ? Math.max(0, Math.round((Date.now() - Date.parse(st.lastRoundAt)) / 1000)) : null
  const live = ago !== null && ago < 180
  return (
    <Section title="Cloud relay">
      <Card>
        <DataRow k="Status" v={live ? 'Watching 24/7' : 'Not responding'} />
        <DataRow k="Guards watched" v={String(st.guardsWatched)} />
        <DataRow k="Last check" v={ago === null ? 'Not yet' : ago < 60 ? `${ago} s ago` : `${Math.round(ago / 60)} min ago`} last />
      </Card>
      <T v="small" c={color.muted}>
        Runs in the cloud, so guards stay covered while this phone is off. It alerts by push; STOP reaches it over the internet.
      </T>
    </Section>
  )
}
