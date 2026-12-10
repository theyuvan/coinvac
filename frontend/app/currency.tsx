import { router } from 'expo-router'
import { useState } from 'react'
import { FlatList, Pressable, StyleSheet, View } from 'react-native'
import { TopBar } from '@/components/ui/chrome'
import { Field, Icon } from '@/components/ui/controls'
import { T } from '@/components/ui/text'
import { color, space } from '@/components/ui/theme'
import { FIATS, type Fiat } from '@/lib/fiat'
import { useSettings } from '@/lib/settings'

// Hermes has no working Intl.DisplayNames, so names are listed here.
const NAMES: Record<Fiat, string> = {
  usd: 'US dollar',
  inr: 'Indian rupee',
  eur: 'Euro',
  gbp: 'British pound',
  jpy: 'Japanese yen',
  cny: 'Chinese yuan',
  krw: 'South Korean won',
  idr: 'Indonesian rupiah',
  php: 'Philippine peso',
  vnd: 'Vietnamese dong',
  thb: 'Thai baht',
  myr: 'Malaysian ringgit',
  sgd: 'Singapore dollar',
  hkd: 'Hong Kong dollar',
  twd: 'New Taiwan dollar',
  aud: 'Australian dollar',
  nzd: 'New Zealand dollar',
  cad: 'Canadian dollar',
  mxn: 'Mexican peso',
  brl: 'Brazilian real',
  ars: 'Argentine peso',
  clp: 'Chilean peso',
  cop: 'Colombian peso',
  pen: 'Peruvian sol',
  chf: 'Swiss franc',
  sek: 'Swedish krona',
  nok: 'Norwegian krone',
  dkk: 'Danish krone',
  pln: 'Polish zloty',
  czk: 'Czech koruna',
  huf: 'Hungarian forint',
  ron: 'Romanian leu',
  bgn: 'Bulgarian lev',
  try: 'Turkish lira',
  uah: 'Ukrainian hryvnia',
  rub: 'Russian ruble',
  ils: 'Israeli shekel',
  aed: 'UAE dirham',
  sar: 'Saudi riyal',
  kwd: 'Kuwaiti dinar',
  bhd: 'Bahraini dinar',
  qar: 'Qatari riyal',
  omr: 'Omani rial',
  egp: 'Egyptian pound',
  ngn: 'Nigerian naira',
  kes: 'Kenyan shilling',
  ghs: 'Ghanaian cedi',
  zar: 'South African rand',
  mad: 'Moroccan dirham',
  pkr: 'Pakistani rupee',
  bdt: 'Bangladeshi taka',
  lkr: 'Sri Lankan rupee',
  npr: 'Nepalese rupee',
  mmk: 'Myanmar kyat',
  kzt: 'Kazakhstani tenge',
  gel: 'Georgian lari',
  uzs: 'Uzbekistani som',
}
const nameOf = (f: Fiat) => NAMES[f]

export default function Currency() {
  const { fiat, setFiat } = useSettings()
  const [q, setQ] = useState('')
  const list = FIATS.filter(
    (f) => !q || f.includes(q.toLowerCase()) || nameOf(f).toLowerCase().includes(q.toLowerCase()),
  )
  return (
    <View style={{ flex: 1, backgroundColor: color.ground }}>
      <TopBar title="Currency" back />
      <View style={{ padding: space(2), paddingBottom: space(1) }}>
        <Field label="Search" placeholder="Code or name" value={q} onChangeText={setQ} />
      </View>
      <FlatList
        data={list}
        keyExtractor={(f) => f}
        accessibilityRole="radiogroup"
        renderItem={({ item }) => (
          <Pressable
            onPress={() => {
              setFiat(item)
              router.back()
            }}
            accessibilityRole="radio"
            accessibilityState={{ selected: item === fiat }}
            android_ripple={{ color: '#FFFFFF14' }}
            style={styles.row}
          >
            <T v="dataStrong" style={{ width: 56 }}>
              {item.toUpperCase()}
            </T>
            <T v="body" c={color.muted} style={{ flex: 1 }}>
              {nameOf(item)}
            </T>
            {item === fiat ? <Icon name="check" c={color.rescue} /> : null}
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
    gap: space(1),
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: color.line,
  },
})
