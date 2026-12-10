"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import * as authApi from "@/lib/api/resources/auth";
import { Onboarding } from "@/components/onboarding/onboarding";

/** First run: the onboarding, from the admin account. Once a user exists
 * there is nothing to set up here — sign in instead. */
export default function SetupPage() {
	const router = useRouter();
	const [isChecking, setIsChecking] = useState(true);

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
		void checkSetup();
	}, [router]);

	if (isChecking) {
		return null;
	}

	return <Onboarding start="account" />;
}
