"use client";

import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { AgentAvatar } from "@/components/ui/agent-avatar";
import {
	DocumentSection,
	SECTION_LIST,
	SectionEmpty,
} from "@/components/editor/document-section";
import type { BoundAgent } from "@/types/agents";

/**
 * The agents a skill is enabled on, as a section of the skill page. Each
 * row opens the agent — where the skill is disabled, and where code
 * execution is turned on if its scripts need it.
 */
export default function SkillUsedBy({
	id,
	agents,
}: {
	/** Anchor for the page's section nav. */
	id?: string;
	agents: BoundAgent[];
}) {
	return (
		<DocumentSection id={id} title="Used by" count={agents.length}>
			{agents.length === 0 ? (
				<SectionEmpty>
					Not enabled on any agent yet. Add it from an agent&apos;s Skills section.
				</SectionEmpty>
			) : (
				<div className={SECTION_LIST}>
					{agents.map((agent) => (
						<Link
							key={agent.id}
							href={`/agents/${agent.id}`}
							className="group flex items-center gap-3 py-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-petrol/40"
						>
							<AgentAvatar color={agent.color} emoji={agent.emoji} size="xs" />
							<span className="min-w-0 flex-1 truncate text-sm font-semibold text-foreground group-hover:underline">
								{agent.name}
							</span>
							<ChevronRight className="size-3.5 shrink-0 text-faint transition-transform group-hover:translate-x-0.5 dark:text-panel-dim" />
						</Link>
					))}
				</div>
			)}
		</DocumentSection>
	);
}
