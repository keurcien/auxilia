/**
 * Three.js agent avatars: a glossy tinted head (a superellipsoid, soft, boxy
 * or round) with two upright capsule eyes, and nothing else.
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

export type Shape = "soft" | "boxy" | "round";

export interface Look3D {
	tint: string;
	shape: Shape;
}

interface ShapeSpec {
	/** Superellipse exponent: 2 is an ellipsoid, higher is boxier. */
	n: number;
	/** Half-sizes: width, height, depth. */
	A: [number, number, number];
}

const SHAPES: Record<Shape, ShapeSpec> = {
	soft: { n: 3.2, A: [1.1, 0.88, 0.86] },
	boxy: { n: 5, A: [1.08, 0.86, 0.82] },
	round: { n: 2, A: [1, 0.95, 0.95] },
};

/** Horizontal span of the frame, in world units, at the head's depth. */
const CAMERA_Z = 7.3;
const FRAME_SPAN = 2 * CAMERA_Z * Math.tan(THREE.MathUtils.degToRad(13));

/* ---------- textures and geometry shared by every avatar ---------- */

interface Shared {
	shadow: THREE.Texture;
	heads: Map<Shape, THREE.BufferGeometry>;
}
let shared: Shared | null = null;

function getShared(): Shared {
	if (shared) return shared;
	const c = document.createElement("canvas");
	c.width = c.height = 128;
	const g = c.getContext("2d");
	if (g) {
		const r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
		r.addColorStop(0, "rgba(0,0,0,0.42)");
		r.addColorStop(0.55, "rgba(0,0,0,0.14)");
		r.addColorStop(1, "rgba(0,0,0,0)");
		g.fillStyle = r;
		g.fillRect(0, 0, 128, 128);
	}
	shared = { shadow: new THREE.CanvasTexture(c), heads: new Map() };
	return shared;
}

const sp = (x: number, e: number) => Math.sign(x) * Math.abs(x) ** e;

/** A subdivided cube pushed out onto a superellipsoid, with exact normals. */
function headGeometry(shape: Shape): THREE.BufferGeometry {
	const cache = getShared().heads;
	const hit = cache.get(shape);
	if (hit) return hit;
	const { n, A } = SHAPES[shape];
	const geo = new THREE.BoxGeometry(2, 2, 2, 28, 28, 28);
	const p = geo.attributes.position;
	const nr = geo.attributes.normal;
	const v = new THREE.Vector3();
	const g = new THREE.Vector3();
	for (let i = 0; i < p.count; i++) {
		v.fromBufferAttribute(p, i);
		v.divideScalar((Math.abs(v.x) ** n + Math.abs(v.y) ** n + Math.abs(v.z) ** n) ** (1 / n));
		g.set(sp(v.x, n - 1) / A[0], sp(v.y, n - 1) / A[1], sp(v.z, n - 1) / A[2]).normalize();
		p.setXYZ(i, v.x * A[0], v.y * A[1], v.z * A[2]);
		nr.setXYZ(i, g.x, g.y, g.z);
	}
	geo.userData.shared = true;
	cache.set(shape, geo);
	return geo;
}

/** A point on the front of the head at (x, y), and the outward normal there. */
function surface({ n, A }: ShapeSpec, x: number, y: number) {
	const u = x / A[0];
	const v = y / A[1];
	const w = Math.max(0, 1 - Math.abs(u) ** n - Math.abs(v) ** n) ** (1 / n);
	const normal = new THREE.Vector3(
		sp(u, n - 1) / A[0],
		sp(v, n - 1) / A[1],
		w ** (n - 1) / A[2],
	).normalize();
	return { point: new THREE.Vector3(x, y, w * A[2]), normal };
}

/* ---------- one avatar ---------- */

export interface Built {
	root: THREE.Group;
	head: THREE.Group;
	eyes: THREE.Group[];
	shadow: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
	/** Half the head's height: where its base sits below its centre. */
	halfHeight: number;
}

export function buildAvatar(o: Look3D): Built {
	const spec = SHAPES[o.shape];
	const color = new THREE.Color(o.tint);
	const root = new THREE.Group();
	const head = new THREE.Group();
	root.add(head);
	root.position.y = -0.06;

	head.add(
		new THREE.Mesh(
			headGeometry(o.shape),
			new THREE.MeshPhysicalMaterial({
				color,
				roughness: 0.28,
				clearcoat: 0.7,
				clearcoatRoughness: 0.2,
			}),
		),
	);

	// Eyes: upright glossy capsules with one white glint, kept so they can
	// blink and glance.
	const ink = new THREE.MeshPhysicalMaterial({ color: "#1F2A33", roughness: 0.22, clearcoat: 0.6 });
	const white = new THREE.MeshBasicMaterial({ color: "#FFFFFF" });
	const eyes: THREE.Group[] = [];
	for (const side of [-1, 1]) {
		const eye = new THREE.Group();
		const ball = new THREE.Mesh(new THREE.CapsuleGeometry(0.075, 0.17, 8, 20), ink);
		ball.scale.z = 0.55;
		eye.add(ball);
		const glint = new THREE.Mesh(new THREE.SphereGeometry(0.022, 10, 8), white);
		glint.position.set(0.02, 0.085, 0.04);
		eye.add(glint);
		const s = surface(spec, side * 0.38, 0.04);
		const holder = new THREE.Group();
		holder.position.copy(s.point).addScaledVector(s.normal, 0.012);
		holder.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), s.normal);
		holder.add(eye);
		head.add(holder);
		eyes.push(eye);
	}

	const shadow = new THREE.Mesh(
		new THREE.PlaneGeometry(3.1, 3.1),
		new THREE.MeshBasicMaterial({
			map: getShared().shadow,
			transparent: true,
			depthWrite: false,
			color: color.clone().multiplyScalar(0.25),
		}),
	);
	shadow.rotation.x = -Math.PI / 2;
	shadow.position.y = -spec.A[1] - 0.06;
	shadow.scale.y = 0.55;
	root.add(shadow);
	return { root, head, eyes, shadow, halfHeight: spec.A[1] };
}

