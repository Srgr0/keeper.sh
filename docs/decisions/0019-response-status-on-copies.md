# 0019. The owner's answer to an invitation is shown on its copies

- Status: accepted
- Date: 2026-12-30
- Builds on: 0018 (a per-calendar setting with a per-destination override, read from every provider)

## Context and problem statement

A copy said nothing about whether its owner was going. An invitation never answered, one answered "maybe" and one declined were all mirrored as the same busy block, so a destination calendar showed meetings its owner had turned down as taking their time, and gave no hint that an invitation was still waiting for an answer. No provider reader looked at attendees at all.

## Decision drivers

1. Keeper writes its copies as its own events. A copy must never carry attendees: on Google, Outlook and CalDAV servers that schedule implicitly, an attendee on a write is an invitation sent.
2. The answer is written into a field the destination already has for it, never into the title or other text.
3. Nothing an existing calendar syncs changes until its owner turns the setting on.
4. Read the owner's answer from the field each provider documents for it.

## What each provider exposes (read)

| Provider | Field | Notes |
|---|---|---|
| Google Calendar v3 | `attendees[].responseStatus` of the attendee with `self: true` | `self` is "Whether this entry represents the calendar on which this copy of the event appears", so it is the calendar Keeper reads, whatever address the invitation went to. Values are `needsAction`, `declined`, `tentative`, `accepted` [G1]. `events.list` already returns attendees; no request changes. |
| Microsoft Graph v1.0 | `responseStatus.response` | Values are `none`, `organizer`, `tentativelyAccepted`, `accepted`, `declined`, `notResponded` [M1]. `responseStatus` is added to the instance `$select`; delta returns it already [M2]. |
| CalDAV (iCloud, Fastmail, any server) | `PARTSTAT` of the `ATTENDEE` whose address is the account's | `NEEDS-ACTION` is the default, and an unrecognised value "MUST" be treated as `NEEDS-ACTION` [R1]. The account's addresses are the principal's `CALDAV:calendar-user-address-set` [R2]; a username that is an email address is added for servers that list none. |
| ICS links | None | A feed names no owner, so no attendee in it can be told to be them. Not read. |

## Decision outcome

### Model

- `event_states.responseStatus` holds `accepted`, `tentative`, `declined` or `needsAction` for an event the owner was invited to, and null otherwise (an event they organised without listing themselves, an event with no guests, an ICS feed). It is part of the source diff, so a changed answer updates the stored row.
- Graph: `accepted`, `tentativelyAccepted`, `declined` and `notResponded` are answers; `organizer` and `none` are not. CalDAV: `DELEGATED` reads as declined, since the owner passed the meeting on.

### Reading CalDAV

- The ICS parser keeps every attendee's address and answer in memory; only the CalDAV reader, which knows the account, turns them into the owner's answer. Attendee addresses are never stored.
- The account's addresses cost two Depth 0 PROPFINDs (`current-user-principal` on the calendar, then `calendar-user-address-set` on the principal). They are asked only when the fetched calendar holds an event with attendees, and kept in Redis for the calendar-list TTL (`caldav:calendar-user-addresses:<accountId>`), an empty answer included.
- Addresses compare without `mailto:` and case.

### Writing it on a copy

One setting, Sync Response Status (`showResponseStatus`), per source calendar with a per-destination override, off by default for every calendar, new and existing. With it on, the copy's title and text stay as they are, and the answer is written into the event's own state:

| Answer | Copy | Google | Outlook | CalDAV |
|---|---|---|---|---|
| Not answered, or tentative | tentative | `status: "tentative"` [G1] | `showAs: "tentative"` [M3] | `STATUS:TENTATIVE` [R3] |
| Declined | free | `transparency: "transparent"` | `showAs: "free"` | `TRANSP:TRANSPARENT` |
| Accepted, or no invitation | as the source | unchanged | unchanged | unchanged |

- An unanswered invitation and a tentative one become the same state: each destination has one tentative state, and Outlook itself books an unanswered invitation as tentative.
- A declined meeting is copied as free because it does not take the owner's time, and free is the one availability every destination writes.
- Destinations show the state their own way. Outlook draws tentative time hatched. Google stores `status` but documents no rendering for it, so a Google copy may look the same as a confirmed one in Google's own apps. CalDAV clients differ; free-busy reports it as `BUSY-TENTATIVE` [R4].
- Nothing else of the invitation reaches the copy: no attendee, organiser or `PARTSTAT`, on any destination. Google's documented way to show an RSVP is an attendee copy with a foreign organiser [G2], which would put the organiser's address on the copy and send any answer given on it to them, so it is not used.
- The tentative state is appended to the content hash only when set, so a firm copy keeps the hash already stored, and a copy is rewritten once when the answer changes and not again. Graph reads `tentative` back as busy, so a tentative copy compares equal to the busy one it was written as.

### Chains

A hop reads the copy the previous hop wrote, and that copy answers no invitation. The answer is applied only where the source event is presented to its first destination, and travels on as the tentative state and availability it gave the copy: kept where a later hop has the setting off, and absent where the first hop did not write it.

## Not covered

- ICS links (no owner).
- Keeper's own iCal feed, which has its own settings.
- Events created through Keeper's API (`user_events`).
- Answers already stored before this change: Google and Outlook fill `responseStatus` for an unchanged event at the next full read (the weekly sync token refresh), and immediately for any event whose answer changes. CalDAV re-reads every event on every pull.
- A filter that leaves declined or unanswered invitations out of a destination. The stored answer makes one a small addition.

## Risks

- Graph's `none` is not documented as an unanswered invitation, and community reports show it on some attendee copies. Such an event is copied as firm.
- A CalDAV server that lists no calendar user address, for an account whose username is not the invited address, copies its invitations as firm.
- The fixtures under `packages/calendar/tests/fixtures/response-status` are modelled on the documented payloads, not recorded from live accounts. The CalDAV paths were also run against Radicale (username is the invited address) and Xandikos (the invited address only in `calendar-user-address-set`).

## Sources

- [G1] Google Calendar API, Events resource: https://developers.google.com/workspace/calendar/api/v3/reference/events
- [G2] Google Calendar API, invite users to an event: https://developers.google.com/workspace/calendar/api/concepts/inviting-attendees-to-events
- [M1] Microsoft Graph, responseStatus resource type: https://learn.microsoft.com/en-us/graph/api/resources/responsestatus?view=graph-rest-1.0
- [M2] Microsoft Graph, list events and event delta: https://learn.microsoft.com/en-us/graph/api/user-list-events?view=graph-rest-1.0 and https://learn.microsoft.com/en-us/graph/api/event-delta?view=graph-rest-1.0
- [M3] Microsoft Graph, event resource (`showAs`): https://learn.microsoft.com/en-us/graph/api/resources/event?view=graph-rest-1.0
- [R1] RFC 5545 §3.2.12, Participation Status: https://www.rfc-editor.org/rfc/rfc5545#section-3.2.12
- [R2] RFC 6638 §2.4.1, CALDAV:calendar-user-address-set: https://www.rfc-editor.org/rfc/rfc6638#section-2.4.1
- [R3] RFC 5545 §3.8.1.11, Status: https://www.rfc-editor.org/rfc/rfc5545#section-3.8.1.11
- [R4] RFC 4791 §7.10, CALDAV:free-busy-query: https://www.rfc-editor.org/rfc/rfc4791#section-7.10
