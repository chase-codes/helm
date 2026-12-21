/** Jumps pin the target card. Native 'start' alone clamps at the bottom of the list,
 * leaving the last few verses or paragraphs partway down the rail. Give the last
 * card just enough trailing space for this jump, replacing it on the next jump.
 * Keep that space while stepping so Next doesn't pull the list back up. */
export function scrollRailRow(row: HTMLElement, align: 'start' | 'nearest'): void {
  const list = row.parentElement
  const last = list?.lastElementChild
  if (align === 'start' && list && last instanceof HTMLElement) {
    const remaining = last.getBoundingClientRect().bottom - row.getBoundingClientRect().top
    const padding = parseFloat(getComputedStyle(list).paddingBottom) || 0
    const missing = list.clientHeight - remaining - padding
    const tail = row !== list.firstElementChild && missing > 0 ? `${Math.ceil(missing)}px` : ''
    last.style.setProperty('--rail-tail', tail)
  }
  row.scrollIntoView?.({ block: align })
}
