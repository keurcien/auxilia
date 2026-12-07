"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { AlertCircle, ChevronRight, MessageSquare } from "lucide-react";
import * as agentsApi from "@/lib/api/resources/agents";
import * as threadsApi from "@/lib/api/resources/threads";
import { WorkspacePage } from "@/components/layout/workspace-page";
import { ListEmptyState } from "@/components/layout/list-toolbar";
import {
	ListCell,
	ListHeader,
	ListRow,
	ListRowLead,
	ListRows,
	type ListColumn,
} from "@/components/layout/list-rows";
import { threadHref, threadLabels } from "@/components/layout/app-rail/thread-row";
import { PaginationFooter } from "@/components/ui/pagination-footer";
import { ThreadSourceBadge } from "@/components/ui/thread-source-badge";
import { AgentAvatar } from "@/components/ui/agent-avatar";
import { UserAvatar } from "@/components/ui/user-avatar";
import ForbiddenErrorDialog from "@/components/forbidden-error-dialog";
import { useUserStore } from "@/stores/user-store";
import { cn } from "@/lib/utils";
import type { Agent } from "@/types/agents";
import type { AgentThread } from "@/types/threads";

const PAGE_SIZE = 10;

// Who started it and what they asked, where it came from, when.
const GRID =
	"grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-6 md:grid-cols-[minmax(0,1fr)_104px_96px_16px]";

const COLUMNS: ListColumn[] = [
	{ label: "Conversation" },
	{ label: "Source", wide: true },
	{ label: "Started" },
	{ label: "", wide: true },
];

/** Relative within the week ("5m ago", "3d ago"), then a date. */
function startedLabel(dateStr: string): string {
	const date = new Date(dateStr);
	const minutes = Math.floor((Date.now() - date.getTime()) / 60_000);
	if (minutes < 1) return "Just now";
	if (minutes < 60) return `${minutes}m ago`;
	const hours = Math.floor(minutes / 60);
	if (hours < 24) return `${hours}h ago`;
	const days = Math.floor(hours / 24);
	if (days < 7) return `${days}d ago`;
	return date.toLocaleDateString("en-US", {
		month: "short",
		day: "numeric",
		year: date.getFullYear() === new Date().getFullYear() ? undefined : "numeric",
	});
}

function isForbidden(error: unknown): boolean {
	return (
		error instanceof Object &&
		"status" in error &&
		(error.status === 403 || error.status === 401)
	);
}

/** Every conversation with one agent, from anyone and any source, newest
 * first — reached from the agent page's History action. */
