/** The keys of each kind of row in the table. docs/data-model.md explains the design. */

/** Ids go into keys between `#` marks, so one holding a mark could pass for another key. */
const safe = (id: string): string => {
  if (id === '' || id.includes('#')) throw new Error('Not a usable id');
  return id;
};

const userPk = (userId: string) => `USER#${safe(userId)}`;
const listPk = (listId: string) => `LIST#${safe(listId)}`;

export const profileKey = (userId: string) => ({ pk: userPk(userId), sk: 'PROFILE' });

/** Says someone's account was deleted, while their last sign-in may still work. */
/** There while an admin has blocked this person: the API refuses all they ask. */
export const blockedKey = (userId: string) => ({ pk: userPk(userId), sk: 'BLOCKED' });

export const deletedKey = (userId: string) => ({ pk: userPk(userId), sk: 'DELETED' });

/** A list's own details. */
export const listKey = (listId: string) => ({ pk: listPk(listId), sk: 'META' });

/** One person's place on a list. */
export const memberKey = (listId: string, userId: string) => ({
  pk: listPk(listId),
  sk: `MEMBER#${safe(userId)}`,
});

export const itemKey = (listId: string, itemId: string) => ({
  pk: listPk(listId),
  sk: `ITEM#${safe(itemId)}`,
});

/** How many photos someone has uploaded in an hour, counted in hours since 1970. */
export const uploadsKey = (userId: string, hour: number) => ({
  pk: userPk(userId),
  sk: `UPLOADS#${String(hour)}`,
});

/** How many errors someone's app has reported this hour. */
export const reportsKey = (userId: string, hour: number) => ({
  pk: userPk(userId),
  sk: `REPORTS#${String(hour)}`,
});

/** A phone someone gets push notifications on, by the hash of where they are sent. */
export const pushKey = (userId: string, phone: string) => ({
  pk: userPk(userId),
  sk: pushPk(phone),
});
export const pushPk = (phone: string) => `PUSH#${safe(phone)}`;
/** Who is signed in on a phone now, read consistently, unlike the index. */
export const phoneOwnerKey = (phone: string) => ({ pk: `PHONE#${safe(phone)}`, sk: 'OWNER' });

/** Goes on that row, so the index finds whoever else is signed in on the phone. */
export const byPhone = (userId: string, phone: string) => ({
  gsi1pk: pushPk(phone),
  gsi1sk: userPk(userId),
});

/** The items added to a list that people have not heard about yet. */
export const addsKey = (listId: string) => ({ pk: listPk(listId), sk: 'ADDS' });

/** An invite, found by the hash of the token in its link. */
export const inviteKey = (tokenHash: string) => ({ pk: `INVITE#${safe(tokenHash)}`, sk: 'INVITE' });

/** Goes on a member row, so the index finds every list a person is on. */
export const byUser = (userId: string, listId: string) => ({
  gsi1pk: userPk(userId),
  gsi1sk: listPk(listId),
});

/** Goes on an invite row, so the index finds every invite to a list. */
export const listInvites = (listId: string, tokenHash: string) => ({
  gsi1pk: listPk(listId),
  gsi1sk: `INVITE#${safe(tokenHash)}`,
});
