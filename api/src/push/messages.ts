/** Something that people on a list should hear about. */
export type PushMessage =
  | { kind: 'joined'; listId: string; userId: string }
  /** `at` is what noteAdd gave back. If anything else has been added since, it is too soon. */
  | { kind: 'added'; listId: string; at: number };

/** How long after the last item is added people hear about it. */
export const QUIET_SECONDS = 5 * 60;
