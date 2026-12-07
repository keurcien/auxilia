"use client";

import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { agentTint } from "@/lib/colors";
import { AgentAvatar } from "@/components/ui/agent-avatar";

/** Agent colours, left to right. The last one is the avatar that falls in. */
const COLORS = ["#00B894", "#0984E3", "#FDCB6E", "#E17055"];

/**
 * Four avatars scattered on the ground at the bottom of this box: three
 * wait, the fourth drops in from above, bounces off one of their heads,
 * flips and lands in its own spot. See `avatar-troupe-3d.ts`.
 *
 * The box is the scene's air: give it the height the fall should cover.
 * Without WebGL the four simply stand in a row.
 */
export function AvatarTroupe({ className }: { className?: string }) {
	const hostRef = useRef<HTMLDivElement>(null);
	const [ready, setReady] = useState(false);
	const [failed, setFailed] = useState(false);

	useEffect(() => {
		let cancelled = false;
		let cleanup: (() => void) | null = null;
		void import("./avatar-troupe-3d")
			.then((m) => {
				const host = hostRef.current;
				if (cancelled || !host) return;
				cleanup = m.mountTroupe(host, COLORS.map(agentTint));
				if (cleanup) setReady(true);
				else setFailed(true);
			})
			.catch(() => {
				if (!cancelled) setFailed(true);
			});
		return () => {
			cancelled = true;
			cleanup?.();
		};
	}, []);

	return (
		<div aria-hidden="true" className={cn("pointer-events-none", className)}>
			{failed ? (
				<div className="flex size-full items-end justify-center gap-3 pb-16">
					{COLORS.map((color) => (
						<AgentAvatar key={color} color={color} size={88} />
					))}
				</div>
			) : (
				<div
					ref={hostRef}
					className={cn(
						"size-full transition-opacity duration-500",
						ready ? "opacity-100" : "opacity-0",
					)}
				/>
			)}
		</div>
	);
}
