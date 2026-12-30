import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  isTentativeResponseStatus,
  resolveResponseStatusAvailability,
} from "../../src/core/events/response-status";
import type { ResponseStatus } from "../../src/core/events/response-status";
import type { EventAvailability, MaterializedSyncableEvent } from "../../src/core/types";
import { buildOwnAddressSet } from "../../src/providers/caldav/shared/calendar-user-addresses";
import { eventToICalString, parseICalToRemoteEvent } from "../../src/providers/caldav/shared/ics";
import { buildCalDAVSourceEvents } from "../../src/providers/caldav/source/window";
import { normalizeCalDAVEvent } from "../../src/providers/caldav/destination/normalize-event";
import { serializeGoogleEvent } from "../../src/providers/google/destination/serialize-event";
import type { GoogleCalendarEvent } from "../../src/providers/google/source/types";
import { parseGoogleEvents } from "../../src/providers/google/source/utils/fetch-events";
import { normalizeOutlookEvent } from "../../src/providers/outlook/destination/normalize-event";
import { serializeOutlookEvent } from "../../src/providers/outlook/destination/serialize-event";
import type { OutlookCalendarEvent } from "../../src/providers/outlook/source/types";
import { parseOutlookEvents } from "../../src/providers/outlook/source/utils/fetch-events";

const FIXTURES = `${import.meta.dirname}/../fixtures/response-status`;

const readFixture = (name: string): string => readFileSync(`${FIXTURES}/${name}`, "utf8");
const readJsonFixture = <Payload>(name: string): Payload => JSON.parse(readFixture(name)) as Payload;

const SYNC_WINDOW = {
  timeMax: new Date("2027-01-01T00:00:00Z"),
  timeMin: new Date("2026-01-01T00:00:00Z"),
};

interface ReadEvent {
  availability?: EventAvailability;
  responseStatus?: ResponseStatus;
  title?: string;
}

const first = <Event>(events: Event[]): Event => {
  const [event] = events;
  if (!event) {
    throw new Error("The fixture held no readable event");
  }
  return event;
};

const readGoogle = (fixture: string): ReadEvent =>
  first(parseGoogleEvents([readJsonFixture<GoogleCalendarEvent>(fixture)]));

const readOutlook = (fixture: string): ReadEvent =>
  first(parseOutlookEvents([readJsonFixture<OutlookCalendarEvent>(fixture)]));

/*
 * The CalDAV reader is handed the account's addresses as the server lists them
 * (RFC 6638 calendar-user-address-set) and the username it signed in with.
 */
const readCalDAV = (fixture: string, addresses: string[], username: string): ReadEvent => {
  const parsed = parseICalToRemoteEvent(readFixture(fixture));
  if (!parsed) {
    throw new Error("The fixture held no readable event");
  }
  return first(buildCalDAVSourceEvents([parsed], SYNC_WINDOW, buildOwnAddressSet(addresses, username)));
};

interface SourceCase {
  name: string;
  read: () => ReadEvent;
  status: ResponseStatus | undefined;
}

const SOURCES: SourceCase[] = [
  { name: "Google, an invitation not yet answered", read: () => readGoogle("google-needs-action.json"), status: "needsAction" },
  { name: "Google, an invitation answered maybe", read: () => readGoogle("google-tentative.json"), status: "tentative" },
  { name: "Google, a declined invitation", read: () => readGoogle("google-declined.json"), status: "declined" },
  { name: "Google, an accepted invitation", read: () => readGoogle("google-accepted.json"), status: "accepted" },
  { name: "Google, a meeting the owner organised", read: () => readGoogle("google-organiser.json"), status: "accepted" },
  { name: "Google, an event with no guests", read: () => readGoogle("google-no-guests.json"), status: globalThis.undefined },
  { name: "Outlook, a meeting request not yet answered", read: () => readOutlook("graph-not-responded.json"), status: "needsAction" },
  { name: "Outlook, a tentatively accepted meeting", read: () => readOutlook("graph-tentatively-accepted.json"), status: "tentative" },
  { name: "Outlook, a declined meeting kept on the calendar", read: () => readOutlook("graph-declined.json"), status: "declined" },
  { name: "Outlook, an accepted meeting", read: () => readOutlook("graph-accepted.json"), status: "accepted" },
  { name: "Outlook, a meeting the owner organised", read: () => readOutlook("graph-organizer.json"), status: globalThis.undefined },
  {
    name: "iCloud, an invitation to an address the server lists",
    read: () => readCalDAV("icloud-needs-action.ics", ["mailto:me@icloud.com", "urn:uuid:0d6e0f1e"], "owner@apple-id.example"),
    status: "needsAction",
  },
  {
    name: "Fastmail, a declined invitation found by the username",
    read: () => readCalDAV("fastmail-declined.ics", [], "me@fastmail.com"),
    status: "declined",
  },
  {
    name: "CalDAV, a tentative answer",
    read: () => readCalDAV("caldav-tentative.ics", ["mailto:ME@example.org"], "me"),
    status: "tentative",
  },
  {
    name: "CalDAV, a meeting the owner is not invited to",
    read: () => readCalDAV("caldav-not-invited.ics", ["mailto:me@example.org"], "me@example.org"),
    status: globalThis.undefined,
  },
];

