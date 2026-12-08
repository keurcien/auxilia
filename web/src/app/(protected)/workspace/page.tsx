"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

import { workspaceSettingsHref } from "@/components/layout/workspace-settings";
import { useUserStore } from "@/stores/user-store";

/** /workspace opens the first section the user can see. */
export default function WorkspaceSettingsIndex() {
	const router = useRouter();
	const user = useUserStore((state) => state.user);

	useEffect(() => {
		if (user) router.replace(workspaceSettingsHref(user.role === "admin"));
	}, [user, router]);

	return null;
}
