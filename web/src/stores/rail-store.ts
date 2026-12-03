import { create } from "zustand";

/** The rail's menus. Only one is open at a time. */
export type RailMenu = "history" | "agents" | "more";

/** Grace period for the pointer to travel between a rail button and its menu. */
const HOVER_CLOSE_DELAY_MS = 180;

let closeTimer: ReturnType<typeof setTimeout> | undefined;

/**
 * A Radix menu or dialog is open (thread options, rename). Those portal out
 * of the History panel, so leaving the panel for one must not close it.
 */
function overlayOpen(): boolean {
	return (
		document.querySelector(
			"[data-radix-menu-content][data-state=open], [role=dialog][data-state=open], [role=alertdialog][data-state=open]",
		) !== null
	);
}

interface RailState {
	open: RailMenu | null;
	/**
	 * Opened by a click (or "All threads"): stays until Esc, an outside click
	 * or a navigation. Opened by hover: closes when the pointer leaves.
	 */
	pinned: boolean;
	/** Hover on a button or its menu: show that menu at once, closing any other. */
	hover: (menu: RailMenu) => void;
	/** The pointer left a button or its menu: close soon, unless pinned. */
	leave: (menu: RailMenu) => void;
	/** Click on a button: pin its menu open, or close it when already pinned. */
	toggle: (menu: RailMenu) => void;
	/** Open pinned (e.g. "All threads"), or close whatever is open. */
	setOpen: (menu: RailMenu | null) => void;
}

export const useRailStore = create<RailState>((set, get) => ({
	open: null,
	pinned: false,
	hover: (menu) => {
		clearTimeout(closeTimer);
		if (get().open === menu) return;
		// Another menu, even a pinned one, gives way: one at a time.
		set({ open: menu, pinned: false });
	},
	leave: (menu) => {
		clearTimeout(closeTimer);
		closeTimer = setTimeout(() => {
			const { open, pinned } = get();
			if (open === menu && !pinned && !overlayOpen()) set({ open: null });
		}, HOVER_CLOSE_DELAY_MS);
	},
	toggle: (menu) => {
		clearTimeout(closeTimer);
		const { open, pinned } = get();
		if (open === menu && pinned) set({ open: null, pinned: false });
		else set({ open: menu, pinned: true });
	},
	setOpen: (menu) => {
		clearTimeout(closeTimer);
		set({ open: menu, pinned: menu !== null });
	},
}));
