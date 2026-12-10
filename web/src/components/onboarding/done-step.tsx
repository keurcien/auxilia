"use client";

import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { AvatarTroupe } from "@/components/auth/avatar-troupe";

const ACTION =
	"inline-flex min-h-9 items-center gap-1.5 underline-offset-[5px] outline-none transition-[color,opacity] hover:underline focus-visible:underline active:opacity-70";

/** The close: the one thing to do next, and the agents to come dropping in
 * at the foot of the panel. */
export function DoneStep() {
	return (
		<div className="flex min-h-full flex-1 flex-col">
			<div className="mt-2 flex flex-col items-start gap-1">
				<Link
					href="/agents/new"
					className={`${ACTION} text-[19px] font-semibold text-petrol dark:text-panel-terminal`}
				>
					Create your first agent
					<ArrowRight className="size-4" />
				</Link>
				<Link
					href="/agents"
					className={`${ACTION} text-[15px] font-medium text-muted-foreground hover:text-foreground`}
				>
					Go to the workspace
				</Link>
			</div>
			{/* The avatars' ground, held up off the foot of the page; the scene's
			    air reaches far above it. */}
			<div className="relative mt-auto mb-[clamp(16px,15vh,185px)] h-[190px] w-full">
				<AvatarTroupe className="absolute inset-x-0 bottom-0 h-[620px]" />
			</div>
		</div>
	);
}
