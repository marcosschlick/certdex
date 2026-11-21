export interface LiquidGlassConfig {
  edgeIntensity: number;
  rimIntensity: number;
  baseIntensity: number;
  edgeDistance: number;
  rimDistance: number;
  baseDistance: number;
  cornerBoost: number;
  rippleEffect: number;
  blurRadius: number;
  warp: boolean;
}

export type NavigatorLike = {
  userAgent?: string;
  userAgentData?: {
    brands?: ReadonlyArray<{ brand: string }>;
  };
};

type FilterEntry = {
  id: string;
  node: SVGFilterElement;
  refs: number;
};

type SurfaceBinding = {
  currentKey: string | null;
  frameHandle: number;
};

const GLASS_PRESET: LiquidGlassConfig = {
  edgeIntensity: 0.015,
  rimIntensity: 0.028,
  baseIntensity: 0.05,
  edgeDistance: 0.5,
  rimDistance: 1.7,
  baseDistance: 0.2,
  cornerBoost: 0.06,
  rippleEffect: 0.26,
  blurRadius: 2,
  warp: false,
};

const SUPERSAMPLE = 2;
const MAX_MAP_EDGE = 1400;
const BLUR_STD_PER_RADIUS = 0.35;
const RESIZE_DEBOUNCE_MS = 180;
const SVG_NS = "http://www.w3.org/2000/svg";

const filters = new Map<string, FilterEntry>();
let defsSvg: SVGSVGElement | null = null;
let nextFilterId = 0;

export function isLiquidGlassSupported(
  nav: NavigatorLike | undefined = typeof navigator === "undefined"
    ? undefined
    : (navigator as unknown as NavigatorLike),
): boolean {
  if (!nav) return false;
  const brands = nav.userAgentData?.brands;
  if (brands) {
    return brands.some((entry) => /Chromium|Google Chrome|Microsoft Edge/i.test(entry.brand));
  }
  return /Chrome\//.test(nav.userAgent ?? "");
}

export function resolveBorderRadius(computed: string, width: number, height: number): number {
  const minSide = Math.min(width, height);
  if (minSide <= 0) return 0;
  const parsed = Number.parseFloat(computed) || 0;
  const px = computed.trim().endsWith("%") ? (parsed / 100) * minSide : parsed;
  return Math.max(0, Math.min(px, minSide / 2));
}

export function computeFilterMargin(scale: number, blurRadius: number): number {
  return scale / 2 + 3 * blurRadius * BLUR_STD_PER_RADIUS;
}

export function encodeDisplacement(offset: number, scale: number): number {
  const safeScale = Math.max(scale, 1e-4);
  const bias = safeScale * (128 / 255 - 0.5);
  return clampByte(255 * (0.5 + (offset - bias) / safeScale));
}

function clampByte(value: number): number {
  return Math.max(0, Math.min(255, Math.round(value)));
}

function ensureDefs(): SVGSVGElement {
  if (!defsSvg || !defsSvg.isConnected) {
    const svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("width", "0");
    svg.setAttribute("height", "0");
    svg.style.position = "fixed";
    svg.setAttribute("aria-hidden", "true");
    svg.appendChild(document.createElementNS(SVG_NS, "defs"));
    document.body.appendChild(svg);
    defsSvg = svg;
  }
  return defsSvg;
}

