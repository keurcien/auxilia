"use client";

import { Suspense, useState, useEffect } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import * as authApi from "@/lib/api/resources/auth";
import { getApiErrorMessage } from "@/lib/api/errors";
import type { AuthProviders } from "@/types/auth";
import { AuthShell } from "@/components/auth/auth-shell";
import {
	AuthActions,
	AuthErrorAlert,
	AuthField,
	AuthSubmitButton,
	GoogleButton,
} from "@/components/auth/form";

// Only same-origin paths: "//evil.com" and "/\\evil.com" are protocol-relative,
// and browsers strip tabs/newlines, so "/\t/evil.com" would become one too.
function safeNext(next: string | null): string | null {
	return next && /^\/(?![/\\])[^\t\n\r]*$/.test(next) ? next : null;
}

function AuthPageContent() {
	const router = useRouter();
	const searchParams = useSearchParams();
	const [isLoading, setIsLoading] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [providers, setProviders] = useState<AuthProviders | null>(null);
	const next = safeNext(searchParams.get("next"));

	const [email, setEmail] = useState("");
	const [password, setPassword] = useState("");

	useEffect(() => {
		const errorParam = searchParams.get("error");
		if (errorParam === "no_invite") {
			setError(
				"No invite found for your Google account. Please ask your workspace admin for an invite.",
			);
		}
	}, [searchParams]);

	useEffect(() => {
		const fetchProviders = async () => {
			try {
				const data = await authApi.getAuthProviders();
				setProviders(data);
				if (data.setupRequired) {
					router.replace("/setup");
				}
			} catch {
				setProviders({ password: true, google: false, setupRequired: false });
			}
		};
		fetchProviders();
	}, [router]);

	const handleSubmit = async (e: React.FormEvent) => {
		e.preventDefault();
		setError(null);
		setIsLoading(true);

		try {
			await authApi.signIn(email, password);
			router.push(next ?? "/agents");
		} catch (err: unknown) {
			setError(getApiErrorMessage(err, "An error occurred"));
		} finally {
			setIsLoading(false);
		}
	};

	const signInWithGoogle = () => {
		const url = next
			? `/api/backend/auth/google?next=${encodeURIComponent(next)}`
			: "/api/backend/auth/google";
		// Fixed same-origin endpoint: `next` is only an encoded query value,
		// validated above and again by the backend.
		// nosemgrep
		window.location.assign(url);
	};

	if (providers?.setupRequired) {
		return null;
	}

	return (
		<AuthShell
			title="Agents that work like your team"
			description="Sign in to your workspace and pick up where you left off."
			footer="No account? Ask your workspace admin for an invite."
		>
			<AuthErrorAlert error={error} />

			{providers?.password && (
				<form
					className="flex flex-col gap-5"
					onSubmit={(e) => {
						void handleSubmit(e);
					}}
				>
					<AuthField
						id="email"
						label="Email"
						type="email"
						placeholder="you@example.com"
						value={email}
						onChange={(e) => {
							setEmail(e.target.value);
						}}
						required
					/>

					<AuthField
						id="password"
						label="Password"
						type="password"
						placeholder="••••••••••••"
						value={password}
						onChange={(e) => {
							setPassword(e.target.value);
						}}
						required
					/>

					<AuthActions>
						{providers.google && (
							<GoogleButton onClick={signInWithGoogle}>Continue with Google</GoogleButton>
						)}
						<AuthSubmitButton disabled={isLoading}>
							{isLoading ? "Signing in…" : "Sign in"}
						</AuthSubmitButton>
					</AuthActions>
				</form>
			)}

			{providers && !providers.password && providers.google && (
				<GoogleButton onClick={signInWithGoogle}>Continue with Google</GoogleButton>
			)}
		</AuthShell>
	);
}

export default function AuthPage() {
	return (
		<Suspense>
			<AuthPageContent />
		</Suspense>
	);
}
