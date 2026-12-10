/** How a serving provider is written in the UI (Workspace models, first-run
 * setup). An unknown provider shows its raw id. */
const PROVIDER_LABELS = new Map<string, string>([
	["openai", "OpenAI"],
	["anthropic", "Anthropic"],
	["google", "Google"],
	["deepseek", "DeepSeek"],
	["xiaomi", "Xiaomi"],
	["openrouter", "OpenRouter"],
	["meta", "Meta"],
]);

export function providerLabel(provider: string): string {
	return PROVIDER_LABELS.get(provider) ?? provider;
}
