# Security review

LST-090, December 2026, before the prod launch. It checks the app against "Security and abuse
controls" in `docs/plan.md`.

## Least-privilege IAM

Every IAM statement in the synthesized dev and prod templates was read.

- **Lambda functions** each have only their own calls, on their own resources:
  - **The resolver:** the table and its index; the push queue; deleting users in this pool; and
    the `uploads/` and `photos/` folders of the photo bucket.
  - **The workers:** the photo cleaner deletes only from `photos/`, and the push sender reads only
    its own key secret.
  - **The publisher:** may call only the three `publish` mutations.
- **Fixed in this review:** the PreSignUp and PostConfirmation triggers could act on every user pool
  in the account (`userpool/*`), because naming the pool in the functions' own policies made the
  pool and its triggers depend on each other. Their Cognito rights are now in separate policies
  that name this pool alone.
- **Wildcards that remain** are on calls AWS does not let a policy limit to one resource:
  `dynamodb:ListStreams`, `iam:ListAccountAliases`, `lambda:GetAccountSettings`, and CloudFront
  invalidations by CDK's own deployment helper.
- **Deploys:** GitHub Actions gets short-lived credentials through OIDC. Each account's deploy role
  trusts only this repository's `deploy.yml`, on `main`, in that account's GitHub environment.
  Besides two read-only lookups (the account's alias and its Lambda limit), it can only assume
  CDK's own deploy roles. Prod's environment needs John's approval.
- **The nightly test role** exists only in dev. It trusts only `nightly.yml` on `main`, and can
  write only rows of the one test list.

## Authorization

- **Every list operation** checks membership and role in the table, through `allow` in
  `api/src/graphql/access.ts`. The unit tests cover each rule in `shared/` (`can`).
  `e2e/src/dev/authorization.spec.ts`, run every night against dev, asks the real API directly as
  three people: a stranger, a member and the owner. It also asks with no sign-in at all.
- **The nightly test checks that it is complete.** It reads `api/schema.graphql`, and fails if any
  operation that takes a `listId` or an invite `token` is not in it.
- **Operations without a list** act only on the caller, by the id Cognito gives, never by an
  argument: `me`, `updateDisplayName`, `lists`, `createList`, the push operations, `reportError`
  and `deleteAccount`. `myListsChanged` refuses any `userId` but the caller's.
- **The three `publish` mutations** accept only IAM credentials, which only the publisher function
  has. The nightly test checks that a signed-in person is refused them.
- **The API itself** refuses introspection, and limits query depth and resolvers per request.
- **A deleted account's sign-in** lasts up to an hour, and its changes are refused meanwhile.

## The web app's headers

CloudFront sends these with every response:

- **Strict-Transport-Security:** two years.
- **Content-Security-Policy:** scripts from the site alone; connections only to Cognito, the API and
  the photo bucket; no frames, plugins or form posts elsewhere.
- **X-Frame-Options** `DENY`, **X-Content-Type-Options** `nosniff`, and **Referrer-Policy**
  `strict-origin-when-cross-origin`.
- **Permissions-Policy**, added in this review: it turns off the camera, microphone, location,
  payments and other device features. The app uses none of them; photos come through the phone's
  own picker.

HSTS leaves out `includeSubDomains` and preload. The site has no subdomains of its own except dev,
which is HTTPS anyway, so neither would add anything.

## Data and abuse

- **The photo bucket** blocks all public access and refuses plain HTTP.
- **Photo uploads** must be JPEGs of at most 2 MB, through a form that expires in 5 minutes. The
  links to view photos last about 15 minutes.
- **Invite links** are random tokens, stored only as hashes, single-use, revocable, and expire
  after 7 days.
- **Per-person limits:**
  - 50 lists, 500 active items per list and 20 members per list;
  - 30 photo uploads an hour;
  - 5 emailed codes an hour;
  - 5 error reports an hour.
- **Throttles:** the resolver's concurrency is capped, and the push sender handles at most 2
  batches at once.
- **Alarms** email John when the API fails, when traffic is unusual, when unusually many sign-in
  codes are sent, or when sign-ins cannot be counted.
- **Error reports** from the app carry no messages, ids or personal details, and the server refuses
  any report the app could not have made.
- **No email address is stored in the table.**

## The admin panel

LST-106, December 2026, after the panel was built (phase 10 in `docs/plan.md`).

- **Only admins get in.** There are six admin operations, each named `admin…`. Each is checked
  twice:
  - AppSync allows it only to the Cognito group `admins` (`@aws_cognito_user_pools` in
    `api/schema.graphql`).
  - The resolver refuses anyone without that group in their sign-in (`ADMIN_FIELDS` and
    `requireAdmin` in `api/src/graphql/admin.ts`).

  A unit test fails if the resolver's list and the schema's directives disagree, or if a field
  named `admin…` has no directive. The nightly `authorization.spec.ts` asks the real API for all
  six, as a person who is not an admin and with no sign-in, and fails if any operation is missing
  from it. Nothing in the app adds anyone to the group. A sign-in keeps the groups it was issued
  with, so leaving the group takes effect within the hour.
- **IAM.** The new Cognito rights (listing, disabling, enabling and signing out users) name this
  user pool alone. On the sign-ins table the resolver may only scan, query and delete, which is
  exactly what it does. Scanning the main table was added for the panel. Photo rights are
  unchanged: the links come from the same `photos/` folder as before.
- **The admin log** is written only by `noteAdminAction`, with a fixed partition and a random key.
  No operation updates or deletes it, and its rows are not on a list, so the stream functions
  ignore them. Entries expire after 90 days.
- **Photo links** come only from `adminPhotos`, behind the same two checks. Each look is logged
  first.
- **A block takes effect on the next request.** The `BLOCKED` row is written before Cognito is
  told. The resolver reads it, strongly consistent, on every request, including subscriptions.
  The only exception is deleting the account. A subscription already open stays open until its
  sign-in expires, within the hour. It says only that a list changed, never what changed.
- **Fixed in this review:** a blocked person's phones still got push notifications, which name
  lists and people. The push sender now skips anyone blocked.
- **Fixed while building it** (the PR reviews):
  - Deleting someone is logged before it happens.
  - A deleted account cannot write its activity row again.
  - Its sign-in counts are deleted too.
  - The block check reads each row on its own. A batch read can hand keys back unread, and that
    would have let a blocked person through.

## Dependencies

`pnpm audit` found four moderate advisories, in `glob` and `minimatch`. They come in only through
`workbox-build`, which builds the service worker. PR #146 overrides both packages to fixed
versions, after which the audit is clean.