export default function AgentThreadsPage() {
	const params = useParams();
	const router = useRouter();
	const agentId = params.id as string;
	const currentUserId = useUserStore((state) => state.user?.id);
	const [agent, setAgent] = useState<Agent | null>(null);
	const [threads, setThreads] = useState<AgentThread[]>([]);
	const [total, setTotal] = useState(0);
	const [offset, setOffset] = useState(0);
	const [isLoading, setIsLoading] = useState(true);
	const [forbiddenOpen, setForbiddenOpen] = useState(false);
	const [hasError, setHasError] = useState(false);

	useEffect(() => {
		const load = async () => {
			setIsLoading(true);
			try {
				const [agentRes, threadsRes] = await Promise.all([
					agentsApi.getAgent(agentId),
					threadsApi.listAgentThreads(agentId, { limit: PAGE_SIZE, offset }),
				]);
				setAgent(agentRes);
				setThreads(threadsRes.items);
				setTotal(threadsRes.total);
				setHasError(false);
			} catch (error: unknown) {
				if (isForbidden(error)) {
					setForbiddenOpen(true);
				} else {
					console.error("Error fetching agent threads:", error);
					setHasError(true);
				}
			} finally {
				setIsLoading(false);
			}
		};
		void load();
	}, [agentId, offset]);

	const content = () => {
		if (hasError) {
			return (
				<p className="py-16 text-center text-sm text-muted-foreground">
					The history couldn&apos;t be loaded. Try again in a moment.
				</p>
			);
		}

		// The first page is still on its way.
		if (isLoading && threads.length === 0) return null;

		if (threads.length === 0) {
			return (
				<ListEmptyState
					icon={<MessageSquare />}
					title="No conversations yet"
					subtitle={`Conversations with ${agent?.name ?? "this agent"} show up here, whether they started in the app, Slack, the API or a trigger.`}
					action={{
						label: "Start a chat",
						icon: <MessageSquare />,
						onClick: () => {
							router.push(`/agents/${agentId}/chat`);
						},
					}}
				/>
			);
		}

		return (
			<div
				className={cn(
					"transition-opacity",
					isLoading ? "pointer-events-none opacity-40 delay-150" : "opacity-100",
				)}
			>
				<ListHeader grid={GRID} columns={COLUMNS} indent={54} />
				<ListRows>
					{threads.map((thread) => (
						<li key={thread.id}>
							<ThreadHistoryRow
								thread={thread}
								isMine={thread.userId === currentUserId}
							/>
						</li>
					))}
				</ListRows>
				<PaginationFooter
					total={total}
					limit={PAGE_SIZE}
					offset={offset}
					onOffsetChange={setOffset}
					itemLabel={total === 1 ? "conversation" : "conversations"}
				/>
			</div>
		);
	};

	return (
		<WorkspacePage
			slug="agent-threads"
			title="History"
			back={{ href: `/agents/${agentId}`, label: agent?.name ?? "the agent" }}
			actions={
				// Whose history this is, on the title's line.
				agent && (
					<span className="flex min-h-11 min-w-0 items-center gap-2.5 text-lg font-medium tracking-[-0.01em] text-foreground">
						<AgentAvatar color={agent.color} emoji={agent.emoji} size="sm" />
						<span className="truncate">{agent.name}</span>
					</span>
				)
			}
			column
		>
			<ForbiddenErrorDialog
				open={forbiddenOpen}
				onOpenChange={(open) => {
					setForbiddenOpen(open);
					if (!open) router.push(`/agents/${agentId}`);
				}}
				title="Insufficient privileges"
				message="You don't have permission to view this agent's threads."
			/>
			{content()}
		</WorkspacePage>
	);
}

function ThreadHistoryRow({
	thread,
	isMine,
}: {
	thread: AgentThread;
	isMine: boolean;
}) {
	const { title } = threadLabels(thread);
	const person = isMine ? "You" : thread.userName || thread.userEmail || "Unknown";
	const failed =
		thread.lastRunStatus === "error" || thread.lastRunStatus === "timeout";

	return (
		<ListRow grid={GRID} label={title} href={threadHref(thread)}>
			<ListRowLead
				figure={
					<UserAvatar
						name={thread.userName || thread.userEmail}
						pictureUrl={null}
						className="size-10 shrink-0"
						fallbackClassName="text-[12px]"
					/>
				}
				title={title}
				subtitle={person}
			/>

			<span className="hidden min-w-0 items-center md:flex">
				<ThreadSourceBadge source={thread.source} />
			</span>

			<span
				title={new Date(thread.createdAt).toLocaleString()}
				className="flex items-center justify-end gap-1.5 text-[13.5px] tabular-nums text-muted-foreground md:justify-start"
			>
				{failed && (
					<AlertCircle aria-label="Last run failed" className="size-3.5 shrink-0 text-destructive">
						<title>Last run failed</title>
					</AlertCircle>
				)}
				{startedLabel(thread.createdAt)}
			</span>

			<ListCell className="justify-self-end">
				<ChevronRight
					aria-hidden
					className="size-4 text-meta transition-[color,transform] duration-200 group-hover:translate-x-0.5 group-hover:text-foreground dark:text-panel-dim"
				/>
			</ListCell>
		</ListRow>
	);
}
