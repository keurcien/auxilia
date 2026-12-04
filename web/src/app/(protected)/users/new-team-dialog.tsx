"use client";

import { useEffect, useState } from "react";
import { Modal, ModalAction, ModalField, ModalInput } from "@/components/ui/modal";
import { AGENT_COLORS } from "@/lib/colors";
import * as teamsApi from "@/lib/api/resources/teams";
import { getApiErrorMessage } from "@/lib/api/errors";
import type { Team } from "@/types/users";

export type { Team };

interface NewTeamDialogProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	team?: Team | null;
	onTeamCreated?: (team: Team) => void;
	onTeamUpdated?: (team: Team) => void;
}

export default function NewTeamDialog({
	open,
	onOpenChange,
	team,
	onTeamCreated,
	onTeamUpdated,
}: NewTeamDialogProps) {
	const isEdit = !!team;
	const [name, setName] = useState("");
	const [color, setColor] = useState<string>(AGENT_COLORS[0]);
	const [isSubmitting, setIsSubmitting] = useState(false);
	const [error, setError] = useState<string | null>(null);

	useEffect(() => {
		if (open) {
			setName(team?.name ?? "");
			setColor(team?.color ?? AGENT_COLORS[0]);
			setError(null);
			setIsSubmitting(false);
		}
	}, [open, team]);

	const handleSubmit = async () => {
		const trimmed = name.trim();
		if (!trimmed) return;
		setError(null);
		setIsSubmitting(true);
		try {
			if (team) {
				onTeamUpdated?.(await teamsApi.updateTeam(team.id, { name: trimmed, color }));
			} else {
				onTeamCreated?.(await teamsApi.createTeam({ name: trimmed, color }));
			}
			onOpenChange(false);
		} catch (err: unknown) {
			setError(getApiErrorMessage(err, "An error occurred"));
		} finally {
			setIsSubmitting(false);
		}
	};

	return (
		<Modal
			open={open}
			onOpenChange={onOpenChange}
			title={isEdit ? "Edit team" : "New team"}
			description="Group members so they share a set of agents."
			error={error}
			busy={isSubmitting}
			onSubmit={() => {
				void handleSubmit();
			}}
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
					<ModalAction variant="primary" type="submit" disabled={isSubmitting || !name.trim()}>
						{isSubmitting ? "Saving…" : isEdit ? "Save" : "Create team"}
					</ModalAction>
				</>
			}
		>
			<ModalField label="Name" htmlFor="team-name">
				<ModalInput
					id="team-name"
					type="text"
					autoFocus
					placeholder="e.g. Marketing"
					value={name}
					onChange={(e) => {
						setName(e.target.value);
					}}
				/>
			</ModalField>
			<ModalField label="Colour">
				<div className="flex items-center gap-2.5 pt-1.5">
					{AGENT_COLORS.map((c) => (
						<button
							key={c}
							type="button"
							aria-label={`Colour ${c}`}
							aria-pressed={color === c}
							title={c}
							onClick={() => {
								setColor(c);
							}}
							style={{ backgroundColor: c }}
							className={`size-7 cursor-pointer rounded-full transition-transform hover:scale-110 ${
								color === c ? "ring-2 ring-petrol ring-offset-2 ring-offset-canvas dark:ring-offset-card" : ""
							}`}
						/>
					))}
				</div>
			</ModalField>
		</Modal>
	);
}
