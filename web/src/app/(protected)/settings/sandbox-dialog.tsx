"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import { SANDBOX_PROVIDER_ICONS } from "@/lib/sandbox-providers";
import { MODAL_CONTROL, Modal, ModalAction, ModalField, ModalSelect } from "@/components/ui/modal";
import { Switch } from "@/components/ui/switch";
import * as sandboxesApi from "@/lib/api/resources/sandboxes";
import { getApiErrorMessage } from "@/lib/api/errors";
import type {
	Sandbox,
	SandboxProviderType,
	SandboxSecretHint,
} from "@/types/sandboxes";

interface ProviderOption {
	id: SandboxProviderType;
	label: string;
	icon: string;
	secretLabel: string;
	secretRequired: boolean;
	urlLabel: string;
	urlPlaceholder: string;
	defaultUrl?: string;
}

// An array with a find-based accessor (not a keyed record): static analysis
// flags identifier-keyed object access as an injection sink.
const PROVIDER_OPTIONS: ProviderOption[] = [
	{
		id: "opensandbox",
		label: "OpenSandbox",
		icon: SANDBOX_PROVIDER_ICONS.opensandbox,
		secretLabel: "API key",
		secretRequired: false,
		urlLabel: "Domain",
		urlPlaceholder: "sandbox.example.com",
	},
	{
		id: "cloudrun",
		label: "Cloud Run",
		icon: SANDBOX_PROVIDER_ICONS.cloudrun,
		secretLabel: "Gateway secret",
		secretRequired: true,
		urlLabel: "Gateway URL",
		urlPlaceholder: "https://sandbox-gateway-xxxx.run.app",
	},
	{
		id: "daytona",
		label: "Daytona",
		icon: SANDBOX_PROVIDER_ICONS.daytona,
		secretLabel: "API key",
		secretRequired: true,
		urlLabel: "API URL",
		urlPlaceholder: "https://app.daytona.io/api",
		defaultUrl: "https://app.daytona.io/api",
	},
];

const specFor = (provider: SandboxProviderType): ProviderOption =>
	PROVIDER_OPTIONS.find((option) => option.id === provider) ??
	PROVIDER_OPTIONS[0];

interface SandboxFormState {
	provider: SandboxProviderType;
	name: string;
	description: string;
	url: string;
	secret: string;
	defaultPackages: string;
	timeout: string;
	// opensandbox
	defaultImage: string;
	volumeMounts: string;
	useServerProxy: boolean;
	// cloudrun
	gcsBucket: string;
	snapshotPrefix: string;
	allowEgress: boolean;
	// daytona
	target: string;
	snapshot: string;
	autoStopInterval: string;
}

const defaultForm = (): SandboxFormState => ({
	provider: "opensandbox",
	name: "",
	description: "",
	url: "",
	secret: "",
	defaultPackages: "",
	timeout: "1800",
	defaultImage: "python:3.12-slim",
	volumeMounts: "",
	useServerProxy: true,
	gcsBucket: "",
	snapshotPrefix: "sandbox-snapshots/",
	allowEgress: false,
	target: "us",
	snapshot: "",
	autoStopInterval: "15",
});

const str = (value: unknown, fallback: string): string =>
	typeof value === "string" ? value : fallback;

const num = (value: unknown, fallback: string): string =>
	typeof value === "number" ? String(value) : fallback;

const list = (value: unknown): string =>
	Array.isArray(value) ? value.join(", ") : "";

const bool = (value: unknown, fallback: boolean): boolean =>
	typeof value === "boolean" ? value : fallback;

const fromSandbox = (sandbox: Sandbox): SandboxFormState => {
	const base = defaultForm();
	const config = sandbox.config;
	return {
		...base,
		provider: sandbox.provider,
		name: sandbox.name,
		description: sandbox.description ?? "",
		url: sandbox.url,
		defaultPackages: list(config.defaultPackages),
		timeout: num(config.timeout, base.timeout),
		defaultImage: str(config.defaultImage, base.defaultImage),
		volumeMounts: list(config.volumeMounts),
		useServerProxy: bool(config.useServerProxy, base.useServerProxy),
		gcsBucket: str(config.gcsBucket, ""),
		snapshotPrefix: str(config.snapshotPrefix, base.snapshotPrefix),
		allowEgress: bool(config.allowEgress, base.allowEgress),
		target: str(config.target, base.target),
		snapshot: str(config.snapshot, ""),
		autoStopInterval: num(config.autoStopInterval, base.autoStopInterval),
	};
};

const splitList = (value: string): string[] =>
	value
		.split(",")
		.map((entry) => entry.trim())
		.filter(Boolean);

