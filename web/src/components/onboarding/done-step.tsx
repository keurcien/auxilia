"use client";

import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { AvatarTroupe } from "@/components/auth/avatar-troupe";

const ACTION =
	"inline-flex min-h-9 items-center gap-1.5 underline-offset-[5px] outline-none transition-[color,opacity] hover:underline focus-visible:underline active:opacity-70";

/** The close: what the workspace now has, the one thing to do next, and the
 * agents to come dropping in at the foot of the panel. */
export function DoneStep({ summary }: { summary: string[] }) {
	return (
		<div className="flex min-h-full flex-1 flex-col">
			{summary.length > 0 && (
				<p className="text-[15px] leading-6 text-muted-foreground">
					{summary.join(" · ")}
				</p>
			)}
			<p className="mt-4 max-w-[480px] text-[15px] leading-6 text-pretty text-muted-foreground">
				An agent is a set of instructions with the tools it may use. Create
				your first one, then chat with it or share it with your team.
			</p>
			<div className="mt-7 flex flex-col items-start gap-1">
				<Link
					href="/agents/new"
					className={`${ACTION} text-[16px] font-semibold text-petrol dark:text-panel-terminal`}
				>
					Create your first agent
					<ArrowRight className="size-4" />
				</Link>
				<Link
					href="/agents"
					className={`${ACTION} text-[14px] font-medium text-muted-foreground hover:text-foreground`}
				>
					Go to the workspace
				</Link>
			</div>
			{/* The avatars' ground; the scene's air reaches far above it. */}
			<div className="relative mt-auto h-[190px] w-full">
				<AvatarTroupe className="absolute inset-x-0 bottom-0 h-[620px]" />
			</div>
		</div>
	);
}
