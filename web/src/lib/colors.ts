const PASTEL_MAP: Record<string, { pill: string; text: string }> = {
	"#6C5CE7": { pill: "#E4DFFF", text: "#5B4DC7" },
	"#00B894": { pill: "#D0F5EA", text: "#00A381" },
	"#E17055": { pill: "#FFE0D9", text: "#C9604A" },
	"#0984E3": { pill: "#D6EAFF", text: "#0770C2" },
	"#FDCB6E": { pill: "#FFF5CC", text: "#D4A832" },
	"#E84393": { pill: "#FFD6EB", text: "#C7367D" },
	"#9E9E9E": { pill: "#EBEBEB", text: "#757575" },
};

// Glass avatar tints (design/auxilia-glass): the soft body colour of the
// agent figure, keyed by the agent's stored accent colour.
const TINTS = new Map<string, string>([
	["#6C5CE7", "#D8D1FF"],
	["#00B894", "#B9ECDC"],
	["#E17055", "#FFC7B5"],
	["#0984E3", "#C9E3FF"],
	["#FDCB6E", "#FFE7A3"],
	["#E84393", "#FFD2E1"],
	["#9E9E9E", "#DCE3E6"],
]);
const DEFAULT_TINT = "#DCE3E6";

/**
 * The agent look picker, in display order: each entry is the colour stored on
 * the agent and the avatar body tint it renders as. The first eight reuse the
 * historical accent keys (so existing agents stay selected); the rest store
 * their tint directly.
 */
export const AGENT_PALETTE: ReadonlyArray<{ color: string; tint: string }> = [
	{ color: "#00B894", tint: "#B9ECDC" }, // mint
	{ color: "#FDCB6E", tint: "#FFE7A3" }, // butter
	{ color: "#9E9E9E", tint: "#DCE3E6" }, // mist
	{ color: "#DDE8C9", tint: "#DDE8C9" }, // sage
	{ color: "#EAD9C1", tint: "#EAD9C1" }, // sand
	{ color: "#6C5CE7", tint: "#D8D1FF" }, // lavender
	{ color: "#E17055", tint: "#FFC7B5" }, // peach
	{ color: "#E84393", tint: "#FFD2E1" }, // pink
	{ color: "#DFA07A", tint: "#DFA07A" }, // terracotta
	{ color: "#E2B76D", tint: "#E2B76D" }, // ochre
];
for (const { color, tint } of AGENT_PALETTE) TINTS.set(color, tint);

/** Avatar tint for an agent colour. Unknown colours are washed toward white
 * so a custom accent still yields a pastel body. Always `#RRGGBB`. */
export function agentTint(color?: string | null): string {
	if (!color) return DEFAULT_TINT;
	const known = TINTS.get(color.toUpperCase());
	if (known) return known;
	const match = /^#?([0-9a-f]{6})$/i.exec(color.trim());
	if (!match) return DEFAULT_TINT;
	const n = parseInt(match[1], 16);
	const wash = (channel: number) => Math.round(channel + (255 - channel) * 0.7);
	const mixed =
		(wash((n >> 16) & 255) << 16) | (wash((n >> 8) & 255) << 8) | wash(n & 255);
	return `#${mixed.toString(16).padStart(6, "0").toUpperCase()}`;
}

export const AGENT_COLORS = Object.keys(PASTEL_MAP);

// Map-based lookup so callers don't index the object with a dynamic key.
const PASTELS = new Map(Object.entries(PASTEL_MAP));
const DEFAULT_PASTEL = PASTEL_MAP["#9E9E9E"];

export function agentPastel(color?: string | null): { pill: string; text: string } {
	return (color ? PASTELS.get(color) : undefined) ?? DEFAULT_PASTEL;
}

export function randomAgentColor(): string {
	return AGENT_PALETTE[Math.floor(Math.random() * AGENT_PALETTE.length)].color;
}

export function agentColorBackground(color: string): string {
	const accent = (color ? PASTELS.get(color) : undefined)?.text ?? color;
	return `linear-gradient(145deg, ${color}14, ${accent}10)`;
}
