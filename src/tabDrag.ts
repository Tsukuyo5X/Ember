import type { PointerEvent as ReactPointerEvent } from 'react'
import type { EmberApi } from '../shared/types'

// Preview with transforms only. The browser owns the order and gets one move on release.
export function startTabDrag(event: ReactPointerEvent<HTMLDivElement>, ember: EmberApi) {
  if (event.button !== 0 || !event.isPrimary || (event.target as Element).closest('button')) return
  const tab = event.currentTarget
  const strip = tab.parentElement!
  const group = Array.from(strip.querySelectorAll<HTMLElement>(`[role="tab"][data-pinned="${tab.dataset.pinned}"]`))
  if (group.length < 2 || strip.hasAttribute('data-reordering')) return

  const { clientX: startX, pointerId } = event
  const from = group.indexOf(tab)
  const origin = strip.scrollLeft
  const bounds = strip.getBoundingClientRect()
  // Tabs have equal widths within the pinned and regular groups.
  const first = group[0].getBoundingClientRect()
  const last = group[group.length - 1].getBoundingClientRect()
  const step = (last.left - first.left) / (group.length - 1)
  const leftLimit = Math.max(0, origin + first.left - bounds.left)
  const rightLimit = Math.min(strip.scrollWidth - strip.clientWidth, origin + last.right - bounds.right)
  if (step <= 0) return
  let x = startX
  let to = from
  let frame = 0
  let dragging = false
  let cancelled = false

  function preview() {
    const delta = Math.max(-from * step, Math.min((group.length - 1 - from) * step,
      x - startX + strip.scrollLeft - origin))
    tab.style.transform = `translateX(${delta}px)`
    const next = from + Math.round(delta / step)
    if (next === to) return
    to = next
    group.forEach((node, index) => {
      if (node === tab) return
      const shift = index > from && index <= to ? -step : index < from && index >= to ? step : 0
      node.style.transform = shift ? `translateX(${shift}px)` : ''
    })
  }

  function scroll() {
    frame = 0
    const edge = 36
    const speed = x < bounds.left + edge ? x - bounds.left - edge : Math.max(0, x - bounds.right + edge)
    const before = strip.scrollLeft
    if (!speed || (speed < 0 ? before <= leftLimit : before >= rightLimit)) return
    const distance = Math.min(16, Math.ceil(Math.abs(speed) / 2))
    strip.scrollLeft = speed < 0 ? Math.max(leftLimit, before - distance) : Math.min(rightLimit, before + distance)
    if (strip.scrollLeft === before) return
    preview()
    frame = requestAnimationFrame(scroll)
  }

  function move(e: PointerEvent) {
    if (e.pointerId !== pointerId || cancelled) return
    x = e.clientX
    if (!dragging) {
      if (Math.abs(x - startX) < 5) return
      dragging = true
      strip.dataset.reordering = ''
      tab.dataset.dragging = ''
    }
    preview()
    if (!frame) frame = requestAnimationFrame(scroll)
  }

  function reset() {
    cancelAnimationFrame(frame)
    delete strip.dataset.reordering
    delete tab.dataset.dragging
    group.forEach(node => { node.style.transform = '' })
  }

  function escape(e: KeyboardEvent) {
    if (e.key !== 'Escape' || !dragging) return
    e.stopPropagation()
    cancelled = true
    reset()
    strip.scrollLeft = origin
  }

  function finish(e: Event) {
    if (e instanceof PointerEvent && e.pointerId !== pointerId) return
    listeners.abort()
    if (tab.hasPointerCapture(pointerId)) tab.releasePointerCapture(pointerId)
    if (!dragging) return
    reset()
    if (e.type !== 'pointerup') return
    // A captured pointer produces a click on release, even after a long drag.
    const suppress = (click: MouseEvent) => click.stopPropagation()
    tab.addEventListener('click', suppress, { capture: true, once: true })
    window.setTimeout(() => tab.removeEventListener('click', suppress, true), 0)
    const id = tab.dataset.tabId
    const target = group[to].dataset.tabId
    if (!cancelled && id && target && from !== to) void ember.moveTab(id, target)
  }

  const listeners = new AbortController()
  const { signal } = listeners
  tab.setPointerCapture(pointerId)
  tab.addEventListener('pointermove', move, { signal })
  tab.addEventListener('pointerup', finish, { signal })
  tab.addEventListener('pointercancel', finish, { signal })
  document.addEventListener('lostpointercapture', finish, { signal })
  window.addEventListener('keydown', escape, { signal, capture: true })
  window.addEventListener('blur', finish, { signal })
  window.addEventListener('resize', finish, { signal })
}
