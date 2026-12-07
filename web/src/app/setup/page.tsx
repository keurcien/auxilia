"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import * as authApi from "@/lib/api/resources/auth";
import { getApiErrorMessage } from "@/lib/api/errors";
import { AuthShell } from "@/components/auth/auth-shell";
import {
	AuthActions,
	AuthErrorAlert,
	AuthField,
	AuthSubmitButton,
	PasswordHint,
} from "@/components/auth/form";

export default function SetupPage() {
	const router = useRouter();
	const [isLoading, setIsLoading] = useState(false);
	const [isChecking, setIsChecking] = useState(true);
	const [error, setError] = useState<string | null>(null);

	const [email, setEmail] = useState("");
	const [password, setPassword] = useState("");
	const [name, setName] = useState("");

	useEffect(() => {
		const checkSetup = async () => {
			try {
				const { setupRequired } = await authApi.getSetupStatus();
				if (!setupRequired) {
					router.replace("/auth");
				} else {
					setIsChecking(false);
				}
			} catch {
				setIsChecking(false);
			}
		};
		checkSetup();
	}, [router]);

	const handleSubmit = async (e: React.FormEvent) => {
		e.preventDefault();
		setError(null);
		setIsLoading(true);

		try {
			await authApi.completeSetup({ email, password, name });
			router.push("/agents");
		} catch (err: unknown) {
			setError(getApiErrorMessage(err, "An error occurred"));
		} finally {
			setIsLoading(false);
		}
	};

	if (isChecking) {
		return null;
	}

	return (
		<AuthShell
			title="Set up your workspace"
			description="Create the admin account to get started."
			footer="You can invite your team once you're in."
		>
			<AuthErrorAlert error={error} />

			<form
				className="flex flex-col gap-5"
				onSubmit={(e) => {
					void handleSubmit(e);
				}}
			>
				<AuthField
					id="name"
					label="Name"
					type="text"
					placeholder="John Doe"
					value={name}
					onChange={(e) => {
						setName(e.target.value);
					}}
				/>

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
				>
					<PasswordHint password={password} />
				</AuthField>

				<AuthActions>
					<AuthSubmitButton disabled={isLoading}>
						{isLoading ? "Creating account…" : "Create admin account"}
					</AuthSubmitButton>
				</AuthActions>
			</form>
		</AuthShell>
	);
}
