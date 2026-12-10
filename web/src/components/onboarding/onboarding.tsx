"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { ModalAction } from "@/components/ui/modal";
import { modelKey } from "@/components/models/model-row";
import { getApiErrorMessage } from "@/lib/api/errors";
import * as mcpServersApi from "@/lib/api/resources/mcp-servers";
import * as modelsApi from "@/lib/api/resources/models";
import { useMcpServersStore } from "@/stores/mcp-servers-store";
import { useModelsStore } from "@/stores/models-store";
import { useUserStore } from "@/stores/user-store";
import type { OfficialMCPServer } from "@/types/mcp-servers";
import type { ManagedModel } from "@/types/models";
import * as authApi from "@/lib/api/resources/auth";
import { requiresStaticOAuthCredentials } from "@/app/(protected)/mcp-servers/lib/mcp-server-create-form";
import { ACCOUNT_FORM_ID, AccountStep, type AccountValues } from "./account-step";
import { DoneStep } from "./done-step";
import { nextDefaultKey, planModelChanges } from "./model-plan";
import { ModelsStep } from "./models-step";
import { ServersStep } from "./servers-step";
import { OnboardingShell, OnboardingStep, StepSwap } from "./shell";

type Step = "account" | "models" | "servers" | "done";

/** One-click entries only: the others need a key or an OAuth client first. */
function needsCredentials(server: OfficialMCPServer): boolean {
	return requiresStaticOAuthCredentials(server) || server.authType === "api_key";
}

function byName(a: OfficialMCPServer, b: OfficialMCPServer): number {
	return a.name.localeCompare(b.name, undefined, { sensitivity: "base" });
}

function plural(count: number, word: string): string {
	return `${count} ${word}${count === 1 ? "" : "s"}`;
}

/** What to call the admin: the first word of their name. */
function firstName(name: string | null | undefined): string | null {
	return name?.trim().split(/\s+/)[0] || null;
}

/**
 * The first-run onboarding, one continuous flow: create the admin account,
 * pick the models members may use and the default one, add MCP servers from
 * the official catalog, then go and create an agent.
 *
 * `/setup` starts it at the account (nobody is signed in yet) and `/welcome`
 * at the models (the admin, coming back). Once the account exists the address
 * becomes /welcome without a navigation, so a reload resumes there.
 *
 * Nothing records that it was done: past the account it reads and writes the
 * same state as Workspace settings, so it can be skipped, left midway, or
 * opened again. Each step writes on Continue, not on every switch.
 */
