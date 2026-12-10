import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MobileWalletProvider } from '@wallet-ui/react-native-web3js'
import type { PropsWithChildren } from 'react'
import { SafeAreaProvider } from 'react-native-safe-area-context'
import { CHAIN, RPC_URL } from '@/lib/config'
import { SettingsProvider } from '@/lib/settings'
import { SnackbarProvider } from './ui/chrome'

// Phantom refuses to authorize an app identity without a uri (MWA error -1).
const identity = { name: 'Failsafe', uri: 'https://github.com/theyuvan/coingecko', icon: 'favicon.ico' }
const queryClient = new QueryClient({ defaultOptions: { queries: { retry: 1 } } })

export function AppProviders({ children }: PropsWithChildren) {
  return (
    <SafeAreaProvider>
      <QueryClientProvider client={queryClient}>
        <MobileWalletProvider chain={CHAIN} endpoint={RPC_URL} identity={identity}>
          <SettingsProvider>
            <SnackbarProvider>{children}</SnackbarProvider>
          </SettingsProvider>
        </MobileWalletProvider>
      </QueryClientProvider>
    </SafeAreaProvider>
  )
}
