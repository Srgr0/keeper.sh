import type { ParsedCalendarEvent } from "../shared/ics";
import type { SourceEvent } from "../../../core/types";
import type { SyncWindow } from "../../../core/sync/sync-range";
import { isKeeperEvent } from "../../../core/events/identity";
import { overlapsTimeWindow } from "../../../core/events/time-range";
import { resolveAttendeeResponseStatus } from "../../../ics/utils/attendee-responses";

// Masters are kept unconditionally: the CalDAV time-range filter already returned their in-window occurrences.
const isCalDAVEventInSyncWindow = (
  event: { endTime: Date; recurrenceRule?: unknown; startTime: Date },
  syncWindow: SyncWindow,
): boolean => Boolean(event.recurrenceRule)
  || overlapsTimeWindow(event, syncWindow.timeMin, syncWindow.timeMax);

interface CalDAVSourceEventPartition {
  events: SourceEvent[];
  outsideSyncWindowCount: number;
  selfAuthoredEventCount: number;
}

const NO_OWN_ADDRESSES: ReadonlySet<string> = new Set();

const toSourceEvent = (
  parsed: ParsedCalendarEvent,
  ownAddresses: ReadonlySet<string>,
): SourceEvent => {
  const responseStatus = resolveAttendeeResponseStatus(parsed.attendeeResponses, ownAddresses);
  return {
    availability: parsed.availability,
    description: parsed.description,
    endTime: parsed.endTime,
    exceptionDates: parsed.exceptionDates,
    isAllDay: parsed.isAllDay,
    location: parsed.location,
    meetingLink: parsed.meetingLink,
    recurrenceDuration: parsed.recurrenceDuration,
    recurrenceId: parsed.recurrenceId,
    recurrenceRule: parsed.recurrenceRule,
    ...responseStatus && { responseStatus },
    startTime: parsed.startTime,
    startTimeZone: parsed.startTimeZone,
    title: parsed.title,
    uid: parsed.uid,
  };
};

/** Whether any event the calendar would ingest invited someone, so the owner's answer matters. */
const hasInvitations = (parsedEvents: ParsedCalendarEvent[]): boolean =>
  parsedEvents.some((parsed) => !isKeeperEvent(parsed.uid) && parsed.attendeeResponses !== globalThis.undefined);

const partitionCalDAVSourceEvents = (
  parsedEvents: ParsedCalendarEvent[],
  syncWindow: SyncWindow,
  ownAddresses: ReadonlySet<string> = NO_OWN_ADDRESSES,
): CalDAVSourceEventPartition => {
  const foreignEvents = parsedEvents.filter((parsed) => !isKeeperEvent(parsed.uid));
  const inWindowEvents = foreignEvents.filter(
    (parsed) => isCalDAVEventInSyncWindow(parsed, syncWindow),
  );
  return {
    events: inWindowEvents.map((parsed) => toSourceEvent(parsed, ownAddresses)),
    outsideSyncWindowCount: foreignEvents.length - inWindowEvents.length,
    selfAuthoredEventCount: parsedEvents.length - foreignEvents.length,
  };
};

const buildCalDAVSourceEvents = (
  parsedEvents: ParsedCalendarEvent[],
  syncWindow: SyncWindow,
  ownAddresses: ReadonlySet<string> = NO_OWN_ADDRESSES,
): SourceEvent[] => partitionCalDAVSourceEvents(parsedEvents, syncWindow, ownAddresses).events;

export {
  buildCalDAVSourceEvents,
  hasInvitations,
  isCalDAVEventInSyncWindow,
  partitionCalDAVSourceEvents,
};
export type { CalDAVSourceEventPartition };
