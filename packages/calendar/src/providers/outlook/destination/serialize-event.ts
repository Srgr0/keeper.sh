import { KEEPER_CATEGORY } from "@keeper.sh/constants";
import type { OutlookEvent } from "@keeper.sh/data-schemas";
import type { MaterializedSyncableEvent } from "../../../core/types";
import type { OutlookDateTime } from "../types";
import { resolveIsAllDayEvent } from "../../../core/events/all-day";

const UTC_TIME_ZONE = "UTC";

const toUtcOutlookDateTime = (value: Date): OutlookDateTime => ({
  dateTime: value.toISOString().replace("Z", ""),
  timeZone: UTC_TIME_ZONE,
});

const getOutlookBody = (event: MaterializedSyncableEvent): OutlookEvent["body"] => {
  if (!event.description) {
    return null;
  }

  return {
    content: event.description,
    contentType: "text",
  };
};

const getOutlookLocation = (event: MaterializedSyncableEvent): OutlookEvent["location"] => {
  if (!event.location) {
    return;
  }

  return {
    displayName: event.location,
  };
};

/*
 * Graph's own tentative state, the one Outlook books an unanswered invitation in. It
 * reads back as busy, so a tentative copy compares equal to the busy one it was.
 */
const getShowAs = (event: Pick<MaterializedSyncableEvent, "availability" | "isTentative">): string => {
  const { availability } = event;
  if (availability === "free") {
    return "free";
  }

  if (availability === "oof") {
    return "oof";
  }

  if (availability === "workingElsewhere") {
    return "workingElsewhere";
  }

  if (event.isTentative) {
    return "tentative";
  }

  return "busy";
};

const serializeOutlookEvent = (event: MaterializedSyncableEvent): OutlookEvent => {
  const body = getOutlookBody(event);
  const isAllDay = resolveIsAllDayEvent(event);
  const location = getOutlookLocation(event);

  return {
    ...(body && { body }),
    ...(location && { location }),
    ...(event.isPrivate && { sensitivity: "private" }),
    ...(event.remindersDisabled && { isReminderOn: false }),
    categories: [KEEPER_CATEGORY],
    end: toUtcOutlookDateTime(event.endTime),
    isAllDay,
    showAs: getShowAs(event),
    start: toUtcOutlookDateTime(event.startTime),
    subject: event.summary,
  };
};

export { serializeOutlookEvent };
