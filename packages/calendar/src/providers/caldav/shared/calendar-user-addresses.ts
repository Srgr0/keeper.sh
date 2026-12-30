import { DAVNamespaceShort } from "tsdav";
import type { DAVResponse } from "tsdav";
import { normalizeCalendarUserAddress } from "../../../ics/utils/attendee-responses";

type Propfind = (request: {
  depth: "0";
  props: Record<string, unknown>;
  url: string;
}) => Promise<DAVResponse[]>;

const CURRENT_USER_PRINCIPAL_PROPS = {
  [`${DAVNamespaceShort.DAV}:current-user-principal`]: {},
};

/* RFC 6638 §2.4.1: the addresses the server knows the principal by, as an ATTENDEE names it. */
const CALENDAR_USER_ADDRESS_SET_PROPS = {
  [`${DAVNamespaceShort.CALDAV}:calendar-user-address-set`]: {},
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const toList = (value: unknown): unknown[] => {
  if (value === null || value === globalThis.undefined) {
    return [];
  }
  if (Array.isArray(value)) {
    return value;
  }
  return [value];
};

const readHrefTexts = (property: unknown): string[] => {
  if (!isRecord(property)) {
    return [];
  }
  return toList(property["href"]).flatMap((href) => {
    if (typeof href === "string" && href.trim().length > 0) {
      return [href.trim()];
    }
    return [];
  });
};

const readFirstProperty = (responses: DAVResponse[], name: string): unknown =>
  responses.find((response) => response.ok && isRecord(response.props))?.props?.[name];

const readPrincipalUrl = async (propfind: Propfind, calendarUrl: string): Promise<string | null> => {
  const responses = await propfind({ depth: "0", props: CURRENT_USER_PRINCIPAL_PROPS, url: calendarUrl });
  const [href] = readHrefTexts(readFirstProperty(responses, "currentUserPrincipal"));
  if (!href) {
    return null;
  }
  return new URL(href, calendarUrl).href;
};

/*
 * The calendar user addresses of the account that reads `calendarUrl`. A server
 * that implements no scheduling answers with none, which is not an error.
 */
const readCalendarUserAddresses = async (
  propfind: Propfind,
  calendarUrl: string,
): Promise<string[]> => {
  const principalUrl = await readPrincipalUrl(propfind, calendarUrl);
  if (!principalUrl) {
    return [];
  }
  const responses = await propfind({ depth: "0", props: CALENDAR_USER_ADDRESS_SET_PROPS, url: principalUrl });
  return readHrefTexts(readFirstProperty(responses, "calendarUserAddressSet"));
};

const looksLikeEmailAddress = (value: string): boolean => /^[^\s@]+@[^\s@]+$/u.test(value.trim());

/*
 * The account's own addresses, normalised for comparison with an ATTENDEE. A
 * username that is an email address counts too, for servers that do not list one.
 */
const buildOwnAddressSet = (addresses: string[], username: string | undefined): Set<string> => {
  const own = new Set(
    addresses.map((address) => normalizeCalendarUserAddress(address)).filter((address) => address.length > 0),
  );
  if (username && looksLikeEmailAddress(username)) {
    own.add(normalizeCalendarUserAddress(username));
  }
  return own;
};

export { buildOwnAddressSet, readCalendarUserAddresses };
