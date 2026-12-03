"use client";

/**
 * OWNER: issue #4. The merchant's pricing table: one editable row per product.
 *
 * The floor shown while typing is a preview (production + shipping + minimum
 * margin). The server computes and enforces the real one on save, and its
 * answer replaces what is shown here.
 */
import { useId, useState, type FormEvent } from "react";
import type {
  AdminProduct,
  UpdateAdminProductRequest,
  UpdateAdminProductResponse,
} from "@/lib/admin-contract";
import { MIN_CHECKOUT_PRICE_CENTS, type ApiError } from "@/lib/contract";
import {
  centsToEuroInput,
  formatEuro,
  marginAtListPriceCents,
  marginPercent,
  parseEuroToCents,
  previewFloorCents,
} from "./money";
import styles from "./PricingTable.module.css";

type FieldName = "production" | "shipping" | "margin" | "listPrice";
type Draft = Record<FieldName, string>;
type SaveState = { kind: "idle" } | { kind: "saving" } | { kind: "saved" } | { kind: "error"; message: string };

const COST_FIELDS: { name: Exclude<FieldName, "listPrice">; label: string }[] = [
  { name: "production", label: "Production cost" },
  { name: "shipping", label: "Shipping cost" },
  { name: "margin", label: "Minimum margin" },
];

function toDraft(row: AdminProduct): Draft {
  return {
    production: row.rules ? centsToEuroInput(row.rules.productionCostCents) : "",
    shipping: row.rules ? centsToEuroInput(row.rules.shippingCostCents) : "",
    margin: row.rules ? centsToEuroInput(row.rules.minMarginCents) : "",
    listPrice: centsToEuroInput(row.product.listPriceCents),
  };
}

function sameAmounts(a: Draft, b: Draft): boolean {
  return (Object.keys(a) as FieldName[]).every((key) => parseEuroToCents(a[key]) === parseEuroToCents(b[key]));
}

export function PricingTable({ products }: { products: AdminProduct[] }) {
  if (products.length === 0) {
    return <p className={styles.empty}>No products yet. Run the store onboarding, then come back here.</p>;
  }
  return (
    <div className={styles.scroll}>
      <table className={styles.table}>
        <thead>
          <tr>
            <th scope="col" className={styles.left}>
              Product
            </th>
            <th scope="col">Production cost</th>
            <th scope="col">Shipping cost</th>
            <th scope="col">Minimum margin</th>
            <th scope="col">Floor</th>
            <th scope="col">List price</th>
            <th scope="col">Margin at list price</th>
            <th scope="col">
              <span className={styles.srOnly}>Save</span>
            </th>
          </tr>
        </thead>
        {products.map((row) => (
          <ProductRow key={row.product.id} initial={row} />
        ))}
      </table>
    </div>
  );
}

