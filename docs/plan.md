# Lists: Requirements & Build Plan

Nov 28, 2026 · John

## Overview

Lists is a phone-first web app (PWA) at lists.doroshenk.com for shared shopping checklists like Groceries, Costco and Home Depot. Family and friends share lists, add items, and check them off in the store, even with no signal.

- **Users:** family and friends (a small invited group), on iPhone and Android browsers.
- **Platform:** installable Progressive Web App. Desktop works in a narrow centered column but is not designed for.
- **Backend:** AWS serverless (Cognito, AppSync, DynamoDB, S3, Lambda, SNS), defined in AWS CDK (TypeScript). Target cost: about $0 to $2 per month.
- **Built with:** VS Code and Claude Code, strict TDD (red, then green), public GitHub repo.

**Out of scope for v1:** native iOS app (no Mac available), iPad and Apple Watch, Siri and Shortcuts, Home Screen widgets, categories or aisles, prices, households, read-only viewers, profile photos, analytics, AWS WAF.

The plan started as a native iOS app and moved to a web app on 2026-11-28 because no Mac is available for Xcode.

## Business rules

Every member is a full editor of items; only the owner can remove people or delete the list. Everything deleted is a hard delete.

### Accounts and sign-in

- Sign in with **Google** or an **emailed 8-digit one-time code** (Cognito passwordless). No passwords stored.
- Same verified email across both methods = **one account**.
- Session lasts **30 days, rolling** (renewed on each open). Manual sign-out available.

### Profiles

- **Display name** required at first run (pre-filled from Google if available), editable, max 30 characters.
- **Avatar** = initials in a colored circle. No photo uploads.
- Other members see **display name and initials only**, never email.

### Sharing and invites

- Sharing is **per list** via an **invite link** sent with the phone's share sheet. No households, no contact picker.
- Links are **single-use**, **expire after 7 days**, and are **revocable** before acceptance.
- **Any member** can invite. A member can revoke invites they sent; the owner can revoke any invite.
- Opening a link shows "John invited you to *Costco*" with Join and Decline.

### Permissions

| Action | Owner | Member |
| --- | --- | --- |
| Add, edit, check, star, delete items | Yes | Yes |
| Clear checked items | Yes | Yes |
| Rename list, change emoji or theme | Yes | Yes |
| Invite people | Yes | Yes |
| Revoke invites | Any | Own only |
| Remove a member | Yes | No |
| Leave the list | No (delete or transfer) | Yes |
| Transfer ownership | Yes | No |
| Delete the list | Yes | No |

There is no read-only viewer role in v1.

### Lists

- Fields: **name** (required, max 50 characters), an **emoji icon** and an optional **theme**.
- **Theme:** none, or one of 10 colors (red, orange, amber, green, teal, blue, indigo, purple, pink, brown), shared by everyone on the list. It colors the list's name and its Starred and Items headings in the list view, filled stars there and on item detail, and the list's name and icon tile on My Lists; item names keep the usual text color. Each color has a light and a dark mode shade that meet WCAG AA. It is picked on New list and in list settings and, like the icon, changing it needs a signal; last change wins.
- Deleting a list (owner only) hard-deletes all items, photos and pending invites for everyone, after a confirmation naming the members affected. Members are not notified; it disappears.
- **Limits:** 50 lists per user, 500 active items per list, 20 members per list.

### Items

- Fields: **name** (required), **quantity** (free text), **note**, **one photo**, **star**.
- Automatic attribution: **added by + when**, **checked by**.
- No categories, aisles or prices.
- Quick add takes a name only; details are added by opening the item.
- Adding a name that already exists on the list shows a non-blocking hint ("Milk is already on the list").

### Ordering and stars

- Active items show **newest first**.
- A **star** marks an item as important and pins it to the top. Starred items sort newest-starred first, then the rest newest first.
- Stars are **shared** and any member can star or unstar.
- A starred item that is checked moves to the checked section and keeps its star if unchecked.

### Checked items lifecycle

