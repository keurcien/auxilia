"use client";

import { useEffect, useState } from "react";
import * as langfuseApi from "@/lib/api/resources/langfuse";
import { getApiErrorMessage } from "@/lib/api/errors";
import {
	Modal,
	ModalAction,
	ModalField,
	ModalInput,
	ModalSelect,
	ModalTextarea,
} from "@/components/ui/modal";

const PRODUCTION = "production";

interface LangfusePublishDialogProps {
	agentId: string;
	open: boolean;
	onOpenChange: (open: boolean) => void;
	/** Default commit message, shown as the input's placeholder. */
	messagePlaceholder: string;
	/** Langfuse has the new version; the caller refetches. */
	onPublished: () => void;
}

/**
 * Review step before a publish: the commit message, the label the new version
 * gets (the prompt's existing labels, production by default) and the config
 * Langfuse stores with it, pre-filled from the agent's MCP bindings.
 */
export default function LangfusePublishDialog({
	agentId,
	open,
	onOpenChange,
	messagePlaceholder,
	onPublished,
}: LangfusePublishDialogProps) {
	const [labels, setLabels] = useState<string[] | null>(null);
	const [commitMessage, setCommitMessage] = useState("");
	const [label, setLabel] = useState(PRODUCTION);
	const [configJson, setConfigJson] = useState("");
	const [isPublishing, setIsPublishing] = useState(false);
	const [error, setError] = useState<string | null>(null);

	useEffect(() => {
		if (!open) return;
		setLabels(null);
		setError(null);
		setCommitMessage("");
		setLabel(PRODUCTION);
		let stale = false;
		langfuseApi
			.getLangfusePublishDraft(agentId)
			.then((draft) => {
				if (stale) return;
				setLabels(draft.labels);
				setConfigJson(draft.configJson);
			})
			.catch((err: unknown) => {
				if (stale) return;
				setError(getApiErrorMessage(err, "Failed to reach Langfuse"));
			});
		return () => {
			stale = true;
		};
	}, [open, agentId]);

	const publish = async () => {
		setIsPublishing(true);
		setError(null);
		try {
			await langfuseApi.publishLangfusePrompt(agentId, {
				commitMessage: commitMessage.trim() || null,
				label,
				configJson,
			});
			onPublished();
			onOpenChange(false);
		} catch (err) {
			setError(getApiErrorMessage(err, "Failed to publish to Langfuse"));
		} finally {
			setIsPublishing(false);
		}
	};

	return (
		<Modal
			open={open}
			onOpenChange={onOpenChange}
			size="lg"
			busy={isPublishing}
			title="Publish to Langfuse"
			description="Releases the saved instructions as a new version of this agent's prompt, with the config below, under the label you pick."
			error={error}
			actions={
				<>
					<ModalAction
						variant="cancel"
						onClick={() => {
							onOpenChange(false);
						}}
					>
						Cancel
					</ModalAction>
					<ModalAction
						variant="primary"
						disabled={!labels || isPublishing}
						onClick={() => {
							void publish();
						}}
					>
						{isPublishing ? "Publishing…" : "Publish"}
					</ModalAction>
				</>
			}
		>
			<div className="grid gap-5 sm:grid-cols-[1fr_200px]">
				<ModalField label="Commit message" htmlFor="langfuse-commit" optional>
					<ModalInput
						id="langfuse-commit"
						type="text"
						value={commitMessage}
						onChange={(e) => {
							setCommitMessage(e.target.value);
						}}
						placeholder={messagePlaceholder}
					/>
				</ModalField>
				<ModalField label="Label">
					<ModalSelect
						aria-label="Langfuse label"
						disabled={!labels}
						value={label}
						options={(labels ?? [PRODUCTION]).map((l) => ({ value: l, label: l }))}
						onChange={setLabel}
					/>
				</ModalField>
			</div>
			<ModalField label="Config" htmlFor="langfuse-config">
				<ModalTextarea
					id="langfuse-config"
					value={configJson}
					disabled={!labels}
					spellCheck={false}
					onChange={(e) => {
						setConfigJson(e.target.value);
					}}
					className="mt-1.5 max-h-72 min-h-40 font-mono text-[12.5px]"
				/>
			</ModalField>
		</Modal>
	);
}
