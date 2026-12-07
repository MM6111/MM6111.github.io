// A small stand-in for the parts of JavaFX the game uses: nodes with translate,
// scale and opacity, the Modena look, transitions with JavaFX timing and
// interpolators, windows (stages) and tooltips. Each piece copies the
// JavaFX behaviour the game relies on; nothing here is game logic.

// ---------- Modena colours (javafx Utils.deriveColor / ladder, ported) ----------
const parse = (hex) => {
	const m = hex.replace('#', '');
	const n = m.length === 3 ? m.split('').map(c => c + c).join('') : m;
	return { r: parseInt(n.slice(0, 2), 16) / 255, g: parseInt(n.slice(2, 4), 16) / 255, b: parseInt(n.slice(4, 6), 16) / 255, a: n.length === 8 ? parseInt(n.slice(6, 8), 16) / 255 : 1 };
};
const css = (c) => `rgba(${Math.round(c.r * 255)},${Math.round(c.g * 255)},${Math.round(c.b * 255)},${+c.a.toFixed(3)})`;
const brightness = (c) => 0.3 * c.r + 0.59 * c.g + 0.11 * c.b;
function rgbToHsb({ r, g, b }) {
	const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
	let h = 0;
	if (d !== 0) {
		const rc = (max - r) / d, gc = (max - g) / d, bc = (max - b) / d;
		h = r === max ? bc - gc : g === max ? 2 + rc - bc : 4 + gc - rc;
		h /= 6; if (h < 0) h += 1;
	}
	return [h * 360, max === 0 ? 0 : d / max, max];
}
function hsb(h, s, v, a) {
	h = ((h % 360) + 360) % 360 / 60;
	const i = Math.floor(h), f = h - i, p = v * (1 - s), q = v * (1 - s * f), t = v * (1 - s * (1 - f));
	const [r, g, b] = [[v, t, p], [q, v, p], [p, v, t], [p, q, v], [t, p, v], [v, p, q]][i % 6];
	return { r, g, b, a };
}
export function derive(color, pct) {
	const c = typeof color === 'string' ? parse(color) : color;
	const base = brightness(c);
	let k = pct / 100;
	if (k > 0) k *= base > 0.85 ? 1.6 : base > 0.6 ? 1 : base > 0.5 ? 0.9 : base > 0.4 ? 0.8 : base > 0.3 ? 0.7 : 0.6;
	else if (base < 0.2) k *= 0.6;
	k = Math.max(-1, Math.min(1, k));
	const v = rgbToHsb(c);
	if (k > 0) { v[1] *= 1 - k; v[2] += (1 - v[2]) * k; } else v[2] *= k + 1;
	return hsb(Math.trunc(v[0]), Math.max(0, Math.min(1, v[1])), Math.max(0, Math.min(1, v[2])), c.a);
}
function ladder(color, stops) {
	const pos = brightness(typeof color === 'string' ? parse(color) : color);
	let prev = null;
	for (const [col, off] of stops) {
		if (pos <= off) {
			if (!prev) return col;
			const t = (pos - prev[1]) / (off - prev[1]);
			return { r: prev[0].r + (col.r - prev[0].r) * t, g: prev[0].g + (col.g - prev[0].g) * t, b: prev[0].b + (col.b - prev[0].b) * t, a: prev[0].a + (col.a - prev[0].a) * t };
		}
		prev = [col, off];
	}
	return prev[0];
}
const BLACK = parse('#000000'), WHITE = parse('#ffffff'), MID = parse('#333333');
// The colour variables of one Modena button state for a given -fx-color.
function buttonLayers(color) {
	const c = typeof color === 'string' ? parse(color) : color;
	const d = (p) => css(derive(c, p));
	const top = css(ladder(c, [[derive(c, 30), 0], [derive(c, 20), .4], [derive(c, 25), .6], [derive(c, 55), .8], [derive(c, 55), .9], [derive(c, 75), 1]]));
	const bottom = css(ladder(c, [[derive(c, 20), 0], [derive(c, 10), .2], [derive(c, 5), .4], [derive(c, -2), .6], [derive(c, -5), 1]]));
	const bodyTop = css(ladder(c, [[derive(c, 8), .75], [derive(c, 10), .8]]));
	return { outer: d(-23), inner: `linear-gradient(${top},${bottom})`, body: `linear-gradient(${bodyTop},${d(-8)})`, text: css(ladder(c, [[WHITE, .45], [BLACK, .46], [BLACK, .59], [MID, .6]])) };
}
const hoverBase = (b) => ladder(b, [[derive(b, 20), .2], [derive(b, 30), .35], [derive(b, 40), .5]]);
// CSS custom properties that give a .fx-button the Modena look for -fx-base.
export function modenaBase(base) {
	const b = parse(base), n = buttonLayers(b), h = buttonLayers(hoverBase(b)), p = buttonLayers(derive(b, -6));
	return `--b-outer:${n.outer};--b-inner:${n.inner};--b-body:${n.body};--b-text:${n.text};`
		+ `--h-outer:${h.outer};--h-inner:${h.inner};--h-body:${h.body};--h-text:${h.text};`
		+ `--p-outer:${p.outer};--p-inner:${p.inner};--p-body:${p.body};--p-text:${p.text};`;
}
// Values the stylesheet needs from the default palette (-fx-base #ececec).
export function modenaRoot() {
	const base = parse('#ececec'), bg = derive(base, 26.4), inner = WHITE;
	const textBoxBorder = ladder(bg, [[BLACK, .1], [derive(bg, -15), .3]]);
	const boxBorder = ladder(base, [[BLACK, .2], [derive(base, -15), .3]]);
	const hl = ladder(bg, [[parse('#ffffff12'), 0], [parse('#ffffff12'), .2], [parse('#ffffff12'), .7], [{ ...WHITE, a: .7 }, .9], [{ ...WHITE, a: .75 }, 1]]);
	return modenaBase('#ececec')
		+ `--fx-background:${css(bg)};--text-box-border:${css(textBoxBorder)};--text-box-border-d:${css(derive(textBoxBorder, -10))};`
		+ `--box-border:${css(boxBorder)};--sb-edge:${css(derive(boxBorder, 30))};--sb-a:${css(derive(base, -3))};--sb-b:${css(derive(base, 5))};`
		+ `--shadow-hl:${css(hl)};--track-a:${css(derive(inner, -7))};--track-c:${css(derive(inner, -3))};--track-d:${css(derive(inner, -9))};`
		+ `--base-m1:${css(derive(base, -1))};--arrow:${css(derive(base, -45))};`
		+ `--thumb-outer:${buttonLayers(base).outer};--thumb-body:linear-gradient(to right,${css(derive(base, 10))},${css(derive(base, -6))});`;
}
export const accentBar = (accent) => {
	const a = parse(accent), d = (p) => css(derive(a, p));
	return `linear-gradient(${d(-7)},${d(0)},${d(-3)},${d(-9)})`;
};
export const deriveCss = (c, p) => css(derive(c, p));

