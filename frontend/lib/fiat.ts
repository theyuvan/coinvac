import { getLocales } from 'expo-localization'

/** Every vs_currency CoinGecko's /simple/price accepts that is a fiat currency. */
export const FIATS = [
  'usd',
  'inr',
  'eur',
  'gbp',
  'jpy',
  'cny',
  'krw',
  'idr',
  'php',
  'vnd',
  'thb',
  'myr',
  'sgd',
  'hkd',
  'twd',
  'aud',
  'nzd',
  'cad',
  'mxn',
  'brl',
  'ars',
  'clp',
  'cop',
  'pen',
  'chf',
  'sek',
  'nok',
  'dkk',
  'pln',
  'czk',
  'huf',
  'ron',
  'bgn',
  'try',
  'uah',
  'rub',
  'ils',
  'aed',
  'sar',
  'kwd',
  'bhd',
  'qar',
  'omr',
  'egp',
  'ngn',
  'kes',
  'ghs',
  'zar',
  'mad',
  'pkr',
  'bdt',
  'lkr',
  'npr',
  'mmk',
  'kzt',
  'gel',
  'uzs',
] as const
export type Fiat = (typeof FIATS)[number]

/** Device locale's currency when CoinGecko supports it, else USD. */
export function localeFiat(): Fiat {
  const code = getLocales()[0]?.currencyCode?.toLowerCase()
  return (FIATS as readonly string[]).includes(code ?? '') ? (code as Fiat) : 'usd'
}

export function formatFiat(value: number | null | undefined, fiat: Fiat, compact = false): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—'
  // Hermes ignores notation: 'compact', so scale by hand: ₹121.5M
  if (compact && Math.abs(value) >= 1000) {
    const [div, suf] =
      Math.abs(value) >= 1e12
        ? [1e12, 'T']
        : Math.abs(value) >= 1e9
          ? [1e9, 'B']
          : Math.abs(value) >= 1e6
            ? [1e6, 'M']
            : [1e3, 'K']
    try {
      const n = new Intl.NumberFormat(undefined, {
        style: 'currency',
        currency: fiat.toUpperCase(),
        maximumFractionDigits: 1,
        minimumFractionDigits: 0,
      }).format(value / div)
      return n.replace(/(\d)(?!.*\d)/, `$1${suf}`)
    } catch {
      return `${(value / div).toFixed(1)}${suf} ${fiat.toUpperCase()}`
    }
  }
  try {
    return new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency: fiat.toUpperCase(),
      notation: compact ? 'compact' : 'standard',
      // small prices keep 3 significant digits (e.g. $0.0000191), others 2 decimals
      ...(compact
        ? { maximumFractionDigits: 1, minimumFractionDigits: 0 }
        : Math.abs(value) > 0 && Math.abs(value) < 1
          ? { maximumSignificantDigits: 3 }
          : { maximumFractionDigits: 2, minimumFractionDigits: 2 }),
    }).format(value)
  } catch {
    return `${value.toFixed(2)} ${fiat.toUpperCase()}`
  }
}