const buildConfig = (form: SandboxFormState): Record<string, unknown> => {
	const base = {
		defaultPackages: splitList(form.defaultPackages),
		timeout: Number(form.timeout) || 1800,
	};
	if (form.provider === "opensandbox") {
		return {
			...base,
			defaultImage: form.defaultImage.trim() || "python:3.12-slim",
			volumeMounts: splitList(form.volumeMounts),
			useServerProxy: form.useServerProxy,
		};
	}
	if (form.provider === "cloudrun") {
		return {
			...base,
			gcsBucket: form.gcsBucket.trim() || null,
			snapshotPrefix: form.snapshotPrefix.trim() || "sandbox-snapshots/",
			allowEgress: form.allowEgress,
		};
	}
	return {
		...base,
		target: form.target.trim() || "us",
		snapshot: form.snapshot.trim() || null,
		autoStopInterval: Number(form.autoStopInterval) || 15,
	};
};

const extractDetail = (error: unknown): string =>
	getApiErrorMessage(error, "Something went wrong. Please try again.");

const inputClass = MODAL_CONTROL;

function Field({
	id,
	label,
	children,
}: {
	id: string;
	label: string;
	children: React.ReactNode;
}) {
	return (
		<ModalField label={label} htmlFor={id}>
			{children}
		</ModalField>
	);
}

function SwitchRow({
	label,
	checked,
	onCheckedChange,
}: {
	label: string;
	checked: boolean;
	onCheckedChange: (checked: boolean) => void;
}) {
	return (
		<div className="flex items-center justify-between py-1">
			<span className="text-[14px] text-foreground">
				{label}
			</span>
			<Switch
				checked={checked}
				onCheckedChange={onCheckedChange}
				className="cursor-pointer data-[state=checked]:bg-petrol"
			/>
		</div>
	);
}

interface SandboxDialogProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	/** null = create mode; a sandbox = edit mode (provider locked). */
	sandbox: Sandbox | null;
	onSaved: (sandbox: Sandbox) => void;
}

