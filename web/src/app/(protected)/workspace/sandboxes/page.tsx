"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

import ForbiddenErrorDialog from "@/components/forbidden-error-dialog";
import { WorkspaceSettingsPage } from "@/components/layout/workspace-settings";
import { useUserStore } from "@/stores/user-store";
import WorkspaceSandboxes from "../components/workspace-sandboxes";

export default function WorkspaceSandboxesPage() {
	const router = useRouter();
	const user = useUserStore((state) => state.user);
	const isAdmin = user?.role === "admin";
	const [errorDialogOpen, setErrorDialogOpen] = useState(false);

	// Admins only: a member is sent to the sections they can see.
	useEffect(() => {
		if (user && !isAdmin) router.replace("/workspace");
	}, [user, isAdmin, router]);

	return (
		<WorkspaceSettingsPage section="sandboxes">
			<ForbiddenErrorDialog
				open={errorDialogOpen}
				onOpenChange={setErrorDialogOpen}
				title="Insufficient privileges"
				message="You are not allowed to perform this action."
			/>
			{isAdmin && (
				<WorkspaceSandboxes
					onForbidden={() => {
						setErrorDialogOpen(true);
					}}
				/>
			)}
		</WorkspaceSettingsPage>
	);
}
