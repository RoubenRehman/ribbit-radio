export type Claim = {
  /** 1 for whoever started the session, higher for each handover, 0 for everyone else. */
  term: number
  joinedAt: number
}

/**
 * Every browser works out the master by itself from what each person publishes: the latest
 * handover wins, otherwise whoever joined first. If the master leaves, the next in line follows.
 */
export function masterOf(claims: Iterable<readonly [id: string, claim: Claim]>): string | null {
  const [first] = [...claims].sort(
    ([idA, a], [idB, b]) => b.term - a.term || a.joinedAt - b.joinedAt || (idA < idB ? -1 : 1)
  )
  return first?.[0] ?? null
}
