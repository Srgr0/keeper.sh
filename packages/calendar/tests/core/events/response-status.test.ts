import { describe, expect, it } from "vitest";
import {
  RESPONSE_STATUSES,
  parseStoredResponseStatus,
  resolveResponseStatusAvailability,
  resolveResponseStatusLabel,
  withResponseStatusLabel,
} from "../../../src/core/events/response-status";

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

describe("withResponseStatusLabel", () => {
  it.each([
    ["needsAction", "Not responded: Planning"],
    ["tentative", "Tentative: Planning"],
    ["declined", "Declined: Planning"],
  ] as const)("labels a %s invitation", (status, expected) => {
    expect(withResponseStatusLabel("Planning", status)).toBe(expected);
  });

  it("leaves an accepted invitation and an event with no answer as they are", () => {
    expect(withResponseStatusLabel("Planning", "accepted")).toBe("Planning");
    expect(withResponseStatusLabel("Planning", globalThis.undefined)).toBe("Planning");
    expect(resolveResponseStatusLabel("accepted")).toBeUndefined();
  });

  it("writes the label once however often the copy is presented", () => {
    const once = withResponseStatusLabel("Planning", "declined");

    expect(withResponseStatusLabel(once, "declined")).toBe(once);
  });

  it("labels a busy-block title the same way", () => {
    expect(withResponseStatusLabel("Work", "needsAction")).toBe("Not responded: Work");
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
