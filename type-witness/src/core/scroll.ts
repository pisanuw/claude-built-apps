/**
 * The scroll offset that brings an item into view inside one scroll box, moving as little as possible (what
 * scrollIntoView({ block: 'nearest' }) does, but for that box alone). scrollIntoView also scrolls every scrolling
 * ancestor, the page included, so on a phone the page opened scrolled past its title to the current step.
 *
 * All positions are along one axis, in the box's content coordinates: the box shows [scroll, scroll + view), and
 * the item covers [itemStart, itemStart + itemSize). An item larger than the box is aligned to its start.
 */
export function nearestScroll(scroll: number, view: number, itemStart: number, itemSize: number): number {
  const itemEnd = itemStart + itemSize;
  if (itemStart >= scroll && itemEnd <= scroll + view) return scroll;
  if (itemStart < scroll || itemSize > view) return Math.max(0, itemStart);
  return itemEnd - view;
}