- Checking an item moves it to a collapsed **"Checked (n)"** section at the bottom, crossed out.
- **Unchecking** returns it to the active list and cancels its deletion.
- **Clear checked items** (any member, with a "can't be undone" confirmation) hard-deletes all checked items and their photos immediately.
- Otherwise checked items are **auto hard-deleted about 48 hours after check-off** via DynamoDB TTL. TTL is not exact, so items may linger and remain visible for roughly 2 to 4 days. This was accepted.
- Deleting a single item (swipe left) is a hard delete with its photo, no undo.

### Photos

- **One photo per item**, from camera or library.
- **Compressed in the browser** to about 300 to 500 KB before upload; uploads over 2 MB are rejected.
- Stored in a **private S3 bucket**; viewed only by list members through signed URLs that expire in about 15 minutes.
- Replacing or deleting the item deletes the photo. A photo can be attached offline and uploads on reconnect.

### Notifications

- Push to existing members when **someone joins a list** ("Alex joined Costco"). The person joining gets none.
- Push when **items are added** to a shared list, **batched** (one notification after 5 minutes of quiet), **on by default**, mutable per list.
- No push for starring, shopping started, list completed or list deleted.
- On iPhone, push requires the app to be added to the Home Screen (iOS 16.4+).

### Account deletion

- In Settings, with confirmation; hard delete, immediate.
- Lists they own transfer to the **longest-standing member**; owned lists with no other members are deleted with items and photos.
- They are removed from lists they belong to. Their items on shared lists **stay**, attributed to **"Former member"**.
- Pending invites they sent are revoked.

### Admin panel

Lets John see who has signed up, who is using Lists, and whether anyone is misusing it, and act on it.

- **Access:** only accounts in the Cognito group `admins`, which nobody can join from the app. John's is the only one. The server checks the group on every admin operation, and there is no separate password. The panel is at `/admin` in the same app, and anyone else gets "Not found" there.
- **People:** one row per person, with:
  - their email, display name, sign-up date and how they sign in (Google, code or both);
  - when they were last active, recorded at most once an hour;
  - counts: lists owned, lists joined, active items they added, invites sent, photos uploaded this hour, sign-in codes this hour, and error reports today.
  - List names and items are never shown.
- **Flags:** a person is flagged at 80% of a per-user limit (lists, items on a list, members, photo uploads), on reaching the limit of 5 sign-in codes an hour, or with 3 or more error reports in a day. Flagged and blocked people sort first.
- **Limit alarm:** when the server refuses anyone for reaching a limit, an alarm emails John, alongside the existing alarms. It emails when it goes off, not for every refusal, so nobody can flood the inbox with it.
- **Photos:** **View photos** shows one person's photos, the ones on items they added, through the usual 15-minute signed URLs. It is for checking a person flagged as suspicious.
- **Actions:**
  - **Block:** turns the account off, signs them out everywhere, and makes the server refuse their requests at once. Their lists stay.
  - **Unblock:** reverses a block.
  - **Delete:** works as account deletion, after John types the person's email to confirm. It cannot be undone.
  - John cannot block or delete himself.
- **Admin log:** every photo view and action is recorded (what, whose email, when), shown in the panel, and kept 90 days. Rows keep the email after that person's account is deleted, as the record of what was done.
- **Telling people:** the how-to says John can see account details and, if he needs to, photos.

## Offline and sync

The app works fully offline from an on-device cache and merges changes field by field when back online; live updates arrive within 1 to 2 seconds when connected.

- **Cache:** IndexedDB (via Dexie) holds every list the user belongs to, its items, and pending photos.
- **Outbox:** every change is queued locally and replayed to AppSync on reconnect. Sync runs when the app is open (iPhone Safari has no background sync).
- **Live updates:** AppSync GraphQL subscriptions over WebSocket. Pull-to-refresh as a backup.
- **Status pill:** shows Offline, Syncing or Synced.
- **Install:** strongly encouraged, not required. A guided Add to Home Screen screen appears after joining, plus a banner until installed. Installed apps get push and are exempt from Safari's 7-day storage eviction.

### Conflict rules

| Conflict | Rule |
| --- | --- |
| Two people edit the same field | Last edit wins, by device timestamp of the edit |
| Two people edit different fields | Both kept, merged field by field |
| One checks off, the other edits | Both apply: stays checked, edit included |
| One deletes, the other edits | Delete wins |
| Both add the same item name | Keep both |
| Star vs unstar | Last change wins |
| Edit to a list you were removed from | Rejected; list removed from that device |

