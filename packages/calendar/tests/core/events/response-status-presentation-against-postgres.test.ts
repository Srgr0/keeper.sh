import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SQL } from "bun";
import { eq, sql } from "drizzle-orm";
import { closeDatabase, createDatabase } from "@keeper.sh/database";
import {
  calendarAccountsTable,
  calendarsTable,
  eventStatesTable,
  sourceDestinationMappingsTable,
} from "@keeper.sh/database/schema";
import { applySourceSyncDefaults } from "@keeper.sh/data-schemas";
import {
  getEventsForCalendarsWithDiagnostics,
  getEventsForDestination,
} from "../../../src/core/events/events";
import { createSyncEventContentHash } from "../../../src/core/events/content-hash";

const administrativeUrl = process.env.KEEPER_TEST_DATABASE_URL;
const migrationScript = `${import.meta.dirname}/../../../../database/scripts/migrate.ts`;
const databaseName = `keeper_calendar_response_status_${process.pid}`;

const HOUR_MS = 60 * 60 * 1000;
const WINDOW_START = new Date("2031-03-03T00:00:00.000Z");
const WINDOW = {
  timeMax: new Date(WINDOW_START.getTime() + 30 * 24 * HOUR_MS),
  timeMin: WINDOW_START,
};

type Database = Awaited<ReturnType<typeof createDatabase>>;

const buildDatabaseUrl = (name: string): string => {
  const url = new URL(administrativeUrl ?? "postgres://localhost");
  url.pathname = `/${name}`;
  return url.toString();
};

const withAdministrativeClient = async (run: (client: SQL) => Promise<void>): Promise<void> => {
  const client = new SQL(administrativeUrl ?? "");
  try {
    await run(client);
  } finally {
    await client.close();
  }
};

interface World {
  destinationId: string;
  sourceId: string;
  userId: string;
  accountId: string;
}

interface SourceSettings {
  customEventName?: string;
  excludeEventName?: boolean;
  showResponseStatus?: boolean;
}