/** Frees what `buildAvatar` made; the shared head geometry and textures stay. */
export function dispose(root: THREE.Object3D) {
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

/** The studio every avatar is lit by, whatever the camera. */
export function addLights(scene: THREE.Scene) {
	scene.add(new THREE.HemisphereLight("#FFFFFF", "#D8DEE0", 2.1));
	const key = new THREE.DirectionalLight("#FFFFFF", 1.9);
	key.position.set(-2.6, 3.4, 4);
	const fill = new THREE.DirectionalLight("#FFF4E0", 0.5);
	fill.position.set(3, 0.5, 2.5);
	const rim = new THREE.DirectionalLight("#DDEEFF", 0.25);
	rim.position.set(1.5, 2, -4);
	scene.add(key, fill, rim);
}

function makeStage(width: number, height: number) {
	const scene = new THREE.Scene();
	const aspect = width / height;
	// Keep the horizontal span fixed so a taller box adds headroom, not zoom.
	const fov = THREE.MathUtils.radToDeg(2 * Math.atan(FRAME_SPAN / aspect / 2 / CAMERA_Z));
	const camera = new THREE.PerspectiveCamera(fov, aspect, 0.1, 50);
	camera.position.set(0, 0.16, CAMERA_Z);
	camera.lookAt(0, 0.02, 0);
	addLights(scene);
	return { scene, camera };
}

export function createRenderer(canvas?: HTMLCanvasElement, preserve = false): THREE.WebGLRenderer | null {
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
	const key = `${look.tint}|${look.shape}|${width}x${height}`;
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

const HOP_MS = 650;
/** Dispatched on a live avatar's host to make it hop (`hopOn` on AgentAvatar,
 * which names the event itself so as not to pull this module in early). */
const HOP_EVENT = "avatar:hop";
const HOP_HEIGHT = 0.36;

/** The hop at progress `p` (0→1): how high the head is, and how squashed
 * (negative stretches it). Crouch, jump, land, a small second bounce. */
function hopAt(p: number): { lift: number; squash: number } {
	if (p < 0 || p >= 1) return { lift: 0, squash: 0 };
	const bump = (a: number, b: number) =>
		p > a && p < b ? Math.sin((Math.PI * (p - a)) / (b - a)) : 0;
	return {
		lift: HOP_HEIGHT * bump(0.12, 0.66) + HOP_HEIGHT * 0.18 * bump(0.76, 1),
		squash: 0.1 * bump(0, 0.16) - 0.05 * bump(0.2, 0.55) + 0.07 * bump(0.62, 0.8),
	};
}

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
	hopTrigger?: HTMLElement | null,
): (() => void) | null {
	const canvas = document.createElement("canvas");
	canvas.style.display = "block";
	canvas.style.width = "100%";
	canvas.style.height = "100%";
	const renderer = createRenderer(canvas);
	if (!renderer) return null;
	host.append(canvas);
	renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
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

	// A hop when the pointer lands on (or focus reaches) `hopTrigger`, or when
	// `host` is sent a HOP_EVENT. Only the head leaves the ground: the shadow
	// stays put, shrinking and fading.
	let hopStart = -1e9;
	const onHop = () => {
		if (still.matches) return;
		hopStart = performance.now();
		schedule();
	};
	hopTrigger?.addEventListener("pointerenter", onHop);
	hopTrigger?.addEventListener("focusin", onHop);
	host.addEventListener(HOP_EVENT, onHop);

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
		const { lift, squash } = hopAt((ms - hopStart) / HOP_MS);
		// Squash about the base, so the head presses into the ground.
		avatar.head.scale.set(1 + squash * 0.6, 1 - squash, 1 + squash * 0.6);
		avatar.head.position.y = lift - squash * avatar.halfHeight;
		const airborne = lift / HOP_HEIGHT;
		avatar.shadow.scale.set(1 - 0.25 * airborne, 0.55 * (1 - 0.25 * airborne), 1);
		avatar.shadow.material.opacity = 1 - 0.45 * airborne;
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
		hopTrigger?.removeEventListener("pointerenter", onHop);
		hopTrigger?.removeEventListener("focusin", onHop);
		host.removeEventListener(HOP_EVENT, onHop);
		dispose(avatar.root);
		renderer.dispose();
		renderer.forceContextLoss();
		canvas.remove();
	};
}