## Architecture

A static React PWA on S3 and CloudFront talks to one AppSync GraphQL API; everything is serverless and pay-per-use, defined in AWS CDK (TypeScript).

### Frontend

- React + TypeScript + Vite, PWA via a Vite PWA plugin (service worker).
- Dexie (IndexedDB) for the offline cache and outbox.
- AWS Amplify JS used **only as client libraries** for Cognito auth and AppSync. No Amplify backend.
- Browser-side image compression before upload.

### AWS services

| Service | Job |
| --- | --- |
| Cognito | Users; Google sign-in and passwordless email codes (SES) |
| AppSync | GraphQL API, authorization, real-time subscriptions |
| DynamoDB | Lists, items, memberships, invites; TTL for checked items |
| DynamoDB Streams + Lambda | Delete a photo from S3 when TTL removes its item |
| Lambda | Invites, membership changes, account deletion, push batching and sending Web Push (VAPID keys in Secrets Manager) |
| S3 (private) | Item photos, via signed upload and view URLs |
| S3 + CloudFront | Hosting the web app with HTTPS |
| ACM (us-east-1) | Free certificate for lists.doroshenk.com |
| SNS | Alert emails |
| CloudWatch | Logs (14 days), alarms, client error reports |

### Accounts, domain and data

- **AWS:** new member accounts **lists-dev** and **lists-prod** under AWS Organizations, created from the existing account (which hosts Within Means). Sign-in through IAM Identity Center. Root MFA is already on.
- **Domain:** lists.doroshenk.com for prod, dev.lists.doroshenk.com for dev. DNS stays at **Network Solutions**: for each hostname, a CNAME to CloudFront plus an ACM validation CNAME (four records). No Route 53.
- **Retention:** checked items TTL about 48 hours; logs 14 days; S3 lifecycle removes orphaned photos older than 3 days.
- **Backups (prod only):** DynamoDB point-in-time recovery (35 days) plus table delete protection. Photos are not backed up. Dev has no backups.

## Security and abuse controls

Security relies on free built-in controls; AWS WAF is added only if an alarm ever fires.

- **Authorization at the API:** every AppSync operation checks list membership and role server-side. The client is never trusted.
- **No secrets in the public repo:** config comes from SSM Parameter Store or Secrets Manager; GitHub secret scanning on.
- **CI deploys via GitHub OIDC:** short-lived AWS credentials scoped to this repo and branch. No stored AWS keys.
- **Least-privilege IAM** per Lambda, defined in CDK.
- **Private photo bucket:** S3 Block Public Access on; signed upload URLs limited to images under 2 MB, expiring in 5 minutes; signed view URLs expiring in about 15 minutes.
- **Invite links:** unguessable random tokens, single-use, 7-day expiry, revocable.
- **Throttling:** AppSync and Lambda rate limits.
- **Per-user limits:** 50 lists, 500 active items per list, 20 members per list, 30 photo uploads per hour, 5 email codes per hour per address.
- **Privacy:** members never see each other's email; no analytics or third-party scripts; client error reports carry no personal data, though the server counts them per person, to limit them and for the admin panel. Only the admin panel shows people's details, to John alone (see Admin panel).
- **Account isolation:** separate dev and prod AWS accounts, apart from Within Means.
- **Billing alarm** at $5 per month in each account as the backstop.

## Engineering process

Every change starts with a failing test, goes through an automated PR, and merges only when tests and scans are green; prod deploys need John's approval.

### Tests

| Layer | Tool | Covers |
| --- | --- | --- |
| Unit | Vitest | Merge and conflict rules, 48-hour logic, image compression |
| UI components | React Testing Library | Behavior of each screen |
| Backend | Vitest + CDK assertions | Lambda logic, permission checks, infrastructure shape (for example, the photo bucket is never public) |
| API authorization | Integration tests against dev | Non-members cannot read or edit; members cannot remove people |
| End-to-end | Playwright, iPhone and Android emulation | Full flows, including going offline mid-edit and resyncing |