const shownResponseStatus = (read: ReadEvent, shown: boolean): ResponseStatus | undefined => {
  if (!shown) {
    return;
  }
  return read.responseStatus;
};

/** What the destination copy carries once the response status is shown. */
const toCopy = (read: ReadEvent, showResponseStatus: boolean): MaterializedSyncableEvent => {
  const responseStatus = shownResponseStatus(read, showResponseStatus);
  return {
    availability: resolveResponseStatusAvailability(read.availability, responseStatus),
    calendarId: "source-calendar",
    calendarName: "Work",
    calendarUrl: null,
    endTime: new Date("2026-09-10T11:00:00Z"),
    id: "event-state-id",
    sourceEventUid: "source-event",
    startTime: new Date("2026-09-10T10:00:00Z"),
    summary: read.title ?? "Busy",
    ...isTentativeResponseStatus(responseStatus) && { isTentative: true },
  };
};

interface Written {
  free: boolean;
  payload: string;
  /** Whether the destination's own tentative field says so. */
  tentative: boolean;
  title: string | undefined;
}

const writeGoogle = (copy: MaterializedSyncableEvent): Written => {
  const resource = serializeGoogleEvent(copy, "destination-uid@keeper.sh");
  if (!resource) {
    throw new Error("The copy was not serialized");
  }
  return {
    free: resource.transparency === "transparent",
    payload: JSON.stringify(resource),
    tentative: resource.status === "tentative",
    title: resource.summary,
  };
};

const writeOutlook = (copy: MaterializedSyncableEvent): Written => {
  const resource = serializeOutlookEvent(normalizeOutlookEvent(copy));
  return {
    free: resource.showAs === "free",
    payload: JSON.stringify(resource),
    tentative: resource.showAs === "tentative",
    title: resource.subject ?? globalThis.undefined,
  };
};

const writeCalDAV = (copy: MaterializedSyncableEvent): Written => {
  const ics = eventToICalString(normalizeCalDAVEvent(copy), "destination-uid@keeper.sh");
  const readBack = parseICalToRemoteEvent(ics);
  return {
    free: readBack?.availability === "free" && ics.includes("TRANSP:TRANSPARENT"),
    payload: ics,
    tentative: ics.includes("\r\nSTATUS:TENTATIVE\r\n"),
    title: readBack?.title,
  };
};

const DESTINATIONS = [
  { name: "Google", write: writeGoogle },
  { name: "Outlook", write: writeOutlook },
  { name: "CalDAV", write: writeCalDAV },
] as const;

describe.each(SOURCES)("the owner's answer read from $name", ({ read, status }) => {
  it("is read as the owner's response status", () => {
    expect(read().responseStatus).toBe(status);
  });

  describe.each(DESTINATIONS)("copied to $name", ({ write }) => {
    it("marks the copy tentative only for an unanswered or maybe invitation", () => {
      expect(write(toCopy(read(), true)).tentative)
        .toBe(status === "needsAction" || status === "tentative");
    });

    it("leaves the copy's title as it is", () => {
      expect(write(toCopy(read(), true)).title).toBe("Planning");
    });

    it("frees the copy's time only when the invitation was declined", () => {
      expect(write(toCopy(read(), true)).free).toBe(status === "declined" || read().availability === "free");
    });

    it("leaves the copy as it was when the setting is off", () => {
      const written = write(toCopy(read(), false));

      expect(written.title).toBe("Planning");
      expect(written.tentative).toBe(false);
      expect(written.free).toBe(read().availability === "free");
    });

    it("never invites anyone from the copy", () => {
      const { payload } = write(toCopy(read(), true));

      expect(payload).not.toMatch(/attendee/iu);
      expect(payload).not.toContain("me@");
    });
  });
});

describe("a CalDAV invitation whose owner cannot be told apart", () => {
  it("has no answer when the server lists no address and the username is not one", () => {
    expect(readCalDAV("icloud-needs-action.ics", [], "owner").responseStatus).toBeUndefined();
  });
});
