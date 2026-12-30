import { describe, expect, it } from "vitest";
import {
  normalizeCalendarUserAddress,
  readAttendeeResponses,
  resolveAttendeeResponseStatus,
} from "../../../src/ics/utils/attendee-responses";
import { parseIcsCalendar } from "../../../src/ics/utils/parse-ics-calendar";
import { parseIcsEvents } from "../../../src/ics/utils/parse-ics-events";

const icsWithAttendees = (...attendeeLines: string[]): string => [
  "BEGIN:VCALENDAR",
  "VERSION:2.0",
  "PRODID:-//keeper.sh//test//EN",
  "BEGIN:VEVENT",
  "UID:invite@example.com",
  "DTSTAMP:20260601T000000Z",
  "DTSTART:20260620T090000Z",
  "DTEND:20260620T100000Z",
  "SUMMARY:Planning",
  "ORGANIZER;CN=Organiser:mailto:organiser@example.com",
  ...attendeeLines,
  "END:VEVENT",
  "END:VCALENDAR",
].join("\r\n");

const readFirstEvent = (icsString: string) => {
  const [event] = parseIcsEvents(parseIcsCalendar({ icsString }));
  if (!event) {
    throw new Error("The fixture held no readable event");
  }
  return event;
};

describe("normalizeCalendarUserAddress", () => {
  it("compares addresses without their scheme or case", () => {
    expect(normalizeCalendarUserAddress("MAILTO:Me@Example.COM")).toBe("me@example.com");
    expect(normalizeCalendarUserAddress(" me@example.com ")).toBe("me@example.com");
    expect(normalizeCalendarUserAddress("urn:uuid:ABC")).toBe("urn:uuid:abc");
  });
});

describe("reading ATTENDEE answers from an iCalendar event", () => {
  it("reads every attendee's PARTSTAT", () => {
    const event = readFirstEvent(icsWithAttendees(
      "ATTENDEE;CN=Me;PARTSTAT=DECLINED:mailto:Me@Example.com",
      "ATTENDEE;PARTSTAT=ACCEPTED:mailto:organiser@example.com",
      "ATTENDEE;PARTSTAT=TENTATIVE:mailto:colleague@example.com",
    ));

    expect(event.attendeeResponses).toEqual([
      { address: "me@example.com", status: "declined" },
      { address: "organiser@example.com", status: "accepted" },
      { address: "colleague@example.com", status: "tentative" },
    ]);
  });

  it("reads a missing or unknown PARTSTAT as no answer yet, as RFC 5545 asks", () => {
    expect(readAttendeeResponses({
      attendees: [
        { email: "a@example.com" },
        // @ts-expect-error An x-name the parser passes through untyped.
        { email: "b@example.com", partstat: "X-WAITING" },
        { email: "c@example.com", partstat: "NEEDS-ACTION" },
      ],
    })).toEqual([
      { address: "a@example.com", status: "needsAction" },
      { address: "b@example.com", status: "needsAction" },
      { address: "c@example.com", status: "needsAction" },
    ]);
  });

  it("reads a delegated invitation as declined", () => {
    expect(readAttendeeResponses({ attendees: [{ email: "me@example.com", partstat: "DELEGATED" }] }))
      .toEqual([{ address: "me@example.com", status: "declined" }]);
  });

  it("has no answers for an event without attendees", () => {
    expect(readFirstEvent(icsWithAttendees()).attendeeResponses).toBeUndefined();
  });
});

describe("resolveAttendeeResponseStatus", () => {
  const responses = [
    { address: "organiser@example.com", status: "accepted" as const },
    { address: "me@example.com", status: "needsAction" as const },
  ];

  it("picks the answer given at one of the owner's addresses", () => {
    expect(resolveAttendeeResponseStatus(responses, new Set(["me@example.com"]))).toBe("needsAction");
  });

  it("has no answer when the owner was not among the attendees", () => {
    expect(resolveAttendeeResponseStatus(responses, new Set(["someone@example.com"]))).toBeUndefined();
  });

  it("has no answer when the owner's addresses are unknown", () => {
    expect(resolveAttendeeResponseStatus(responses, new Set())).toBeUndefined();
    expect(resolveAttendeeResponseStatus(globalThis.undefined, new Set(["me@example.com"]))).toBeUndefined();
  });
});
