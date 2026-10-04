let activeHolder: string | null = null

export function setActiveWorkQueueHolder(holder: string | null): void {
  activeHolder = holder
}

export function activeWorkQueueHolder(): string | null {
  return activeHolder
}
