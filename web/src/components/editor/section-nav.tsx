"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import { cn } from "@/lib/utils";

export type EditorSection = { id: string; label: string };

/**
 * A document page's table of contents: sticks in the margin left of the
 * central column, so long instructions never hide the sections below
 * them (tools, files…). Marks the section being read.
 */
export function SectionNav({
	sections,
	scrollRef,
}: {
	sections: EditorSection[];
	scrollRef: RefObject<HTMLElement | null>;
}) {
	const [active, setActive] = useState(sections[0]?.id);
	// A section picked in the nav stays marked until the reader scrolls
	// themselves: near the bottom, a short section can't reach the top, and
	// the scroll position alone would name the one below it.
	const pinned = useRef<string | null>(null);

	useEffect(() => {
		const root = scrollRef.current;
		if (!root) return;
		const update = () => {
			if (pinned.current) {
				setActive(pinned.current);
				return;
			}
			// The current section is the last one whose top has reached the
			// upper third of the viewport; at the very bottom, the last one.
			const rootTop = root.getBoundingClientRect().top;
			const line = rootTop + root.clientHeight / 3;
			let current = sections[0]?.id;
			for (const { id } of sections) {
				const el = document.getElementById(id);
				if (el && el.getBoundingClientRect().top <= line) current = id;
			}
			// Only on a page that scrolls: one that fits shows every section
			// at once, and the first is still the one being read.
			const scrolls = root.scrollHeight > root.clientHeight + 2;
			if (scrolls && root.scrollTop + root.clientHeight >= root.scrollHeight - 2) {
				current = sections[sections.length - 1]?.id;
			}
			setActive(current);
		};
		const unpin = () => {
			pinned.current = null;
		};
		update();
		root.addEventListener("scroll", update, { passive: true });
		root.addEventListener("wheel", unpin, { passive: true });
		root.addEventListener("touchmove", unpin, { passive: true });
		root.addEventListener("keydown", unpin);
		window.addEventListener("resize", update);
		return () => {
			root.removeEventListener("scroll", update);
			root.removeEventListener("wheel", unpin);
			root.removeEventListener("touchmove", unpin);
			root.removeEventListener("keydown", unpin);
			window.removeEventListener("resize", update);
		};
	}, [scrollRef, sections]);

	const jump = (id: string) => {
		const el = document.getElementById(id);
		if (!el) return;
		const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
		pinned.current = id;
		setActive(id);
		el.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
	};

	return (
		<nav aria-label="Sections" className="sticky top-14">
			<ul className="flex flex-col gap-0.5 border-l border-hover dark:border-white/10">
				{sections.map(({ id, label }) => {
					const isActive = id === active;
					return (
						<li key={id}>
							<a
								href={`#${id}`}
								aria-current={isActive ? "location" : undefined}
								onClick={(e) => {
									e.preventDefault();
									jump(id);
								}}
								className={cn(
									"-ml-px block border-l py-1 pl-3.5 text-[13px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-petrol/40",
									isActive
										? "border-petrol font-semibold text-foreground dark:border-panel-terminal"
										: "border-transparent text-muted-foreground hover:text-foreground",
								)}
							>
								{label}
							</a>
						</li>
					);
				})}
			</ul>
		</nav>
	);
}
