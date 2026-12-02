/**
 * Three.js agent avatars (ported from the "Auxilia 3D avatars" design): a
 * fuzzy head made of real fur shells, with eyes, mouth and optional
 * glasses, mustache and headset as geometry.
 *
 * Two ways to show one:
 * - `renderStill` — a picture rendered once by a single shared offscreen
 *   renderer and cached by look + size. Every list avatar uses this, so a
 *   page of fifty agents costs one WebGL context, not fifty.
 * - `mountLive` — a live scene on its own canvas whose head follows the
 *   pointer, blinks and breathes. Reserved for the one or two hero avatars
 *   in a view (`motion` on `AgentAvatar`).
 *
 * This module is imported dynamically by `agent-avatar.tsx`, so three.js
 * stays out of the initial bundle and never runs on the server.
 */
import * as THREE from "three";

export type Shape = "round" | "square";
export type Glasses = "none" | "round" | "square";
export type Mustache = "none" | "curly" | "brush";

export interface Look3D {
	tint: string;
	shape: Shape;
	glasses: Glasses;
	mustache: Mustache;
	headset: boolean;
}

/** How fuzzy the coat is, in head radii; the design's "very fuzzy". */
const FUR = 0.2;
const SHELLS = 36;
/** Horizontal span of the frame, in world units, at the head's depth. */
const FRAME_SPAN = 3.2;
const CAMERA_Z = 6.6;

/* ---------- textures and geometry shared by every avatar ---------- */

interface Shared {
	strands: THREE.Texture;
	shadow: THREE.Texture;
	heads: Map<number, THREE.BufferGeometry>;
}
let shared: Shared | null = null;

function canvasTexture(size: number, paint: (g: CanvasRenderingContext2D, n: number) => void) {
	const c = document.createElement("canvas");
	c.width = c.height = size;
	const g = c.getContext("2d");
	if (g) paint(g, size);
	return new THREE.CanvasTexture(c);
}

