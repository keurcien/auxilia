"use client";

import { useRouter } from "next/navigation";
import AgentEditor from "../components/agent-editor";

export default function NewAgentPage() {
	const router = useRouter();

	return (
		<AgentEditor
			onSaved={(agent) => {
				// Replace: Back from the new agent leads where you came from, not to an empty form.
				router.replace(`/agents/${agent.id}`);
			}}
			onCancel={() => {
				router.push("/agents");
			}}
		/>
	);
}
