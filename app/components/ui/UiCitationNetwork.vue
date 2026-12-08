<script setup lang="ts">
/**
 * A quiet background that tells the S-index story.
 *
 * - Researchers (person icons) sit at the centre of each cluster.
 * - Their datasets (database icons) orbit them, linked by dashed lines.
 * - Papers (blue dots) cite those datasets; mentions (amber dots) mention them.
 *
 * Every so often a citation or mention travels to a dataset as a streak of
 * light, the dataset glows as it receives credit, and usually that credit
 * flows on to its researcher, which is how their S-index grows.
 */
interface CitationNetworkProps {
  class?: string;
  /** Overall strength, 0–1 */
  maxOpacity?: number;
  /** Average seconds between new citations/mentions */
  pulseInterval?: number;
  datasetColor?: string;
  citationColor?: string;
  mentionColor?: string;
  personColor?: string;
  linkColor?: string;
}

const props = withDefaults(defineProps<CitationNetworkProps>(), {
  citationColor: "#0ea5e9", // sky-500
  datasetColor: "#10b981", // emerald-500
  linkColor: "#a8a29e", // stone-400
  maxOpacity: 0.6,
  mentionColor: "#f59e0b", // amber-500
  personColor: "#8b5cf6", // violet-500
  pulseInterval: 0.9,
});

type NodeKind = "dataset" | "person" | "paper" | "mention";
type EdgeKind = "citation" | "mention" | "author";
type Rgb = [number, number, number];

interface GraphNode {
  kind: NodeKind;
  ax: number; // anchor position
  ay: number;
  x: number;
  y: number;
  phase: number;
  amp: number;
  speed: number;
  credit: number; // incoming citations + mentions
  glow: number;
  glowRgb: Rgb;
}

interface Edge {
  kind: EdgeKind;
  from: number; // source of credit
  to: number; // receiver of credit
}

interface Pulse {
  edge: number;
  t: number; // 0 → 1
  duration: number;
}

const containerRef = ref<HTMLDivElement>();
const canvasRef = ref<HTMLCanvasElement>();

let ctx: CanvasRenderingContext2D | null = null;
let nodes: GraphNode[] = [];
let edges: Edge[] = [];
let creditEdges: number[] = []; // citation + mention edges, which spawn pulses
let authorEdgesOf = new Map<number, number[]>(); // dataset → author edges
let pulses: Pulse[] = [];
let width = 0;
let height = 0;
let elapsed = 0;
let nextPulseIn = 0;
let frameId: number | undefined;
let lastTime = 0;
let inView = false;
let reducedMotion = false;
let resizeObserver: ResizeObserver | undefined;
let intersectionObserver: IntersectionObserver | undefined;

const colors: Record<NodeKind | "link", Rgb> = {
  dataset: [0, 0, 0],
  link: [0, 0, 0],
  mention: [0, 0, 0],
  paper: [0, 0, 0],
  person: [0, 0, 0],
};

/** Colour of the light that travels along each kind of edge */
const pulseColor = (kind: EdgeKind): Rgb =>
  kind === "citation"
    ? colors.paper
    : kind === "mention"
      ? colors.mention
      : colors.dataset;

function toRgb(color: string): Rgb {
  const c = document.createElement("canvas").getContext("2d")!;

  c.fillStyle = color;
  c.fillRect(0, 0, 1, 1);
  const [r, g, b] = c.getImageData(0, 0, 1, 1).data;

  return [r!, g!, b!];
}

const rgba = ([r, g, b]: Rgb, a: number) => `rgba(${r}, ${g}, ${b}, ${a})`;
const rand = (min: number, max: number) => min + Math.random() * (max - min);

/** Dim the centre column where page content sits. */
function edgeFade(x: number) {
  const d = Math.abs(x - width / 2) / (width * 0.38);

  return 0.3 + 0.7 * Math.min(1, d);
}

