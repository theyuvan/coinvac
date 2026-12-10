import { Notice } from './ui/chrome'
import { useBackendStatus } from '@/lib/queries'

export function BackendNotices() {
  const { data: be, refetch, isFetching } = useBackendStatus()
  if (!be) return null
  if (!be.proxy)
    return (
      <Notice
        level="danger"
        icon="cloud-off-outline"
        title="Can't reach Failsafe"
        body="Guards already set keep working on the relays. New guards, reports and the online kill switch wait until the connection is back."
        action={{ label: 'Try again', onPress: () => void refetch(), busy: isFetching }}
      />
    )
  if (!be.program)
    return (
      <Notice
        level="caution"
        icon="progress-wrench"
        title="Failsafe program is not on devnet yet"
        body="Reports and Relay mode work now. Setting guards opens once the program is deployed."
      />
    )
  return null
}
