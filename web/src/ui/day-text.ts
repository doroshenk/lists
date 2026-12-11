const THIS_YEAR = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' });
const ANY_YEAR = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium' });

/** A day, such as "Nov 2", with the year if it is not this one. */
export const dayText = (at: number): string =>
  (new Date(at).getFullYear() === new Date().getFullYear() ? THIS_YEAR : ANY_YEAR).format(at);