export default function SandboxDialog({
	open,
	onOpenChange,
	sandbox,
	onSaved,
}: SandboxDialogProps) {
	const [form, setForm] = useState<SandboxFormState>(defaultForm());
	const [secretHint, setSecretHint] = useState<SandboxSecretHint | null>(null);
	const [error, setError] = useState<string | null>(null);
	const [isSaving, setIsSaving] = useState(false);
	const isEdit = sandbox !== null;
	const spec = specFor(form.provider);

	const setField = <K extends keyof SandboxFormState>(
		key: K,
		value: SandboxFormState[K],
	) => {
		setForm((prev) => ({ ...prev, [key]: value }));
	};

	useEffect(() => {
		if (!open) return;
		setForm(sandbox ? fromSandbox(sandbox) : defaultForm());
		setError(null);
		setSecretHint(null);
		if (sandbox?.hasSecret) {
			sandboxesApi
				.getSandboxSecretHint(sandbox.id)
				.then(setSecretHint)
				.catch(() => {
					// Hint is cosmetic — the placeholder falls back to a generic note.
				});
		}
	}, [open, sandbox]);

	const handleProviderChange = (provider: SandboxProviderType) => {
		setForm((prev) => {
			const previousDefault = specFor(prev.provider).defaultUrl;
			const nextDefault = specFor(provider).defaultUrl;
			const url =
				prev.url === "" || prev.url === previousDefault
					? (nextDefault ?? "")
					: prev.url;
			return { ...prev, provider, url };
		});
	};

	const handleSubmit = async () => {
		setIsSaving(true);
		setError(null);
		try {
			const payload = {
				name: form.name.trim(),
				description: form.description.trim() || null,
				url: form.url.trim(),
				config: buildConfig(form),
				...(form.secret ? { secret: form.secret } : {}),
			};
			const saved = isEdit
				? await sandboxesApi.updateSandbox(sandbox.id, payload)
				: await sandboxesApi.createSandbox({ ...payload, provider: form.provider });
			onSaved(saved);
			onOpenChange(false);
		} catch (err: unknown) {
			setError(extractDetail(err));
		} finally {
			setIsSaving(false);
		}
	};

	const secretPlaceholder = isEdit
		? sandbox.hasSecret
			? secretHint?.last4
				? `••••••${secretHint.last4} — leave blank to keep`
				: "Saved — leave blank to keep"
			: spec.secretRequired
				? "Required"
				: "Optional"
		: spec.secretRequired
			? "Required"
			: "Optional";

	const canSubmit =
		form.name.trim() !== "" &&
		form.url.trim() !== "" &&
		(!spec.secretRequired ||
			form.secret.trim() !== "" ||
			(isEdit && sandbox.hasSecret));

	return (
		<Modal
			open={open}
			onOpenChange={onOpenChange}
			title={isEdit ? "Edit sandbox" : "Add sandbox"}
			description={
				isEdit
					? "Update where this sandbox runs. Agents pick the change up on their next run."
					: "Register an execution backend agents can run code in."
			}
			error={error}
			busy={isSaving}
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
					<ModalAction variant="primary" type="submit" disabled={isSaving || !canSubmit}>
						{isSaving ? "Saving…" : isEdit ? "Save changes" : "Add sandbox"}
					</ModalAction>
				</>
			}
		>
							<ModalField label="Provider">
								<ModalSelect<SandboxProviderType>
									aria-label="Provider"
									disabled={isEdit}
									value={form.provider}
									onChange={handleProviderChange}
									options={PROVIDER_OPTIONS.map((option) => ({
										value: option.id,
										label: option.label,
										icon: (
											<Image
												unoptimized
												width={16}
												height={16}
												src={option.icon}
												alt=""
												className="rounded-[2px] object-contain"
											/>
										),
									}))}
								/>
							</ModalField>

							<Field id="sandbox-name" label="Name">
								<input
									id="sandbox-name"
									type="text"
									value={form.name}
									placeholder="e.g. Data lab"
									required
									onChange={(e) => {
										setField("name", e.target.value);
									}}
									className={inputClass}
								/>
							</Field>

							<Field id="sandbox-description" label="Description (optional)">
								<input
									id="sandbox-description"
									type="text"
									value={form.description}
									placeholder="What this sandbox is for"
									onChange={(e) => {
										setField("description", e.target.value);
									}}
									className={inputClass}
								/>
							</Field>

							<Field id="sandbox-url" label={spec.urlLabel}>
								<input
									id="sandbox-url"
									type="text"
									value={form.url}
									placeholder={spec.urlPlaceholder}
									required
									onChange={(e) => {
										setField("url", e.target.value);
									}}
									className={inputClass}
								/>
							</Field>

							<Field id="sandbox-secret" label={spec.secretLabel}>
								<input
									id="sandbox-secret"
									type="password"
									value={form.secret}
									placeholder={secretPlaceholder}
									autoComplete="new-password"
									onChange={(e) => {
										setField("secret", e.target.value);
									}}
									className={inputClass}
								/>
							</Field>

							<div className="grid grid-cols-2 gap-5">
								<Field id="sandbox-packages" label="Default packages">
									<input
										id="sandbox-packages"
										type="text"
										value={form.defaultPackages}
										placeholder="pandas, numpy"
										onChange={(e) => {
											setField("defaultPackages", e.target.value);
										}}
										className={inputClass}
									/>
								</Field>
								<Field id="sandbox-timeout" label="Timeout (seconds)">
									<input
										id="sandbox-timeout"
										type="number"
										min={60}
										value={form.timeout}
										onChange={(e) => {
											setField("timeout", e.target.value);
										}}
										className={inputClass}
									/>
								</Field>
							</div>

							{form.provider === "opensandbox" && (
								<>
									<Field id="sandbox-image" label="Default image">
										<input
											id="sandbox-image"
											type="text"
											value={form.defaultImage}
											placeholder="python:3.12-slim"
											onChange={(e) => {
												setField("defaultImage", e.target.value);
											}}
											className={inputClass}
										/>
									</Field>
									<Field id="sandbox-volumes" label="Volume mounts (optional)">
										<input
											id="sandbox-volumes"
											type="text"
											value={form.volumeMounts}
											placeholder="volume:/mnt/data, other:/mnt/other"
											onChange={(e) => {
												setField("volumeMounts", e.target.value);
											}}
											className={inputClass}
										/>
									</Field>
									<SwitchRow
										label="Use server proxy"
										checked={form.useServerProxy}
										onCheckedChange={(checked) => {
											setField("useServerProxy", checked);
										}}
									/>
								</>
							)}

							{form.provider === "cloudrun" && (
								<>
									<div className="grid grid-cols-2 gap-5">
										<Field id="sandbox-bucket" label="GCS bucket (optional)">
											<input
												id="sandbox-bucket"
												type="text"
												value={form.gcsBucket}
												placeholder="my-snapshots-bucket"
												onChange={(e) => {
													setField("gcsBucket", e.target.value);
												}}
												className={inputClass}
											/>
										</Field>
										<Field id="sandbox-prefix" label="Snapshot prefix">
											<input
												id="sandbox-prefix"
												type="text"
												value={form.snapshotPrefix}
												onChange={(e) => {
													setField("snapshotPrefix", e.target.value);
												}}
												className={inputClass}
											/>
										</Field>
									</div>
									<SwitchRow
										label="Allow network egress"
										checked={form.allowEgress}
										onCheckedChange={(checked) => {
											setField("allowEgress", checked);
										}}
									/>
								</>
							)}

							{form.provider === "daytona" && (
								<div className="grid grid-cols-3 gap-5">
									<Field id="sandbox-target" label="Region">
										<input
											id="sandbox-target"
											type="text"
											value={form.target}
											placeholder="us"
											onChange={(e) => {
												setField("target", e.target.value);
											}}
											className={inputClass}
										/>
									</Field>
									<Field id="sandbox-snapshot" label="Snapshot (optional)">
										<input
											id="sandbox-snapshot"
											type="text"
											value={form.snapshot}
											onChange={(e) => {
												setField("snapshot", e.target.value);
											}}
											className={inputClass}
										/>
									</Field>
									<Field id="sandbox-autostop" label="Auto-stop (min)">
										<input
											id="sandbox-autostop"
											type="number"
											min={0}
											value={form.autoStopInterval}
											onChange={(e) => {
												setField("autoStopInterval", e.target.value);
											}}
											className={inputClass}
										/>
									</Field>
								</div>
							)}
		</Modal>
	);
}
