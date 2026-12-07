"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Check, Eye, EyeOff, Plug, X } from "lucide-react";
import { toast } from "sonner";
import ForbiddenErrorDialog from "@/components/forbidden-error-dialog";
import { DocumentIdentity } from "@/components/editor/document-identity";
import {
	DOCUMENT_COLUMN,
	DocumentPage,
	RailAction,
} from "@/components/editor/document-page";
import { DocumentSection, SECTION_LIST } from "@/components/editor/document-section";
import { ModalSelect } from "@/components/ui/modal";
import * as mcpServersApi from "@/lib/api/resources/mcp-servers";
import { getApiErrorMessage } from "@/lib/api/errors";
import { cn } from "@/lib/utils";
import { useMcpServersStore } from "@/stores/mcp-servers-store";
import { MCPAuthType, OfficialMCPServer } from "@/types/mcp-servers";
import { ConfigRow, MONO_CONTROL } from "../../components/config-row";
import { ConnectionTestBanner } from "../../components/connection-test-banner";
import { ServerIconTile } from "../../components/server-icon-tile";
import {
	buildMCPServerCreatePayload,
	MCPServerCreateFormErrors,
	MCPServerCreateFormValues,
	requiresStaticOAuthCredentials,
	validateMCPServerCreateForm,
} from "../../lib/mcp-server-create-form";
import { useConnectionTest } from "../../lib/use-connection-test";

const emptyForm: MCPServerCreateFormValues = {
	name: "",
	url: "",
	description: "",
	authType: "none",
	apiKey: "",
	oauthClientId: "",
	oauthClientSecret: "",
	iconUrl: "",
};

const AUTH_OPTIONS: { value: MCPAuthType; label: string; description: string }[] = [
	{ value: "none", label: "None", description: "Open endpoint, no credentials." },
	{
		value: "api_key",
		label: "API key",
		description:
			"One key shared by the whole workspace. It is encrypted at rest and never shown again after saving.",
	},
	{
		value: "oauth2",
		label: "OAuth 2.0",
		description: "Each user connects their own account.",
	},
];

/** Quiet words after a row's label: "optional", "write-only". */
function Hint({ children }: { children: string }) {
	return <span className="text-muted-foreground/70"> · {children}</span>;
}

/**
 * A new server, written on the same page as an existing one (the server
 * page in edit mode): figure, name and description up top, then the
 * Connection and Authentication sections. Test, Cancel and Add sit in the
 * rail where the server page keeps Test, Cancel and Save.
 */
