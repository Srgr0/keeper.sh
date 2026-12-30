import { beforeEach, describe, expect, it, vi } from "vitest";
import { createCalDAVSourceFetcher } from "../../../../src/providers/caldav/source/fetch-adapter";
import { createCalendarUserAddressCache } from "../../../../src/providers/caldav/shared/discovery-cache";
import { createSourceIngestionPlan } from "../../../../src/core/sync/sync-range";

const davMocks = vi.hoisted(() => ({
  calendarQuery: vi.fn(),
  fetchCalendarObjects: vi.fn(),
  listCalendars: vi.fn(),
  principalPropfind: vi.fn(),
}));

interface PropfindRequest {
  depth: "0" | "1";
  props: Record<string, unknown>;
  url: string;
}

vi.mock("tsdav", async () => {
  const { answerDiscoveryPropfind } = await import("../discovery-propfind");
  const answerDiscovery = answerDiscoveryPropfind(() => davMocks.listCalendars());
  return {
    DAVNamespaceShort: { CALDAV: "c", DAV: "d" },
    createDAVClient: () => Promise.resolve({
      calendarQuery: davMocks.calendarQuery,
      fetchCalendarObjects: davMocks.fetchCalendarObjects,
      propfind: (request: PropfindRequest) => {
        const asked = Object.keys(request.props);
        if (asked.length === 1 && (asked[0] === "d:current-user-principal" || asked[0] === "c:calendar-user-address-set")) {
          return davMocks.principalPropfind(request);
        }
        return answerDiscovery(request);
      },
    }),
  };
});

const SERVER_URL = "https://caldav.example.com";
const CALENDAR_URL = `${SERVER_URL}/cal/u/`;
const PRINCIPAL_URL = `${SERVER_URL}/principals/u/`;
const NOW = new Date("2026-06-15T00:00:00.000Z");

const invitationLines = (attendee: string | null): string[] => {
  if (!attendee) {
    return [];
  }
  return [
    "ORGANIZER:mailto:organiser@example.com",
    "ATTENDEE;PARTSTAT=ACCEPTED:mailto:organiser@example.com",
    attendee,
  ];
};

const invitationIcs = (uid: string, attendee: string | null): string => [
  "BEGIN:VCALENDAR",
  "VERSION:2.0",
  "PRODID:-//keeper.sh//test//EN",
  "BEGIN:VEVENT",
  `UID:${uid}`,
  "DTSTAMP:20260601T000000Z",
  "DTSTART:20260620T090000Z",
  "DTEND:20260620T100000Z",
  "SUMMARY:Planning",
  ...invitationLines(attendee),
  "END:VEVENT",
  "END:VCALENDAR",
].join("\r\n");

const serveObjects = (objects: string[]): void => {
  const paths = objects.map((_data, index) => `/cal/u/event-${index}.ics`);
  davMocks.calendarQuery.mockResolvedValue(paths.map((href) => ({ href })));
  davMocks.fetchCalendarObjects.mockImplementation(({ objectUrls }: { objectUrls?: string[] }) =>
    Promise.resolve((objectUrls ?? paths).map((url) => ({
      data: objects[paths.findIndex((path) => url.endsWith(path))] ?? "",
      url,
    }))));
};

const listAddresses = (addresses: string[]): void => {
  davMocks.principalPropfind.mockImplementation((request: PropfindRequest) => {
    if ("d:current-user-principal" in request.props) {
      return Promise.resolve([{
        href: request.url,
        ok: true,
        props: { currentUserPrincipal: { href: "/principals/u/" } },
        status: 207,
      }]);
    }
    return Promise.resolve([{
      href: PRINCIPAL_URL,
      ok: true,
      props: { calendarUserAddressSet: { href: addresses } },
      status: 207,
    }]);
  });
};

const createMemoryRedis = () => {
  const values = new Map<string, string>();
  return {
    get: (key: string) => Promise.resolve(values.get(key) ?? null),
    setex: (key: string, _seconds: number, value: string) => {
      values.set(key, value);
      return Promise.resolve("OK");
    },
  };
};

const createFetcher = (username: string, redis = createMemoryRedis()) =>
  createCalDAVSourceFetcher({
    calendarUrl: CALENDAR_URL,
    calendarUserAddressCache: createCalendarUserAddressCache(redis, "account-1"),
    password: "pass",
    plan: createSourceIngestionPlan("1_month", "2_years", NOW),
    serverUrl: SERVER_URL,
    username,
  });

const principalUrlsAsked = (): string[] =>
  davMocks.principalPropfind.mock.calls.map((call) => (call[0] as PropfindRequest).url);

describe("the owner's answer read from a CalDAV calendar", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    davMocks.listCalendars.mockResolvedValue([]);
  });

  it("is the answer given at an address the server lists for the account", async () => {
    serveObjects([invitationIcs("invite@example.com", "ATTENDEE;PARTSTAT=NEEDS-ACTION:mailto:me@icloud.com")]);
    listAddresses(["mailto:me@icloud.com", "urn:uuid:1d0d5e7a", "/principals/u/"]);

    const result = await createFetcher("apple-id@example.net").fetchEvents();

    expect(result.events.map(({ responseStatus, uid }) => ({ responseStatus, uid })))
      .toEqual([{ responseStatus: "needsAction", uid: "invite@example.com" }]);
    expect(principalUrlsAsked()).toEqual([CALENDAR_URL, PRINCIPAL_URL]);
  });

  it("never asks for the account's addresses when nothing invited anyone", async () => {
    serveObjects([invitationIcs("own@example.com", null)]);

    const result = await createFetcher("me@example.com").fetchEvents();

    expect(result.events[0]?.responseStatus).toBeUndefined();
    expect(davMocks.principalPropfind).not.toHaveBeenCalled();
  });

  it("falls back to a username that is an email address when the server lists none", async () => {
    serveObjects([invitationIcs("invite@example.com", "ATTENDEE;PARTSTAT=DECLINED:mailto:Me@Fastmail.com")]);
    listAddresses([]);

    const result = await createFetcher("me@fastmail.com").fetchEvents();

    expect(result.events[0]?.responseStatus).toBe("declined");
  });

  it("has no answer for an invitation addressed to someone else", async () => {
    serveObjects([invitationIcs("invite@example.com", "ATTENDEE;PARTSTAT=TENTATIVE:mailto:colleague@example.com")]);
    listAddresses(["mailto:me@example.com"]);

    const result = await createFetcher("me").fetchEvents();

    expect(result.events[0]?.responseStatus).toBeUndefined();
  });

  it("keeps the addresses it learned instead of asking on every pull", async () => {
    serveObjects([invitationIcs("invite@example.com", "ATTENDEE;PARTSTAT=TENTATIVE:mailto:me@example.com")]);
    listAddresses(["mailto:me@example.com"]);
    const redis = createMemoryRedis();

    await createFetcher("me", redis).fetchEvents();
    const second = await createFetcher("me", redis).fetchEvents();

    expect(second.events[0]?.responseStatus).toBe("tentative");
    expect(davMocks.principalPropfind).toHaveBeenCalledTimes(2);
  });
});
