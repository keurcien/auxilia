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
import { providerLabel } from "@/lib/model-providers";
import type { ManagedModel, ProviderKeyCheck } from "@/types/models";
import * as authApi from "@/lib/api/resources/auth";
import { requiresStaticOAuthCredentials } from "@/app/(protected)/mcp-servers/lib/mcp-server-create-form";
import { ACCOUNT_FORM_ID, AccountStep, type AccountValues } from "./account-step";
import { DoneStep } from "./done-step";
import { nextDefaultKey, planModelChanges } from "./model-plan";
import { ModelsStep, providerDescription } from "./models-step";
import { ServersStep } from "./servers-step";
import { ProviderCheck } from "./provider-check";
import {
	OnboardingShell,
	OnboardingStage,
	OnboardingStep,
	StepSwap,
} from "./shell";

type Step = "account" | "models" | "servers" | "done";

/** The order the models step takes the providers in; any other configured
 * provider follows. */
const PROVIDER_ORDER = [
	"openai",
	"anthropic",
	"deepseek",
	"google",
	"openrouter",
];

/** The providers that have models to offer (so, a key), in step order. */
function providersOf(models: ManagedModel[]): string[] {
	const rank = (provider: string) => {
		const at = PROVIDER_ORDER.indexOf(provider);
		return at === -1 ? PROVIDER_ORDER.length : at;
	};
	return [...new Set(models.map((m) => m.provider))].sort(
		(a, b) => rank(a) - rank(b),
	);
}

/** The line that opens a provider's stage, under the models headline: the
 * first always starts, the last (of several) closes, the others take turns. */
function providerLine(label: string, index: number, total: number): string {
	if (index === 0) return `Let's start with ${label}.`;
	if (index === total - 1) return `Finally, ${label}.`;
	return `${["Now", "Next", "Then"][(index - 1) % 3]}, ${label}.`;
}

/** One-click entries only: the others need a key or an OAuth client first. */
function needsCredentials(server: OfficialMCPServer): boolean {
	return requiresStaticOAuthCredentials(server) || server.authType === "api_key";
}

