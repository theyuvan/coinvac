import { router } from 'expo-router'
import { useState } from 'react'
import { FlatList, Pressable, StyleSheet, View } from 'react-native'
import { TopBar } from '@/components/ui/chrome'
import { Field, Icon } from '@/components/ui/controls'
import { T } from '@/components/ui/text'
import { color, space } from '@/components/ui/theme'
import { COUNTRIES, flagOf, setSmsCountry, useSmsCountry } from '@/lib/countries'

/** Picks the country code for the relay SMS number. */
export default function CountryPicker() {
  const current = useSmsCountry()
  const [q, setQ] = useState('')
  const needle = q.trim().toLowerCase().replace(/^\+/, '')
  const list = COUNTRIES.filter(
    (c) =>
      !needle ||
      c.name.toLowerCase().includes(needle) ||
      c.iso.toLowerCase() === needle ||
      c.dial.startsWith(needle),
  )
  return (
    <View style={{ flex: 1, backgroundColor: color.ground }}>
      <TopBar title="Country code" back />
      <View style={{ padding: space(2), paddingBottom: space(1) }}>
        <Field label="Search" placeholder="Country or code, like India or +91" value={q} onChangeText={setQ} />
      </View>
      <FlatList
        data={list}
        keyExtractor={(c) => c.iso}
        keyboardShouldPersistTaps="handled"
        accessibilityRole="radiogroup"
        ListEmptyComponent={
          <T v="body" c={color.muted} style={{ padding: space(2) }}>
            No country matches “{q}”.
          </T>
        }
        renderItem={({ item }) => (
          <Pressable
            onPress={() => {
              setSmsCountry(item)
              router.back()
            }}
            accessibilityRole="radio"
            accessibilityLabel={`${item.name}, plus ${item.dial}`}
            accessibilityState={{ selected: item.iso === current.iso }}
            android_ripple={{ color: '#FFFFFF14' }}
            style={styles.row}
          >
            <T v="body" style={{ width: 32 }}>
              {flagOf(item.iso)}
            </T>
            <T v="body" style={{ flex: 1 }}>
              {item.name}
            </T>
            <T v="data" c={color.muted}>
              +{item.dial}
            </T>
            {item.iso === current.iso ? <Icon name="check" c={color.rescue} /> : <View style={{ width: 24 }} />}
          </Pressable>
        )}
      />
    </View>
  )
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 56,
    paddingHorizontal: space(2),
    gap: space(1.5),
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: color.line,
  },
})
