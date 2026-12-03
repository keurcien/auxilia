"use client";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { ArrowDownIcon } from "lucide-react";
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

/** Gap kept above a pinned user turn. */
const PIN_GAP_PX = 16;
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
		return Math.max(0, offsetIn(scroll, el) - PIN_GAP_PX);
	}, [scrollRef]);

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

/** Whether real content (not the pin spacer) lies below the view. */
const useMoreBelow = () => {
	const { scrollRef, contentRef } = useStickToBottomContext();
	const [more, setMore] = useState(false);
	useEffect(() => {
		const scroll = scrollRef.current;
		const content = contentRef.current;
		if (!scroll || !content) return;
		const measure = () => {
			const spacer = spacerOf(content)?.offsetHeight ?? 0;
			const below =
				scroll.scrollHeight - spacer - scroll.clientHeight - scroll.scrollTop;
			setMore(below > 70);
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
	return more;
};

/** Fades the conversation's lower edge into the page — only while there is
 * more of it below, so the real last message is never washed out. */
export const ConversationFade = ({ className }: { className?: string }) => {
	const more = useMoreBelow();
	if (!more) return null;
	return (
		<div
			className={cn(
				// No z-index: the scroll button, rendered after it, must stay on top.
				"pointer-events-none absolute bottom-0 left-0 right-0 h-12 bg-gradient-to-t from-white/80 to-transparent dark:from-black/30",
				className
			)}
		/>
	);
};

export type ConversationScrollButtonProps = ComponentProps<typeof Button>;

export const ConversationScrollButton = ({
	className,
	...props
}: ConversationScrollButtonProps) => {
	const { scrollRef, contentRef } = useStickToBottomContext();
	const more = useMoreBelow();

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

	if (!more) return null;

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
