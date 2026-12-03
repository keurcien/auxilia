"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";
import AgentList from "@/app/(protected)/agents/components/agent-list";
import ForbiddenErrorDialog from "@/components/forbidden-error-dialog";
import {
	WorkspacePage,
	WorkspaceTopBarButton,
} from "@/components/layout/workspace-page";
import { useUserStore } from "@/stores/user-store";
import { useQueryParamState } from "@/hooks/use-query-param-state";

export default function AgentsPage() {
	const router = useRouter();
	const user = useUserStore((state) => state.user);
	const [errorDialogOpen, setErrorDialogOpen] = useState(false);
	const [search, setSearch] = useQueryParamState("q");

	const handleCreateAgent = () => {
		if (!user) return;
		if (user.role === "member") {
			setErrorDialogOpen(true);
			return;
		}
		router.push("/agents/new");
	};

	return (
		<WorkspacePage
			slug="agents"
			title="Agents"
			column
			actions={
				<WorkspaceTopBarButton
					// Until /auth/me resolves the role check can't run — a click
					// would silently no-op, so keep the button disabled.
					disabled={!user}
					onClick={() => {
						handleCreateAgent();
					}}
				>
					<Plus className="size-3.5" />
					New agent
				</WorkspaceTopBarButton>
			}
		>
			<ForbiddenErrorDialog
				open={errorDialogOpen}
				onOpenChange={setErrorDialogOpen}
				title="Insufficient privileges"
				message="You need at least editor permissions to create agents."
			/>
			<AgentList
				search={search}
				onSearchChange={setSearch}
				onClearSearch={() => {
					setSearch("");
				}}
				onCreateAgent={() => {
					handleCreateAgent();
				}}
			/>
		</WorkspacePage>
	);
}