function buildGraph() {
  nodes = [];
  edges = [];
  pulses = [];
  creditEdges = [];
  authorEdgesOf = new Map();

  const addNode = (x: number, y: number, kind: NodeKind) => {
    const icon = kind === "dataset" || kind === "person";

    nodes.push({
      amp: icon ? rand(6, 10) : rand(8, 16),
      ax: x,
      ay: y,
      credit: 0,
      glow: 0,
      glowRgb: colors.dataset,
      kind,
      phase: rand(0, Math.PI * 2),
      speed: rand(0.35, 0.6),
      x,
      y,
    });

    return nodes.length - 1;
  };

  const addEdge = (from: number, to: number, kind: EdgeKind) => {
    if (from === to) return;
    if (edges.some((e) => e.from === from && e.to === to)) return;

    edges.push({ from, kind, to });
    const i = edges.length - 1;

    if (kind === "author") {
      authorEdgesOf.set(from, [...(authorEdgesOf.get(from) ?? []), i]);
    } else {
      creditEdges.push(i);
      nodes[to]!.credit++;
    }
  };

  // Researchers on a jittered grid: they're the centre of each cluster
  const cell = 340;
  const cols = Math.max(2, Math.round(width / cell));
  const rows = Math.max(2, Math.round(height / cell));
  const people: number[] = [];
  const datasets: number[] = [];

  for (let c = 0; c < cols; c++) {
    for (let r = 0; r < rows; r++) {
      if (Math.random() < 0.25) continue; // leave some gaps

      const x = ((c + 0.5) / cols) * width + rand(-50, 50);
      const y = ((r + 0.5) / rows) * height + rand(-50, 50);

      people.push(addNode(x, y, "person"));
    }
  }

  for (const p of people) {
    const person = nodes[p]!;

    // Each researcher owns a few datasets, spread evenly around them
    const datasetCount = Math.round(rand(2, 4));
    const offset = rand(0, Math.PI * 2);

    for (let i = 0; i < datasetCount; i++) {
      const angle = offset + (i / datasetCount) * Math.PI * 2 + rand(-0.4, 0.4);
      const dist = rand(75, 115);
      const dx = Math.cos(angle);
      const dy = Math.sin(angle);
      const d = addNode(
        person.ax + dx * dist,
        person.ay + dy * dist,
        "dataset",
      );

      datasets.push(d);
      addEdge(d, p, "author");

      // Citations and mentions fan out on the far side of the dataset
      const workCount = Math.round(rand(2, 5));

      for (let j = 0; j < workCount; j++) {
        const spread = angle + rand(-1.1, 1.1);
        const reach = rand(40, 85);
        const isMention = Math.random() < 0.35;
        const w = addNode(
          nodes[d]!.ax + Math.cos(spread) * reach,
          nodes[d]!.ay + Math.sin(spread) * reach,
          isMention ? "mention" : "paper",
        );

        addEdge(w, d, isMention ? "mention" : "citation");
      }
    }
  }

  const nearest = (pool: number[], from: number, k: number) =>
    pool
      .filter((n) => n !== from)
      .map((n) => ({
        dist: Math.hypot(
          nodes[n]!.ax - nodes[from]!.ax,
          nodes[n]!.ay - nodes[from]!.ay,
        ),
        n,
      }))
      .sort((a, b) => a.dist - b.dist)
      .slice(0, k)
      .map((o) => o.n);

  // Cross-links: some works also cite a nearby dataset of another researcher
  nodes.forEach((n, i) => {
    if ((n.kind === "paper" || n.kind === "mention") && Math.random() < 0.12) {
      const [d] = nearest(datasets, i, 3).slice(1 + Math.floor(Math.random() * 2));

      if (d !== undefined) {
        addEdge(i, d, n.kind === "paper" ? "citation" : "mention");
      }
    }
  });

  // A few datasets are co-authored with a neighbouring researcher
  for (const d of datasets) {
    if (Math.random() < 0.15) {
      const [, other] = nearest(people, d, 2);

      if (other !== undefined) addEdge(d, other, "author");
    }
  }
}

/** Icon size for datasets/people, dot radius for papers/mentions */
function size(n: GraphNode) {
  if (n.kind === "person") return 14;
  if (n.kind === "dataset") return 9 + Math.sqrt(n.credit) * 1;

  return 1.8;
}

