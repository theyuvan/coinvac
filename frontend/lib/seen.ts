/**
 * Which status the owner last saw for each guard. A row whose status changed
 * since then keeps its highlight until the guard is opened.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect } from 'react'
import { prefs } from './storage'

type Seen = Record<string, string>
const KEY = ['seenStatus']

async function load(): Promise<Seen> {
  try {
    return JSON.parse((await prefs.get('seenStatus')) ?? '{}')
  } catch {
    return {}
  }
}

export function useSeenStatus(address: string, status: string) {
  const qc = useQueryClient()
  const seen = useQuery({ queryKey: KEY, queryFn: load, staleTime: Infinity })

  const markSeen = useCallback(() => {
    const next = { ...(qc.getQueryData<Seen>(KEY) ?? {}), [address]: status }
    qc.setQueryData(KEY, next)
    void prefs.set('seenStatus', JSON.stringify(next))
  }, [qc, address, status])

  const last = seen.data?.[address]
  // first sighting of a guard: record it quietly, nothing has changed yet
  useEffect(() => {
    if (seen.data && last === undefined) markSeen()
  }, [seen.data, last, markSeen])

  return { changed: !!seen.data && last !== undefined && last !== status, markSeen }
}