// ---------- nodes ----------
export function el(tag, cls, text) {
	const e = document.createElement(tag);
	if (cls) e.className = cls;
	if (text != null) e.textContent = text;
	return e;
}
const T = new WeakMap();
const tf = (n) => { let t = T.get(n); if (!t) T.set(n, t = { tx: 0, ty: 0, sx: 1, sy: 1, op: 1 }); return t; };
function apply(n) {
	const t = tf(n);
	n.style.transform = (t.tx || t.ty ? `translate(${t.tx}px,${t.ty}px) ` : '') + (t.sx !== 1 || t.sy !== 1 ? `scale(${t.sx},${t.sy})` : '');
}
export const getProp = (n, p) => tf(n)[p];
export function setProp(n, p, v) {
	const t = tf(n);
	t[p] = v;
	if (p === 'op') n.style.opacity = v === 1 ? '' : v; else apply(n);
}

// JavaFX ImageView sizing: fit sizes, with or without keeping the ratio.
export function fitSize(img, fitW, fitH, preserveRatio) {
	if (!img) return [fitW || 0, fitH || 0];
	if (!preserveRatio) return [fitW > 0 ? fitW : img.w, fitH > 0 ? fitH : img.h];
	let s = 1;
	if (fitW > 0 && fitH > 0) s = Math.min(fitW / img.w, fitH / img.h);
	else if (fitW > 0) s = fitW / img.w;
	else if (fitH > 0) s = fitH / img.h;
	return [img.w * s, img.h * s];
}
export class ImageView {
	constructor(image) {
		this.node = el('img', 'fx-image');
		this.node.alt = '';
		this.node.draggable = false;
		this.node.decoding = 'async';
		this.node._view = this;
		this.fitW = 0; this.fitH = 0; this.preserveRatio = false; this.image = null;
		if (image) this.setImage(image);
	}
	setImage(image) { this.image = image; if (image) this.node.src = image.src; this.#size(); }
	getImage() { return this.image; }
	setFitWidth(w) { this.fitW = w; this.#size(); }
	setFitHeight(h) { this.fitH = h; this.#size(); }
	getFitWidth() { return this.fitW; }
	getFitHeight() { return this.fitH; }
	setPreserveRatio(p) { this.preserveRatio = p; this.#size(); }
	#size() {
		const [w, h] = fitSize(this.image, this.fitW, this.fitH, this.preserveRatio);
		this.w = w; this.h = h;
		this.node.style.width = w + 'px';
		this.node.style.height = h + 'px';
	}
}

// ---------- animation (Interpolator + Transition timing, ported) ----------
const clamp = (t) => t < 0 ? 0 : t > 1 ? 1 : t;
export const Interpolator = {
	LINEAR: (t) => t,
	EASE_BOTH: (t) => clamp(t < 0.2 ? 3.125 * t * t : t > 0.8 ? -3.125 * t * t + 6.25 * t - 2.125 : 1.25 * t - 0.125),
	EASE_IN: (t) => clamp(t < 0.2 ? 25 / 9 * t * t : 10 / 9 * t - 1 / 9),
	EASE_OUT: (t) => clamp(t > 0.8 ? -25 / 9 * t * t + 50 / 9 * t - 16 / 9 : 10 / 9 * t),
};
const running = new Set();
let frame = 0, lastNow = 0;
function pulse(now) {
	lastNow = now;
	for (const a of [...running]) a._pulse(now);
	frame = running.size ? requestAnimationFrame(pulse) : 0;
}
const now = () => (frame ? lastNow : performance.now());

class Animation {
	constructor(ms) { this.duration = ms; this.interpolator = Interpolator.EASE_BOTH; this.onFinished = null; this.status = 'STOPPED'; }
	setOnFinished(f) { this.onFinished = f; }
	setInterpolator(i) { this.interpolator = i; }
	setDuration(ms) { this.duration = ms; }
	play() {
		if (this.status === 'RUNNING') return;
		if (!(this.duration > 0)) { this._sync(); this.status = 'STOPPED'; this.onFinished?.({}); return; }
		this._sync();
		this.start = now();
		this.status = 'RUNNING';
		running.add(this);
		this._layer(true);
		if (!frame) { lastNow = this.start; frame = requestAnimationFrame(pulse); }
	}
	playFromStart() { this.stop(); this.play(); }
	stop() { if (this.status === 'RUNNING') { running.delete(this); this.status = 'STOPPED'; this._layer(false); } }
	_pulse(t) {
		const frac = Math.min(1, (t - this.start) / this.duration);
		this.interpolate(this.interpolator(frac));
		if (frac >= 1) { running.delete(this); this.status = 'STOPPED'; this._layer(false); this.onFinished?.({}); }
	}
	_layer(on) {
		const n = this.node;
		if (!n || n.classList.contains('layer')) return;
		n._moving = (n._moving || 0) + (on ? 1 : -1);
		n.style.willChange = n._moving > 0 ? (this instanceof FadeTransition ? 'opacity' : 'transform') : '';
	}
	_sync() {}
	interpolate() {}
}
const NaN_ = Number.NaN;
class PropTransition extends Animation {
	// One JavaFX transition over a node property pair (translate or scale).
	constructor(ms, node, px, py, rest) {
		super(ms); this.node = node; this.px = px; this.py = py; this.rest = rest;
		this.fromX = this.fromY = this.toX = this.toY = NaN_; this.byX = this.byY = 0;
	}
	setNode(n) { this.node = n; }
	setFromX(v) { this.fromX = v; } setFromY(v) { this.fromY = v; }
	setToX(v) { this.toX = v; } setToY(v) { this.toY = v; }
	setByX(v) { this.byX = v; } setByY(v) { this.byY = v; }
	_sync() {
		const axis = (from, to, by, p) => {
			if (Number.isNaN(from) && Number.isNaN(to) && Math.abs(by) < 1e-12) return null;
			const s = Number.isNaN(from) ? getProp(this.node, p) : from;
			return [s, Number.isNaN(to) ? by : to - s];
		};
		this.ax = axis(this.fromX, this.toX, this.byX, this.px);
		this.ay = axis(this.fromY, this.toY, this.byY, this.py);
	}
	interpolate(f) {
		if (this.ax) setProp(this.node, this.px, this.ax[0] + f * this.ax[1]);
		if (this.ay) setProp(this.node, this.py, this.ay[0] + f * this.ay[1]);
	}
}
export class ScaleTransition extends PropTransition { constructor(ms, node) { super(ms, node, 'sx', 'sy', 1); } }
export class TranslateTransition extends PropTransition { constructor(ms, node) { super(ms, node, 'tx', 'ty', 0); } }
export class FadeTransition extends Animation {
	constructor(ms, node) { super(ms); this.node = node; this.from = this.to = NaN_; this.by = 0; }
	setFromValue(v) { this.from = v; } setToValue(v) { this.to = v; }
	setAutoReverse() {}
	_sync() {
		this.s = Number.isNaN(this.from) ? getProp(this.node, 'op') : this.from;
		const end = Number.isNaN(this.to) ? this.s + this.by : this.to;
		this.d = clamp(end) - clamp(this.s); this.s = clamp(this.s);
	}
	interpolate(f) { setProp(this.node, 'op', clamp(this.s + f * this.d)); }
}
export class PauseTransition extends Animation {}
// PathTransition over a polyline (MoveTo + LineTo elements), uniform speed along its length.
export class PathTransition extends Animation {
	constructor() { super(0); this.points = []; this.node = null; }
	setPath(points) { this.points = points; }
	setNode(node) { this.node = node; }
	_sync() {
		this.seg = []; let acc = 0;
		for (let i = 1; i < this.points.length; i++) {
			const [x0, y0] = this.points[i - 1], [x1, y1] = this.points[i];
			const len = Math.hypot(x1 - x0, y1 - y0);
			acc += len; this.seg.push({ x0, y0, x1, y1, len, acc });
		}
		this.total = acc;
		this.pivot = [this.node._view.w / 2, this.node._view.h / 2];
	}
	interpolate(f) {
		if (!this.seg.length) return;
		const part = this.total * clamp(f);
		let s = this.seg.find(q => part <= q.acc) || this.seg[this.seg.length - 1];
		const r = s.len ? (part - (s.acc - s.len)) / s.len : 1;
		setProp(this.node, 'tx', s.x0 + (s.x1 - s.x0) * r - this.pivot[0]);
		setProp(this.node, 'ty', s.y0 + (s.y1 - s.y0) * r - this.pivot[1]);
	}
}
export class SequentialTransition extends Animation {
	constructor(...children) { super(0); this.children = children; }
	play() {
		if (this.status === 'RUNNING') return;
		this.status = 'RUNNING';
		this.index = -1;
		this.#next();
	}
	#next() {
		if (this.status !== 'RUNNING') return;
		this.index++;
		if (this.index >= this.children.length) { this.status = 'STOPPED'; this.onFinished?.({}); return; }
		const child = this.children[this.index];
		const own = child.onFinished;
		child.onFinished = (e) => { child.onFinished = own; own?.(e); this.#next(); };
		child.playFromStart();
	}
	stop() { if (this.status === 'RUNNING') { this.status = 'STOPPED'; this.children[this.index]?.stop(); } }
}

export class IllegalArgumentException extends Error {}

// ---------- windows (Stage + Scene) ----------
const desktop = () => document.getElementById('desktop');
let zTop = 10;
export class Stage {
	constructor({ main = false } = {}) {
		this.main = main;
		this.win = el('section', 'fx-window' + (main ? ' main' : ''));
		this.win.setAttribute('role', 'dialog');
		const bar = el('header', 'fx-titlebar');
		this.titleEl = el('span', 'fx-title');
		const close = el('button', 'fx-close');
		close.type = 'button';
		close.setAttribute('aria-label', main ? 'Close the game' : 'Close');
		close.title = main ? 'Close the game' : 'Close';
		close.innerHTML = '<svg viewBox="0 0 10 10" aria-hidden="true"><path d="M0 0L10 10M10 0L0 10"/></svg>';
		close.addEventListener('click', () => this.close());
		bar.append(this.titleEl, close);
		this.body = el('div', 'fx-scene-host');
		this.win.append(bar, this.body);
		this.win.addEventListener('pointerdown', () => { this.toFront(); activeStage = this; }, true);
		this.#drag(bar);
		this.scene = null;
		this.onClose = null;
	}
	setTitle(t) { this.titleEl.textContent = t; this.win.setAttribute('aria-label', t); if (this.main) document.title = t; }
	setResizable() {}
	sizeToScene() {}
	setScene(scene) {
		this.scene = scene;
		this.body.replaceChildren(scene.node);
		if (this.win.isConnected) this.#layout();
	}
	getScene() { return this.scene; }
	show() {
		if (!this.win.isConnected) {
			this.opener = document.activeElement;  // focus goes back here on close
			desktop().append(this.win);
			this.#layout(true);
			this.toFront();
		} else this.#layout();
		activeStage = this;
		for (const l of this.scene.node.querySelectorAll('.fx-label:not(.wrap)')) ellipsize(l);
		this.scene.focusInitial();
	}
	showAndWait() { this.show(); }
	close() {
		if (this.main) { this.onClose?.(); return; }
		const hadFocus = this.win.contains(document.activeElement);
		this.win.remove();
		if (activeStage === this) activeStage = mainStage;
		if (!hadFocus && document.activeElement !== document.body) return;
		const o = this.opener;
		if (o?.isConnected && !o.disabled && !o.closest('[hidden]')) o.focus({ preventScroll: true });
		else mainStage?.scene?.focusInitial();
	}
	toFront() { this.win.style.zIndex = ++zTop; }
	#layout(place) {
		const s = this.scene;
		s.measure();
		this.win.style.setProperty('--w', s.width + 'px');
		this.win.style.setProperty('--h', s.height + 'px');
		if (this.main) { fitDesktop(); return; }
		if (place) {
			const d = desktop().getBoundingClientRect(), k = scaleOf();
			const w = s.width * k, h = (s.height + TITLE_H) * k;
			this.x = Math.max(0, (d.width - w) / 2);
			this.y = Math.max(0, (d.height - h) / 3);
			this.#place();
		}
	}
	#place() { this.win.style.left = this.x + 'px'; this.win.style.top = this.y + 'px'; }
	#drag(bar) {
		bar.addEventListener('pointerdown', (e) => {
			if (this.main || e.button !== 0 || e.target.closest('.fx-close')) return;
			const sx = e.clientX - this.x, sy = e.clientY - this.y;
			bar.setPointerCapture(e.pointerId);
			const move = (ev) => { this.x = ev.clientX - sx; this.y = Math.max(0, ev.clientY - sy); this.#place(); };
			const up = () => { bar.removeEventListener('pointermove', move); bar.removeEventListener('pointerup', up); };
			bar.addEventListener('pointermove', move);
			bar.addEventListener('pointerup', up);
		});
	}
}
export const TITLE_H = 30;
// Key presses go to the scene of the focused window, as in JavaFX.
let activeStage = null;
addEventListener('keydown', (e) => {
	const s = activeStage?.scene;
	if (!s || !activeStage.win.isConnected) return;
	for (const f of s.keyFilters) f(e);
	if (e.defaultPrevented) return;
	// Escape closes a popup window (How to Play, alerts); the game window itself stays.
	if (e.key === 'Escape' && !activeStage.main) { e.preventDefault(); activeStage.close(); return; }
	const t = document.activeElement;
	if (e.key === 'Enter' && t?.classList.contains('fx-button') && IS_MAC) { e.preventDefault(); return; }
	const dir = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
	if (!dir || !t?.classList.contains('fx-button') || !s.node.contains(t)) return;
	const r = t.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
	let best = null, bestScore = Infinity;
	for (const c of s.node.querySelectorAll('.fx-button:not(:disabled), .fx-textarea, .fx-scroll')) {
		if (c === t) continue;
		const q = c.getBoundingClientRect(), dx = q.left + q.width / 2 - cx, dy = q.top + q.height / 2 - cy;
		const along = dx * dir[0] + dy * dir[1], across = Math.abs(dx * dir[1] - dy * dir[0]);
		if (along <= 0) continue;
		const score = along + 2 * across;
		if (score < bestScore) { bestScore = score; best = c; }
	}
	if (best) { e.preventDefault(); best.focus({ preventScroll: true }); }
});
const IS_MAC = /Mac|iPhone|iPad/.test(navigator.userAgentData?.platform || navigator.platform || '');
let mainStage = null;
export const setMainStage = (s) => { mainStage = s; };
// Scale for the whole desktop: the main window at its scene size, fitted to the viewport.
let currentScale = 1;
export const scaleOf = () => currentScale;
export function fitDesktop() {
	if (!mainStage?.scene) return;
	const d = desktop(), s = mainStage.scene;
	const pad = Math.min(24, d.clientWidth * 0.02);
	const k = Math.min((d.clientWidth - 2 * pad) / s.width, (d.clientHeight - 2 * pad) / (s.height + TITLE_H), 1.6);
	currentScale = k;
	document.documentElement.style.setProperty('--k', k);
	const w = mainStage.win;
	w.style.left = (d.clientWidth - s.width * k) / 2 + 'px';
	w.style.top = (d.clientHeight - (s.height + TITLE_H) * k) / 2 + 'px';
}

export class Scene {
	// width/height omitted: the scene sizes itself to its root's preferred size.
	constructor(root, width, height, { fill = '#ffffff', rootStyle = true } = {}) {
		// JavaFX refuses a root that still has a parent in another scene (Scene.setRoot)
		if (root.parentNode && root.closest('.fx-scene'))
			throw new IllegalArgumentException(root.className + ' is already inside a scene-graph and cannot be set as root');
		this.root = root;
		this.width = width; this.height = height;
		this.node = el('div', 'fx-scene');
		this.node.style.background = fill;
		if (rootStyle) root.classList.add('fx-root');
		this.node.append(root);
		this.cursor = null;
		this.keyFilters = [];
		this.node.tabIndex = -1;
		this.initialFocus = null;
		this.node.addEventListener('contextmenu', (e) => { if (!e.target.closest('textarea')) e.preventDefault(); });
	}
	// The first focusable control gets focus when a scene is shown, as in JavaFX.
	focusInitial() {
		const f = (this.initialFocus?.isConnected && this.initialFocus) || this.root.querySelector('.fx-button') || this.node;
		f.focus({ preventScroll: true });
	}
	measure() {
		if (this.width && this.height) { this.node.style.width = this.width + 'px'; this.node.style.height = this.height + 'px'; return; }
		// sizeToScene: measure the root at its preferred size, off screen
		const probe = el('div', 'fx-measure'), parent = this.node.parentNode;
		probe.append(this.node);
		document.body.append(probe);
		const r = this.root.getBoundingClientRect();
		this.width = Math.ceil(r.width); this.height = Math.ceil(r.height);
		this.node.style.width = this.width + 'px'; this.node.style.height = this.height + 'px';
		probe.remove();
		parent?.append(this.node);
	}
	setCursor(c) { this.cursor = c; this.node.style.cursor = c ? c.css : ''; }
	addKeyFilter(f) { this.keyFilters.push(f); }
}
export class ImageCursor {
	constructor(image) { this.css = `url("${image.src}") 0 0, default`; }
}

// Labeled.textOverrun ELLIPSIS (Utils.computeClippedText): longest prefix that fits, then "...".
const measure = document.createElement('canvas').getContext('2d');
export function ellipsize(l) {
	if (l.textContent !== l._shown) l._full = l.textContent; // the game set new text since
	l.textContent = l._shown = l._full;
	if (l.scrollWidth <= l.clientWidth + 1) return; // 1px: integer rounding of fractional widths
	const cs = getComputedStyle(l);
	measure.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
	const avail = l.clientWidth - measure.measureText('...').width;
	let n = 0;
	while (n < l._full.length && measure.measureText(l._full.slice(0, n + 1)).width <= avail) n++;
	l.textContent = l._shown = avail < 0 ? '' : l._full.slice(0, n) + '...';
}

// ---------- tooltip (JavaFX defaults: 1 s delay, 5 s visible, follows the mouse in) ----------
let tipEl = null;
export function installTooltip(node, text, style) {
	let timer = 0, hideTimer = 0, x = 0, y = 0;
	const hide = () => { clearTimeout(timer); clearTimeout(hideTimer); tipEl?.remove(); };
	const hideLater = () => { clearTimeout(timer); clearTimeout(hideTimer); hideTimer = setTimeout(hide, 200); };
	node.addEventListener('mouseenter', (e) => {
		x = e.clientX; y = e.clientY;
		clearTimeout(timer); clearTimeout(hideTimer);
		timer = setTimeout(() => {
			tipEl ??= el('div', 'fx-tooltip');
			tipEl.textContent = text;
			tipEl.style.cssText = style || '';
			const d = desktop().getBoundingClientRect();
			tipEl.style.left = (x - d.left + 10 * currentScale) + 'px';
			tipEl.style.top = (y - d.top + 7 * currentScale) + 'px';
			desktop().append(tipEl);
			hideTimer = setTimeout(hide, 5000);
		}, 1000);
	});
	node.addEventListener('mousemove', (e) => { x = e.clientX; y = e.clientY; });
	node.addEventListener('mouseleave', hideLater);
	node.addEventListener('pointerdown', hide);
}
