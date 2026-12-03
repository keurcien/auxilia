"use client";

import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";
import TriggerList from "@/app/(protected)/triggers/components/trigger-list";
import {
	WorkspacePage,
	WorkspaceTopBarButton,
} from "@/components/layout/workspace-page";
import { useQueryParamState } from "@/hooks/use-query-param-state";

export default function TriggersPage() {
	const router = useRouter();
	const [search, setSearch] = useQueryParamState("q");

	const handleCreate = () => {
		router.push("/triggers/new");
	};

	return (
		<WorkspacePage
			slug="triggers"
			title="Triggers"
			column
			actions={
				<WorkspaceTopBarButton
					onClick={() => {
						handleCreate();
					}}
				>
					<Plus className="size-3.5" />
					New trigger
				</WorkspaceTopBarButton>
			}
		>
			<TriggerList
				search={search}
				onSearchChange={setSearch}
				onClearSearch={() => {
					setSearch("");
				}}
				onCreate={handleCreate}
			/>
		</WorkspacePage>
	);
}
