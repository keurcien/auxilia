"use client";

import { AuthField, PasswordHint } from "@/components/auth/form";

export const ACCOUNT_FORM_ID = "onboarding-account";

export interface AccountValues {
	name: string;
	email: string;
	password: string;
}

/** The first admin's account. Its Continue lives in the step's footer and
 * submits this form by id. */
export function AccountStep({
	values,
	disabled,
	onChange,
	onSubmit,
}: {
	values: AccountValues;
	disabled: boolean;
	onChange: (values: AccountValues) => void;
	onSubmit: () => void;
}) {
	return (
		<form
			id={ACCOUNT_FORM_ID}
			className="flex max-w-[400px] flex-col gap-5 pt-2"
			onSubmit={(e) => {
				e.preventDefault();
				onSubmit();
			}}
		>
			<AuthField
				id="name"
				label="Your name"
				type="text"
				placeholder="Ada Lovelace"
				autoComplete="name"
				autoFocus
				required
				disabled={disabled}
				value={values.name}
				onChange={(e) => {
					onChange({ ...values, name: e.target.value });
				}}
			/>
			<AuthField
				id="email"
				label="Email"
				type="email"
				placeholder="you@example.com"
				autoComplete="email"
				required
				disabled={disabled}
				value={values.email}
				onChange={(e) => {
					onChange({ ...values, email: e.target.value });
				}}
			/>
			<AuthField
				id="password"
				label="Password"
				type="password"
				placeholder="••••••••••••"
				autoComplete="new-password"
				required
				minLength={8}
				disabled={disabled}
				value={values.password}
				onChange={(e) => {
					onChange({ ...values, password: e.target.value });
				}}
			>
				<PasswordHint password={values.password} />
			</AuthField>
		</form>
	);
}