- **Coverage gate:** 80% lines overall; **100%** on sync, conflict and permission code.
- **E2E:** on every PR against local emulation, plus nightly against dev AWS.

### CI/CD and PRs

- GitHub Actions runs all tests plus Dependabot, secret scanning and CodeQL on every PR.
- `main` is branch-protected: no direct pushes.
- **Claude Code opens the PRs:** branch, failing test, passing code, PR description.
- **Auto-merge when green**, which deploys to **dev**.
- **Dependabot** patch and minor updates auto-merge when green; major versions wait for John.
- **Prod** deploys only after John's manual approval in a protected GitHub environment.

### Monitoring

- Email alerts via SNS for: bill over $5 per month, API or Lambda error spikes, cleanup failures, unusual sign-in or traffic volume, and anyone reaching a per-user limit.
- CloudWatch logs kept 14 days. No analytics.

## UI design

The app is called **Lists**: clean and iOS-like, dark blues and slate greys, follows the phone's dark mode, with controls anchored at the bottom for one-handed use.

Screen mockups are in [design/](../design/).

### Screens

1. **Welcome / sign-in:** Google button and email code field.
2. **First-run setup:** display name, then the Add to Home Screen guide (separate iPhone and Android steps).
3. **My Lists (home):** each list's emoji, name, active item count and member initials, in the list's theme color if it has one.
4. **List view:** add-item bar at the bottom, starred items, active items newest first, collapsed Checked (n) section with Clear checked items.
5. **Item detail:** name, quantity, note, photo, star, added by and checked by.
6. **List settings:** rename, emoji, theme, members, invite, mute notifications, leave or delete.
7. **Accept invite:** "John invited you to *Costco*" with Join and Decline.
8. **Settings:** display name, notifications, sign out, delete account.

Plus an **Offline / Syncing / Synced** status pill shown across screens.

### Item interactions

| Action | Gesture |
| --- | --- |
| Check off | Tap the circle on the left |
| Star | Tap the star on the right |
| Open details | Tap the item name |
| Delete | Swipe left |
| View photo | Tap the small thumbnail; opens full screen |
| Quantity and note | Small grey text under the name, for example "2 · the Bounty kind" |
| Feedback | Short vibration on check-off (Android only) |

## Build plan

The build runs in 11 phases, online basics first and offline sync after the API is stable; John and his wife can start using Lists after phase 3, when it is first promoted to prod.

| Phase | Name | Delivers |
| --- | --- | --- |
| 0 | Foundations | Dev and prod AWS accounts, billing alarms, GitHub repo and CI with OIDC, certificate and CNAME |
| 1 | Sign-in and shell | Cognito with Google and email codes, display name setup, empty My Lists, deployed to dev |
| 2 | Lists and items, online | Create, rename, delete lists; add, edit, check, star, delete items; clear checked; API permissions |
| 3 | Sharing (**first usable together**) | Invite links (7-day, single-use, revocable), join and decline, members, leave, remove, transfer; prod hardening (PITR, delete protection), SES production access and the first prod deploy |
| 4 | Live updates | AppSync subscriptions so changes appear on other phones in 1 to 2 seconds |
| 5 | Offline | PWA install guide, Dexie cache and outbox, conflict rules, sync pill, Playwright offline tests |
| 6 | Photos | Browser compression, signed upload and view URLs, private bucket, offline queue, cleanup |
| 7 | Notifications | Web push when someone joins, batched items added (on by default), per-list mute |
| 8 | Cleanup and accounts | 48-hour TTL with stream photo cleanup, orphan lifecycle rule, account deletion |
| 9 | Prod launch | Security review, full prod deploy after approval, invite family and friends |
| 10 | Admin | Admin panel for John: people, activity, flags, photo checks, block and delete, admin log; a security review of the admin surface before it reaches prod |

Each phase is broken into TDD-sized tickets after the UI mockups are reviewed.

### Inputs needed at setup time

- [ ] Email address for alerts (kept out of the public repo)
- [ ] Free Google Cloud project and OAuth client for Google sign-in
- [ ] Access to Network Solutions DNS to add the four CNAME records
- [ ] GitHub repo name
