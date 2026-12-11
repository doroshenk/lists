import type { Item } from './items';

const at = (field: { stamp: { at: number } } | null): number => field?.stamp.at ?? 0;

/** Sorts by these numbers, biggest first; then by id, so the order never depends on chance. */
const latestFirst =
  (...times: ((item: Item) => number)[]) =>
  (a: Item, b: Item): number => {
    for (const time of times) if (time(a) !== time(b)) return time(b) - time(a);
    return a.id < b.id ? -1 : 1;
  };

const added = ({ created }: Item) => created.at;

/** The sections of a list, each in the order it is shown (docs/plan.md, "Ordering and stars"). */
export function arrange(items: Item[]): { starred: Item[]; others: Item[]; checked: Item[] } {
  const active = items.filter(({ checked }) => !checked?.value);
  return {
    starred: active
      .filter(({ starred }) => starred?.value)
      .sort(latestFirst(({ starred }) => at(starred), added)),
    others: active.filter(({ starred }) => !starred?.value).sort(latestFirst(added)),
    checked: items
      .filter(({ checked }) => checked?.value)
      .sort(latestFirst(({ checked }) => at(checked), added)),
  };
}

const plain = (name: string): string => name.trim().toLowerCase();

/** An item with this name that is still to get, if there is one. */
export const findActive = (items: Item[], name: string): Item | undefined =>
  plain(name) === ''
    ? undefined
    : items.find((item) => !item.checked?.value && plain(item.name?.value ?? '') === plain(name));

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** How long ago something was, such as "5m". */
export function age(then: number, now: number): string {
  const ms = now - then;
  if (ms < MINUTE) return 'just now';
  if (ms < HOUR) return `${String(Math.floor(ms / MINUTE))}m`;
  if (ms < DAY) return `${String(Math.floor(ms / HOUR))}h`;
  return `${String(Math.floor(ms / DAY))}d`;
}

/** When something was, such as "Today, 9:41 AM". */
export function whenText(then: number, now = new Date()): string {
  const date = new Date(then);
  const time = date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (date.toDateString() === now.toDateString()) return `Today, ${time}`;
  if (date.toDateString() === yesterday.toDateString()) return `Yesterday, ${time}`;
  const day = date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    ...(date.getFullYear() !== now.getFullYear() && { year: 'numeric' }),
  });
  return `${day}, ${time}`;
}
