import { describe, expect, it } from "vitest";
import {
  RESPONSE_STATUSES,
  isTentativeResponseStatus,
  parseStoredResponseStatus,
  resolveResponseStatusAvailability,
  tentativeIdentityValues,
} from "../../../src/core/events/response-status";
import { createSyncEventContentHash } from "../../../src/core/events/content-hash";

describe("parseStoredResponseStatus", () => {
  it.each(RESPONSE_STATUSES)("reads %s back as itself", (status) => {
    expect(parseStoredResponseStatus(status)).toBe(status);
  });

  it.each([null, globalThis.undefined, "", "ACCEPTED", "notResponded", "maybe"])(
    "reads %j as no answer",
    (value) => {
      expect(parseStoredResponseStatus(value)).toBeUndefined();
    },
  );
});

describe("isTentativeResponseStatus", () => {
  it("is tentative for an invitation not yet answered or answered maybe", () => {
    expect(isTentativeResponseStatus("needsAction")).toBe(true);
    expect(isTentativeResponseStatus("tentative")).toBe(true);
  });

  it.each(["accepted", "declined", globalThis.undefined] as const)("is firm for %s", (status) => {
    expect(isTentativeResponseStatus(status)).toBe(false);
  });
});

describe("resolveResponseStatusAvailability", () => {
  it("frees the time of a declined meeting whatever it was", () => {
    expect(resolveResponseStatusAvailability("busy", "declined")).toBe("free");
    expect(resolveResponseStatusAvailability(globalThis.undefined, "declined")).toBe("free");
  });

  it.each(["accepted", "tentative", "needsAction", globalThis.undefined] as const)(
    "keeps the source availability for %s",
    (status) => {
      expect(resolveResponseStatusAvailability("busy", status)).toBe("busy");
      expect(resolveResponseStatusAvailability("oof", status)).toBe("oof");
      expect(resolveResponseStatusAvailability(globalThis.undefined, status)).toBeUndefined();
    },
  );
});

describe("the tentative state in a copy's content hash", () => {
  const copy = {
    endTime: new Date("2026-09-10T11:00:00Z"),
    startTime: new Date("2026-09-10T10:00:00Z"),
    summary: "Planning",
  };

  it("leaves the hash of a firm copy as it was", () => {
    expect(tentativeIdentityValues(false)).toEqual([]);
    expect(createSyncEventContentHash({ ...copy, isTentative: false }))
      .toBe(createSyncEventContentHash(copy));
  });

  it("changes the hash when the copy turns tentative", () => {
    expect(createSyncEventContentHash({ ...copy, isTentative: true }))
      .not.toBe(createSyncEventContentHash(copy));
  });
});
