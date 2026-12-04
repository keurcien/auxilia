"use client";

import { useState, ViewTransition, type ReactNode } from "react";

/*
 * Shared-element view transitions across navigations (React <ViewTransition>,
 * which Next runs on every route change). React pairs a named boundary that
 * unmounts with one of the same name that mounts in the same commit, and the
 * browser morphs one into the other. A name must be held by one mounted
 * boundary at a time. Animation classes live in globals.css.
 */

/** An agent's starter page: its /chat with no thread yet. */
export const STARTER_ROUTE = /^\/agents\/[^/]+\/chat\/?$/;

/**
 * Transition type for a navigation from one agent's starter page to
 * another's. Only the agent's avatar and name animate then (and the hero's
 * own pop): the page and composer swap instantly, see globals.css.
 */
export const AGENT_SWITCH = "agent-switch";

/** The transition types to pass on a navigation to an agent's starter page. */
export function starterTransitionTypes(fromPathname: string): string[] | undefined {
	return STARTER_ROUTE.test(fromPathname) ? [AGENT_SWITCH] : undefined;
}

/** The name an agent's avatar carries into the starter page's hero. */
const agentAvatarName = (agentId: string) => `agent-avatar-${agentId}`;

/** Marks a source holding its name: an avatar about to fly into the hero. */
const FLIGHT_ATTR = "data-avatar-flight";
/** Marks the starter page's hero, with its agent's id. */
const HERO_ATTR = "data-starter-hero";

/**
 * The starter page's hero avatar, in two boundaries:
 * - outer, `starter-hero`: on an agent switch the old hero and the new one
 *   pair, and the old slides out to the right as the new slides in;
 * - inner, the agent's avatar name: it morphs from an avatar the user
 *   clicked (rail menu, agent picker).
 * With neither (first load, back from a thread) it pops in as it mounts.
 * The pop is a plain CSS animation, not the boundary's `enter`: React never
 * reaches these boundaries when it looks for entering ones during a route
 * change, though it does pair them by name.
 */
export function HeroAvatarTransition({
	agentId,
	children,
}: {
	agentId: string;
	children: ReactNode;
}) {
	// Read while rendering the navigation, when the old page is still in the
	// DOM: an outgoing hero means a switch (the slide brings this one in), a
	// source marked for the flight means a morph. A pop would play inside the
	// incoming snapshot and fight either.
	const [pop] = useState(
		() =>
			typeof document === "undefined" ||
			// Another agent's: while hydrating, this hero's own server markup
			// is already there.
			(document.querySelector(`[${HERO_ATTR}]:not([${HERO_ATTR}="${agentId}"])`) === null &&
				document.querySelector(`[${FLIGHT_ATTR}="${agentId}"]`) === null),
	);
	return (
		<ViewTransition
			name="starter-hero"
			share={{ [AGENT_SWITCH]: "hero-swap", default: "none" }}
			default="none"
		>
			<div {...{ [HERO_ATTR]: agentId }} className={pop ? "hero-pop" : undefined}>
				<ViewTransition name={agentAvatarName(agentId)} share="avatar-morph" default="none">
					<div>{children}</div>
				</ViewTransition>
			</div>
		</ViewTransition>
	);
}

/**
 * An avatar the hero morphs from. It holds the agent's name only while
 * `active`, which must turn false in the navigation's own commit (derive it
 * from the pathname, not from a store): switching boundary type unmounts the
 * named boundary, and that named exit is what pairs with the hero's enter.
 * It must also be false whenever the agent's hero is on screen, so the name
 * is never held twice.
 */
export function AvatarSourceTransition({
	agentId,
	active,
	children,
}: {
	agentId: string;
	active: boolean;
	children: ReactNode;
}) {
	if (!active) return children;
	return (
		<ViewTransition name={agentAvatarName(agentId)} share="avatar-morph" default="none">
			<span {...{ [FLIGHT_ATTR]: agentId }} className="inline-flex shrink-0">
				{children}
			</span>
		</ViewTransition>
	);
}

/**
 * The chat composer. The starter page and the thread page each have one, so
 * it glides from the hero slot to the bottom of the thread on the first
 * message (and back on New chat). Between two pages that put it in the same
 * spot it stays still.
 */
export function ComposerTransition({ children }: { children: ReactNode }) {
	return (
		<ViewTransition
			name="chat-composer"
			// On an agent switch it stays put and only the pill animates.
			share={{ [AGENT_SWITCH]: "none", default: "composer-morph" }}
			default="none"
		>
			{/* One host node: the composer renders a fragment. */}
			<div className="w-full">{children}</div>
		</ViewTransition>
	);
}

/**
 * A part of the composer's agent pill (the pill, its avatar, name and
 * chevron), or the composer tools after it, which shift as the pill resizes.
 * Named only on an agent switch, when it swaps for the new agent's; in any
 * other transition it is part of the composer.
 */
export function AgentPillTransition({
	part,
	children,
}: {
	part: "pill" | "avatar" | "name" | "chevron" | "tools";
	children: ReactNode;
}) {
	return (
		<ViewTransition
			name={`agent-pill-${part}`}
			share={{ [AGENT_SWITCH]: `pill-${part}`, default: "none" }}
			default="none"
		>
			{children}
		</ViewTransition>
	);
}
