"use client";

import { cn } from "@/lib/utils";
import { ArrowDownIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { ComponentProps, FC } from "react";
import { useCallback, useEffect, useRef, useState } from "react";
import {
	StickToBottom as _StickToBottom,
	useStickToBottomContext,
	type StickToBottomProps,
} from "use-stick-to-bottom";

// React 19 compat: use-stick-to-bottom declares ReactNode return but JSX requires ReactElement | null
const StickToBottom = _StickToBottom as unknown as FC<StickToBottomProps> & {
	Content: FC<_StickToBottom.ContentProps>;
};

export type ConversationProps = StickToBottomProps;

export const Conversation = ({ className, ...props }: ConversationProps) => (
	<StickToBottom
		className={cn(
			"relative flex-1 min-h-0 [&>div]:[scrollbar-width:none] [&>div::-webkit-scrollbar]:hidden",
			className
		)}
		initial="smooth"
		resize="smooth"
		role="log"
		{...props}
	/>
);

export type ConversationContentProps = Omit<
	_StickToBottom.ContentProps,
	"children"
> & { children: React.ReactNode };

export const ConversationContent = ({
	className,
	children,
	...props
}: ConversationContentProps) => (
	<StickToBottom.Content
		className={cn("flex flex-col gap-4 p-4", className)}
		{...props}
	>
		{children}
		{/* Room under a pinned turn: ConversationPin gives the content a
		    min-height and this spacer grows into whatever the turns leave. */}
		<div aria-hidden data-conversation-spacer="" className="shrink-0 grow" />
	</StickToBottom.Content>
);

/** Gap kept above a pinned user turn: the content's top padding, so a sent
 * turn lands where the first one sits (below a header the conversation runs
 * under, if the page pads for one). */
const pinGap = (content: HTMLElement | null) =>
	content ? parseFloat(getComputedStyle(content).paddingTop) || 0 : 0;
/** Scrolled further down than the pin by more than this: follow the bottom. */
const PIN_RELEASE_PX = 24;

const spacerOf = (content: HTMLElement | null) =>
	content?.querySelector<HTMLElement>(":scope > [data-conversation-spacer]") ??
	null;

/** Where `el` starts, in the scroll element's content coordinates. */
const offsetIn = (scroll: HTMLElement, el: HTMLElement) =>
	el.getBoundingClientRect().top -
	scroll.getBoundingClientRect().top +
	scroll.scrollTop;

/**
 * Sending a message pins it to the top of the view, the way ChatGPT and
 * Claude do: the previous exchange scrolls away and the answer streams into
 * the space below, without the view chasing it. A min-height on the content
 * makes the room when the answer is still short (a spacer grows into it);
 * scrolling down past the pin hands the view back to stick-to-bottom, which
 * then follows the stream.
 *
 * A pin happens when a user turn is added during a run, or a run starts
 * (regenerate); turns that arrive by hydration are left where they are.
 */
export const ConversationPin = ({
	turns,
	running,
}: {
	/** How many user turns the transcript holds. */
	turns: number;
	running: boolean;
}) => {
	const context = useStickToBottomContext();
	const { scrollRef, contentRef } = context;
	const pinned = useRef<HTMLElement | null>(null);
	const previous = useRef<{ turns: number; running: boolean } | null>(null);

	const pinTop = useCallback(() => {
		const scroll = scrollRef.current;
		const el = pinned.current;
		if (!scroll || !el?.isConnected) return null;
		return Math.max(0, offsetIn(scroll, el) - pinGap(contentRef.current));
	}, [scrollRef, contentRef]);

	// Let the pinned turn reach the top of the view: the content is at least
	// that tall, and the spacer (flex-grow) fills what the turns leave. Layout
	// does it, in the same pass as any change to the turns: sizing the spacer
	// from a ResizeObserver instead left a frame where streamed content that
	// shrank (markdown re-laid out mid-stream, the composer's padding) made the
	// page shorter than the scroll position. The browser clamped the scroll,
	// the view jumped down, then glided back up to the pin.
	const fit = useCallback(() => {
		const scroll = scrollRef.current;
		const content = contentRef.current;
		if (!scroll || !content) return;
		const top = pinTop();
		const needed = top == null ? "" : `${Math.ceil(top + scroll.clientHeight)}px`;
		if (content.style.minHeight !== needed) content.style.minHeight = needed;
	}, [scrollRef, contentRef, pinTop]);

	useEffect(() => {
		const before = previous.current;
		previous.current = { turns, running };
		if (!before || !running) return;
		if (turns <= before.turns && before.running) return;
		const frame = requestAnimationFrame(() => {
			const turnsInView =
				contentRef.current?.querySelectorAll<HTMLElement>("[data-user-turn]");
			const last = turnsInView?.[turnsInView.length - 1];
			if (!last) return;
			pinned.current = last;
			context.targetScrollTop = (target, { scrollElement }) => {
				const top = pinTop();
				if (top == null) return target;
				// The reader scrolled down past the pin: follow the stream.
				if (scrollElement.scrollTop > top + PIN_RELEASE_PX) return target;
				return top;
			};
			fit();
			void context.scrollToBottom({ animation: "smooth", ignoreEscapes: true });
		});
		return () => {
			cancelAnimationFrame(frame);
		};
	}, [turns, running, context, contentRef, pinTop, fit]);

	useEffect(() => {
		const content = contentRef.current;
		const scroll = scrollRef.current;
		if (!content || !scroll) return;
		const observer = new ResizeObserver(fit);
		observer.observe(content);
		observer.observe(scroll);
		return () => {
			observer.disconnect();
		};
	}, [contentRef, scrollRef, fit]);

	return null;
};

/** Fade length at the conversation's foot (see `.conversation-edges`),
 * behind the floating composer. */
const FADE_BOTTOM_PX = 32;

/** Whether real content lies below the view — not the pin spacer, nor the
 * bottom padding that clears a floating composer. */
const useConversationEdges = () => {
	const { scrollRef, contentRef } = useStickToBottomContext();
	const [below, setBelow] = useState(false);
	useEffect(() => {
		const scroll = scrollRef.current;
		const content = contentRef.current;
		if (!scroll || !content) return;
		const measure = () => {
			const spacer = spacerOf(content)?.offsetHeight ?? 0;
			const padding = parseFloat(getComputedStyle(content).paddingBottom) || 0;
			const below =
				scroll.scrollHeight -
				spacer -
				padding -
				scroll.clientHeight -
				scroll.scrollTop;
			setBelow(below > 70);
		};
		measure();
		scroll.addEventListener("scroll", measure, { passive: true });
		const observer = new ResizeObserver(measure);
		observer.observe(content);
		observer.observe(scroll);
		return () => {
			scroll.removeEventListener("scroll", measure);
			observer.disconnect();
		};
	}, [scrollRef, contentRef]);
	return below;
};

/** Dissolves the conversation's foot: lines fade out behind the floating
 * composer instead of being sliced, while real content lies below, so the
 * last message is never washed out. The top needs no fade: text scrolls
 * behind the frosted header. Pair with `className="conversation-edges"` on
 * `Conversation`. */
export const ConversationFade = () => {
	const { scrollRef } = useStickToBottomContext();
	const below = useConversationEdges();
	useEffect(() => {
		const scroll = scrollRef.current;
		if (!scroll) return;
		scroll.style.setProperty(
			"--fade-bottom",
			below ? `${FADE_BOTTOM_PX}px` : "0px"
		);
	}, [scrollRef, below]);
	return null;
};

export type ConversationScrollButtonProps = ComponentProps<typeof Button>;

export const ConversationScrollButton = ({
	className,
	...props
}: ConversationScrollButtonProps) => {
	const { scrollRef, contentRef } = useStickToBottomContext();
	const below = useConversationEdges();

	// A native scroll, not scrollToBottom: under a pin that would stop at the
	// pinned turn. Landing past the pin hands the view back to stick-to-bottom.
	const handleScrollToBottom = useCallback(() => {
		const scroll = scrollRef.current;
		if (!scroll) return;
		const spacer = spacerOf(contentRef.current)?.offsetHeight ?? 0;
		scroll.scrollTo({
			top: scroll.scrollHeight - spacer - scroll.clientHeight,
			behavior: "smooth",
		});
	}, [scrollRef, contentRef]);

	if (!below) return null;

	return (
		<Button
			className={cn(
				"absolute bottom-4 left-[50%] translate-x-[-50%] rounded-full",
				className
			)}
			onClick={handleScrollToBottom}
			size="icon"
			type="button"
			variant="outline"
			{...props}
		>
			<ArrowDownIcon className="size-4" />
		</Button>
	);
};
