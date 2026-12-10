import { createContext, useContext, useEffect, useMemo, useState, type PropsWithChildren } from 'react'
import { localeFiat, type Fiat } from './fiat'
import { prefs } from './storage'

interface Settings {
  ready: boolean
  fiat: Fiat
  setFiat: (f: Fiat) => void
  onboarded: boolean
  setOnboarded: (v: boolean) => void
}

const Ctx = createContext<Settings>({} as Settings)

export function SettingsProvider({ children }: PropsWithChildren) {
  const [ready, setReady] = useState(false)
  const [fiat, setFiatState] = useState<Fiat>(localeFiat())
  const [onboarded, setOnboardedState] = useState(false)

  useEffect(() => {
    void (async () => {
      const [f, o] = await Promise.all([prefs.get('fiat'), prefs.get('onboarded')])
      if (f) setFiatState(f as Fiat)
      setOnboardedState(o === '1')
      setReady(true)
    })()
  }, [])

  const value = useMemo<Settings>(
    () => ({
      ready,
      fiat,
      setFiat: (f) => {
        setFiatState(f)
        void prefs.set('fiat', f)
      },
      onboarded,
      setOnboarded: (v) => {
        setOnboardedState(v)
        void prefs.set('onboarded', v ? '1' : '0')
      },
    }),
    [ready, fiat, onboarded],
  )
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export const useSettings = () => useContext(Ctx)
