import type { IcsEvent } from "ts-ics";
import type { ResponseStatus } from "../../core/events/response-status";

/** One ATTENDEE's answer, by the calendar user address it was invited at. */
interface AttendeeResponse {
  address: string;
  status: ResponseStatus;
}

/*
 * RFC 5545 §3.2.12: NEEDS-ACTION is the default, and a value an application does
 * not recognise "MUST" be treated as NEEDS-ACTION. A delegated invitation is one
 * its attendee passed to someone else instead of attending.
 */
const PARTSTAT_RESPONSE_STATUSES: Readonly<Record<string, ResponseStatus>> = {
  ACCEPTED: "accepted",
  DECLINED: "declined",
  DELEGATED: "declined",
  "NEEDS-ACTION": "needsAction",
  TENTATIVE: "tentative",
};

const MAILTO_SCHEME = /^mailto:/iu;

/** Addresses compare without their `mailto:` scheme and case, as clients write both freely. */
const normalizeCalendarUserAddress = (value: string): string =>
  value.trim().replace(MAILTO_SCHEME, "").toLowerCase();

const toResponseStatus = (partstat: string | undefined): ResponseStatus => {
  const key = partstat?.trim().toUpperCase();
  if (key && Object.hasOwn(PARTSTAT_RESPONSE_STATUSES, key)) {
    return PARTSTAT_RESPONSE_STATUSES[key] ?? "needsAction";
  }
  return "needsAction";
};

const readAttendeeResponses = (event: Pick<IcsEvent, "attendees">): AttendeeResponse[] | undefined => {
  const responses = (event.attendees ?? []).flatMap((attendee) => {
    const address = normalizeCalendarUserAddress(attendee.email);
    if (!address) {
      return [];
    }
    return [{ address, status: toResponseStatus(attendee.partstat) }];
  });
  if (responses.length === 0) {
    return;
  }
  return responses;
};

/*
 * The owner's answer is the one given at an address that is theirs. With no such
 * attendee the event did not invite them, and it has no answer to show.
 */
const resolveAttendeeResponseStatus = (
  responses: AttendeeResponse[] | undefined,
  ownAddresses: ReadonlySet<string>,
): ResponseStatus | undefined => {
  if (!responses || ownAddresses.size === 0) {
    return;
  }
  return responses.find(({ address }) => ownAddresses.has(address))?.status;
};

export {
  normalizeCalendarUserAddress,
  readAttendeeResponses,
  resolveAttendeeResponseStatus,
};
export type { AttendeeResponse };