/** A seeded PRNG (mulberry32), so the coat is the same on every load. */
function prng(seed: number) {
	let a = seed >>> 0;
	return () => {
		a = (a + 0x6d2b79f5) >>> 0;
		let t = a;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

/** Fur strands: each dot is one hair seen end-on, tallest at its centre, with
 * its own length. Cutting this map at a rising height, shell by shell, gives
 * hairs that taper to a point. */
function paintStrands(g: CanvasRenderingContext2D, n: number) {
	const rand = prng(0xa0711a);
	const h = new Float32Array(n * n);
	for (let k = 0; k < 3400; k++) {
		const cx = rand() * n;
		const cy = rand() * n;
		const r = 4 + rand() * 3.5;
		const len = 0.5 + rand() * 0.5;
		const R = Math.ceil(r);
		for (let dy = -R; dy <= R; dy++)
			for (let dx = -R; dx <= R; dx++) {
				const d = Math.hypot(dx, dy) / r;
				if (d >= 1) continue;
				const x = (Math.floor(cx) + dx + n) % n;
				const y = (Math.floor(cy) + dy + n) % n;
				const v = len * (1 - d * d);
				if (v > h[y * n + x]) h[y * n + x] = v;
			}
	}
	const img = g.createImageData(n, n);
	for (let i = 0; i < n * n; i++) {
		const v = Math.round(h[i] * 255);
		img.data.set([v, v, v, 255], i * 4);
	}
	g.putImageData(img, 0, 0);
}

function getShared(): Shared {
	if (shared) return shared;
	const strands = canvasTexture(512, paintStrands);
	strands.wrapS = strands.wrapT = THREE.RepeatWrapping;
	strands.repeat.set(1.5, 1.5);
	// Mipmaps + anisotropy: at the silhouette the shells are seen edge-on and
	// the map is squeezed many texels to a pixel. Point-sampling that (no
	// mipmaps) picks arbitrary texels and the outline sparkles; filtering
	// averages them, so the tips thin out smoothly instead. Anisotropy keeps
	// the strands sharp across the squeeze. (Clamped to each GPU's maximum.)
	strands.generateMipmaps = true;
	strands.minFilter = THREE.LinearMipmapLinearFilter;
	strands.anisotropy = 16;
	const shadow = canvasTexture(128, (g, n) => {
		const r = g.createRadialGradient(n / 2, n / 2, 0, n / 2, n / 2, n / 2);
		r.addColorStop(0, "rgba(0,0,0,0.42)");
		r.addColorStop(0.55, "rgba(0,0,0,0.14)");
		r.addColorStop(1, "rgba(0,0,0,0)");
		g.fillStyle = r;
		g.fillRect(0, 0, n, n);
	});
	shared = { strands, shadow, heads: new Map() };
	return shared;
}

/** A cube pushed out to a superellipsoid: a sphere (n = 2) or a soft block. */
function headGeometry(n: number): THREE.BufferGeometry {
	const cache = getShared().heads;
	const hit = cache.get(n);
	if (hit) return hit;
	const geo = new THREE.BoxGeometry(2, 2, 2, 28, 28, 28);
	const p = geo.attributes.position;
	const nr = geo.attributes.normal;
	const v = new THREE.Vector3();
	const pow = (x: number, e: number) => Math.sign(x) * Math.abs(x) ** e;
	for (let i = 0; i < p.count; i++) {
		v.fromBufferAttribute(p, i);
		const k = (Math.abs(v.x) ** n + Math.abs(v.y) ** n + Math.abs(v.z) ** n) ** (1 / n);
		v.divideScalar(k);
		p.setXYZ(i, v.x, v.y, v.z);
		const g = new THREE.Vector3(pow(v.x, n - 1), pow(v.y, n - 1), pow(v.z, n - 1)).normalize();
		nr.setXYZ(i, g.x, g.y, g.z);
	}
	geo.userData.shared = true;
	cache.set(n, geo);
	return geo;
}

/* ---------- placement helpers ---------- */

type P3 = [number, number, number];

/** A point on the front of the head at (x, y), and the outward normal there. */
function surface(n: number, x: number, y: number) {
	const z = Math.max(0, 1 - Math.abs(x) ** n - Math.abs(y) ** n) ** (1 / n);
	const normal = new THREE.Vector3(
		Math.sign(x) * Math.abs(x) ** (n - 1),
		Math.sign(y) * Math.abs(y) ** (n - 1),
		z ** (n - 1),
	).normalize();
	return { point: new THREE.Vector3(x, y, z), normal };
}

function place<T extends THREE.Object3D>(obj: T, n: number, x: number, y: number, lift: number): T {
	const s = surface(n, x, y);
	obj.position.copy(s.point).addScaledVector(s.normal, lift);
	obj.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), s.normal);
	return obj;
}

/** A rounded tube through a few points, with closed ends. */
function tube(points: P3[], radius: number, material: THREE.Material, closed = false) {
	const curve = new THREE.CatmullRomCurve3(
		points.map((q) => new THREE.Vector3(...q)),
		closed,
	);
	const g = new THREE.Group();
	g.add(new THREE.Mesh(new THREE.TubeGeometry(curve, closed ? 64 : 24, radius, 10, closed), material));
	if (!closed)
		for (const q of [points[0], points[points.length - 1]]) {
			const cap = new THREE.Mesh(new THREE.SphereGeometry(radius, 12, 8), material);
			cap.position.set(...q);
			g.add(cap);
		}
	return g;
}

/** A smooth arc from a to b that passes through mid, as points for tube(). */
function arc(a: P3, mid: P3, b: P3): P3[] {
	const pts: P3[] = [];
	for (let i = 0; i <= 10; i++) {
		const t = i / 10;
		const u = 1 - t;
		const at = (k: number) =>
			u * u * a[k] + 2 * u * t * (2 * mid[k] - (a[k] + b[k]) / 2) + t * t * b[k];
		pts.push([at(0), at(1), at(2)]);
	}
	return pts;
}

function roundedRect(w: number, h: number, r: number): P3[] {
	const pts: P3[] = [];
	const add = (cx: number, cy: number, a0: number) => {
		for (let i = 0; i <= 5; i++) {
			const a = a0 + (Math.PI / 2) * (i / 5);
			pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a), 0]);
		}
	};
	add(w / 2 - r, h / 2 - r, 0);
	add(-w / 2 + r, h / 2 - r, Math.PI / 2);
	add(-w / 2 + r, -h / 2 + r, Math.PI);
	add(w / 2 - r, -h / 2 + r, Math.PI * 1.5);
	return pts;
}

