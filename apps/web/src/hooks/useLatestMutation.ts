import { useMutation } from '@tanstack/react-query'
import { useCallback, useEffect, useRef, useState } from 'react'

export type LatestMutationResult<TData, TVariables> = {
  mutate: (variables: TVariables) => void
  data: TData | undefined
  error: unknown
  isError: boolean
  isPending: boolean
}

type LatestMutationState<TData> = {
  data: TData | undefined
  error: unknown
  isError: boolean
  isPending: boolean
}

const INITIAL_STATE = {
  data: undefined,
  error: null,
  isError: false,
  isPending: false,
} as const

/**
 * Wraps `useMutation` for debounced recomputes that keep the last settled
 * `data` mounted while a newer request is in flight, clear `data` if the
 * latest request fails, and discard stale out-of-order responses.
 */
export function useLatestMutation<TData, TVariables>(
  mutationFn: (variables: TVariables) => Promise<TData>,
): LatestMutationResult<TData, TVariables> {
  const { mutateAsync } = useMutation<TData, Error, TVariables>({ mutationFn })
  const latestSeqRef = useRef(0)
  const mountedRef = useRef(true)
  const [state, setState] = useState<LatestMutationState<TData>>(INITIAL_STATE)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  const mutate = useCallback(
    (variables: TVariables) => {
      const seq = ++latestSeqRef.current
      setState((prev) => (prev.isPending ? prev : { ...prev, isPending: true }))
      void mutateAsync(variables).then(
        (data) => {
          if (!mountedRef.current || seq !== latestSeqRef.current) return
          setState({ data, error: null, isError: false, isPending: false })
        },
        (error: unknown) => {
          if (!mountedRef.current || seq !== latestSeqRef.current) return
          setState({ data: undefined, error, isError: true, isPending: false })
        },
      )
    },
    [mutateAsync],
  )

  return {
    mutate,
    data: state.data,
    error: state.error,
    isError: state.isError,
    isPending: state.isPending,
  }
}
