/**
 * A form error, under the field it belongs to. The field points here with
 * aria-describedby and carries aria-invalid; this is not a live region, so
 * the caller decides when it is spoken (see FirstRunSetup's `fail`).
 *
 * The words are in the theme's text colour, which every theme already holds
 * to contrast on its panels; each theme's --ws-alert red is a saturated
 * broadcast colour that falls under 4.5:1 on several of them. The red is the
 * bar beside it, and "Error:" says it in words for anyone who can't see red.
 */
export function FieldError({ id, children }: { id: string; children: React.ReactNode }) {
  return (
    <p
      id={id}
      style={{
        color: "var(--ws-text)",
        borderLeft: "4px solid var(--ws-alert, #ff5050)",
        paddingLeft: 8,
        margin: "8px 0 0"
      }}
    >
      <strong>Error:</strong> {children}
    </p>
  );
}
