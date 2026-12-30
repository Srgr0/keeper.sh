import type { ParsedCalendarEvent } from "../shared/ics";
import { buildOwnAddressSet } from "../shared/calendar-user-addresses";
import { hasInvitations } from "./window";

interface CalendarUserAddressReader {
  fetchCalendarUserAddresses: (calendarUrl: string) => Promise<string[]>;
}

/*
 * Which ATTENDEE is the owner takes the account's own addresses. A calendar with
 * no invitations in it never asks the server for them.
 */
const resolveOwnAddresses = async (
  client: CalendarUserAddressReader,
  calendarUrl: string,
  parsedEvents: ParsedCalendarEvent[],
  username: string,
): Promise<Set<string>> => {
  if (!hasInvitations(parsedEvents)) {
    return buildOwnAddressSet([], username);
  }
  return buildOwnAddressSet(await client.fetchCalendarUserAddresses(calendarUrl), username);
};

export { resolveOwnAddresses };
