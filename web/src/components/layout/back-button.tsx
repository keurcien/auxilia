"use client";

import { useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { cn } from "@/lib/utils";

// Page views inside the app since it loaded. One means the page was opened
// directly (a link, a reload): `history.back()` would leave the app then, so
// the button goes to its fallback instead.
let pageViews = 0;
let lastPathname: string | null = null;

/** Counts the app's page views; mounted once, by the page shell. Counted on
 * a change of page, not per effect run: effects can run twice for one page
 * (Strict Mode), which would invent a previous page on a direct landing. */
export function useTrackPageViews() {
	const pathname = usePathname();
	useEffect(() => {
		if (pathname === lastPathname) return;
		lastPathname = pathname;
		pageViews += 1;
	}, [pathname]);
}

/**
 * Back to the previous page — the page's way out, where a breadcrumb used to
 * be. Falls back to `fallbackHref` (the list the page belongs to) when there
 * is no previous page in the app to return to.
 */
export function BackButton({
	fallbackHref,
	label,
	className,
}: {
	fallbackHref: string;
	/** What the fallback is, for the accessible name: "Back to triggers". */
	label: string;
	className?: string;
}) {
	const router = useRouter();
	return (
		<button
			type="button"
			aria-label={`Back to ${label}`}
			title="Back"
			onClick={() => {
				if (pageViews > 1) router.back();
				else router.push(fallbackHref);
			}}
			className={cn(
				"-ml-2 flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-full text-foreground/70 transition-colors hover:bg-foreground/[0.05] hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-petrol/40 active:scale-95 dark:hover:bg-white/[0.06]",
				className,
			)}
		>
			<ChevronLeft className="size-5" strokeWidth={2.2} />
		</button>
	);
}
