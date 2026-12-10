import { Onboarding } from "@/components/onboarding/onboarding";

/** Where the onboarding continues once the admin account exists, and where
 * an admin can come back to it. `/setup` holds its first step. */
export default function WelcomePage() {
	return <Onboarding start="models" />;
}
