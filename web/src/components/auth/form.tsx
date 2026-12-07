import { ModalAction, ModalError, ModalField, ModalInput } from "@/components/ui/modal";

/** Form parts for the AuthShell card: underline fields and text actions —
 * no filled or outlined buttons, as in the dialogs. */

export function AuthErrorAlert({ error }: { error: string | null }) {
	if (!error) return null;
	return <ModalError>{error}</ModalError>;
}

export function AuthField({
	id,
	label,
	children,
	...inputProps
}: {
	id: string;
	label: string;
	children?: React.ReactNode;
} & Omit<React.InputHTMLAttributes<HTMLInputElement>, "id" | "className">) {
	return (
		<ModalField label={label} htmlFor={id}>
			<ModalInput id={id} {...inputProps} />
			{children}
		</ModalField>
	);
}

/** The reminder that slides in under a password that is still too short. */
export function PasswordHint({ password }: { password: string }) {
	const show = password.length > 0 && password.length < 8;
	return (
		<div className="h-4">
			<p
				className={`text-xs text-muted-foreground transition-all duration-300 ease-in-out ${
					show ? "translate-y-0 opacity-100" : "pointer-events-none -translate-y-1 opacity-0"
				}`}
			>
				Password must be at least 8 characters
			</p>
		</div>
	);
}

/** The card's closing row: the main action on the right, any other way in
 * (Google) on the left. */
export function AuthActions({ children }: { children: React.ReactNode }) {
	return (
		<div className="mt-1 flex flex-wrap items-center justify-between gap-x-6 gap-y-1">
			{children}
		</div>
	);
}

export function AuthSubmitButton({
	disabled,
	children,
}: {
	disabled?: boolean;
	children: React.ReactNode;
}) {
	return (
		<ModalAction type="submit" variant="primary" disabled={disabled} className="ml-auto text-[15px]">
			{children}
		</ModalAction>
	);
}

export function GoogleButton({
	onClick,
	children,
}: {
	onClick: () => void;
	children: React.ReactNode;
}) {
	return (
		<ModalAction onClick={onClick} className="gap-2 text-[15px] [&_svg]:size-4">
			<svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
				<path
					d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
					fill="#4285F4"
				/>
				<path
					d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
					fill="#34A853"
				/>
				<path
					d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
					fill="#FBBC05"
				/>
				<path
					d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
					fill="#EA4335"
				/>
			</svg>
			{children}
		</ModalAction>
	);
}