function drawDatasetIcon(x: number, y: number, s: number) {
  // Database cylinder: top ellipse, sides, a middle seam and a bottom curve
  const w = s / 2;
  const ry = s * 0.16;
  const top = y - s * 0.38;
  const bottom = y + s * 0.38;

  ctx!.beginPath();
  ctx!.ellipse(x, top, w, ry, 0, 0, Math.PI * 2);
  ctx!.moveTo(x - w, top);
  ctx!.lineTo(x - w, bottom);
  ctx!.ellipse(x, bottom, w, ry, 0, Math.PI, 0, true);
  ctx!.lineTo(x + w, top);
  ctx!.moveTo(x - w, y);
  ctx!.ellipse(x, y, w, ry, 0, Math.PI, 0, true);
  ctx!.stroke();
}

function drawPersonIcon(x: number, y: number, s: number) {
  // Head and shoulders
  ctx!.beginPath();
  ctx!.arc(x, y - s * 0.2, s * 0.2, 0, Math.PI * 2);
  ctx!.moveTo(x + s * 0.38, y + s * 0.42);
  ctx!.ellipse(x, y + s * 0.42, s * 0.38, s * 0.3, 0, 0, Math.PI, true);
  ctx!.stroke();
}

function resize() {
  if (!containerRef.value || !canvasRef.value || !ctx) return;

  const dpr = window.devicePixelRatio || 1;
  const prevWidth = width;

  width = containerRef.value.clientWidth;
  height = containerRef.value.clientHeight;
  canvasRef.value.width = width * dpr;
  canvasRef.value.height = height * dpr;
  canvasRef.value.style.width = `${width}px`;
  canvasRef.value.style.height = `${height}px`;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  // Only re-layout when the width changes, so mobile URL-bar height changes
  // don't reshuffle the graph mid-scroll
  if (width !== prevWidth || !nodes.length) buildGraph();
  draw();
}

function spawnPulse(edge: number, duration = rand(1.6, 2.6)) {
  pulses.push({ duration, edge, t: 0 });
}

function step(dt: number) {
  elapsed += dt;

  // Gentle sway around fixed anchors; each node has its own rhythm
  for (const n of nodes) {
    n.x = n.ax + Math.cos(elapsed * n.speed + n.phase) * n.amp;
    n.y = n.ay + Math.sin(elapsed * n.speed * 0.8 + n.phase * 1.3) * n.amp;
    n.glow = Math.max(0, n.glow - dt / 1.8);
  }

  // New citations and mentions
  nextPulseIn -= dt;
  if (nextPulseIn <= 0 && creditEdges.length) {
    spawnPulse(creditEdges[Math.floor(Math.random() * creditEdges.length)]!);
    nextPulseIn = props.pulseInterval * rand(0.5, 1.5);
  }

  const arrived: Pulse[] = [];

  for (const p of pulses) {
    p.t += dt / p.duration;
    if (p.t >= 1) arrived.push(p);
  }
  pulses = pulses.filter((p) => p.t < 1);

  for (const p of arrived) {
    const e = edges[p.edge]!;
    const target = nodes[e.to]!;

    target.glow = 1;
    target.glowRgb = pulseColor(e.kind);

    // Most of the time the dataset's credit flows on to its researcher(s)
    const authors = authorEdgesOf.get(e.to);

    if (e.kind !== "author" && authors?.length && Math.random() < 0.75) {
      spawnPulse(
        authors[Math.floor(Math.random() * authors.length)]!,
        rand(1.2, 1.8),
      );
    }
  }
}