function ProductRow({ initial }: { initial: AdminProduct }) {
  const formId = useId();
  const [saved, setSaved] = useState<AdminProduct>(initial);
  const [draft, setDraft] = useState<Draft>(() => toDraft(initial));
  const [state, setState] = useState<SaveState>({ kind: "idle" });

  const production = parseEuroToCents(draft.production);
  const shipping = parseEuroToCents(draft.shipping);
  const margin = parseEuroToCents(draft.margin);
  const listPrice = parseEuroToCents(draft.listPrice);
  const parsed: Record<FieldName, number | null> = { production, shipping, margin, listPrice };

  const floor =
    production !== null && shipping !== null && margin !== null
      ? previewFloorCents({
          productionCostCents: production,
          shippingCostCents: shipping,
          minMarginCents: margin,
        })
      : null;
  const marginAtList =
    listPrice !== null && production !== null && shipping !== null
      ? marginAtListPriceCents(listPrice, production, shipping)
      : null;
  const percent = marginAtList !== null && listPrice !== null ? marginPercent(marginAtList, listPrice) : null;

  const underFloor = floor !== null && listPrice !== null && listPrice < floor;
  const underMinimum = listPrice !== null && listPrice < MIN_CHECKOUT_PRICE_CENTS;
  const invalidField = (Object.keys(parsed) as FieldName[]).find((name) => parsed[name] === null);

  let problem: string | null = null;
  if (invalidField) {
    problem = "Enter amounts in euros, like 12 or 12.50.";
  } else if (underFloor && floor !== null && listPrice !== null) {
    problem = `The list price is ${formatEuro(floor - listPrice)} under the floor. Raise it to at least ${formatEuro(floor)}, or lower a cost.`;
  } else if (underMinimum) {
    problem = `The list price must be at least ${formatEuro(MIN_CHECKOUT_PRICE_CENTS)}.`;
  }

  const dirty = !sameAmounts(draft, toDraft(saved));
  const saving = state.kind === "saving";
  const canSave = dirty && problem === null && !saving;
  const listPriceInvalid = parsed.listPrice === null || underFloor || underMinimum;

  function edit(name: FieldName, value: string) {
    setDraft((current) => ({ ...current, [name]: value }));
    if (state.kind !== "saving") setState({ kind: "idle" });
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!canSave || production === null || shipping === null || margin === null || listPrice === null) return;
    setState({ kind: "saving" });
    const body: UpdateAdminProductRequest = {
      rules: { productionCostCents: production, shippingCostCents: shipping, minMarginCents: margin },
      listPriceCents: listPrice,
    };
    try {
      const response = await fetch(`/api/admin/products/${encodeURIComponent(saved.product.id)}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!response.ok) {
        const failure = (await response.json().catch(() => null)) as ApiError | null;
        setState({ kind: "error", message: failure?.error?.message ?? "The save failed. Try again." });
        return;
      }
      const { product } = (await response.json()) as UpdateAdminProductResponse;
      setSaved(product);
      setDraft(toDraft(product));
      setState({ kind: "saved" });
    } catch {
      setState({ kind: "error", message: "The server did not answer. Check the connection and try again." });
    }
  }

  const message = problem ?? (state.kind === "error" ? state.message : null);
  const messageId = `${formId}-message`;
  const room = floor !== null && listPrice !== null && !underFloor ? listPrice - floor : null;
  // Share of the list price taken by the floor, in whole percent, for the bar.
  const floorShare =
    floor !== null && listPrice !== null && listPrice > 0
      ? Math.min(100, Math.max(0, marginPercent(floor, listPrice) ?? 0))
      : 0;

  return (
    <tbody className={styles.product}>
      <tr>
        <th scope="row" className={styles.name}>
          {saved.product.name}
          {saved.rules === null && <span className={styles.note}>No rules yet: every offer is refused.</span>}
        </th>
        {COST_FIELDS.map((field) => (
          <td key={field.name}>
            <AmountInput
              formId={formId}
              label={`${field.label}, ${saved.product.name}`}
              value={draft[field.name]}
              invalid={parsed[field.name] === null}
              describedBy={message ? messageId : undefined}
              onChange={(value) => edit(field.name, value)}
            />
          </td>
        ))}
        <td className={styles.floor}>{floor === null ? "–" : formatEuro(floor)}</td>
        <td>
          <AmountInput
            formId={formId}
            label={`List price, ${saved.product.name}`}
            value={draft.listPrice}
            invalid={listPriceInvalid}
            describedBy={message ? messageId : undefined}
            onChange={(value) => edit("listPrice", value)}
          />
        </td>
        <td className={styles.figure}>
          {marginAtList === null ? (
            "–"
          ) : (
            <>
              {formatEuro(marginAtList)}
              {percent !== null && <span className={styles.percent}>{percent}%</span>}
            </>
          )}
        </td>
        <td className={styles.action}>
          <form id={formId} onSubmit={save}>
            <button type="submit" className={styles.save} disabled={!canSave}>
              {saving ? "Saving…" : "Save"}
            </button>
          </form>
        </td>
      </tr>
      <tr className={styles.detail}>
        <td />
        <td colSpan={7}>
          <div className={styles.line}>
            <div
              className={`${styles.track} ${underFloor ? styles.trackUnder : ""}`}
              role="img"
              aria-label={
                room === null
                  ? "Floor against list price"
                  : `The floor takes ${floorShare}% of the list price`
              }
            >
              <div className={styles.trackFloor} style={{ width: `${floorShare}%` }} />
            </div>
            <p
              id={messageId}
              className={message ? styles.error : styles.caption}
              role={message ? "alert" : "status"}
            >
              {message ??
                (state.kind === "saved"
                  ? "Saved. The agent now negotiates with these limits."
                  : room !== null
                    ? `${formatEuro(room)} of room between the list price and the floor.`
                    : "Set the three amounts to get a floor.")}
            </p>
          </div>
        </td>
      </tr>
    </tbody>
  );
}

function AmountInput(props: {
  formId: string;
  label: string;
  value: string;
  invalid: boolean;
  describedBy: string | undefined;
  onChange: (value: string) => void;
}) {
  return (
    <span className={`${styles.field} ${props.invalid ? styles.fieldInvalid : ""}`}>
      <span className={styles.currency} aria-hidden="true">
        €
      </span>
      <input
        form={props.formId}
        type="text"
        inputMode="decimal"
        autoComplete="off"
        spellCheck={false}
        aria-label={props.label}
        aria-invalid={props.invalid}
        aria-describedby={props.describedBy}
        value={props.value}
        onChange={(event) => props.onChange(event.target.value)}
      />
    </span>
  );
}
