'use client'

import * as React from 'react'

import type { PlottedPointHit } from './audiogram-chart-utils.js'

export type RegisteredHitTarget = PlottedPointHit & {
  containerX: number
  containerY: number
}

type AudiogramHitTargetsContextValue = {
  targetsRef: React.RefObject<Map<string, RegisteredHitTarget>>
  registerTarget: (id: string, target: RegisteredHitTarget | null) => void
}

const AudiogramHitTargetsContext = React.createContext<AudiogramHitTargetsContextValue | null>(null)

export function AudiogramHitTargetsProvider({ children }: { children: React.ReactNode }) {
  const targetsRef = React.useRef(new Map<string, RegisteredHitTarget>())

  const registerTarget = React.useCallback((id: string, target: RegisteredHitTarget | null) => {
    if (target == null) {
      targetsRef.current.delete(id)
      return
    }
    const existing = targetsRef.current.get(id)
    if (
      existing != null &&
      existing.containerX === target.containerX &&
      existing.containerY === target.containerY &&
      existing.frequencyHz === target.frequencyHz &&
      existing.levelDb === target.levelDb
    ) {
      return
    }
    targetsRef.current.set(id, target)
  }, [])

  const value = React.useMemo(() => ({ targetsRef, registerTarget }), [registerTarget])

  return (
    <AudiogramHitTargetsContext.Provider value={value}>
      {children}
    </AudiogramHitTargetsContext.Provider>
  )
}

export function useAudiogramHitTargetsRef() {
  const ctx = React.useContext(AudiogramHitTargetsContext)
  if (ctx == null) {
    throw new Error('useAudiogramHitTargetsRef must be used within AudiogramHitTargetsProvider')
  }
  return ctx.targetsRef
}

export function useRegisterAudiogramHitTarget() {
  const ctx = React.useContext(AudiogramHitTargetsContext)
  if (ctx == null) {
    throw new Error('useRegisterAudiogramHitTarget must be used within AudiogramHitTargetsProvider')
  }
  return ctx.registerTarget
}

export function findNearestRegisteredTarget(
  targets: Map<string, RegisteredHitTarget>,
  containerX: number,
  containerY: number,
  maxDistancePx = 36,
): RegisteredHitTarget | null {
  let best: (RegisteredHitTarget & { distance: number }) | null = null

  for (const target of targets.values()) {
    const distance = Math.hypot(containerX - target.containerX, containerY - target.containerY)
    if (distance > maxDistancePx) continue
    if (best == null || distance < best.distance) {
      best = { ...target, distance }
    }
  }

  if (best == null) return null
  const { distance: _distance, ...hit } = best
  return hit
}
