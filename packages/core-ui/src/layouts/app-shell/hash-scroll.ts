/** Scroll the element for a hash id into view (works inside overflow scrollports). */
export function scrollToHashId(hash: string, behavior: ScrollBehavior = 'smooth'): boolean {
  const id = hash.startsWith('#') ? hash.slice(1) : hash
  if (id === '') return false
  const el = document.getElementById(id)
  if (el == null) return false
  el.scrollIntoView({ block: 'start', behavior })
  return true
}
