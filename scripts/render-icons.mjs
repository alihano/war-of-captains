// Renders the build-menu cards' pictures from the game's own 3D building models (`npm run icons`):
// public/game/build/<kind>.png, 256×256 with a transparent background, and the first-time guide's quartermaster
// (public/game/guide/quartermaster.png, from the island's own pirate model). Bundles a tiny Three.js page with esbuild
// and shoots each model in headless Chromium (SwiftShader WebGL).
import { createRequire } from "node:module";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const OUT = path.join(ROOT, "public/game/build");
const GUIDE_OUT = path.join(ROOT, "public/game/guide");
const WORK = path.join(ROOT, "node_modules/.cache/woc-icons");
const require = createRequire(path.join(ROOT, "package.json"));
const esbuild = require("esbuild");
const { chromium } = require("@playwright/test");

const KINDS = ["captains_house", "vault", "shipyard", "fishery", "lumber_camp", "training_grounds", "marketplace", "tavern", "port", "house", "well", "watchtower"];

fs.mkdirSync(WORK, { recursive: true });
fs.mkdirSync(OUT, { recursive: true });
fs.mkdirSync(GUIDE_OUT, { recursive: true });
const src = (p) => JSON.stringify(path.join(ROOT, p).replace(/\\/g, "/"));
fs.writeFileSync(
  path.join(WORK, "entry.ts"),
  `import * as THREE from "three";
import * as B from ${src("src/components/game3d/buildings3d.ts")};
import * as P from ${src("src/components/game3d/pirates.ts")};

const SIZE = 256;
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(1);
renderer.setSize(SIZE, SIZE);
renderer.setClearColor(0x000000, 0);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.1;
document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene();
scene.add(new THREE.HemisphereLight("#d4f0ff", "#8a9a5b", 1.35));
const sun = new THREE.DirectionalLight("#fff0d6", 2.6);
sun.position.set(-30, 60, 40);
scene.add(sun);
const solid = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, metalness: 0, flatShading: true, side: THREE.DoubleSide });
const house = { w: 4.6, d: 3.6, floors: 3, stoneLower: true, plaster: "#f3e8d0", roof: "#a8452a", shutter: "#2f5d7a", jetty: true, chimney: true, balcony: true };

function model(kind: string): THREE.Object3D {
  const g = new THREE.Group();
  const add = (b: B.Built, m?: THREE.Matrix4) => {
    const mesh = new THREE.Mesh(b.geometry, solid);
    if (m) mesh.applyMatrix4(m);
    g.add(mesh);
  };
  switch (kind) {
    case "captains_house": add(B.captainsHouse(11)); break;
    case "vault": add(B.keep(12)); break;
    case "tavern": add(B.tavern(13)); break;
    case "well": add(B.well(14)); break;
    case "watchtower": add(B.tower(15, 1.6, 7, { roof: "#b44a2c", flag: true, banner: "#a3282a" })); break;
    case "shipyard": add(B.shipyard(18)); break;
    case "training_grounds": add(B.trainingGrounds(23)); break;
    case "fishery": add(B.fishery(24)); add(B.pier(25, 6, B.FISHERY.jetty.width, 0.4), new THREE.Matrix4().makeTranslation(B.FISHERY.jetty.x, 0, B.FISHERY.jetty.z)); break;
    case "lumber_camp": add(B.lumberCamp(26)); break;
    case "marketplace": add(B.marketplace(27)); break;
    case "port": add(B.pier(44, 9, 2.8, 0.6)); break;
    case "house": add(B.house(100, house)); break;
  }
  return g;
}

(window as any).renderIcon = (kind: string) => {
  const m = model(kind);
  scene.add(m);
  const box = new THREE.Box3().setFromObject(m);
  const centre = box.getCenter(new THREE.Vector3());
  const radius = box.getBoundingSphere(new THREE.Sphere()).radius;
  const cam = new THREE.PerspectiveCamera(30, 1, 0.1, 500);
  const dir = new THREE.Vector3(0.62, 0.62, 0.95).normalize();
  cam.position.copy(centre).addScaledVector(dir, (radius / Math.sin((15 * Math.PI) / 180)) * 0.86);
  cam.lookAt(centre);
  renderer.render(scene, cam);
  const url = renderer.domElement.toDataURL("image/png");
  scene.remove(m);
  return url;
};

// the guide's quartermaster: head and shoulders of a captain-dressed pirate, turned a little towards the viewer
(window as any).renderGuide = () => {
  const p = P.createPirate(7, solid, true);
  P.animatePirate(p, 0.4, "idle");
  p.root.rotation.y = 0.35;
  scene.add(p.root);
  const centre = new THREE.Vector3(0, 1.47, 0);
  const cam = new THREE.PerspectiveCamera(30, 1, 0.05, 50);
  cam.position.copy(centre).addScaledVector(new THREE.Vector3(0.1, 0.16, 1).normalize(), 2.5);
  cam.lookAt(centre);
  renderer.render(scene, cam);
  const url = renderer.domElement.toDataURL("image/png");
  scene.remove(p.root);
  return url;
};
`,
);
await esbuild.build({ entryPoints: [path.join(WORK, "entry.ts")], bundle: true, format: "esm", outfile: path.join(WORK, "bundle.js"), absWorkingDir: ROOT, logLevel: "warning", target: "es2022" });
fs.writeFileSync(path.join(WORK, "index.html"), `<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;background:transparent}</style></head><body><script type="module" src="bundle.js"></script></body></html>`);

const server = http.createServer((req, res) => {
  const name = (req.url ?? "/").split("?")[0] === "/" ? "index.html" : decodeURIComponent(req.url.split("?")[0]).slice(1);
  const file = path.join(WORK, name);
  if (!file.startsWith(WORK) || !fs.existsSync(file)) return res.writeHead(404).end();
  res.writeHead(200, { "content-type": file.endsWith(".js") ? "text/javascript" : "text/html" }).end(fs.readFileSync(file));
});
await new Promise((r) => server.listen(0, r));
const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader"] });
try {
  const page = await browser.newPage({ viewport: { width: 256, height: 256 } });
  page.on("pageerror", (e) => console.log(`[pageerror] ${e.message}`));
  await page.goto(`http://localhost:${server.address().port}/`);
  await page.waitForFunction(() => typeof window.renderIcon === "function");
  for (const kind of KINDS) {
    const url = await page.evaluate((k) => window.renderIcon(k), kind);
    fs.writeFileSync(path.join(OUT, `${kind}.png`), Buffer.from(url.split(",")[1], "base64"));
    console.log(`public/game/build/${kind}.png`);
  }
  const guide = await page.evaluate(() => window.renderGuide());
  fs.writeFileSync(path.join(GUIDE_OUT, "quartermaster.png"), Buffer.from(guide.split(",")[1], "base64"));
  console.log("public/game/guide/quartermaster.png");
} finally {
  await browser.close();
  server.close();
}
