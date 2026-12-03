"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import styles from "./receipt.module.css";

export function PollForPayment() {
  const { refresh } = useRouter();

  useEffect(() => {
    const interval = window.setInterval(refresh, 2000);
    return () => window.clearInterval(interval);
  }, [refresh]);

  return null;
}

export function SimulatePayment({ dealId }: { dealId: string }) {
  const [state, setState] = useState<"ready" | "sending" | "sent" | "failed">("ready");

  async function send() {
    setState("sending");
    try {
      const response = await fetch(`/deal/${encodeURIComponent(dealId)}/simulate`, { method: "POST" });
      setState(response.ok ? "sent" : "failed");
    } catch {
      setState("failed");
    }
  }

  return (
    <div className={styles.simulation}>
      <button type="button" onClick={send} disabled={state === "sending" || state === "sent"}>
        {state === "sending" ? "Sending webhook…" : state === "sent" ? "Webhook sent" : "Simulate payment"}
      </button>
      {state === "failed" && <span role="alert">Couldn’t send the simulated webhook. Try again.</span>}
    </div>
  );
}
