import { Children, cloneElement, isValidElement, type ReactNode } from "react";
import type { Said } from "../../core/said";

/**
 * The README's rule, "visual and semantic are siblings", as three components.
 *
 * A scene paints for the eye: "78°", an icon, "T-Storms", a dash for a value
 * that never came. Each of those used to reach a screen reader too, beside a
 * full-sentence aria-label on the item, so browse mode read every value twice,
 * once well and once as glyphs. Here the painted part is hidden from assistive
 * tech and the words sit next to it as text of their own. Neither is derived
 * from the other: both come from the same data.
 */

/** The frame's scene heading. Every scene's region is named by it. */
export const SCENE_TITLE_ID = "awc-scene-title";

/**
 * A scene's region, named by the frame's h2 rather than a label of its own.
 * Each scene used to say "Current conditions for Denver" while the heading
 * said "Current Conditions", so the name came twice, in two forms.
 */
export function SceneSection({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <section aria-labelledby={SCENE_TITLE_ID} className={className}>
      {children}
    </section>
  );
}

/**
 * One walkable item: read as `speech`, painted as `children`.
 *
 * Every child is hidden from assistive tech, so a new cell added to a scene
 * can't start reading its glyphs again. A DOM element takes aria-hidden
 * itself, so the CSS's child selectors still find it; anything else (text,
 * a fragment, a component that might not pass the attribute on) is wrapped
 * in a hidden span. The words come last.
 */
export function SpokenItem({
  speech, focused, className, children, ...data
}: {
  speech: string;
  focused: boolean;
  className: string;
  children: ReactNode;
} & { [dataAttr: `data-${string}`]: string | undefined }) {
  return (
    <div
      className={className}
      role="listitem"
      data-focused={focused}
      aria-current={focused ? "true" : undefined}
      {...data}
    >
      {Children.map(children, (c) =>
        isValidElement<{ "aria-hidden"?: string }>(c) && typeof c.type === "string"
          ? cloneElement(c, { "aria-hidden": "true" })
          : c == null || typeof c === "boolean" ? c : <span aria-hidden="true">{c}</span>
      )}
      <span className="sr-only">{speech}</span>
    </div>
  );
}

/**
 * One value inside text a screen reader reads as it stands, such as a table
 * cell: the painted form hidden, the words beside it. When the two are the
 * same there is nothing to hide.
 */
export function SaidValue({ value }: { value: Said }) {
  if (value.text === value.speech) return <>{value.text}</>;
  return (
    <>
      <span aria-hidden="true">{value.text}</span>
      <span className="sr-only">{value.speech}</span>
    </>
  );
}