/* ---------- one avatar ---------- */

interface Built {
	root: THREE.Group;
	head: THREE.Group;
	eyes: THREE.Group[];
}

function buildAvatar(o: Look3D): Built {
	const { strands, shadow: shadowTex } = getShared();
	const n = o.shape === "square" ? 4.2 : 2;
	const tint = new THREE.Color(o.tint);
	const fur = FUR;
	const root = new THREE.Group();
	const head = new THREE.Group();
	root.add(head);
	if (o.shape === "square") head.scale.set(1, 0.95, 0.92);

	const geo = headGeometry(n);
	head.add(
		new THREE.Mesh(
			geo,
			new THREE.MeshStandardMaterial({ color: tint.clone().multiplyScalar(0.66), roughness: 1 }),
		),
	);
	const white = new THREE.Color("#ffffff");
	for (let i = 1; i <= SHELLS; i++) {
		const f = i / SHELLS;
		const shell = new THREE.Mesh(
			geo,
			new THREE.MeshStandardMaterial({
				color: tint
					.clone()
					.multiplyScalar(0.7 + 0.3 * f)
					.lerp(white, 0.26 * f * f * f),
				roughness: 1,
				alphaMap: strands,
				alphaTest: 0.04 + 0.95 * f,
				alphaToCoverage: true,
				// Opaque materials draw with blending off, so each shell would
				// overwrite the canvas alpha with its strands' soft edge alpha
				// and the head would show the page through. Blend the colour by
				// coverage (keeping the buffer premultiplied, so tips over the
				// page don't turn into bright specks) and add the alpha: over the
				// head it stays 1, past the silhouette the tips fade out.
				blending: THREE.CustomBlending,
				blendEquation: THREE.AddEquation,
				blendSrc: THREE.SrcAlphaFactor,
				blendDst: THREE.OneMinusSrcAlphaFactor,
				blendSrcAlpha: THREE.OneFactor,
				blendDstAlpha: THREE.OneFactor,
			}),
		);
		shell.scale.setScalar(1 + fur * f);
		shell.position.y = -fur * 0.55 * f * f; // hairs droop a little under their own weight
		shell.rotation.y = 0.05 * f * f; // and sweep slightly to one side
		head.add(shell);
	}
	const lift = fur * 0.75 + 0.012; // mouth and mustache: near the hair tips
	const sunk = fur * 0.56 + 0.012; // eyes: nestled into the coat

	const ink = new THREE.MeshPhysicalMaterial({ color: "#1F2A33", roughness: 0.22, clearcoat: 0.6 });
	const glintMat = new THREE.MeshBasicMaterial({ color: "#FFFFFF" });

	// Eyes: glossy upright capsules with one glint, kept so they can blink and glance.
	const eyes: THREE.Group[] = [];
	for (const side of [-1, 1]) {
		const eye = new THREE.Group();
		const ball = new THREE.Mesh(new THREE.CapsuleGeometry(0.066, 0.13, 8, 20), ink);
		ball.scale.z = 0.85;
		eye.add(ball);
		const glint = new THREE.Mesh(new THREE.SphereGeometry(0.02, 10, 8), glintMat);
		glint.position.set(0.016, 0.07, 0.052);
		eye.add(glint);
		const holder = place(new THREE.Group(), n, side * 0.3, 0.03, sunk);
		holder.add(eye);
		head.add(holder);
		eyes.push(eye);
	}
	if (o.mustache === "none")
		head.add(place(tube(arc([-0.09, 0.006, 0], [0, -0.016, 0], [0.09, 0.006, 0]), 0.02, ink), n, 0, -0.3, lift));

	if (o.mustache === "brush") {
		const m = new THREE.Mesh(
			new THREE.CapsuleGeometry(0.075, 0.26, 8, 20),
			new THREE.MeshStandardMaterial({ color: "#3A4644", roughness: 0.85 }),
		);
		m.rotation.z = Math.PI / 2;
		m.scale.set(0.8, 1, 0.6);
		head.add(place(new THREE.Group().add(m), n, 0, -0.26, lift));
	}
	if (o.mustache === "curly") {
		const hair = new THREE.MeshStandardMaterial({ color: "#7A523E", roughness: 0.8 });
		const g = new THREE.Group();
		for (const s of [-1, 1])
			for (let i = 0; i <= 14; i++) {
				const t = i / 14;
				const blob = new THREE.Mesh(new THREE.SphereGeometry(0.075 * (1 - 0.78 * t * t) + 0.004, 12, 10), hair);
				blob.position.set(
					s * (0.03 + 0.3 * t),
					-0.035 * Math.sin(Math.PI * Math.min(1, t * 1.25)) + 0.11 * t * t * t,
					0,
				);
				blob.scale.z = 0.6;
				g.add(blob);
			}
		head.add(place(g, n, 0, -0.25, lift));
	}

	if (o.glasses !== "none") {
		const square = o.glasses === "square";
		const frame = new THREE.MeshPhysicalMaterial({
			color: square ? "#D9583B" : "#2A363F",
			roughness: 0.35,
			clearcoat: 0.5,
		});
		const lens = new THREE.MeshPhysicalMaterial({
			color: "#FFFFFF",
			transparent: true,
			opacity: 0.2,
			roughness: 0.05,
			depthWrite: false,
		});
		const g = new THREE.Group();
		const zf = surface(n, 0.3, 0.03).point.z + fur + 0.11;
		const half = square ? 0.21 : 0.2;
		for (const s of [-1, 1]) {
			const rim = square
				? tube(roundedRect(0.42, 0.36, 0.11), 0.03, frame, true)
				: new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.03, 12, 48), frame);
			rim.position.set(s * 0.3, 0.03, zf);
			g.add(rim);
			const glassGeo = square
				? new THREE.ShapeGeometry(
						new THREE.Shape(roundedRect(0.42, 0.36, 0.11).map((q) => new THREE.Vector2(q[0], q[1]))),
					)
				: new THREE.CircleGeometry(0.2, 40);
			const glass = new THREE.Mesh(glassGeo, lens);
			glass.position.set(s * 0.3, 0.03, zf);
			g.add(glass);
			g.add(
				tube(
					[
						[s * (0.3 + half), 0.06, zf],
						[s * 0.86, 0.1, zf * 0.62],
						[s * (1.0 + fur), 0.14, 0.12],
					],
					0.024,
					frame,
				),
			);
		}
		g.add(
			tube(
				[
					[-(0.3 - half), 0.05, zf],
					[0, 0.085, zf + 0.015],
					[0.3 - half, 0.05, zf],
				],
				0.026,
				frame,
			),
		);
		head.add(g);
	}

	if (o.headset) {
		const dark = new THREE.MeshPhysicalMaterial({ color: "#2E3A44", roughness: 0.4, clearcoat: 0.4 });
		const soft = new THREE.MeshStandardMaterial({ color: "#3F4D58", roughness: 0.9 });
		const R = 1.1 + fur;
		const g = new THREE.Group();
		const band = (m: THREE.Material, tubeR: number, a0: number, a1: number) => {
			const t = new THREE.Mesh(new THREE.TorusGeometry(R, tubeR, 12, 48, a1 - a0), m);
			t.rotation.z = a0;
			return t;
		};
		g.add(band(dark, 0.045, 0, Math.PI));
		g.add(band(soft, 0.075, Math.PI * 0.36, Math.PI * 0.64));
		for (const s of [-1, 1]) {
			const cup = new THREE.Mesh(new THREE.CapsuleGeometry(0.15, 0.2, 8, 20), dark);
			cup.scale.x = 0.62;
			cup.position.set(s * (R - 0.02), -0.06, 0);
			g.add(cup);
		}
		g.add(
			tube(
				[
					[-R, -0.26, 0.05],
					[-R * 0.95, -0.62, 0.5],
					[-0.62, -0.62, 0.86 + fur],
					[-0.34, -0.5, 0.98 + fur],
				],
				0.022,
				dark,
			),
		);
		const tip = new THREE.Mesh(new THREE.CapsuleGeometry(0.05, 0.08, 6, 14), soft);
		tip.rotation.z = Math.PI / 2.4;
		tip.position.set(-0.33, -0.49, 0.99 + fur);
		g.add(tip);
		head.add(g);
	}

	const shadow = new THREE.Mesh(
		new THREE.PlaneGeometry(2.9, 2.9),
		new THREE.MeshBasicMaterial({
			map: shadowTex,
			transparent: true,
			depthWrite: false,
			color: tint.clone().multiplyScalar(0.25),
		}),
	);
	shadow.rotation.x = -Math.PI / 2;
	shadow.position.y = -1.0 - fur * 0.5;
	shadow.scale.y = 0.55;
	root.add(shadow);
	return { root, head, eyes };
}

