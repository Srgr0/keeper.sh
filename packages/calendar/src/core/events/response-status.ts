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
 * An accepted invitation reads like any other event, so it carries no label. The
 * others name the answer the way Outlook and Google name it in their replies.
 */
const RESPONSE_STATUS_LABELS: Readonly<Record<Exclude<ResponseStatus, "accepted">, string>> = {
  declined: "Declined",
  needsAction: "Not responded",
  tentative: "Tentative",
};

const LABEL_SEPARATOR = ": ";

const resolveResponseStatusLabel = (status: ResponseStatus | undefined): string | undefined => {
  if (!status || status === "accepted") {
    return;
  }
  return RESPONSE_STATUS_LABELS[status];
};

/*
 * A title that already opens with the label keeps it as it is, so the label is
 * written once however often a copy is presented.
 */
const withResponseStatusLabel = (summary: string, status: ResponseStatus | undefined): string => {
  const label = resolveResponseStatusLabel(status);
  if (!label) {
    return summary;
  }
  const prefix = `${label}${LABEL_SEPARATOR}`;
  if (summary.startsWith(prefix)) {
    return summary;
  }
  return `${prefix}${summary}`;
};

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

export {
  RESPONSE_STATUSES,
  RESPONSE_STATUS_LABELS,
  isResponseStatus,
  parseStoredResponseStatus,
  resolveResponseStatusAvailability,
  resolveResponseStatusLabel,
  withResponseStatusLabel,
};
export type { ResponseStatus };
