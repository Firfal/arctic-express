"use client";

/**
 * OWNER: issue #3. The "Run now" button of the daily report.
 * Calls POST /api/pricing/run, then asks the server page to render the new report.
 */
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { ApiError, RunPricingResponse } from "@/lib/contract";
import styles from "./Report.module.css";

type RunState =
  | { kind: "idle" }
  | { kind: "running" }
  | { kind: "done"; message: string }
  | { kind: "error"; message: string };

function doneMessage(body: RunPricingResponse): string {
  const changed = body.report.changes.length;
  if (body.report.competitorPrices.length === 0) return "Run complete. No market data, so no price changed.";
  if (changed === 0) return "Run complete. No price needed to change.";
  return changed === 1 ? "Run complete. 1 price changed." : `Run complete. ${changed} prices changed.`;
}

export function RunNowButton() {
  const router = useRouter();
  const [state, setState] = useState<RunState>({ kind: "idle" });

  async function run() {
    setState({ kind: "running" });
    try {
      const response = await fetch("/api/pricing/run", { method: "POST" });
      const body = (await response.json()) as RunPricingResponse | ApiError;
      if (!response.ok || "error" in body) {
        const message = "error" in body ? body.error.message : "The pricing run failed.";
        setState({ kind: "error", message });
        return;
      }
      setState({ kind: "done", message: doneMessage(body) });
      router.refresh();
    } catch {
      setState({ kind: "error", message: "The server could not be reached. No price was changed by this click." });
    }
  }

  const running = state.kind === "running";
  return (
    <div className={styles.run}>
      <button type="button" className={styles.runButton} onClick={run} disabled={running} aria-busy={running}>
        {running ? "Running…" : "Run now"}
      </button>
      <p
        className={state.kind === "error" ? styles.runError : styles.runStatus}
        role={state.kind === "error" ? "alert" : "status"}
      >
        {state.kind === "running" && "Checking competitor prices for every product."}
        {state.kind === "done" && state.message}
        {state.kind === "error" && state.message}
        {state.kind === "idle" && "Runs every morning. Press to run it now."}
      </p>
    </div>
  );
}