export default function CustomMCPServerPage() {
	const router = useRouter();
	const searchParams = useSearchParams();
	// The catalog has no ids — the `official` param carries the entry's url.
	const officialUrl = searchParams.get("official");
	const createMcpServer = useMcpServersStore((state) => state.createMcpServer);

	const [form, setForm] = useState<MCPServerCreateFormValues>(emptyForm);
	const [errors, setErrors] = useState<MCPServerCreateFormErrors>({});
	const [selectedOfficial, setSelectedOfficial] =
		useState<OfficialMCPServer | null>(null);
	const [submitError, setSubmitError] = useState<string | null>(null);
	const [isSubmitting, setIsSubmitting] = useState(false);
	const [showSecret, setShowSecret] = useState(false);
	const [forbiddenOpen, setForbiddenOpen] = useState(false);

	const { status: testStatus, message: testMessage, reset: resetTest, runCandidateTest } =
		useConnectionTest();

	const scrollRef = useRef<HTMLDivElement>(null);
	// Watched by the page's rail: it takes the name once the title scrolls away.
	const titleRef = useRef<HTMLElement | null>(null);

	// Arriving from a catalog card that needs static OAuth credentials: prefill
	// the form with the official entry.
	useEffect(() => {
		if (!officialUrl) return;
		const controller = new AbortController();
		void (async () => {
			try {
				const catalog = await mcpServersApi.listOfficialMcpServers({
					signal: controller.signal,
				});
				const official = catalog.find((server) => server.url === officialUrl);
				if (!official) return;
				setSelectedOfficial(official);
				setForm({
					name: official.name,
					url: official.url,
					description: official.description ?? "",
					authType: official.authType,
					apiKey: "",
					oauthClientId: "",
					oauthClientSecret: "",
					iconUrl: official.iconUrl ?? "",
				});
			} catch {
				// Aborted or catalog unavailable — the blank form still works.
			}
		})();
		return () => {
			controller.abort();
		};
	}, [officialUrl]);

	const isNonDcrOAuth = requiresStaticOAuthCredentials(selectedOfficial);

	const handleFormChange = (
		field: keyof MCPServerCreateFormValues,
		value: string,
	) => {
		setForm((prev) => ({ ...prev, [field]: value }));
		// Editing a field clears its error (rebuild without the key — no
		// dynamic access/delete, which static analysis flags as injection).
		setErrors((prev) =>
			Object.fromEntries(
				Object.entries(prev).filter(([key]) => key !== field),
			) as MCPServerCreateFormErrors,
		);
		// A prior test result no longer reflects the edited config.
		if (testStatus !== "idle") resetTest();
	};

	const handleCreate = async () => {
		const newErrors = validateMCPServerCreateForm(form, selectedOfficial);
		setErrors(newErrors);
		if (Object.keys(newErrors).length > 0) return;

		setSubmitError(null);
		setIsSubmitting(true);
		try {
			await createMcpServer(buildMCPServerCreatePayload(form));
			toast.success(`${form.name.trim()} added to the workspace`);
			router.push("/mcp-servers");
		} catch (error: unknown) {
			if (error instanceof Object && "status" in error && error.status === 403) {
				setForbiddenOpen(true);
			} else {
				setSubmitError(getApiErrorMessage(error, "Failed to create MCP server."));
			}
		} finally {
			setIsSubmitting(false);
		}
	};

	const handleTest = () => {
		if (!form.url.trim()) {
			setErrors((prev) => ({ ...prev, url: "Server address is required." }));
			return;
		}
		void runCandidateTest({
			url: form.url,
			authType: form.authType,
			apiKey: form.apiKey,
		});
	};

	const canSubmit = Boolean(form.url.trim() && form.name.trim());

	const authOption =
		AUTH_OPTIONS.find((option) => option.value === form.authType) ?? AUTH_OPTIONS[0];
	// Gate on the ACTIVE auth method — the catalog hint must not outlive a
	// switch to another method.
	const authNote =
		form.authType === "oauth2"
			? isNonDcrOAuth
				? "This server requires a static Client ID and secret from the provider's developer console."
				: "Provide a Client ID and secret from the provider's developer console, or leave both blank to use Dynamic Client Registration if the server supports it."
			: authOption.description;
	const showsNotices = testStatus !== "idle" || Boolean(submitError);

	return (
		<DocumentPage
			scrollRef={scrollRef}
			titleRef={titleRef}
			parent={{ label: "add a server", href: "/mcp-servers/add" }}
			identity={
				<>
					<ServerIconTile
						iconUrl={form.iconUrl || null}
						name={form.name}
						size={32}
						className="size-6 rounded-lg shadow-none"
					/>
					<span>{form.name || "New server"}</span>
				</>
			}
			actions={
				<>
					<RailAction
						disabled={testStatus === "testing" || isSubmitting || !form.url.trim()}
						title="Checks the endpoint responds, auth works, and lists the tools it exposes."
						onClick={handleTest}
					>
						<Plug className="size-[14px]" />
						{testStatus === "testing" ? "Testing…" : "Test connection"}
					</RailAction>
					<RailAction
						disabled={isSubmitting}
						onClick={() => {
							router.push("/mcp-servers");
						}}
					>
						<X className="size-[14px]" />
						Cancel
					</RailAction>
					<RailAction
						primary
						disabled={!canSubmit || isSubmitting}
						onClick={() => {
							void handleCreate();
						}}
					>
						<Check className="size-[14px]" />
						{isSubmitting ? "Adding…" : "Add server"}
					</RailAction>
				</>
			}
		>
			<div className={DOCUMENT_COLUMN}>
				<DocumentIdentity
					figure={
						<ServerIconTile
							iconUrl={form.iconUrl || null}
							name={form.name}
							size={112}
						/>
					}
					name={form.name}
					description={form.description}
					titleRef={titleRef}
					onNameChange={(name) => {
						handleFormChange("name", name);
					}}
					onDescriptionChange={(description) => {
						handleFormChange("description", description);
					}}
					nameLabel="Server name"
					namePlaceholder="Server name"
					descriptionPlaceholder="Describe what this server provides"
					nameInputProps={{
						maxLength: 255,
						autoFocus: !officialUrl,
						"aria-required": true,
						"aria-invalid": !!errors.name,
					}}
				>
					{errors.name && (
						<span className="text-[12.5px] text-destructive">{errors.name}</span>
					)}
				</DocumentIdentity>
			</div>

			<div className={cn(DOCUMENT_COLUMN, "flex shrink-0 flex-col gap-10")}>
				{showsNotices && (
					<div className="flex flex-col gap-2.5">
						<ConnectionTestBanner status={testStatus} message={testMessage} />
						{submitError && (
							<div className="rounded-[14px] bg-destructive/10 px-3.5 py-2.5 text-[13px] text-destructive">
								{submitError}
							</div>
						)}
					</div>
				)}

				<DocumentSection
					as="main"
					id="connection"
					title="Connection"
					aside={
						<span className="text-[12px] text-muted-foreground">
							Streamable HTTP only
						</span>
					}
				>
					<div className={SECTION_LIST}>
						<ConfigRow label="Server address" htmlFor="mcp-url" error={errors.url}>
							<input
								id="mcp-url"
								placeholder="https://mcp.example.com/v1"
								value={form.url}
								onChange={(e) => {
									handleFormChange("url", e.target.value);
								}}
								aria-required="true"
								aria-invalid={!!errors.url}
								className={MONO_CONTROL}
							/>
						</ConfigRow>
						<ConfigRow
							label={
								<>
									Icon URL
									<Hint>optional</Hint>
								</>
							}
							htmlFor="mcp-icon-url"
						>
							<input
								id="mcp-icon-url"
								placeholder="https://…/icon.svg"
								value={form.iconUrl}
								onChange={(e) => {
									handleFormChange("iconUrl", e.target.value);
								}}
								className={MONO_CONTROL}
							/>
						</ConfigRow>
					</div>
				</DocumentSection>

				<DocumentSection
					id="authentication"
					title="Authentication"
					aside={
						<span className="text-[12px] text-muted-foreground">
							Can&apos;t be changed after creation
						</span>
					}
				>
					<p className="text-[13px] leading-[1.55] text-muted-foreground text-pretty">
						{authNote}
					</p>
					<div className={SECTION_LIST}>
						<ConfigRow label="Method" htmlFor="mcp-auth-type">
							<ModalSelect<MCPAuthType>
								id="mcp-auth-type"
								aria-label="Authentication method"
								value={form.authType}
								options={AUTH_OPTIONS.map(({ value, label }) => ({ value, label }))}
								onChange={(value) => {
									handleFormChange("authType", value);
								}}
							/>
						</ConfigRow>
						{form.authType === "api_key" && (
							<ConfigRow label="API key" htmlFor="mcp-api-key" error={errors.apiKey}>
								<input
									id="mcp-api-key"
									type="password"
									placeholder="Enter your API key"
									value={form.apiKey}
									onChange={(e) => {
										handleFormChange("apiKey", e.target.value);
									}}
									aria-required="true"
									aria-invalid={!!errors.apiKey}
									className={MONO_CONTROL}
								/>
							</ConfigRow>
						)}
						{form.authType === "oauth2" && (
							<>
								<ConfigRow
									label={
										<>
											Client ID
											{!isNonDcrOAuth && <Hint>optional</Hint>}
										</>
									}
									htmlFor="mcp-oauth-client-id"
									error={errors.oauthClientId}
								>
									<input
										id="mcp-oauth-client-id"
										placeholder="client_xxxxxxxx"
										value={form.oauthClientId}
										onChange={(e) => {
											handleFormChange("oauthClientId", e.target.value);
										}}
										aria-required={isNonDcrOAuth}
										aria-invalid={!!errors.oauthClientId}
										className={MONO_CONTROL}
									/>
								</ConfigRow>
								<ConfigRow
									label={
										<>
											Client secret
											{!isNonDcrOAuth && <Hint>optional</Hint>}
										</>
									}
									htmlFor="mcp-oauth-client-secret"
									error={errors.oauthClientSecret}
								>
									<div className="relative">
										<input
											id="mcp-oauth-client-secret"
											type={showSecret ? "text" : "password"}
											placeholder="Write-only once saved"
											value={form.oauthClientSecret}
											onChange={(e) => {
												handleFormChange("oauthClientSecret", e.target.value);
											}}
											aria-required={isNonDcrOAuth}
											aria-invalid={!!errors.oauthClientSecret}
											className={cn(MONO_CONTROL, "pr-8")}
										/>
										<button
											type="button"
											onClick={() => {
												setShowSecret((v) => !v);
											}}
											aria-label={showSecret ? "Hide secret" : "Show secret"}
											className="absolute right-0 top-1/2 -translate-y-1/2 cursor-pointer p-1 text-muted-foreground transition-colors hover:text-foreground"
										>
											{showSecret ? (
												<EyeOff className="size-[15px]" />
											) : (
												<Eye className="size-[15px]" />
											)}
										</button>
									</div>
								</ConfigRow>
							</>
						)}
					</div>
				</DocumentSection>
			</div>

			<ForbiddenErrorDialog
				open={forbiddenOpen}
				onOpenChange={setForbiddenOpen}
				title="Insufficient privileges"
				message="You need admin permissions to add MCP servers."
			/>
		</DocumentPage>
	);
}
