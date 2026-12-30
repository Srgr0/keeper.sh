import { isResponseStatus } from "../../../../core/events/response-status";
import type { ResponseStatus } from "../../../../core/events/response-status";
import type { GoogleCalendarEvent } from "../types";

/*
 * `self` marks the attendee that stands for the calendar this copy of the event
 * was read from, so it is the owner's answer whatever address they were invited
 * at. With no such attendee the owner was not invited, and there is no answer.
 */
const resolveGoogleResponseStatus = (
  event: Pick<GoogleCalendarEvent, "attendees">,
): ResponseStatus | undefined => {
  const status = event.attendees?.find((attendee) => attendee.self === true)?.responseStatus;
  if (!isResponseStatus(status)) {
    return;
  }
  return status;
};

export { resolveGoogleResponseStatus };
