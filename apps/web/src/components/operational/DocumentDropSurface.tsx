import { useEffect, useRef, useState, type DragEvent, type ReactNode } from 'react'

let mountedSurfaces = 0

function dragHasFiles(event: { dataTransfer: DataTransfer | null }): boolean {
  const types = event.dataTransfer?.types
  if (types == null) return false
  for (let i = 0; i < types.length; i += 1) {
    if (types[i] === 'Files') return true
  }
  return false
}

function swallowFileDrag(event: Event): void {
  if (!dragHasFiles(event as globalThis.DragEvent)) return
  event.preventDefault()
}

function bindWindowFileDrop(): void {
  window.addEventListener('dragover', swallowFileDrag)
  window.addEventListener('drop', swallowFileDrag)
}

function unbindWindowFileDrop(): void {
  window.removeEventListener('dragover', swallowFileDrag)
  window.removeEventListener('drop', swallowFileDrag)
}

type DocumentDropSurfaceProps = {
  multiple?: boolean
  disabled?: boolean
  className?: string
  onFiles: (files: File[]) => void
  children: ReactNode
}

/**
 * Native file drop. The existing picker stays the keyboard control.
 * While any surface is mounted, a file dropped outside it does not navigate the tab.
 */
export function DocumentDropSurface({
  multiple = false,
  disabled = false,
  className,
  onFiles,
  children,
}: DocumentDropSurfaceProps) {
  const depth = useRef(0)
  const [active, setActive] = useState(false)

  useEffect(() => {
    mountedSurfaces += 1
    if (mountedSurfaces === 1) bindWindowFileDrop()
    return () => {
      mountedSurfaces -= 1
      if (mountedSurfaces === 0) unbindWindowFileDrop()
    }
  }, [])

  function onDragEnter(event: DragEvent<HTMLDivElement>) {
    event.preventDefault()
    if (disabled) return
    depth.current += 1
    setActive(true)
  }

  function onDragOver(event: DragEvent<HTMLDivElement>) {
    event.preventDefault()
  }

  function onDragLeave(event: DragEvent<HTMLDivElement>) {
    event.preventDefault()
    if (disabled) return
    depth.current = Math.max(0, depth.current - 1)
    if (depth.current === 0) setActive(false)
  }

  function onDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault()
    event.stopPropagation()
    depth.current = 0
    setActive(false)
    if (disabled) return
    onFiles(Array.from(event.dataTransfer?.files ?? []))
  }

  const ring = active && !disabled ? 'ring-2 ring-ring rounded-md' : ''
  return (
    <div
      data-testid="document-drop"
      data-multiple={multiple ? 'true' : 'false'}
      data-drag-active={active && !disabled ? 'true' : 'false'}
      className={[className, ring].filter((part) => part != null && part.length > 0).join(' ')}
      onDragEnter={onDragEnter}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
    >
      {children}
    </div>
  )
}