function draw() {
  if (!ctx) return;

  const o = props.maxOpacity;

  ctx.clearRect(0, 0, width, height);

  // Links: thin straight hairlines; authorship is dashed
  ctx.lineWidth = 0.75;
  for (const e of edges) {
    const a = nodes[e.from]!;
    const b = nodes[e.to]!;
    const fade = edgeFade((a.x + b.x) / 2);

    ctx.setLineDash(e.kind === "author" ? [2, 3] : []);
    ctx.strokeStyle = rgba(colors.link, 0.3 * o * fade);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  }
  ctx.setLineDash([]);

  // Pulses: a short streak of light sweeping source → receiver
  ctx.lineWidth = 1.25;
  ctx.lineCap = "round";
  for (const p of pulses) {
    const e = edges[p.edge]!;
    const a = nodes[e.from]!;
    const b = nodes[e.to]!;
    const ease = p.t < 0.5 ? 2 * p.t * p.t : 1 - (-2 * p.t + 2) ** 2 / 2;
    const tail = Math.max(0, ease - 0.35);
    const hx = a.x + (b.x - a.x) * ease;
    const hy = a.y + (b.y - a.y) * ease;
    const tx = a.x + (b.x - a.x) * tail;
    const ty = a.y + (b.y - a.y) * tail;
    // fade in at the start and out at the end of the trip
    const alpha = 0.8 * o * Math.sin(Math.PI * p.t) * edgeFade(hx);
    const grad = ctx.createLinearGradient(tx, ty, hx, hy);
    const rgb = pulseColor(e.kind);

    grad.addColorStop(0, rgba(rgb, 0));
    grad.addColorStop(1, rgba(rgb, alpha));
    ctx.strokeStyle = grad;
    ctx.beginPath();
    ctx.moveTo(tx, ty);
    ctx.lineTo(hx, hy);
    ctx.stroke();
  }
  ctx.lineCap = "butt";

  // Nodes
  for (const n of nodes) {
    const s = size(n);
    const fade = edgeFade(n.x);
    const isIcon = n.kind === "dataset" || n.kind === "person";
    const glowR = isIcon ? s : s + 8;

    // Clear the links behind icons so lines stop at the icon's edge
    if (isIcon) {
      ctx.globalCompositeOperation = "destination-out";
      ctx.beginPath();
      ctx.arc(n.x, n.y, s * 0.75, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalCompositeOperation = "source-over";
    }

    if (n.glow > 0) {
      const g = ctx.createRadialGradient(n.x, n.y, 0, n.x, n.y, glowR);

      g.addColorStop(0, rgba(n.glowRgb, n.glow * 0.35 * o * fade));
      g.addColorStop(1, rgba(n.glowRgb, 0));
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(n.x, n.y, glowR, 0, Math.PI * 2);
      ctx.fill();
    }

    const alpha = (isIcon ? 0.8 : 0.6) * o * fade + n.glow * 0.3 * o;
    const rgb = colors[n.kind];

    if (isIcon) {
      ctx.lineWidth = 1.2;
      ctx.strokeStyle = rgba(rgb, alpha);
      if (n.kind === "dataset") drawDatasetIcon(n.x, n.y, s);
      else drawPersonIcon(n.x, n.y, s);
    } else {
      ctx.fillStyle = rgba(rgb, alpha);
      ctx.beginPath();
      ctx.arc(n.x, n.y, s, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

function loop(time: number) {
  if (!inView) return;

  // Clamp so a backgrounded tab doesn't cause a jump
  const dt = Math.min((time - lastTime) / 1000, 0.1);

  lastTime = time;
  step(dt);
  draw();
  frameId = requestAnimationFrame(loop);
}

function start() {
  if (reducedMotion || frameId !== undefined) return;
  lastTime = performance.now();
  frameId = requestAnimationFrame(loop);
}

function stop() {
  if (frameId !== undefined) cancelAnimationFrame(frameId);
  frameId = undefined;
}

onMounted(() => {
  if (!canvasRef.value || !containerRef.value) return;

  ctx = canvasRef.value.getContext("2d");
  if (!ctx) return;

  reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  colors.dataset = toRgb(props.datasetColor);
  colors.paper = toRgb(props.citationColor);
  colors.mention = toRgb(props.mentionColor);
  colors.person = toRgb(props.personColor);
  colors.link = toRgb(props.linkColor);

  resize();

  resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe(containerRef.value);

  intersectionObserver = new IntersectionObserver(([entry]) => {
    inView = !!entry?.isIntersecting;
    if (inView) start();
    else stop();
  });
  intersectionObserver.observe(containerRef.value);
});

onBeforeUnmount(() => {
  stop();
  resizeObserver?.disconnect();
  intersectionObserver?.disconnect();
});
</script>

<template>
  <div
    ref="containerRef"
    aria-hidden="true"
    :class="cn('pointer-events-none overflow-hidden', props.class)"
  >
    <canvas ref="canvasRef" class="block" />
  </div>
</template>
