/**
 * OWNER: issue #6. The one interactive element of the demo page: it opens the
 * negotiation widget through the public API any host page can use.
 */
"use client";

import styles from "./store.module.css";

export function TalkPrice() {
  return (
    <button type="button" className={styles.talk} onClick={() => void window.NegotiationChat?.open()}>
      Negotiate the price
    </button>
  );
}
