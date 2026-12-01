/*
 * A jelly surface container. Add `squish` to make it press in like a
 * soft cushion (and act as a button); it springs when it first appears
 */

import { JellyElement } from "../../element/index.js";

import type { Shape } from "../../element/index.js";

import type { Border } from "../../element/index.js";

import { emit } from "../../utilities/index.js";

import { triggerHaptic } from "../../utilities/index.js";

import { PALETTE } from "../../theme/index.js";

import cardStyles from "./card.css?inline";

/**
 * A soft jelly surface container. With `squish` it presses in like a
 * cushion and behaves as a button.
 *
 * @element jelly-card
 *
 * @slot - The card's content.
 *
 * @attr {boolean} squish - Make the card pressable (acts as a button).
 * @attr {"small"|"medium"|"large"} size - Padding / radius scale.
 *
 * @fires click - When a squish card is activated by keyboard.
 *
 * @csspart card - The padded content surface.
 *
 * @cssprop [--jelly-fill] - Surface fill.
 * @cssprop [--jelly-radius=22px] - Corner radius of the painted surface.
 */
export class JellyCard extends JellyElement {
	// Populated in onBuilt()
	card!: HTMLElement;

	pressing = false;

	squishWired = false;

	kb = false;

	// Tells the browser to trigger attributeChangedCallback when these attributes change
	static get observedAttributes(): string[] {
		return ["squish"];
	}

	// Component styles layered over the shared jelly base styles
	override styles(): string {
		return cardStyles;
	}

	// The interactive markup that sits above the canvas
	override content(): string {
		const squish = this.hasAttribute("squish");

		const attrs = squish ? `tabindex="0" role="button"` : "";

		return `<div class="card" part="card" ${attrs}><slot></slot></div>`;
	}

	/*
	 * A card at radius 0 is a rectangle with a solid fill: the canvas would
	 * paint exactly what CSS paints, so it takes the flat fast path and
	 * allocates no texture (see `JellyElement.applyShape`).
	 *
	 * This is NOT "every card". `applyShape` computes
	 * `flat = shape.radius <= 0 && flatSurfaceAllowed()`, and `shape()` above
	 * derives the radius from `--jelly-radius`, so a card that carries a
	 * radius keeps its canvas and its corners. Only the plain rectangle is
	 * flattened - which is the whole of a flat identity, and the reason a
	 * page of forty cards can paint at all.
	 *
	 * The cost of saying `false` here is not a nicer wobble on a square: it
	 * is one 240-point soft-body membrane, one device-resolution canvas and
	 * one synchronous paint per card, at upgrade, on the main thread. An
	 * index page of 84 cards then holds the shared rAF loop at ~15ms/frame
	 * of pure physics until every membrane settles.
	 */
	override flatSurfaceAllowed(): boolean {
		return true;
	}

	// The rounded surface the physics body takes (radius follows the token)
	override jellyShape(width: number, height: number): Shape {
		const radius =
			parseFloat(
				getComputedStyle(this).getPropertyValue("--jelly-radius"),
			) || 0;

		return {
			width,

			height,

			radius: Math.min(radius, Math.min(width, height) / 2),
		};
	}

	// A hairline on the jelly surface, resolved through the theme.
	// Set --jelly-card-border: none on the host to suppress the canvas
	// border entirely (useful when the card has its own CSS border via
	// Tailwind or an accent colour on a single side).
	override surfaceBorder(): Border {
		const declared = getComputedStyle(this)
			.getPropertyValue("--jelly-card-border")
			.trim();

		if (declared === "none" || declared === "0")
			return null as unknown as Border;

		return {
			color: this.resolveColor(
				`var(--jelly-color-border-default, ${PALETTE["border-default"]})`,
			),

			width: 1,
		};
	}

	// Called once after the shadow DOM and canvas exist. Wire events here.
	override onBuilt(): void {
		this.card = this.shadowRoot!.querySelector(".card")!;

		// Spring in on first appearance - but a flat (radius 0) card has no
		// corners to pop; skip the pulse so squares stay perfectly square.
		const popRadius =
			parseFloat(
				getComputedStyle(this).getPropertyValue("--jelly-radius"),
			) || 0;

		if (!this.reducedMotion && popRadius > 0) {
			requestAnimationFrame(() => this.centerPop(0.7));
		}

		this.syncSquish();

		// Hover: wired by the base class (`wireHover`) - the same response as
		// every other jelly surface, including the un-park on pointerenter and
		// the restart on pointermove. A card is a large surface, so the loop's
		// cost limit is the painted area (HOVER_AREA_BUDGET), not the window.
		this.wireHover();
	}

	/*
	 * Wire (or unwire) button behavior for squish mode. The card is a div
	 * with role="button", so Space/Enter need preventDefault by hand - the
	 * shared wirePress helper is for real buttons and would let Space scroll.
	 */
	syncSquish(): void {
		if (!this.card) {
			return;
		}

		const squish = this.hasAttribute("squish");

		if (squish) {
			this.card.setAttribute("tabindex", "0");

			this.card.setAttribute("role", "button");
		} else {
			this.card.removeAttribute("tabindex");

			this.card.removeAttribute("role");

			this.pressing = false;

			this.releaseBody();
		}

		if (!squish || this.squishWired) {
			return;
		}

		this.squishWired = true;

		this.useHostFocusTarget(this.card);

		this.trackFocus(this.card);

		this.card.addEventListener("pointerdown", (event) => {
			if (!this.hasAttribute("squish")) {
				return;
			}

			try {
				this.card.setPointerCapture(event.pointerId);
			} catch {
				// Capture can fail if the pointer is already gone; the press still works
			}

			this.pressing = true;

			this.pressAt(event.clientX, event.clientY, 1);

			triggerHaptic();
		});

		this.card.addEventListener("pointermove", (event) => {
			if (this.pressing) {
				this.moveAt(event.clientX, event.clientY);
			}
		});

		const endPress = (): void => {
			if (this.pressing) {
				this.pressing = false;

				this.releaseBody();
			}
		};

		this.card.addEventListener("pointerup", endPress);

		this.card.addEventListener("pointercancel", endPress);

		this.card.addEventListener("keydown", (event) => {
			if (!this.hasAttribute("squish")) {
				return;
			}

			if ((event.key === "Enter" || event.key === " ") && !this.kb) {
				event.preventDefault();

				this.kb = true;

				this.centerPulse();
			}
		});

		// Keyboard activation completes on keyup with a synthetic composed click,
		// matching how a native button behaves
		this.card.addEventListener("keyup", () => {
			if (this.kb) {
				this.kb = false;

				this.releaseBody();

				emit(this, "click");
			}
		});
	}

	// Lifecycle method: Fires when observed HTML attributes change dynamically
	attributeChangedCallback(name: string): void {
		if (name === "squish") {
			this.syncSquish();
		}
	}

	// Route programmatic host focus onto the card surface
	override focus(options?: FocusOptions): void {
		this.card?.focus(options);
	}
}

// Register the custom element
customElements.define("jelly-card", JellyCard);

declare global {
	interface HTMLElementTagNameMap {
		"jelly-card": JellyCard;
	}
}
