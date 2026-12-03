/**
 * OWNER: issue #6. The interactive part of the demo store's product panel.
 *
 * Sizes, the bag and the saved heart are store decoration (FAKES.md): they keep
 * local state only. The one real action is "Let's talk price", which opens the
 * negotiation widget through the same public API any store page would use.
 */
"use client";

import { useState } from "react";
import { Icon } from "./icons";
import styles from "./store.module.css";

const SIZES = ["XS", "S", "M", "L", "XL"];

export function StoreActions() {
  const [size, setSize] = useState("M");
  const [bag, setBag] = useState(0);
  const [guide, setGuide] = useState(false);

  return (
    <>
      <div className={styles.sizeHead}>
        <span>Select size</span>
        <button type="button" className={styles.link} onClick={() => setGuide(!guide)}>
          Size guide
        </button>
      </div>
      <div className={styles.sizes}>
        {SIZES.map((item) => (
          <button key={item} type="button" aria-pressed={size === item} className={size === item ? styles.sizeOn : styles.size} onClick={() => setSize(item)}>
            {item}
          </button>
        ))}
      </div>
      {guide && <p className={styles.guide}>Regular fit. XS: 80–84 cm · S: 85–89 · M: 90–94 · L: 95–101 · XL: 102–108 (chest).</p>}

      <button type="button" className={styles.bag} onClick={() => setBag(bag + 1)}>
        {bag ? `In your bag (${bag})` : "Add to bag"}
        <Icon name="plus" />
      </button>
      <button type="button" className={styles.talk} onClick={() => void window.NegotiationChat?.open()}>
        <Icon name="message-square" />
        Love it? Let&apos;s talk price.
        <Icon name="arrow-right" />
      </button>
      <p className={styles.stock}>
        <i />
        In stock. Ready for your everyday.
      </p>
    </>
  );
}