/** Frees what `buildAvatar` made; the shared head geometry and textures stay. */
function dispose(root: THREE.Object3D) {
	const materials = new Set<THREE.Material>();
	root.traverse((obj) => {
		if (!(obj instanceof THREE.Mesh)) return;
		const mesh = obj as THREE.Mesh<THREE.BufferGeometry, THREE.Material>;
		if (!mesh.geometry.userData.shared) mesh.geometry.dispose();
		materials.add(mesh.material);
	});
	for (const m of materials) m.dispose();
	root.removeFromParent();
}

/* ---------- stage: lights + camera framed on a w×h box ---------- */

function makeStage(width: number, height: number) {
	const scene = new THREE.Scene();
	const aspect = width / height;
	// Keep the horizontal span fixed so a taller box adds headroom, not zoom.
	const fov = THREE.MathUtils.radToDeg(2 * Math.atan(FRAME_SPAN / aspect / 2 / CAMERA_Z));
	const camera = new THREE.PerspectiveCamera(fov, aspect, 0.1, 50);
	camera.position.set(0, 0.12, CAMERA_Z);
	camera.lookAt(0, -0.06, 0);
	scene.add(new THREE.HemisphereLight("#FFFFFF", "#D8DEE0", 2.1));
	const key = new THREE.DirectionalLight("#FFFFFF", 1.9);
	key.position.set(-2.6, 3.4, 4);
	const fill = new THREE.DirectionalLight("#FFF4E0", 0.5);
	fill.position.set(3, 0.5, 2.5);
	const rim = new THREE.DirectionalLight("#DDEEFF", 0.25);
	rim.position.set(1.5, 2, -4);
	scene.add(key, fill, rim);
	return { scene, camera };
}

