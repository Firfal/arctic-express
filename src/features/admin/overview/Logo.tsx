/**
 * OWNER: issue #4 follow-up. The product logo: "Negot" + an indigo "AI" chip + "te".
 * Text set in the page's Inter, so it stays sharp at any size. `size` is the
 * font size in px; everything else scales from it.
 */
export function Logo({ size = 15, glow = true }: { size?: number; glow?: boolean }) {
  return (
    <span
      aria-label="Negotiate"
      role="img"
      style={{
        display: "inline-flex",
        alignItems: "center",
        fontSize: size,
        fontWeight: 650,
        letterSpacing: "-0.045em",
        color: "#F7F8F8",
        lineHeight: 1,
        whiteSpace: "nowrap",
      }}
    >
      <span aria-hidden>Negot</span>
      <span
        aria-hidden
        style={{
          display: "inline-flex",
          alignItems: "center",
          background: "#5E6AD2",
          color: "#fff",
          fontWeight: 800,
          letterSpacing: "-0.02em",
          borderRadius: "0.2em",
          padding: "0.1em 0.2em 0.12em",
          margin: "0 0.08em",
          boxShadow: glow ? "0 0 0.6em rgba(94,106,210,0.45)" : undefined,
        }}
      >
        AI
      </span>
      <span aria-hidden>te</span>
    </span>
  );
}
