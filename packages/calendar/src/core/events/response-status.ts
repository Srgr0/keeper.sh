import type { EventAvailability } from "../types";

/*
 * The calendar owner's own answer to an invitation, in Google's spelling. An event
 * the owner was not invited to (one they organised, or one with no guests) has none.
 */
const RESPONSE_STATUSES = ["accepted", "declined", "needsAction", "tentative"] as const;
type ResponseStatus = (typeof RESPONSE_STATUSES)[number];

const isResponseStatus = (value: unknown): value is ResponseStatus =>
  typeof value === "string" && RESPONSE_STATUSES.some((status) => status === value);

const parseStoredResponseStatus = (value: string | null | undefined): ResponseStatus | undefined => {
  if (!isResponseStatus(value)) {
    return;
  }
  return value;
};

/*
 * An invitation not yet answered, or answered "maybe", is not a firm commitment.
 * Outlook itself books both as tentative, so a copy carries them as tentative too.
 */
const isTentativeResponseStatus = (status: ResponseStatus | undefined): boolean =>
  status === "needsAction" || status === "tentative";

/*
 * A declined meeting does not take the owner's time, so its copy does not block
 * the destination either. Every destination can write a free event.
 */
const resolveResponseStatusAvailability = (
  availability: EventAvailability | undefined,
  status: ResponseStatus | undefined,
): EventAvailability | undefined => {
  if (status === "declined") {
    return "free";
  }
  return availability;
};

/** Empty when the copy is firm, so every copy that is not tentative keeps the hash it had. */
const tentativeIdentityValues = (isTentative: boolean | undefined): string[] => {
  if (!isTentative) {
    return [];
  }
  return ["tentative"];
};

export {
  RESPONSE_STATUSES,
  isResponseStatus,
  isTentativeResponseStatus,
  parseStoredResponseStatus,
  resolveResponseStatusAvailability,
  tentativeIdentityValues,
};
export type { ResponseStatus };
