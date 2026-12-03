import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as receiveWebhook } from "@/app/api/creem/webhook/route";
import { GET as getNegotiation } from "@/app/api/negotiations/[negotiationId]/route";
import { POST as simulate } from "@/app/deal/[id]/simulate/route";
import { issueWidgetToken } from "@/features/negotiation";
import type { GetNegotiationResponse } from "@/lib/contract";
import { getDb, type Db } from "@/lib/db";
import { seedDemoStore } from "@/lib/db/seed";
import { createSimulationRequest, seedSimulatedDeal } from "./index";

const directory = mkdtempSync(join(tmpdir(), "arctic-payment-test-"));
let db: Db;

beforeAll(() => {
  vi.stubEnv("DATABASE_PATH", join(directory, "test.db"));
  db = getDb();
  seedDemoStore(db);
  vi.unstubAllEnvs();
});

beforeEach(() => {
  vi.stubEnv("DEMO_MODE", "1");
  vi.stubEnv("CREEM_WEBHOOK_SECRET", randomUUID());
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

afterAll(() => {
  db.close();
  rmSync(directory, { recursive: true, force: true });
});

function postSimulation(id: string) {
  return simulate(new Request(`http://localhost/deal/${id}/simulate`, { method: "POST" }), {
    params: Promise.resolve({ id }),
  });
}

function readDeal(id: string) {
  return db.prepare("SELECT status, paid_at, negotiation_id FROM deals WHERE id = ?").get(id) as {
    status: string;
    paid_at: string | null;
    negotiation_id: string;
  };
}

async function readNegotiation(negotiationId: string): Promise<GetNegotiationResponse> {
  const request = new Request(`http://localhost/api/negotiations/${negotiationId}`, {
    headers: { "X-Negotiation-Token": issueWidgetToken(negotiationId, db) },
  });
  const response = await getNegotiation(request, { params: Promise.resolve({ negotiationId }) });
  expect(response.status).toBe(200);
  return (await response.json()) as GetNegotiationResponse;
}

describe("seeded payment simulation", () => {
  it("applies a signed webhook and preserves the original payment on replay", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-03T09:59:00.000Z"));
    const id = seedSimulatedDeal(db);
    expect(id).toMatch(/^deal_sim_/);
    const pending = readDeal(id);
    expect(pending).toMatchObject({ status: "pending", paid_at: null });

    const recordedEvents = db.prepare("SELECT type FROM webhook_events WHERE id = ?");
    const paidAt = "2026-12-03T10:00:00.000Z";
    vi.setSystemTime(new Date(paidAt));
    const response = await postSimulation(id);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ received: true });

    vi.setSystemTime(new Date("2026-12-03T10:01:00.000Z"));
    expect((await postSimulation(id)).status).toBe(200);
    expect(readDeal(id)).toMatchObject({ status: "paid", paid_at: paidAt });
    expect(recordedEvents.all(`evt_sim_${id}`)).toEqual([{ type: "checkout.completed" }]);

    const { view: { deal, negotiation, messages } } = await readNegotiation(pending.negotiation_id);
    expect(deal).toMatchObject({ id, status: "paid", paidAt, agreedPriceCents: 9800, quantity: 2 });
    expect(negotiation.status).toBe("paid");
    expect(messages.filter((message) => message.kind === "payment_confirmed")).toEqual([
      expect.objectContaining({ role: "system", createdAt: paidAt, checkoutUrl: null }),
    ]);
  });

  it("rejects a tampered signature on the seeded event", async () => {
    const id = seedSimulatedDeal(db);
    const event = createSimulationRequest(id, db);
    assert(event instanceof Request);
    const headers = new Headers(event.headers);
    headers.set("creem-signature", "00".repeat(32));

    const response = await receiveWebhook(new Request(event, { headers }));
    expect(response.status).toBe(401);
    expect(readDeal(id)).toMatchObject({ status: "pending", paid_at: null });
  });

  it("disables the simulation outside DEMO_MODE=1 even when a fixture exists", async () => {
    const id = seedSimulatedDeal(db);
    vi.stubEnv("DEMO_MODE", undefined);

    expect(() => seedSimulatedDeal(db)).toThrow();
    expect((await postSimulation(id)).status).toBe(404);
    expect(readDeal(id)).toMatchObject({ status: "pending", paid_at: null });
  });

  it("requires a matching synthetic checkout before simulating a payment", async () => {
    const updateCheckout = db.prepare("UPDATE deals SET creem_checkout_id = ? WHERE id = ?");
    const id = seedSimulatedDeal(db);
    updateCheckout.run("ch_real_checkout", id);

    expect((await postSimulation(id)).status).toBe(404);
    expect(readDeal(id)).toMatchObject({ status: "pending", paid_at: null });

    const otherId = "deal_real";
    db.prepare("UPDATE deals SET id = ? WHERE id = ?").run(otherId, id);
    updateCheckout.run(`ch_sim_${otherId}`, otherId);
    expect((await postSimulation(otherId)).status).toBe(404);
    expect(readDeal(otherId)).toMatchObject({ status: "pending", paid_at: null });
  });

  it("leaves the fixture pending if the webhook secret is missing", async () => {
    const id = seedSimulatedDeal(db);
    vi.stubEnv("CREEM_WEBHOOK_SECRET", undefined);

    expect((await postSimulation(id)).status).toBe(503);
    expect(readDeal(id)).toMatchObject({ status: "pending", paid_at: null });
  });
});
