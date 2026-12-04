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
		{/* Room under a pinned turn, sized by ConversationPin. */}
		<div aria-hidden data-conversation-spacer="" className="shrink-0" />
	</StickToBottom.Content>
);

/** Gap kept above a pinned user turn: the content's own top padding, so a
 * pinned turn lands where the first message sits (clear of a floating
 * header). */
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
 * the space below, without the view chasing it. A spacer under the content
 * makes the room when the answer is still short; scrolling down past the pin
 * hands the view back to stick-to-bottom, which then follows the stream.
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

	// Size the spacer so the pinned turn can reach the top of the view.
	const fit = useCallback(() => {
		const scroll = scrollRef.current;
		const spacer = spacerOf(contentRef.current);
		if (!scroll || !spacer) return;
		const top = pinTop();
		const current = spacer.offsetHeight;
		const needed =
			top == null
				? 0
				: Math.max(
						0,
						Math.ceil(top + scroll.clientHeight - (scroll.scrollHeight - current)),
					);
		if (needed !== current) spacer.style.height = `${needed}px`;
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

/** Fade lengths at the conversation's edges (see `.conversation-edges`): they
 * soften the panel's top and bottom edges, behind the floating header and
 * composer. */
const FADE_TOP_PX = 32;
const FADE_BOTTOM_PX = 32;

/** Whether text lies above the view, and real content below it — not the pin
 * spacer, nor the bottom padding that clears a floating composer. */
const useConversationEdges = () => {
	const { scrollRef, contentRef } = useStickToBottomContext();
	const [edges, setEdges] = useState({ above: false, below: false });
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
			const next = { above: scroll.scrollTop > 4, below: below > 70 };
			setEdges((prev) =>
				prev.above === next.above && prev.below === next.below ? prev : next
			);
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
	return edges;
};

/** Dissolves the conversation's edges: lines fade out at the panel's top and
 * foot instead of being sliced. Each edge fades only while text
 * lies beyond it, so the first and the real last message are never washed
 * out. Pair with `className="conversation-edges"` on `Conversation`. */
export const ConversationFade = () => {
	const { scrollRef } = useStickToBottomContext();
	const { above, below } = useConversationEdges();
	useEffect(() => {
		const scroll = scrollRef.current;
		if (!scroll) return;
		scroll.style.setProperty("--fade-top", above ? `${FADE_TOP_PX}px` : "0px");
		scroll.style.setProperty(
			"--fade-bottom",
			below ? `${FADE_BOTTOM_PX}px` : "0px"
		);
	}, [scrollRef, above, below]);
	return null;
};

export type ConversationScrollButtonProps = ComponentProps<typeof Button>;

export const ConversationScrollButton = ({
	className,
	...props
}: ConversationScrollButtonProps) => {
	const { scrollRef, contentRef } = useStickToBottomContext();
	const { below } = useConversationEdges();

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
