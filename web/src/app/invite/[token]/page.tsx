"use client";

import { useState, useEffect, use } from "react";
import { useRouter } from "next/navigation";
import { ModalAction } from "@/components/ui/modal";
import * as authApi from "@/lib/api/resources/auth";
import { getApiErrorMessage } from "@/lib/api/errors";
import type { InviteInfo } from "@/types/auth";
import { AuthShell } from "@/components/auth/auth-shell";
import {
	AuthActions,
	AuthErrorAlert,
	AuthField,
	AuthSubmitButton,
	GoogleButton,
	PasswordHint,
} from "@/components/auth/form";

export default function InviteAcceptPage({
	params,
}: {
	params: Promise<{ token: string }>;
}) {
	const { token } = use(params);
	const router = useRouter();
	const [inviteInfo, setInviteInfo] = useState<InviteInfo | null>(null);
	const [isLoading, setIsLoading] = useState(false);
	const [isChecking, setIsChecking] = useState(true);
	const [error, setError] = useState<string | null>(null);
	const [invalidInvite, setInvalidInvite] = useState(false);

	const [name, setName] = useState("");
	const [password, setPassword] = useState("");

	useEffect(() => {
		const fetchInviteInfo = async () => {
			try {
				setInviteInfo(await authApi.getInviteInfo(token));
			} catch {
				setInvalidInvite(true);
			} finally {
				setIsChecking(false);
			}
		};
		fetchInviteInfo();
	}, [token]);

	const handleSubmit = async (e: React.FormEvent) => {
		e.preventDefault();
		setError(null);
		setIsLoading(true);

		try {
			await authApi.acceptInvite({ token, password, name });
			router.push("/agents");
		} catch (err: unknown) {
			setError(getApiErrorMessage(err, "An error occurred"));
		} finally {
			setIsLoading(false);
		}
	};

	const signUpWithGoogle = () => {
		window.location.href = `/api/backend/auth/google?invite_token=${token}`;
	};

	if (isChecking) {
		return null;
	}

	if (invalidInvite || !inviteInfo) {
		return (
			<AuthShell
				title="This invite isn't valid"
				description="The link is wrong or has expired. Ask your workspace admin for a new one."
			>
				<ModalAction
					variant="primary"
					className="self-center text-[15px]"
					onClick={() => {
						router.push("/auth");
					}}
				>
					Go to sign in
				</ModalAction>
			</AuthShell>
		);
	}

	return (
		<AuthShell
			title="Join your team on auxilia"
			description={
				<>
					You&apos;ve been invited as{" "}
					<span className="font-medium text-foreground">{inviteInfo.role}</span>.
				</>
			}
		>
			<AuthErrorAlert error={error} />

			{inviteInfo.passwordEnabled && (
				<form
					className="flex flex-col gap-5"
					onSubmit={(e) => {
						void handleSubmit(e);
					}}
				>
					<AuthField id="email" label="Email" type="email" value={inviteInfo.email} disabled />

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
						{inviteInfo.googleEnabled && (
							<GoogleButton onClick={signUpWithGoogle}>Sign up with Google</GoogleButton>
						)}
						<AuthSubmitButton disabled={isLoading}>
							{isLoading ? "Creating account…" : "Create account"}
						</AuthSubmitButton>
					</AuthActions>
				</form>
			)}

			{!inviteInfo.passwordEnabled && inviteInfo.googleEnabled && (
				<GoogleButton onClick={signUpWithGoogle}>Sign up with Google</GoogleButton>
			)}
		</AuthShell>
	);
}
