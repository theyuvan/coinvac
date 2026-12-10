import { Redirect } from 'expo-router'
import { useMobileWallet } from '@wallet-ui/react-native-web3js'
import { useSettings } from '@/lib/settings'

export default function Index() {
  const { onboarded } = useSettings()
  const { account } = useMobileWallet()
  return <Redirect href={onboarded && account ? '/(tabs)' : '/onboarding'} />
}
