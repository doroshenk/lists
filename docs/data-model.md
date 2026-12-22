# Data model

Everything is kept in one DynamoDB table, `Lists-<stage>-Api`'s `Table`. The keys are built in
`api/src/graphql/keys.ts`, and the table is defined in `infra/src/api-stack.ts`.

A table is grouped by its partition key, `pk`, and sorted within a group by `sk`. One query reads
one group, or a run of neighbours within it, so things that are read together share a `pk`.

## Rows

| Row | `pk` | `sk` | `gsi1pk` | `gsi1sk` | Holds | Expires |
| --- | --- | --- | --- | --- | --- | --- |
| Profile | `USER#<user>` | `PROFILE` | | | `displayName`, `listCount` | |
| Phone for push | `USER#<user>` | `PUSH#<phone>` | `PUSH#<phone>` | `USER#<user>` | `endpoint`, `p256dh`, `auth`, `savedAt` | |
| Who is signed in on a phone | `PHONE#<phone>` | `OWNER` | | | `userId` | |
| Account deleted | `USER#<user>` | `DELETED` | | | | after a day |
| Blocked by an admin | `USER#<user>` | `BLOCKED` | | | `at` | |
| Errors the app reported in an hour | `USER#<user>` | `REPORTS#<hour>` | | | `count` | a day after the hour |
| When someone was last active | `USER#<user>` | `ACTIVE` | | | `at`, written at most once an hour, and never while the account has a `DELETED` row | after a year |
| Photo uploads this hour | `USER#<user>` | `UPLOADS#<hour>` | | | `count` | after the hour |
| List | `LIST#<list>` | `META` | | | `name`, `icon`, `theme` (null for none), `ownerId`, `createdAt`, `memberCount`, `activeCount`, `starredCount` | |
| Member | `LIST#<list>` | `MEMBER#<user>` | `USER#<user>` | `LIST#<list>` | `role`, `joinedAt`, `muted` | |
| Item | `LIST#<list>` | `ITEM#<item>` | | | `created`, `fields`, `deleted`, `version` | see below |
| Items added that people have not been told about | `LIST#<list>` | `ADDS` | | | `lastAt`, and a count for each person, `by#<user>` | after a day |
| Admin log entry | `ADMINLOG` | `<at, 15 digits>#<random>` | | | `action`, `email`, `at` | 90 days |
| Invite | `INVITE#<token hash>` | `INVITE` | `LIST#<list>` | `INVITE#<token hash>` | `sentBy`, `createdAt` | 7 days |

- `<phone>` is the hash of the address push notifications are sent to. Whoever signs in on a phone
  takes it over from anyone who did not sign out of it. The owner row says who that was at once;
  the index, a moment behind, also finds phones saved before there were owner rows.
- `<user>` is the person's Cognito id (`sub`). `<list>` and `<item>` are random ids. The app makes
  them itself, so it can add things with no signal, and send them again if no answer came.
- An item's `created` and `fields` are `ItemState` from `shared/src/merge.ts`: each field keeps
  when it was last changed and by whom. `version` goes up with every change, and a change is saved
  only if it has not moved since the item was read.
- Deleting an account does not end its sign-in, which lasts an hour, so the `DELETED` row makes
  the API refuse any change from it until the row expires. The `BLOCKED` row makes it refuse
  everything, for as long as the block lasts. Every request reads both, in one batch.
- Nobody's email is in the table, except in the admin log, which records whose account each admin
  action was about.

## The index

`gsi1` is the table looked up the other way round. Only member, invite and push rows are in it. It is
updated a moment after the table, so it is used only for finding things. Whether someone may do
something is always checked against the table itself.

## Expiry

DynamoDB deletes a row some time after the moment in `expiresAt` (seconds since 1970), usually
within two days. Until it does, the server treats the row as gone.

- **Checked items:** 48 hours after the server hears they were checked off. Unchecking removes `expiresAt`.
- **Deleted items**, including ones cleared with "Clear checked items": the row stays for 30 days, holding only its id, `created` and `deleted`, so
  that a phone that was offline cannot bring the item back.

An expired item leaves nothing behind, so the server tells adding and changing apart:

- **Changing** an item (editing, checking, starring, deleting) never creates a row. If there is no
  row, or only a deleted item's marker, the change is refused as deleted, and the phone drops the
  item. This is what stops a phone that was offline bringing back an expired item.
- **Adding** an item creates its row only if there is none, not even a marker. A phone sends an
  add again only if it never heard that the first one arrived. So an item can come back only if
  that answer was lost and, before the phone was next online, someone else checked it off and it
  expired. That is rare enough to accept; checking it off again clears it.

## Stream

The stream carries each row as it was and as it became. `api/src/live` uses it to tell
whoever has a list open that it has changed, and `api/src/photos` to delete each photo that its
item no longer has.

## What is read and written, and how

| To do this | Do this |
| --- | --- |
| Check someone's role on a list | Get the member row, strongly consistent. Every list operation does this first |
| Show My Lists | Query `gsi1` for `USER#<user>`; then for each list (50 at most) query `sk` from `MEMBER#` to `META`, which reads the members and the list together; then batch get the members' profiles |
| Show a list | Query `LIST#<list>` |
| Open an invite link | Get the invite by the hash of its token |
| Show a list's pending invites | Query `gsi1` for `LIST#<list>`, `sk` beginning `INVITE#` |
| Find someone's invites, when deleting their account | As above, for each list they are on, keeping the ones they sent |
| Name who added an item | Get their profile. If there is none, they are a "Former member" |
| Delete an account | For each list they are on (the index), give it away or delete it, then leave it; then delete everything in `USER#<user>`, and their rows in the sign-ins table, and last of all the Cognito user, so that they can try again if it stops half way |
| Show the admin panel's people | Scan the whole table, and the sign-ins table, and add up each person's rows. Fine at the size of one family and its friends |
| Show a person's photos to an admin | Scan the table for items whose photo they set, and note the look in the admin log |
| Show the admin log | Query `ADMINLOG` newest first, 200 at most |
| Delete a list | Delete its `META` row first, which stops new items, members and invites; then query and delete everything in `LIST#<list>`, and its invites. The owner's member row goes last, so that they can try again if it stops half way |

## Limits

Counts are kept on the rows themselves, and changed in the same transaction as what they count,
on condition that the limit is not passed. Two people adding at once cannot get past one.

| Limit | Count |
| --- | --- |
| 50 lists per person | `listCount` on the profile |
| 20 members per list | `memberCount` on the list |
| 500 active items per list | `activeCount` on the list. Checked items do not count, so expiry never changes it |
| 30 photo uploads per hour | `count` on that hour's row |

`starredCount` is the active items that are starred, for My Lists.

## The sign-ins table

`Lists-<stage>-Auth` keeps a small table of its own, which the pre-authentication trigger writes
(`api/src/auth/pre-authentication.ts`). It holds Cognito user names, never addresses.

| Row | `pk` | `sk` | Holds | Expires |
| --- | --- | --- | --- | --- |
| Codes asked for in an hour | `USER#<name>` | `HOUR#<hour>` | `count` | after a day |
| That they sign in with codes | `USER#<name>` | `CODE` | `lastAt` | after a year |

The API reads it for the admin panel, and deletes a person's rows when their account is deleted.
