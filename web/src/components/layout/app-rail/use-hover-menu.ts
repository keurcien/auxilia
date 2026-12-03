"use client";

import { useEffect, useRef, useState } from "react";

import { type RailMenu, useRailStore } from "@/stores/rail-store";

/** Keep the menu this far from the viewport's edges. */
const VIEWPORT_MARGIN = 12;

/**
 * A rail button's menu: hover shows it at once and leaving closes it; a click
 * (or the keyboard) pins it open until Esc, an outside click, a second click
 * or a navigation (AppRail closes it). Open state lives in the rail store, so
 * opening one rail menu closes the others.
 *
 * The menu is portalled out of the rail (the rail's transform would anchor a
 * fixed child, and a blur inside a blurred parent doesn't render), so it is
 * placed from the button's position: `top` aligns their top edges, `center`
 * centres the menu on the button, kept inside the viewport.
 */
export function useHoverMenu(
	menu: Exclude<RailMenu, "history">,
	{ align = "top" }: { align?: "top" | "center" } = {},
) {
	const open = useRailStore((state) => state.open === menu);
	const pinned = useRailStore((state) => state.open === menu && state.pinned);
	const hover = useRailStore((state) => state.hover);
	const leave = useRailStore((state) => state.leave);
	const toggle = useRailStore((state) => state.toggle);
	const setOpen = useRailStore((state) => state.setOpen);
	const [top, setTop] = useState(0);
	const buttonRef = useRef<HTMLButtonElement>(null);
	const menuRef = useRef<HTMLDivElement>(null);

	// The portal target only exists in the browser.
	const [mounted, setMounted] = useState(false);
	useEffect(() => {
		// eslint-disable-next-line react-hooks/set-state-in-effect -- one-time client mount flag
		setMounted(true);
	}, []);

	const place = () => {
		const button = buttonRef.current?.getBoundingClientRect();
		if (!button) return;
		if (align === "top") {
			setTop(button.top - 6);
			return;
		}
		const height = menuRef.current?.offsetHeight ?? 0;
		const centred = button.top + button.height / 2 - height / 2;
		const max = window.innerHeight - VIEWPORT_MARGIN - height;
		setTop(Math.max(VIEWPORT_MARGIN, Math.min(centred, max)));
	};

	const show = () => {
		place();
		hover(menu);
	};
	useEffect(() => {
		if (!pinned) return;
		const onKey = (event: KeyboardEvent) => {
			if (event.key === "Escape") {
				setOpen(null);
				buttonRef.current?.focus();
			}
		};
		const onPointer = (event: PointerEvent) => {
			const target = event.target as Node;
			if (menuRef.current?.contains(target) || buttonRef.current?.contains(target)) {
				return;
			}
			setOpen(null);
		};
		document.addEventListener("keydown", onKey);
		document.addEventListener("pointerdown", onPointer);
		return () => {
			document.removeEventListener("keydown", onKey);
			document.removeEventListener("pointerdown", onPointer);
		};
	}, [pinned, setOpen]);

	const buttonProps = {
		ref: buttonRef,
		type: "button" as const,
		"aria-haspopup": "menu" as const,
		"aria-expanded": open,
		onPointerEnter: show,
		onPointerLeave: () => {
			leave(menu);
		},
		onClick: () => {
			place();
			toggle(menu);
			if (pinned) return;
			// Keyboard opens land on the first entry.
			requestAnimationFrame(() => {
				menuRef.current?.querySelector("a")?.focus({ preventScroll: true });
			});
		},
	};

	const menuProps = {
		ref: menuRef,
		role: "menu" as const,
		"aria-hidden": !open,
		inert: !open,
		onPointerEnter: () => {
			hover(menu);
		},
		onPointerLeave: () => {
			leave(menu);
		},
		style: { top },
	};

	return { open, mounted, buttonProps, menuProps };
}
