import type { ResponseStatus } from "../../../../core/events/response-status";
import type { OutlookCalendarEvent } from "../types";

/*
 * Graph's responseType: `organizer` is the owner's own meeting and `none` is an
 * event that asked no one for an answer, so neither is an invitation. An answer
 * not yet given is `notResponded`.
 */
const GRAPH_RESPONSE_STATUSES: Readonly<Record<string, ResponseStatus>> = {
  accepted: "accepted",
  declined: "declined",
  notResponded: "needsAction",
  tentativelyAccepted: "tentative",
};

const resolveOutlookResponseStatus = (
  event: Pick<OutlookCalendarEvent, "responseStatus">,
): ResponseStatus | undefined => {
  const response = event.responseStatus?.response;
  if (!response || !Object.hasOwn(GRAPH_RESPONSE_STATUSES, response)) {
    return;
  }
  return GRAPH_RESPONSE_STATUSES[response];
};

export { resolveOutlookResponseStatus };