function createRenderer(canvas?: HTMLCanvasElement, preserve = false): THREE.WebGLRenderer | null {
	try {
		const renderer = new THREE.WebGLRenderer({
			canvas,
			antialias: true,
			alpha: true,
			preserveDrawingBuffer: preserve,
		});
		renderer.setClearColor(0x000000, 0);
		return renderer;
	} catch {
		return null;
	}
}

/* ---------- stills ---------- */

let stillRenderer: THREE.WebGLRenderer | null | undefined;
const stills = new Map<string, Promise<string | null>>();
let queue: Promise<unknown> = Promise.resolve();

function getStillRenderer(): THREE.WebGLRenderer | null {
	if (stillRenderer !== undefined) return stillRenderer;
	stillRenderer = createRenderer(undefined, true);
	stillRenderer?.domElement.addEventListener("webglcontextlost", () => {
		// Drop it so the next still starts a fresh context; cached pictures stay.
		stillRenderer = undefined;
	});
	return stillRenderer;
}

export function webglAvailable(): boolean {
	return getStillRenderer() !== null;
}

const yieldToBrowser = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/**
 * A picture of the avatar at `width`×`height` device pixels, as an object
 * URL, or null when WebGL is unavailable. Renders are queued one at a time
 * and cached for the page's lifetime.
 */
export function renderStill(look: Look3D, width: number, height: number): Promise<string | null> {
	const key = `${look.tint}|${look.shape}|${look.glasses}|${look.mustache}|${look.headset ? 1 : 0}|${width}x${height}`;
	const hit = stills.get(key);
	if (hit) return hit;
	const job = queue.then(async () => {
		await yieldToBrowser();
		const renderer = getStillRenderer();
		if (!renderer) return null;
		renderer.setPixelRatio(1);
		renderer.setSize(width, height, false);
		const { scene, camera } = makeStage(width, height);
		const avatar = buildAvatar(look);
		scene.add(avatar.root);
		renderer.render(scene, camera);
		const blob = await new Promise<Blob | null>((resolve) => {
			renderer.domElement.toBlob(resolve, "image/png");
		});
		dispose(avatar.root);
		return blob ? URL.createObjectURL(blob) : null;
	});
	queue = job.catch(() => null);
	const result = job.catch(() => null);
	stills.set(key, result);
	return result;
}

