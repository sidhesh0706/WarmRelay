import { useCallback, useEffect, useRef, useState } from 'react'
import { describeError, operationLabels, RelayError, retryable, sendWithRetry } from './relay'
import type { BoardSnapshot, Operation, OperationKind, Relay } from './relay'
import { readStored, writeStored } from './storage'

export interface Notice {
  tone: 'success' | 'warning' | 'error'
  title: string
  detail?: string
  claimConflict?: boolean
}

const successTitles: Record<OperationKind, string> = {
  DEMAND: 'Demand updated and open offers reviewed',
  PUBLISH: 'Delivery offer published',
  CLAIM: 'Delivery claimed',
  CANCEL: 'Delivery cancelled',
  PICK_UP: 'Supplies picked up',
  DELIVER: 'Delivery completed',
}

function storageKey(relay: Relay, snapshot: BoardSnapshot) {
  return ['warmrelay-operation', relay.source, snapshot.scope, snapshot.board.viewer.userId].join(':')
}

export function useBoard(relay: Relay, onExpired: () => void) {
  const [snapshot, setSnapshot] = useState<BoardSnapshot | null>(null)
  const [refreshing, setRefreshing] = useState(true)
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null)
  const [readError, setReadError] = useState('')
  const [autoRefresh, setAutoRefresh] = useState(true)
  const [notice, setNotice] = useState<Notice | null>(null)
  const [busy, setBusy] = useState<OperationKind | 'reset' | null>(null)
  const [pending, setPending] = useState<Operation | null>(null)
  const displayed = useRef<BoardSnapshot | null>(null)
  const unresolved = useRef<Operation | null>(null)
  const read = useRef<AbortController | null>(null)
  const write = useRef<AbortController | null>(null)
  const pollAfter = useRef(0)

  const refresh = useCallback(async (afterWrite = false) => {
    if (write.current && !afterWrite) return
    read.current?.abort()
    const request = new AbortController()
    read.current = request
    setRefreshing(true)
    try {
      const next = await relay.getState(request.signal)
      if (request.signal.aborted) return
      const nextKey = storageKey(relay, next)
      const previous = displayed.current
      if (!previous || storageKey(relay, previous) !== nextKey) {
        if (previous && relay.source === 'fixture') writeStored(storageKey(relay, previous), null)
        unresolved.current = readStored<Operation>(nextKey)
        setPending(unresolved.current)
      }
      displayed.current = next
      setSnapshot(next)
      setReadError('')
      setUpdatedAt(new Date())
    } catch (error) {
      if (request.signal.aborted) return
      if (error instanceof RelayError && error.status === 401) {
        onExpired()
        return
      }
      pollAfter.current = Date.now() + (retryable(error) ? 5500 : 2500)
      setReadError(describeError(error))
    } finally {
      if (read.current === request) {
        read.current = null
        setRefreshing(false)
      }
    }
  }, [relay, onExpired])

  useEffect(() => {
    void refresh()
    return () => {
      read.current?.abort()
      read.current = null
      write.current?.abort()
      write.current = null
    }
  }, [refresh])

  useEffect(() => {
    if (!autoRefresh) return
    let timer: number
    const refreshIfVisible = () => {
      if (document.visibilityState === 'visible' && !read.current && !write.current && Date.now() >= pollAfter.current) {
        void refresh()
      }
    }
    const schedule = () => {
      timer = window.setTimeout(() => {
        refreshIfVisible()
        schedule()
      }, 2400 + Math.random() * 500)
    }
    schedule()
    document.addEventListener('visibilitychange', refreshIfVisible)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', refreshIfVisible)
    }
  }, [autoRefresh, refresh])

  async function submit(operation: Operation) {
    const current = displayed.current
    if (!current || write.current || (unresolved.current && unresolved.current.key !== operation.key)) return
    const request = new AbortController()
    write.current = request
    read.current?.abort()
    const key = storageKey(relay, current)
    function storePending(value: Operation | null) {
      unresolved.current = value
      setPending(value)
      writeStored(key, value)
    }
    storePending(operation)
    setBusy(operation.kind)
    setNotice(null)
    try {
      await sendWithRetry(relay, operation, current.scope, request.signal)
      if (request.signal.aborted) return
      storePending(null)
      setNotice({
        tone: 'success', title: successTitles[operation.kind],
        detail: operation.kind === 'CANCEL' ? 'Reserved stock and shelter demand were released. A coordinator can publish the next eligible offer.'
          : operation.kind === 'PUBLISH' && relay.source === 'fixture' ? 'Switch to a volunteer above to claim this sandbox offer.' : undefined,
      })
      await refresh(true)
    } catch (error) {
      if (request.signal.aborted) return
      if (error instanceof RelayError && error.status === 401) {
        onExpired()
        return
      }
      if (retryable(error)) {
        setNotice({ tone: 'warning', title: 'Confirmation still pending', detail: describeError(error) })
        return
      }
      storePending(null)
      const conflict = error instanceof RelayError && error.status === 409
      const claimConflict = error instanceof RelayError && error.code === 'ALREADY_CLAIMED'
      setNotice({
        claimConflict,
        tone: conflict ? 'warning' : 'error',
        title: claimConflict ? 'Delivery already claimed' : `${operationLabels[operation.kind]} could not be completed`,
        detail: claimConflict ? "Another volunteer claimed this delivery first. You have no pickup for this offer." : describeError(error),
      })
      await refresh(true)
    } finally {
      if (write.current === request) {
        write.current = null
        setBusy(null)
      }
    }
  }

  async function resetFixture() {
    const current = displayed.current
    if (!relay.resetFixture || !current || write.current || unresolved.current) return
    const request = new AbortController()
    write.current = request
    read.current?.abort()
    setBusy('reset')
    try {
      await relay.resetFixture(current.scope)
      if (!request.signal.aborted) setNotice({ tone: 'success', title: 'Local fixture reset' })
    } catch (error) {
      if (!request.signal.aborted) setNotice({ tone: 'error', title: 'Could not reset the fixture', detail: describeError(error) })
    } finally {
      if (!request.signal.aborted) await refresh(true)
      if (write.current === request) {
        write.current = null
        setBusy(null)
      }
    }
  }

  return {
    board: snapshot?.board, updatedAt, refreshing, readError, refresh, autoRefresh, setAutoRefresh,
    notice, dismissNotice: () => setNotice(null), busy, pending, submit, resetFixture,
  }
}