describe.skipIf(!administrativeUrl)("the owner's response status on copied events", () => {
  let database: Database | null = null;

  const db = (): Database => {
    if (!database) {
      throw new Error("database not ready");
    }
    return database;
  };

  const insertCalendar = async (
    world: Pick<World, "accountId" | "userId">,
    name: string,
    values: SourceSettings & { capabilities: string[] },
  ): Promise<string> => {
    const [calendar] = await db()
      .insert(calendarsTable)
      .values({
        accountId: world.accountId,
        calendarType: "oauth",
        name,
        userId: world.userId,
        excludeEventName: false,
        ...values,
      })
      .returning({ id: calendarsTable.id });
    if (!calendar) {
      throw new Error("Calendar fixture was not inserted");
    }
    return calendar.id;
  };

  const seedWorld = async (
    settings: SourceSettings,
    responseStatus: string | null,
  ): Promise<World> => {
    const userId = `user-${crypto.randomUUID()}`;
    await db().execute(
      sql`INSERT INTO "user" ("id", "email", "name") VALUES (${userId}, ${`${userId}@example.com`}, 'Owner')`,
    );
    const [account] = await db()
      .insert(calendarAccountsTable)
      .values({ authType: "oauth", provider: "google", userId })
      .returning({ id: calendarAccountsTable.id });
    if (!account) {
      throw new Error("Account fixture was not inserted");
    }
    const owner = { accountId: account.id, userId };
    const sourceId = await insertCalendar(owner, "Work", { capabilities: ["pull"], ...settings });
    const destinationId = await insertCalendar(owner, "Personal", { capabilities: ["pull", "push"] });
    await db().insert(eventStatesTable).values({
      availability: "busy",
      calendarId: sourceId,
      endTime: new Date(WINDOW_START.getTime() + 11 * HOUR_MS),
      responseStatus,
      sourceEventId: "google-event",
      sourceEventType: "default",
      sourceEventUid: "planning@google.com",
      startTime: new Date(WINDOW_START.getTime() + 10 * HOUR_MS),
      title: "Planning",
    });
    await db().insert(sourceDestinationMappingsTable).values({
      destinationCalendarId: destinationId,
      sourceCalendarId: sourceId,
    });
    return { ...owner, destinationId, sourceId };
  };

  const readCopy = async (world: World) => {
    const read = await getEventsForCalendarsWithDiagnostics(
      db(),
      [world.sourceId],
      WINDOW,
      { destinationCalendarId: world.destinationId },
    );
    const [event] = read.events;
    if (!event) {
      throw new Error("The copied event was not read");
    }
    return event;
  };

  const readShown = async (world: World) => {
    const { availability, isTentative, summary } = await readCopy(world);
    return { availability, isTentative: isTentative ?? false, summary };
  };

  beforeAll(async () => {
    await withAdministrativeClient(async (admin) => {
      await admin.unsafe(`DROP DATABASE IF EXISTS "${databaseName}"`);
      await admin.unsafe(`CREATE DATABASE "${databaseName}"`);
    });
    const migrated = await Bun.$`bun ${migrationScript}`
      .env({ ...process.env, DATABASE_URL: buildDatabaseUrl(databaseName) })
      .quiet()
      .nothrow();
    if (migrated.exitCode !== 0) {
      throw new Error(`Migration failed: ${migrated.stderr.toString()}`);
    }
    database = await createDatabase(buildDatabaseUrl(databaseName), { maxConnections: 2 });
  }, 300_000);

  afterAll(async () => {
    if (database) {
      closeDatabase(database, { graceSeconds: 1 });
    }
    await withAdministrativeClient(async (admin) => {
      await admin.unsafe(`DROP DATABASE IF EXISTS "${databaseName}" WITH (FORCE)`);
    });
  }, 120_000);

  it("leaves copies as they were for a calendar that has not turned the setting on", async () => {
    const world = await seedWorld({}, "declined");

    expect(await readShown(world)).toEqual({ availability: "busy", isTentative: false, summary: "Planning" });
  });

  it("is off for a calendar created with the source defaults", async () => {
    const world = await seedWorld(applySourceSyncDefaults({ excludeEventName: false }), "needsAction");

    expect(await readShown(world)).toEqual({ availability: "busy", isTentative: false, summary: "Planning" });
  });

  it.each([
    ["needsAction", { availability: "busy", isTentative: true, summary: "Planning" }],
    ["tentative", { availability: "busy", isTentative: true, summary: "Planning" }],
    ["declined", { availability: "free", isTentative: false, summary: "Planning" }],
    ["accepted", { availability: "busy", isTentative: false, summary: "Planning" }],
    [null, { availability: "busy", isTentative: false, summary: "Planning" }],
  ])("shows a %s answer once the setting is on", async (status, expected) => {
    const world = await seedWorld({ showResponseStatus: true }, status);

    expect(await readShown(world)).toEqual(expected);
  });

  it("leaves a busy block's template title as it is", async () => {
    const world = await seedWorld({
      customEventName: "{{calendar_name}}",
      excludeEventName: true,
      showResponseStatus: true,
    }, "declined");

    expect(await readShown(world)).toEqual({ availability: "free", isTentative: false, summary: "Work" });
  });

  it("follows a destination's override over the source calendar's setting", async () => {
    const shownOnlyHere = await seedWorld({ showResponseStatus: false }, "needsAction");
    await db()
      .update(sourceDestinationMappingsTable)
      .set({ showResponseStatus: true })
      .where(eq(sourceDestinationMappingsTable.sourceCalendarId, shownOnlyHere.sourceId));

    const hiddenOnlyHere = await seedWorld({ showResponseStatus: true }, "needsAction");
    await db()
      .update(sourceDestinationMappingsTable)
      .set({ showResponseStatus: false })
      .where(eq(sourceDestinationMappingsTable.sourceCalendarId, hiddenOnlyHere.sourceId));

    const shown = await readCopy(shownOnlyHere);
    const hidden = await readCopy(hiddenOnlyHere);

    expect(shown.isTentative).toBe(true);
    expect(hidden.isTentative).toBeUndefined();
  });

  it("rewrites the copy when the owner answers, and not when nothing changed", async () => {
    const world = await seedWorld({ showResponseStatus: true }, "needsAction");
    const unanswered = createSyncEventContentHash(await readCopy(world));

    expect(createSyncEventContentHash(await readCopy(world))).toBe(unanswered);

    await db()
      .update(eventStatesTable)
      .set({ responseStatus: "accepted" })
      .where(eq(eventStatesTable.calendarId, world.sourceId));

    expect(createSyncEventContentHash(await readCopy(world))).not.toBe(unanswered);
  });

  it("keeps the hash of an event that answers no invitation when the setting is turned on", async () => {
    const world = await seedWorld({ showResponseStatus: false }, null);
    const before = createSyncEventContentHash(await readCopy(world));

    await db()
      .update(calendarsTable)
      .set({ showResponseStatus: true })
      .where(eq(calendarsTable.id, world.sourceId));

    expect(createSyncEventContentHash(await readCopy(world))).toBe(before);
  });

  describe("through a chain of calendars", () => {
    const seedChain = async (firstHopShows: boolean, secondHopShows: boolean, status = "declined") => {
      const world = await seedWorld({ showResponseStatus: firstHopShows }, status);
      const relayed = await insertCalendar(world, "Family", { capabilities: ["pull", "push"] });
      await db()
        .update(calendarsTable)
        .set({ showResponseStatus: secondHopShows })
        .where(eq(calendarsTable.id, world.destinationId));
      await db().insert(sourceDestinationMappingsTable).values({
        destinationCalendarId: relayed,
        includeUpstreamSources: true,
        sourceCalendarId: world.destinationId,
      });
      return relayed;
    };

    const readRelayed = async (relayed: string) => {
      const [event] = await getEventsForDestination(db(), relayed, WINDOW);
      if (!event) {
        throw new Error("The relayed event was not read");
      }
      return { availability: event.availability, isTentative: event.isTentative ?? false, summary: event.summary };
    };

    it("carries the free time the first hop gave a declined meeting", async () => {
      const relayed = await seedChain(true, true);

      expect(await readRelayed(relayed)).toEqual({ availability: "free", isTentative: false, summary: "Planning" });
    });

    it("carries the tentative state even where the next hop has the setting off", async () => {
      const relayed = await seedChain(true, false, "needsAction");

      expect(await readRelayed(relayed)).toEqual({ availability: "busy", isTentative: true, summary: "Planning" });
    });

    it("shows no answer that the first hop's copy did not carry", async () => {
      const declined = await seedChain(false, true);
      const unanswered = await seedChain(false, true, "needsAction");

      expect(await readRelayed(declined)).toEqual({ availability: "busy", isTentative: false, summary: "Planning" });
      expect(await readRelayed(unanswered)).toEqual({ availability: "busy", isTentative: false, summary: "Planning" });
    });
  });
});