function buildDisplacementMap(
  w: number,
  h: number,
  radius: number,
  pageW: number,
  pageH: number,
  cfg: LiquidGlassConfig,
): { mapUrl: string; scale: number } {
  const ss = Math.max(0.25, Math.min(SUPERSAMPLE, MAX_MAP_EDGE / Math.max(w, h)));
  const bw = Math.max(1, Math.round(w * ss));
  const bh = Math.max(1, Math.round(h * ss));
  const r = radius * ss;
  const minDim = Math.min(w, h);
  const dx = new Float32Array(bw * bh);
  const dy = new Float32Array(bw * bh);
  let maxAbs = 0;

  for (let py = 0; py < bh; py++) {
    for (let px = 0; px < bw; px++) {
      const cx = (px + 0.5) / bw;
      const cy = (py + 0.5) / bh;
      const tx = Math.abs(px + 0.5 - bw / 2) - (bw / 2 - r);
      const ty = Math.abs(py + 0.5 - bh / 2) - (bh / 2 - r);
      const outside = Math.hypot(Math.max(tx, 0), Math.max(ty, 0));
      const inside = Math.min(Math.max(tx, ty), 0);
      const distPx = Math.max(-(outside + inside - r), 0) / ss;

      const edgeFall = Math.exp(-distPx * cfg.edgeDistance);
      const rimFall = Math.exp(-distPx * cfg.rimDistance);
      const baseFall = 1 - Math.exp(-distPx * cfg.baseDistance);
      const baseComponent = cfg.warp ? baseFall * cfg.baseIntensity : 0;
      const total = baseComponent + edgeFall * cfg.edgeIntensity + rimFall * cfg.rimIntensity;

      let nx = cx - 0.5;
      let ny = cy - 0.5;
      const len = Math.hypot(nx, ny);
      if (len > 0) {
        nx /= len;
        ny /= len;
      }

      const cornerNorm = Math.max(Math.min(cx, 1 - cx), Math.min(cy, 1 - cy)) * minDim;
      const corner = Math.exp(-cornerNorm * 0.3) * cfg.cornerBoost;
      const ripple = Math.sin((distPx / minDim) * 25) * cfg.rippleEffect * rimFall;

      const fx = (nx * (total + corner) - ny * ripple) * pageW;
      const fy = (ny * (total + corner) + nx * ripple) * pageH;

      const index = py * bw + px;
      dx[index] = fx;
      dy[index] = fy;
      maxAbs = Math.max(maxAbs, Math.abs(fx), Math.abs(fy));
    }
  }

  const scale = Math.max(maxAbs * 2, 1e-4);
  const canvas = document.createElement("canvas");
  canvas.width = bw;
  canvas.height = bh;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    return { mapUrl: "", scale };
  }
  const image = ctx.createImageData(bw, bh);
  const data = image.data;
  for (let i = 0; i < bw * bh; i++) {
    data[i * 4] = encodeDisplacement(dx[i], scale);
    data[i * 4 + 1] = encodeDisplacement(dy[i], scale);
    data[i * 4 + 2] = 128;
    data[i * 4 + 3] = 255;
  }
  ctx.putImageData(image, 0, 0);
  return { mapUrl: canvas.toDataURL("image/png"), scale };
}

function acquireFilter(
  key: string,
  w: number,
  h: number,
  radius: number,
  pageW: number,
  pageH: number,
  cfg: LiquidGlassConfig,
): FilterEntry | null {
  let entry = filters.get(key);
  if (entry && entry.node.isConnected) {
    entry.refs++;
    return entry;
  }
  if (entry) {
    filters.delete(key);
  }
  const { mapUrl, scale } = buildDisplacementMap(w, h, radius, pageW, pageH, cfg);
  if (!mapUrl) return null;

  const id = `liquid-glass-${nextFilterId++}`;
  const filter = document.createElementNS(SVG_NS, "filter");
  filter.setAttribute("id", id);
  const marginPx = computeFilterMargin(scale, cfg.blurRadius);
  const mx = (marginPx / w) * 100;
  const my = (marginPx / h) * 100;
  filter.setAttribute("x", `${-mx}%`);
  filter.setAttribute("y", `${-my}%`);
  filter.setAttribute("width", `${100 + 2 * mx}%`);
  filter.setAttribute("height", `${100 + 2 * my}%`);
  filter.setAttribute("color-interpolation-filters", "sRGB");
  filter.dataset.key = key;

  const feImage = document.createElementNS(SVG_NS, "feImage");
  feImage.setAttribute("href", mapUrl);
  feImage.setAttribute("x", "0");
  feImage.setAttribute("y", "0");
  feImage.setAttribute("width", String(w));
  feImage.setAttribute("height", String(h));
  feImage.setAttribute("preserveAspectRatio", "none");
  feImage.setAttribute("result", "map");

  const feDisplacement = document.createElementNS(SVG_NS, "feDisplacementMap");
  feDisplacement.setAttribute("in", "SourceGraphic");
  feDisplacement.setAttribute("in2", "map");
  feDisplacement.setAttribute("scale", String(scale));
  feDisplacement.setAttribute("xChannelSelector", "R");
  feDisplacement.setAttribute("yChannelSelector", "G");
  feDisplacement.setAttribute("result", "displaced");

  const feBlur = document.createElementNS(SVG_NS, "feGaussianBlur");
  feBlur.setAttribute("in", "displaced");
  feBlur.setAttribute("stdDeviation", String(cfg.blurRadius * BLUR_STD_PER_RADIUS));

  filter.append(feImage, feDisplacement, feBlur);
  ensureDefs().querySelector("defs")?.appendChild(filter);

  entry = { id, node: filter, refs: 1 };
  filters.set(key, entry);
  return entry;
}

