"use client";

import { useRouter } from "next/navigation";
import TriggerEditor from "@/app/(protected)/triggers/components/trigger-editor";

export default function NewTriggerPage() {
	const router = useRouter();

	return (
		<TriggerEditor
			onSaved={(trigger) => {
				// Replace: Back from the new trigger leads where you came from, not to an empty form.
				router.replace(`/triggers/${trigger.id}`);
			}}
			onCancel={() => {
				router.push("/triggers");
			}}
		/>
	);
}