/* ---------- live ---------- */

/**
 * Runs a live avatar in `host` until the returned cleanup is called. The head
 * turns toward the pointer (the eyes lead slightly), and when the pointer
 * rests it sways, breathes and blinks. Returns null without WebGL.
 *
 * Each mount makes its own canvas: cleanup forces the context lost, and a
 * canvas whose context was lost can't start a new one.
 */
export function mountLive(
	host: HTMLElement,
	look: Look3D,
	width: number,
	height: number,
): (() => void) | null {
	const canvas = document.createElement("canvas");
	canvas.style.display = "block";
	canvas.style.width = "100%";
	canvas.style.height = "100%";
	const renderer = createRenderer(canvas);
	if (!renderer) return null;
	host.append(canvas);
	// Supersample 2× past the screen: hairs are about a pixel wide, more than
	// 4× MSAA can smooth, and the browser's 2:1 downscale averages them.
	renderer.setPixelRatio(Math.min((window.devicePixelRatio || 1) * 2, 4));
	renderer.setSize(width, height, false);
	const { scene, camera } = makeStage(width, height);
	const avatar = buildAvatar(look);
	scene.add(avatar.root);

	const still = window.matchMedia("(prefers-reduced-motion: reduce)");
	const aim = { x: 0, y: 0 };
	const cur = { x: 0, y: 0 };
	let lastMove = -1e9;
	const onMove = (e: PointerEvent) => {
		const r = canvas.getBoundingClientRect();
		aim.x = Math.max(-1, Math.min(1, (e.clientX - (r.left + r.width / 2)) / (window.innerWidth * 0.4)));
		aim.y = Math.max(-1, Math.min(1, (e.clientY - (r.top + r.height / 2)) / (window.innerHeight * 0.5)));
		lastMove = performance.now();
	};
	window.addEventListener("pointermove", onMove, { passive: true });

	// Only animate while on screen and the tab is visible.
	let visible = true;
	const io = new IntersectionObserver(([entry]) => {
		visible = entry.isIntersecting;
		schedule();
	});
	io.observe(canvas);
	const onVisibility = () => {
		schedule();
	};
	document.addEventListener("visibilitychange", onVisibility);

	let raf = 0;
	// A per-avatar phase so two live avatars don't blink in unison.
	const phase = Math.random() * 4;
	function frame(ms: number) {
		raf = 0;
		const t = ms / 1000 + phase;
		const calm = still.matches;
		const idle = ms - lastMove > 2500;
		const tx = idle ? (calm ? 0 : Math.sin(t * 0.7) * 0.5) : aim.x;
		const ty = idle ? 0 : aim.y;
		cur.x += (tx - cur.x) * 0.08;
		cur.y += (ty - cur.y) * 0.08;
		avatar.head.rotation.set(cur.y * 0.32, cur.x * 0.6, calm ? 0 : Math.sin(t * 0.9) * 0.03);
		const breathe = calm ? 0 : Math.sin(t * 1.8) * 0.012;
		avatar.root.scale.set(1 + breathe, 1 - breathe, 1 + breathe);
		const cycle = t % 4.2;
		const shut = calm ? 0 : Math.max(0, 1 - Math.abs(cycle - 3.9) / 0.1);
		for (const eye of avatar.eyes) {
			eye.scale.y = 1 - 0.9 * shut;
			eye.position.x = (tx - cur.x) * 0.04;
		}
		renderer?.render(scene, camera);
		schedule();
	}
	function schedule() {
		if (raf || !visible || document.hidden) return;
		raf = requestAnimationFrame(frame);
	}
	schedule();

	return () => {
		if (raf) cancelAnimationFrame(raf);
		io.disconnect();
		document.removeEventListener("visibilitychange", onVisibility);
		window.removeEventListener("pointermove", onMove);
		dispose(avatar.root);
		renderer.dispose();
		renderer.forceContextLoss();
		canvas.remove();
	};
}