export function Onboarding({ start }: { start: "account" | "models" }) {
	const router = useRouter();
	const user = useUserStore((state) => state.user);
	const isUserInitialized = useUserStore((state) => state.isInitialized);
	const fetchUser = useUserStore((state) => state.fetchUser);
	const refreshModels = useModelsStore((state) => state.refreshModels);
	const createMcpServer = useMcpServersStore((state) => state.createMcpServer);

	const [step, setStep] = useState<Step>(start);
	// Steps already met are shown at once when you come back to them.
	const [seen, setSeen] = useState<ReadonlySet<Step>>(new Set());
	const goTo = (next: Step) => {
		setError(null);
		setSeen((prev) => new Set(prev).add(step));
		setStep(next);
	};
	const [account, setAccount] = useState<AccountValues>({
		name: "",
		email: "",
		password: "",
	});
	const [isLoading, setIsLoading] = useState(start === "models");
	const [isSaving, setIsSaving] = useState(false);
	const [error, setError] = useState<string | null>(null);

	// What the backend holds; the selections below are the admin's edits on top.
	const [models, setModels] = useState<ManagedModel[]>([]);
	const [selectedModels, setSelectedModels] = useState<ReadonlySet<string>>(new Set());
	const [defaultKey, setDefaultKey] = useState<string | null>(null);
	const [catalog, setCatalog] = useState<OfficialMCPServer[]>([]);
	const [selectedServers, setSelectedServers] = useState<ReadonlySet<string>>(new Set());

	// Either list may fail on its own (no provider key, catalog offline): its
	// step then says so, and the other still works.
	const loadWorkspace = async () => {
		const [managed, official] = await Promise.allSettled([
			modelsApi.listManagedModels(),
			mcpServersApi.listOfficialMcpServers(),
		]);
		if (managed.status === "fulfilled") {
			// A model that left the catalog can't be offered: not this page's business.
			const offered = managed.value.filter((m) => !m.deprecated);
			setModels(offered);
			setSelectedModels(new Set(offered.filter((m) => m.isEnabled).map(modelKey)));
			const flagged = offered.find((m) => m.isDefault);
			setDefaultKey(flagged ? modelKey(flagged) : null);
		}
		if (official.status === "fulfilled") setCatalog(official.value);
	};

	// Coming back (/welcome): admins only, on the workspace as it stands.
	const resuming = start === "models";
	useEffect(() => {
		if (resuming) void fetchUser();
	}, [resuming, fetchUser]);

	const isAdmin = user?.role === "admin";
	useEffect(() => {
		if (resuming && isUserInitialized && !isAdmin) router.replace("/agents");
	}, [resuming, isUserInitialized, isAdmin, router]);

	useEffect(() => {
		if (!resuming || !isAdmin) return;
		let cancelled = false;
		void loadWorkspace().then(() => {
			if (!cancelled) setIsLoading(false);
		});
		return () => {
			cancelled = true;
		};
	}, [resuming, isAdmin]);

	const createAccount = async () => {
		setIsSaving(true);
		setError(null);
		try {
			await authApi.completeSetup(account);
			// Signed in now: from here a reload belongs to /welcome (and /setup
			// would bounce a signed-in user away).
			window.history.replaceState(null, "", "/welcome");
			await Promise.all([fetchUser(), loadWorkspace()]);
			goTo("models");
		} catch (err: unknown) {
			setError(getApiErrorMessage(err, "Could not create the account. Please retry."));
		} finally {
			setIsSaving(false);
		}
	};

	const readyServers = useMemo(
		() => catalog.filter((s) => !needsCredentials(s)).sort(byName),
		[catalog],
	);
	const credentialServers = useMemo(
		() => catalog.filter(needsCredentials).sort(byName),
		[catalog],
	);

	const toggleModel = (model: ManagedModel, on: boolean) => {
		const next = new Set(selectedModels);
		if (on) next.add(modelKey(model));
		else next.delete(modelKey(model));
		setSelectedModels(next);
		setDefaultKey(nextDefaultKey(models, next, defaultKey));
	};

	const saveModels = async () => {
		const plan = planModelChanges(models, selectedModels, defaultKey);
		setIsSaving(true);
		setError(null);
		try {
			for (const model of plan.enable) {
				await modelsApi.setModelEnabled(model.provider, model.modelId, true);
			}
			if (plan.setDefault) {
				await modelsApi.setDefaultModel(
					plan.setDefault.provider,
					plan.setDefault.modelId,
				);
			}
			for (const model of plan.disable) {
				await modelsApi.setModelEnabled(model.provider, model.modelId, false);
			}
			await refreshModels().catch(() => {});
			setModels((prev) =>
				prev.map((m) => ({
					...m,
					isEnabled: selectedModels.has(modelKey(m)),
					isDefault: modelKey(m) === defaultKey,
				})),
			);
			goTo("servers");
		} catch (err: unknown) {
			setError(getApiErrorMessage(err, "Could not save the models. Please retry."));
			// Some writes may have landed: re-read, so a retry sends only the rest.
			const managed = await modelsApi.listManagedModels().catch(() => null);
			if (managed) setModels(managed.filter((m) => !m.deprecated));
		} finally {
			setIsSaving(false);
		}
	};

	const saveServers = async () => {
		const toAdd = readyServers.filter(
			(s) => selectedServers.has(s.url) && !s.isInstalled,
		);
		setIsSaving(true);
		setError(null);
		try {
			for (const server of toAdd) {
				await createMcpServer({
					name: server.name,
					url: server.url,
					authType: server.authType,
					description: server.description || undefined,
					iconUrl: server.iconUrl || undefined,
				});
				// Marked as it lands, so a retry after a failure skips it.
				setCatalog((prev) =>
					prev.map((s) => (s.url === server.url ? { ...s, isInstalled: true } : s)),
				);
			}
			goTo("done");
		} catch (err: unknown) {
			setError(getApiErrorMessage(err, "Could not add the servers. Please retry."));
		} finally {
			setIsSaving(false);
		}
	};


	if (resuming && (!isAdmin || isLoading)) {
		return <OnboardingShell step={null}>{null}</OnboardingShell>;
	}

	// The panel and its companion stay; only the step inside changes.
	const frame = (content: ReactNode) => (
		<OnboardingShell step={step}>
			<StepSwap step={step}>{content}</StepSwap>
		</OnboardingShell>
	);
	const paced = !seen.has(step);
	const who = firstName(user?.name ?? account.name);

	if (step === "account") {
		return frame(
			<OnboardingStep
				title="Welcome to auxilia. Let's start by creating your admin account."
				description="As the admin, you choose the models, connect the tools and invite your team."
				position="1 of 3"
				error={error}
				paced={paced}
				actions={
					<ModalAction
						type="submit"
						form={ACCOUNT_FORM_ID}
						variant="primary"
						disabled={isSaving}
						className="text-[15px]"
					>
						{isSaving ? "Creating your account…" : "Continue"}
					</ModalAction>
				}
			>
				<AccountStep
					values={account}
					disabled={isSaving}
					onChange={setAccount}
					onSubmit={() => {
						void createAccount();
					}}
				/>
			</OnboardingStep>,
		);
	}

	if (step === "models") {
		const count = selectedModels.size;
		return frame(
			<OnboardingStep
					title={`${who ? `Hi ${who},` : "Hi,"} let's choose the models your team can use.`}
					description="Switch on the ones you want, and star the default: the model a new chat starts on. You can change all of this later in Workspace settings."
					position="2 of 3"
					paced={paced}
					error={error}
					actions={
						<>
							<ModalAction
								variant="cancel"
								disabled={isSaving}
								onClick={() => {
									goTo("servers");
								}}
							>
								Skip
							</ModalAction>
							<ModalAction
								variant="primary"
								disabled={isSaving || count === 0}
								onClick={() => {
									void saveModels();
								}}
								className="text-[15px]"
							>
								{isSaving ? "Saving…" : "Continue"}
							</ModalAction>
						</>
					}
				>
					<ModelsStep
						models={models}
						selected={selectedModels}
						defaultKey={defaultKey}
						disabled={isSaving}
						onToggle={toggleModel}
						onDefault={(model) => {
							// Starring a model that is off also switches it on.
							setSelectedModels((prev) => new Set(prev).add(modelKey(model)));
							setDefaultKey(modelKey(model));
						}}
					/>
			</OnboardingStep>,
		);
	}

	if (step === "servers") {
		const count = readyServers.filter(
			(s) => selectedServers.has(s.url) && !s.isInstalled,
		).length;
		return frame(
			<OnboardingStep
					title="Now, let's connect a few tools."
					description="MCP servers give agents their tools: search, tickets, documents. Add a few from the official catalog; each member signs in with their own account the first time they use one."
					position="3 of 3"
					paced={paced}
					error={error}
					actions={
						<>
							<ModalAction
								variant="cancel"
								disabled={isSaving}
								onClick={() => {
									goTo("models");
								}}
							>
								Back
							</ModalAction>
							<ModalAction
								variant="primary"
								disabled={isSaving}
								onClick={() => {
									if (count === 0) goTo("done");
									else void saveServers();
								}}
								className="text-[15px]"
							>
								{isSaving ? "Adding…" : "Continue"}
							</ModalAction>
						</>
					}
				>
					<ServersStep
						ready={readyServers}
						needsCredentials={credentialServers}
						selected={selectedServers}
						disabled={isSaving}
						onToggle={(server, on) => {
							setSelectedServers((prev) => {
								const next = new Set(prev);
								if (on) next.add(server.url);
								else next.delete(server.url);
								return next;
							});
						}}
					/>
			</OnboardingStep>,
		);
	}

	const enabled = models.filter((m) => m.isEnabled);
	const defaultModel = enabled.find((m) => m.isDefault);
	const installed = catalog.filter((s) => s.isInstalled).length;
	const summary = [
		enabled.length > 0 && plural(enabled.length, "model"),
		defaultModel && `${defaultModel.displayName} by default`,
		installed > 0 && plural(installed, "MCP server"),
	].filter((part): part is string => Boolean(part));

	return frame(
		<OnboardingStep
			title={who ? `You're all set, ${who}.` : "You're all set."}
			paced={paced}
		>
			<DoneStep summary={summary} />
		</OnboardingStep>,
	);
}