function byName(a: OfficialMCPServer, b: OfficialMCPServer): number {
	return a.name.localeCompare(b.name, undefined, { sensitivity: "base" });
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
	// The models step is taken one provider at a time: which one is on stage.
	const [providerAt, setProviderAt] = useState(0);
	// Stages already met are shown at once when you come back to them.
	const [seen, setSeen] = useState<ReadonlySet<string>>(new Set());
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
	// Each provider's key check, in flight from the moment the workspace loads
	// (so the answers are usually there before they are shown), and the
	// answers as they come.
	const [keyCheckRuns, setKeyCheckRuns] = useState<
		Record<string, Promise<ProviderKeyCheck>>
	>({});
	const [keyChecks, setKeyChecks] = useState<Record<string, ProviderKeyCheck>>(
		{},
	);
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
			// Ask every provider about its key now: the answers are usually in
			// before their step comes up.
			const runs: Record<string, Promise<ProviderKeyCheck>> = {};
			for (const provider of providersOf(offered)) {
				// A check that could not even be asked says nothing about the key.
				const run = modelsApi
					.checkProviderKey(provider)
					.catch((): ProviderKeyCheck => ({
						provider,
						status: "unreachable",
						detail: null,
					}));
				runs[provider] = run;
				void run.then((check) => {
					setKeyChecks((prev) => ({ ...prev, [provider]: check }));
				});
			}
			setKeyCheckRuns(runs);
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
			goTo("models", 0);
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

	const providers = useMemo(() => providersOf(models), [models]);
	const provider: string | undefined = providers[providerAt];
	// What is on stage: a step, or one provider of the models step.
	const stage = step === "models" ? `models:${provider ?? "none"}` : step;
	const goTo = (next: Step, at = providerAt) => {
		setError(null);
		setSeen((prev) => new Set(prev).add(stage).add(step));
		setProviderAt(at);
		setStep(next);
	};
	/** Past the provider on stage: the next one, or the tools. */
	const leaveProvider = () => {
		if (providerAt < providers.length - 1) goTo("models", providerAt + 1);
		else goTo("servers");
	};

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
			leaveProvider();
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
			setError(getApiErrorMessage(err, "Could not add the connectors. Please retry."));
		} finally {
			setIsSaving(false);
		}
	};

	if (resuming && (!isAdmin || isLoading)) {
		return <OnboardingShell step={null}>{null}</OnboardingShell>;
	}

	// The panel and its companion stay; only the step inside changes.
	const frame = (content: ReactNode) => (
		<OnboardingShell step={stage} companion={step !== "done"}>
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
						className="text-[17px]"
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
		const title = `${who ? `Hi ${who},` : "Hi,"} let's choose the models your team can use.`;
		if (!provider) {
			return frame(
				<OnboardingStep
					title={title}
					position="2 of 3"
					paced={paced}
					error={error}
					actions={
						<ModalAction
							variant="primary"
							onClick={() => {
								goTo("servers");
							}}
							className="text-[17px]"
						>
							Continue
						</ModalAction>
					}
				>
					<ModelsStep
						label={null}
						models={[]}
						check={undefined}
						selected={selectedModels}
						defaultKey={defaultKey}
						disabled
						onToggle={toggleModel}
						onDefault={() => {}}
					/>
				</OnboardingStep>,
			);
		}

		const label = providerLabel(provider);
		const providerModels = models.filter((m) => m.provider === provider);
		const check = keyChecks[provider];
		const run = keyCheckRuns[provider];
		// The headline stays for every provider; only the stage under it changes.
		return frame(
			<OnboardingStep
				title={title}
				description="Switch on the models you want and star the default, the one a new chat starts on."
				paced={paced}
				staged
			>
				<StepSwap step={stage}>
					<OnboardingStage
						line={providerLine(label, providerAt, providers.length)}
						description={providerDescription(label, check)}
						position="2 of 3"
						paced={!seen.has(stage)}
						prelude={
							run
								? (done) => (
										<ProviderCheck
											provider={provider}
											label={label}
											modelCount={providerModels.length}
											check={run}
											onDone={done}
										/>
									)
								: undefined
						}
						error={error}
						actions={
							<>
								{providerAt > 0 && (
									<ModalAction
										variant="cancel"
										disabled={isSaving}
										onClick={() => {
											goTo("models", providerAt - 1);
										}}
									>
										Back
									</ModalAction>
								)}
								<ModalAction
									variant="primary"
									disabled={isSaving}
									onClick={() => {
										// A provider that refused its key has nothing to save.
										if (check?.status === "invalid") leaveProvider();
										else void saveModels();
									}}
									className="text-[17px]"
								>
									{isSaving ? "Saving…" : "Continue"}
								</ModalAction>
							</>
						}
					>
						<ModelsStep
							label={label}
							models={providerModels}
							check={check}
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
					</OnboardingStage>
				</StepSwap>
			</OnboardingStep>,
		);
	}

	if (step === "servers") {
		const count = readyServers.filter(
			(s) => selectedServers.has(s.url) && !s.isInstalled,
		).length;
		return frame(
			<OnboardingStep
				title="Now, let's add a few connectors."
				position="3 of 3"
				paced={paced}
				error={error}
				actions={
					<>
						<ModalAction
							variant="cancel"
							disabled={isSaving}
							onClick={() => {
								goTo("models", Math.max(0, providers.length - 1));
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
							className="text-[17px]"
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

	return frame(
		<>
			{/* No companion above the close: its words sit nearer the middle. */}
			<div className="h-[clamp(0px,7vh,90px)] shrink-0" />
			<OnboardingStep
				title={who ? `You're all set, ${who}.` : "You're all set."}
				paced={paced}
			>
				<DoneStep />
			</OnboardingStep>
		</>,
	);
}