function releaseFilter(key: string | null): void {
  if (!key) return;
  const entry = filters.get(key);
  if (entry && --entry.refs <= 0) {
    filters.delete(key);
    entry.node.remove();
  }
}

export function observeLiquidGlass(root: ParentNode): () => void {
  if (typeof window === "undefined" || typeof document === "undefined" || !isLiquidGlassSupported()) {
    return () => {};
  }

  const bindings = new Map<HTMLElement, SurfaceBinding>();
  let resizeTimer: ReturnType<typeof setTimeout> | undefined;

  const rebuildElement = (element: HTMLElement) => {
    const binding = bindings.get(element);
    if (!binding) return;
    const w = Math.round(element.offsetWidth);
    const h = Math.round(element.offsetHeight);
    if (w < 2 || h < 2) return;

    const radius = resolveBorderRadius(getComputedStyle(element).borderTopLeftRadius, w, h);
    const pageW = window.innerWidth;
    const pageH = window.innerHeight;
    const key = [w, h, radius, pageW, pageH].join("|");
    if (key === binding.currentKey) return;

    releaseFilter(binding.currentKey);
    binding.currentKey = null;
    const entry = acquireFilter(key, w, h, radius, pageW, pageH, GLASS_PRESET);
    if (!entry) return;
    binding.currentKey = key;
    element.style.backdropFilter = `url(#${entry.id})`;
  };

  const scheduleRebuild = (element: HTMLElement) => {
    const binding = bindings.get(element);
    if (!binding) return;
    cancelAnimationFrame(binding.frameHandle);
    binding.frameHandle = requestAnimationFrame(() => rebuildElement(element));
  };

  const resizeObserver = new ResizeObserver((entries) => {
    for (const entry of entries) {
      if (entry.target instanceof HTMLElement) {
        scheduleRebuild(entry.target);
      }
    }
  });

  const attach = (element: HTMLElement) => {
    if (bindings.has(element)) return;
    bindings.set(element, { currentKey: null, frameHandle: 0 });
    resizeObserver.observe(element);
    scheduleRebuild(element);
  };

  const detach = (element: HTMLElement) => {
    const binding = bindings.get(element);
    if (!binding) return;
    bindings.delete(element);
    resizeObserver.unobserve(element);
    cancelAnimationFrame(binding.frameHandle);
    releaseFilter(binding.currentKey);
    element.style.removeProperty("backdrop-filter");
  };

  const syncSubtree = (node: Node, present: boolean) => {
    if (!(node instanceof Element)) return;
    if (node instanceof HTMLElement && node.hasAttribute("data-liquid-glass")) {
      if (present) attach(node);
      else detach(node);
    }
    const matches = node.querySelectorAll("[data-liquid-glass]");
    for (const match of matches) {
      if (match instanceof HTMLElement) {
        if (present) attach(match);
        else detach(match);
      }
    }
  };

  for (const element of root.querySelectorAll("[data-liquid-glass]")) {
    if (element instanceof HTMLElement) attach(element);
  }

  const mutationObserver = new MutationObserver((records) => {
    for (const record of records) {
      if (record.type === "attributes" && record.target instanceof HTMLElement) {
        if (record.target.hasAttribute("data-liquid-glass")) {
          attach(record.target);
        } else {
          detach(record.target);
        }
        continue;
      }
      for (const removed of record.removedNodes) {
        syncSubtree(removed, false);
      }
      for (const added of record.addedNodes) {
        syncSubtree(added, true);
      }
    }
  });

  mutationObserver.observe(root, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["data-liquid-glass"],
  });

  const onWindowResize = () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      for (const element of bindings.keys()) {
        scheduleRebuild(element);
      }
    }, RESIZE_DEBOUNCE_MS);
  };

  window.addEventListener("resize", onWindowResize, { passive: true });

  return () => {
    mutationObserver.disconnect();
    resizeObserver.disconnect();
    window.removeEventListener("resize", onWindowResize);
    clearTimeout(resizeTimer);
    for (const element of [...bindings.keys()]) {
      detach(element);
    }
  };
}
