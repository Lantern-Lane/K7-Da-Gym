/**
 * K7 Da Gym — Photorealistic Procedural 3D Loaded Barbell Studio (Three.js CDN)
 * - 100% procedural modeling: rounded/beveled chamfered solids, smooth curved-fillet
 *   LatheGeometry, ExtrudeGeometry gussets/J-cups, TubeGeometry handles & levers
 * - True PBR pipeline: tangent-space normalMaps (Sobel height->normal), roughnessMaps,
 *   clearcoat anodized metals, anisotropic brushed steel, sheen rubber & oiled oak
 * - Architectural tempered smoked glass, beveled optical emblem glass & domed
 *   sapphire sleeve end-caps with physical transmission (refractive on GPU, reflective
 *   translucent fallback on software WebGL)
 * - Studio negative-fill PMREM reflections, 2048px soft PCF shadows & layered AO discs
 * - Custom linear-HDR optical Bokeh Depth-of-Field post-pass (28-tap Vogel disc gather,
 *   dynamic barbell autofocus, ACES Filmic tone mapping & micro-dither)
 * - Choreographed build sequence, collar latch lock, scroll disassembly & inertia drag
 */

import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js";

/* --------------------------------------------------------------------------
   Math, Easing & Software WebGL Guard
   -------------------------------------------------------------------------- */

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function easeOutCubic(t) {
  const x = 1 - clamp01(t);
  return 1 - x * x * x;
}

function easeOutQuart(t) {
  const x = 1 - clamp01(t);
  return 1 - x * x * x * x;
}

function easeOutBack(t) {
  const x = clamp01(t);
  const c1 = 1.38;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
}

function segment(progress, start, end) {
  return clamp01((progress - start) / (end - start));
}

function seededRand(seedInit) {
  let seed = seedInit >>> 0;
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

function detectSoftwareGl() {
  try {
    const probe = document.createElement("canvas");
    const gl = probe.getContext("webgl2") || probe.getContext("webgl");
    if (!gl) return { supported: false, software: true, webgl2: false };
    const isWebGL2 =
      typeof WebGL2RenderingContext !== "undefined" && gl instanceof WebGL2RenderingContext;
    const ext = gl.getExtension("WEBGL_debug_renderer_info");
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const rendererStr = String(gl.getParameter(param) || "");
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    const isSoftware = /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(rendererStr);
    return { supported: true, software: isSoftware, webgl2: isWebGL2 };
  } catch {
    return { supported: false, software: true, webgl2: false };
  }
}

/* --------------------------------------------------------------------------
   Studio PMREM Environment (Strip Softboxes + Negative Fill for Metal Realism)
   -------------------------------------------------------------------------- */

function buildStudioEnvironment(renderer) {
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x0c0d10);

  const addPanel = (color, intensity, w, h, pos, lookAt) => {
    const geo = new THREE.PlaneGeometry(w, h);
    const mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(color).multiplyScalar(intensity),
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(pos[0], pos[1], pos[2]);
    mesh.lookAt(lookAt[0], lookAt[1], lookAt[2]);
    envScene.add(mesh);
  };

  // Razor-crisp overhead architectural strip softboxes (automotive/watch reflections)
  addPanel(0xfff3e0, 5.2, 16, 1.5, [0, 8.6, 2.0], [0, 0.9, 0]);
  addPanel(0xffe6cc, 2.8, 12, 0.85, [0, 7.6, -2.6], [0, 1.1, 0]);
  addPanel(0xfff8f0, 1.8, 2.2, 10, [-5.2, 6.8, 1.2], [0, 1.0, 0]);

  // Cool sculpted right side specular card
  addPanel(0xdce8f8, 3.4, 4.2, 8.5, [9.2, 3.2, 4.2], [0, 1.2, 0]);
  addPanel(0x9fb4cc, 1.6, 3.2, 7.0, [8.6, 2.4, -2.8], [0, 1.1, 0]);

  // Soft warm-neutral left bounce panel
  addPanel(0xc8d2de, 2.1, 4.8, 7.2, [-9.0, 2.8, 3.2], [0, 1.1, 0]);

  // Dark negative-fill flags (creates deep luxury contrast along brushed chrome & glass)
  addPanel(0x050608, 1.0, 6.5, 9.0, [-6.5, 2.2, -3.5], [0, 1.0, 0]);
  addPanel(0x050608, 1.0, 6.0, 4.0, [3.8, 4.8, 5.0], [0, 1.2, 0]);

  // Low front card so bevelled chamfers & glass edges stay legible
  addPanel(0xf3ede4, 1.5, 11, 2.8, [0, 2.1, 9.2], [0, 1.2, 0]);

  // Controlled crimson architectural horizon accent
  addPanel(0xdc2626, 2.85, 9.5, 1.6, [-1.2, 1.4, -7.2], [0, 1.2, 0]);
  addPanel(0x881313, 1.6, 4.5, 3.2, [5.8, 1.1, -6.4], [0, 1.1, 0]);

  // Subtle floor bounce
  addPanel(0x3a342e, 0.9, 18, 18, [0, -5, 0], [0, 0, 0]);

  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const envRT = pmrem.fromScene(envScene, 0.02);

  envScene.traverse((obj) => {
    if (obj.isMesh) {
      obj.geometry.dispose();
      obj.material.dispose();
    }
  });
  pmrem.dispose();

  return envRT;
}

/* --------------------------------------------------------------------------
   Procedural Height -> Tangent-Space Normal Map Converter (Sobel)
   -------------------------------------------------------------------------- */

function heightCanvasToNormalTexture(heightCanvas, strength, maxAniso, repeatX = 1, repeatY = 1) {
  const w = heightCanvas.width;
  const h = heightCanvas.height;
  const hCtx = heightCanvas.getContext("2d");
  const src = hCtx.getImageData(0, 0, w, h).data;

  const outCanvas = document.createElement("canvas");
  outCanvas.width = w;
  outCanvas.height = h;
  const outCtx = outCanvas.getContext("2d");
  const dstImg = outCtx.createImageData(w, h);
  const dst = dstImg.data;

  const sampleH = (x, y) => {
    const cx = ((x % w) + w) % w;
    const cy = ((y % h) + h) % h;
    return src[(cy * w + cx) * 4] / 255;
  };

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const tl = sampleH(x - 1, y - 1);
      const t = sampleH(x, y - 1);
      const tr = sampleH(x + 1, y - 1);
      const l = sampleH(x - 1, y);
      const r = sampleH(x + 1, y);
      const bl = sampleH(x - 1, y + 1);
      const b = sampleH(x, y + 1);
      const br = sampleH(x + 1, y + 1);

      const dx = (tr + 2 * r + br - (tl + 2 * l + bl)) * strength;
      const dy = (bl + 2 * b + br - (tl + 2 * t + tr)) * strength;
      const dz = 1.0;

      const invLen = 1 / Math.sqrt(dx * dx + dy * dy + dz * dz);
      const idx = (y * w + x) * 4;
      dst[idx] = Math.floor((-dx * invLen * 0.5 + 0.5) * 255);
      dst[idx + 1] = Math.floor((-dy * invLen * 0.5 + 0.5) * 255);
      dst[idx + 2] = Math.floor((dz * invLen * 0.5 + 0.5) * 255);
      dst[idx + 3] = 255;
    }
  }
  outCtx.putImageData(dstImg, 0, 0);

  const tex = new THREE.CanvasTexture(outCanvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = maxAniso;
  return tex;
}

/* --------------------------------------------------------------------------
   Procedural PBR Texture Maps (Normal + Roughness + Albedo SRGB)
   -------------------------------------------------------------------------- */

function createPowderCoatMaps(maxAniso) {
  const size = 256;
  const hc = document.createElement("canvas");
  hc.width = size;
  hc.height = size;
  const hctx = hc.getContext("2d");
  const img = hctx.createImageData(size, size);
  const rand = seededRand(8821);

  for (let i = 0; i < img.data.length; i += 4) {
    const v = Math.floor(110 + rand() * 58);
    img.data[i] = v;
    img.data[i + 1] = v;
    img.data[i + 2] = v;
    img.data[i + 3] = 255;
  }
  hctx.putImageData(img, 0, 0);

  // Smooth slight blur for authentic powder-coat orange peel
  const bc = document.createElement("canvas");
  bc.width = size;
  bc.height = size;
  const bctx = bc.getContext("2d");
  bctx.filter = "blur(0.8px)";
  bctx.drawImage(hc, 0, 0);

  const normalMap = heightCanvasToNormalTexture(bc, 0.85, maxAniso, 3, 7);

  // Subtle roughness micro-variation map
  const rc = document.createElement("canvas");
  rc.width = size;
  rc.height = size;
  const rctx = rc.getContext("2d");
  const rimg = rctx.createImageData(size, size);
  const rrand = seededRand(9911);
  for (let i = 0; i < rimg.data.length; i += 4) {
    const v = Math.floor(102 + rrand() * 44);
    rimg.data[i] = v;
    rimg.data[i + 1] = v;
    rimg.data[i + 2] = v;
    rimg.data[i + 3] = 255;
  }
  rctx.putImageData(rimg, 0, 0);
  const roughnessMap = new THREE.CanvasTexture(rc);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(3, 7);
  roughnessMap.anisotropy = maxAniso;

  return { normalMap, roughnessMap };
}

function createKnurlMaps(maxAniso) {
  const size = 256;
  const hc = document.createElement("canvas");
  hc.width = size;
  hc.height = size;
  const ctx = hc.getContext("2d");

  ctx.fillStyle = "#181818";
  ctx.fillRect(0, 0, size, size);

  const step = 16;
  ctx.lineWidth = 4.5;
  ctx.strokeStyle = "#b0b0b0";
  for (let i = -size; i < size * 2; i += step) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + size, size);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(i + size, 0);
    ctx.lineTo(i, size);
    ctx.stroke();
  }

  ctx.lineWidth = 2.0;
  ctx.strokeStyle = "#ffffff";
  for (let i = -size; i < size * 2; i += step) {
    ctx.beginPath();
    ctx.moveTo(i + 0.5, 0);
    ctx.lineTo(i + size + 0.5, size);
    ctx.stroke();
  }

  const normalMap = heightCanvasToNormalTexture(hc, 2.2, maxAniso, 6, 22);
  const roughnessMap = new THREE.CanvasTexture(hc);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(6, 22);
  roughnessMap.anisotropy = maxAniso;

  return { normalMap, roughnessMap };
}

function createBrushedMetalMaps(maxAniso) {
  const size = 256;
  const hc = document.createElement("canvas");
  hc.width = size;
  hc.height = size;
  const ctx = hc.getContext("2d");
  const rand = seededRand(3104);

  ctx.fillStyle = "#888888";
  ctx.fillRect(0, 0, size, size);
  for (let y = 0; y < size; y++) {
    const shade = Math.floor(88 + rand() * 96);
    ctx.fillStyle = `rgb(${shade},${shade},${shade})`;
    ctx.fillRect(0, y, size, 1);
  }

  const normalMap = heightCanvasToNormalTexture(hc, 0.55, maxAniso, 1, 6);
  const roughnessMap = new THREE.CanvasTexture(hc);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(1, 6);
  roughnessMap.anisotropy = maxAniso;

  return { normalMap, roughnessMap };
}

function createRubberDeckTextures(maxAniso) {
  const size = 512;
  const colorCanvas = document.createElement("canvas");
  colorCanvas.width = size;
  colorCanvas.height = size;
  const cctx = colorCanvas.getContext("2d");

  const heightCanvas = document.createElement("canvas");
  heightCanvas.width = size;
  heightCanvas.height = size;
  const hctx = heightCanvas.getContext("2d");

  cctx.fillStyle = "#1c1e23";
  cctx.fillRect(0, 0, size, size);
  hctx.fillStyle = "#6a6a6a";
  hctx.fillRect(0, 0, size, size);

  const rand = seededRand(4219);
  for (let i = 0; i < 8200; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = rand() * 2.1 + 0.5;
    const p = rand();
    if (p > 0.94) {
      cctx.fillStyle = "rgba(195, 36, 36, 0.28)";
    } else if (p > 0.6) {
      cctx.fillStyle = "rgba(245, 240, 232, 0.065)";
    } else {
      cctx.fillStyle = "rgba(0, 0, 0, 0.34)";
    }
    cctx.fillRect(x, y, r, r);

    const hv = Math.floor(60 + rand() * 145);
    hctx.fillStyle = `rgb(${hv},${hv},${hv})`;
    hctx.fillRect(x, y, r, r);
  }

  // Subtle tile seam
  cctx.strokeStyle = "rgba(0, 0, 0, 0.4)";
  cctx.lineWidth = 3;
  cctx.strokeRect(1.5, 1.5, size - 3, size - 3);
  hctx.strokeStyle = "#121212";
  hctx.lineWidth = 3;
  hctx.strokeRect(1.5, 1.5, size - 3, size - 3);

  const map = new THREE.CanvasTexture(colorCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(1.5, 2.2);
  map.anisotropy = maxAniso;

  const normalMap = heightCanvasToNormalTexture(heightCanvas, 1.4, maxAniso, 1.5, 2.2);

  return { map, normalMap };
}

function createDarkOakTextures(maxAniso) {
  const size = 512;
  const c = document.createElement("canvas");
  c.width = size;
  c.height = size;
  const ctx = c.getContext("2d");

  const h = document.createElement("canvas");
  h.width = size;
  h.height = size;
  const hctx = h.getContext("2d");

  const r = document.createElement("canvas");
  r.width = size;
  r.height = size;
  const rctx = r.getContext("2d");

  const rand = seededRand(9907);
  const planks = 6;
  const pw = size / planks;

  for (let p = 0; p < planks; p++) {
    const x0 = p * pw;
    const tone = Math.floor((rand() - 0.5) * 16);
    ctx.fillStyle = `rgb(${74 + tone}, ${53 + Math.floor(tone * 0.72)}, ${39 + Math.floor(tone * 0.5)})`;
    ctx.fillRect(x0, 0, pw, size);

    hctx.fillStyle = "#888888";
    hctx.fillRect(x0, 0, pw, size);

    const roughBase = Math.floor(110 + (rand() - 0.5) * 32);
    rctx.fillStyle = `rgb(${roughBase},${roughBase},${roughBase})`;
    rctx.fillRect(x0, 0, pw, size);

    // Rich cathedral wood grain striations
    for (let s = 0; s < 175; s++) {
      const gx = x0 + rand() * pw;
      const alpha = 0.045 + rand() * 0.095;
      ctx.strokeStyle =
        rand() > 0.44
          ? `rgba(20, 12, 8, ${alpha})`
          : `rgba(148, 114, 86, ${alpha * 0.78})`;
      ctx.lineWidth = 0.7 + rand() * 1.4;
      ctx.beginPath();
      ctx.moveTo(gx, 0);
      for (let y = 0; y <= size; y += 48) {
        ctx.lineTo(gx + Math.sin(y * 0.014 + s * 0.9) * 2.8, y);
      }
      ctx.stroke();

      const hv = Math.floor(96 + rand() * 58);
      hctx.strokeStyle = `rgba(${hv},${hv},${hv},0.42)`;
      hctx.lineWidth = 1;
      hctx.beginPath();
      hctx.moveTo(gx, 0);
      hctx.lineTo(gx, size);
      hctx.stroke();

      const rv = Math.floor(roughBase + (rand() - 0.5) * 44);
      rctx.strokeStyle = `rgba(${rv},${rv},${rv},0.45)`;
      rctx.lineWidth = 1.2;
      rctx.beginPath();
      rctx.moveTo(gx, 0);
      rctx.lineTo(gx, size);
      rctx.stroke();
    }

    // Chamfered plank V-groove seam
    ctx.fillStyle = "rgba(10, 7, 5, 0.85)";
    ctx.fillRect(x0, 0, 2.5, size);
    ctx.fillStyle = "rgba(170, 138, 108, 0.14)";
    ctx.fillRect(x0 + 2.5, 0, 1.5, size);

    hctx.fillStyle = "#181818";
    hctx.fillRect(x0, 0, 2.5, size);
  }

  // Minimalist center crimson inlay stripe
  ctx.fillStyle = "rgba(212, 32, 32, 0.88)";
  ctx.fillRect(size * 0.5 - 3, 0, 6, size);
  ctx.fillStyle = "rgba(245, 243, 239, 0.28)";
  ctx.fillRect(size * 0.5 - 4.5, 0, 1.2, size);
  ctx.fillRect(size * 0.5 + 3.3, 0, 1.2, size);

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = maxAniso;

  const normalMap = heightCanvasToNormalTexture(h, 1.15, maxAniso, 1, 1);

  const roughnessMap = new THREE.CanvasTexture(r);
  roughnessMap.anisotropy = maxAniso;

  return { map, normalMap, roughnessMap };
}

function createArchitecturalConcreteTextures(maxAniso) {
  const size = 512;
  const c = document.createElement("canvas");
  c.width = size;
  c.height = size;
  const ctx = c.getContext("2d");

  const h = document.createElement("canvas");
  h.width = size;
  h.height = size;
  const hctx = h.getContext("2d");

  ctx.fillStyle = "#1b1d22";
  ctx.fillRect(0, 0, size, size);
  hctx.fillStyle = "#808080";
  hctx.fillRect(0, 0, size, size);

  const rand = seededRand(6113);
  // Large subtle tonal troweled concrete blotches
  for (let i = 0; i < 65; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const rad = 28 + rand() * 88;
    const grad = ctx.createRadialGradient(x, y, 0, x, y, rad);
    const light = rand() > 0.5;
    grad.addColorStop(0, light ? "rgba(58, 62, 70, 0.14)" : "rgba(8, 9, 12, 0.18)");
    grad.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = grad;
    ctx.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
  // Fine mineral pitting
  for (let i = 0; i < 4200; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const s = 1 + rand() * 1.8;
    const hv = Math.floor(80 + rand() * 105);
    hctx.fillStyle = `rgb(${hv},${hv},${hv})`;
    hctx.fillRect(x, y, s, s);
    ctx.fillStyle = rand() > 0.5 ? "rgba(255,255,255,0.025)" : "rgba(0,0,0,0.08)";
    ctx.fillRect(x, y, s, s);
  }

  // Architectural formwork reveal joints
  ctx.strokeStyle = "rgba(0,0,0,0.45)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, size * 0.5);
  ctx.lineTo(size, size * 0.5);
  ctx.stroke();

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(3, 1.5);
  map.anisotropy = maxAniso;

  const normalMap = heightCanvasToNormalTexture(h, 0.9, maxAniso, 3, 1.5);
  return { map, normalMap };
}

function createPlateFaceTextures(opts, maxAniso) {
  const size = 512;
  const cx = size / 2;
  const cy = size / 2;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");

  const heightCanvas = document.createElement("canvas");
  heightCanvas.width = size;
  heightCanvas.height = size;
  const hctx = heightCanvas.getContext("2d");

  ctx.fillStyle = opts.baseHex;
  ctx.fillRect(0, 0, size, size);
  hctx.fillStyle = "#7a7a7a";
  hctx.fillRect(0, 0, size, size);

  // Subtle radial spun-finish falloff
  const radGrad = ctx.createRadialGradient(cx, cy, size * 0.05, cx, cy, size * 0.5);
  radGrad.addColorStop(0, "rgba(255,255,255,0.14)");
  radGrad.addColorStop(0.45, "rgba(255,255,255,0.015)");
  radGrad.addColorStop(0.76, "rgba(0,0,0,0.10)");
  radGrad.addColorStop(0.92, "rgba(0,0,0,0.24)");
  radGrad.addColorStop(1, "rgba(0,0,0,0.42)");
  ctx.fillStyle = radGrad;
  ctx.fillRect(0, 0, size, size);

  // Fine lathe concentric grooves
  const rand = seededRand(opts.seed || 701);
  for (let r = size * 0.14; r < size * 0.48; r += 3.0) {
    ctx.strokeStyle = rand() > 0.5 ? "rgba(255,255,255,0.036)" : "rgba(0,0,0,0.068)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();

    const hv = Math.floor(104 + rand() * 52);
    hctx.strokeStyle = `rgb(${hv},${hv},${hv})`;
    hctx.lineWidth = 1.2;
    hctx.beginPath();
    hctx.arc(cx, cy, r, 0, Math.PI * 2);
    hctx.stroke();
  }

  // Calibrated competition lip stripes
  ctx.strokeStyle = opts.ringHex;
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.arc(cx, cy, size * 0.424, 0, Math.PI * 2);
  ctx.stroke();

  hctx.strokeStyle = "#cfcfcf";
  hctx.lineWidth = 8;
  hctx.beginPath();
  hctx.arc(cx, cy, size * 0.424, 0, Math.PI * 2);
  hctx.stroke();

  ctx.strokeStyle = "rgba(245, 243, 239, 0.22)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(cx, cy, size * 0.34, 0, Math.PI * 2);
  ctx.stroke();

  // Crisp embossed lettering
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = '700 62px "Barlow Condensed", Arial, sans-serif';
  ctx.fillStyle = "rgba(0,0,0,0.4)";
  ctx.fillText(opts.label, cx + 1.5, cy - size * 0.25 + 1.5);
  ctx.fillStyle = opts.textHex;
  ctx.fillText(opts.label, cx, cy - size * 0.25);

  hctx.textAlign = "center";
  hctx.textBaseline = "middle";
  hctx.font = '700 62px "Barlow Condensed", Arial, sans-serif';
  hctx.fillStyle = "#f2f2f2";
  hctx.fillText(opts.label, cx, cy - size * 0.25);

  ctx.font = '700 46px "Barlow Condensed", Arial, sans-serif';
  ctx.fillStyle = opts.textHex;
  ctx.fillText("K7", cx, cy + size * 0.25);
  hctx.font = '700 46px "Barlow Condensed", Arial, sans-serif';
  hctx.fillStyle = "#f2f2f2";
  hctx.fillText("K7", cx, cy + size * 0.25);

  // Subtle calibration dashes
  ctx.fillStyle = opts.accentHex;
  ctx.fillRect(cx - size * 0.305, cy - 2.5, 26, 5);
  ctx.fillRect(cx + size * 0.305 - 26, cy - 2.5, 26, 5);

  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = maxAniso;

  const normalMap = heightCanvasToNormalTexture(heightCanvas, 1.35, maxAniso, 1, 1);

  return { map, normalMap };
}

function createCrossbeamEmblemTexture(maxAniso) {
  const w = 512;
  const h = 128;
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d");

  const grad = ctx.createLinearGradient(0, 0, w, h);
  grad.addColorStop(0, "#7f1111");
  grad.addColorStop(0.5, "#b91c1c");
  grad.addColorStop(1, "#6b0d0d");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Fine brushed horizontal grain
  const rand = seededRand(2077);
  for (let y = 0; y < h; y += 2) {
    ctx.fillStyle = rand() > 0.5 ? "rgba(255,255,255,0.035)" : "rgba(0,0,0,0.06)";
    ctx.fillRect(0, y, w, 1);
  }

  ctx.strokeStyle = "rgba(245, 243, 239, 0.36)";
  ctx.lineWidth = 3;
  ctx.strokeRect(10, 10, w - 20, h - 20);

  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#f7f5f0";
  ctx.font = '700 56px "Barlow Condensed", Arial, sans-serif';
  ctx.fillText("K7 DA GYM", w / 2, h / 2 + 2);

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = maxAniso;
  return map;
}

function createBearingRingTexture(maxAniso) {
  const size = 256;
  const cx = size / 2;
  const cy = size / 2;
  const c = document.createElement("canvas");
  c.width = size;
  c.height = size;
  const ctx = c.getContext("2d");

  ctx.fillStyle = "#111216";
  ctx.fillRect(0, 0, size, size);

  ctx.strokeStyle = "#d4af68";
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.arc(cx, cy, 88, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = "#dc2626";
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.arc(cx, cy, 62, 0, Math.PI * 2);
  ctx.stroke();

  // Radial bearing ticks
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    ctx.strokeStyle = i % 4 === 0 ? "#f5f3ef" : "#8b929e";
    ctx.lineWidth = i % 4 === 0 ? 4 : 2;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * 72, cy + Math.sin(a) * 72);
    ctx.lineTo(cx + Math.cos(a) * 98, cy + Math.sin(a) * 98);
    ctx.stroke();
  }

  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#f5f3ef";
  ctx.font = '700 44px "Barlow Condensed", Arial, sans-serif';
  ctx.fillText("K7", cx, cy + 2);

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = maxAniso;
  return map;
}

function createContactShadowTexture() {
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");

  const grad = ctx.createRadialGradient(
    size / 2,
    size / 2,
    size * 0.04,
    size / 2,
    size / 2,
    size * 0.5
  );
  grad.addColorStop(0, "rgba(0, 0, 0, 0.88)");
  grad.addColorStop(0.45, "rgba(0, 0, 0, 0.52)");
  grad.addColorStop(0.75, "rgba(0, 0, 0, 0.18)");
  grad.addColorStop(1, "rgba(0, 0, 0, 0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createDustSpriteTexture() {
  const size = 64;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");

  const grad = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, "rgba(255, 245, 232, 0.92)");
  grad.addColorStop(0.32, "rgba(245, 232, 214, 0.34)");
  grad.addColorStop(1, "rgba(245, 232, 214, 0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/* --------------------------------------------------------------------------
   Procedural Beveled & Subdivided Geometry Builders
   -------------------------------------------------------------------------- */

function safeComputeTangents(geo) {
  if (geo && geo.index && geo.attributes.uv && geo.attributes.normal) {
    try {
      geo.computeTangents();
    } catch {
      // Safe no-op on non-manifold shapes
    }
  }
  return geo;
}

/**
 * Beveled & subdivided rounded rectangular solid using ExtrudeGeometry + smooth arcs.
 * Every structural beam, upright, skid, channel, and glass slab catches real specular bevels.
 */
function buildBeveledBoxGeometry(w, h, d, cornerR = 0.008, bevelSize = 0.006, bevelSegs = 4) {
  const r = Math.min(cornerR, w * 0.22, h * 0.22);
  const hw = Math.max(0.001, w / 2 - bevelSize);
  const hh = Math.max(0.001, h / 2 - bevelSize);
  const effDepth = Math.max(0.002, d - bevelSize * 2);

  const shape = new THREE.Shape();
  shape.moveTo(-hw + r, -hh);
  shape.lineTo(hw - r, -hh);
  shape.quadraticCurveTo(hw, -hh, hw, -hh + r);
  shape.lineTo(hw, hh - r);
  shape.quadraticCurveTo(hw, hh, hw - r, hh);
  shape.lineTo(-hw + r, hh);
  shape.quadraticCurveTo(-hw, hh, -hw, hh - r);
  shape.lineTo(-hw, -hh + r);
  shape.quadraticCurveTo(-hw, -hh, -hw + r, -hh);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: effDepth,
    bevelEnabled: true,
    bevelThickness: bevelSize,
    bevelSize,
    bevelSegments: bevelSegs,
    curveSegments: 8,
  });
  geo.center();
  geo.computeVertexNormals();
  return safeComputeTangents(geo);
}

/**
 * Adds curved fillet subdivision points around a sharp 2D lathe corner.
 */
function addArcPoints(out, cx, cy, r, startAng, endAng, segs) {
  for (let i = 0; i <= segs; i++) {
    const a = startAng + (endAng - startAng) * (i / segs);
    out.push(new THREE.Vector2(cx + Math.cos(a) * r, cy + Math.sin(a) * r));
  }
}

/**
 * High-subdivision curved-fillet Olympic bumper plate (72 radial segments).
 */
function buildBumperPlateGeometry(outerR, innerR, width) {
  const hw = width / 2;
  const lipR = outerR - 0.036;
  const hubR = innerR + 0.068;
  const bevel = Math.min(0.017, width * 0.28);
  const recess = Math.max(0.0055, width * 0.16);

  const pts = [
    new THREE.Vector2(innerR, -hw + recess * 0.35),
    new THREE.Vector2(hubR - 0.004, -hw + recess * 0.35),
    new THREE.Vector2(hubR + 0.012, -hw + recess),
    new THREE.Vector2(lipR - 0.018, -hw + recess),
    new THREE.Vector2(lipR - 0.004, -hw + recess * 0.3),
    new THREE.Vector2(lipR + 0.002, -hw),
  ];

  // Smooth rounded bumper edge fillet (bottom outer rim)
  addArcPoints(pts, outerR - bevel, -hw + bevel, bevel, -Math.PI / 2, 0, 6);
  // Smooth rounded bumper edge fillet (top outer rim)
  addArcPoints(pts, outerR - bevel, hw - bevel, bevel, 0, Math.PI / 2, 6);

  pts.push(
    new THREE.Vector2(lipR + 0.002, hw),
    new THREE.Vector2(lipR - 0.004, hw - recess * 0.3),
    new THREE.Vector2(lipR - 0.018, hw - recess),
    new THREE.Vector2(hubR + 0.012, hw - recess),
    new THREE.Vector2(hubR - 0.004, hw - recess * 0.35),
    new THREE.Vector2(innerR, hw - recess * 0.35),
    new THREE.Vector2(innerR, -hw + recess * 0.35)
  );

  const geo = new THREE.LatheGeometry(pts, 72);
  geo.rotateZ(Math.PI / 2);
  geo.computeVertexNormals();
  return safeComputeTangents(geo);
}

/**
 * Precision-machined stepped Olympic chrome sleeve with micro-bevel grooves.
 */
function buildSleeveGeometry(length) {
  const pts = [new THREE.Vector2(0.0, 0.0), new THREE.Vector2(0.056, 0.0)];
  addArcPoints(pts, 0.055, 0.006, 0.006, -Math.PI / 2, 0, 4);
  pts.push(new THREE.Vector2(0.061, 0.028));
  addArcPoints(pts, 0.055, 0.028, 0.006, 0, Math.PI / 2, 4);
  pts.push(
    new THREE.Vector2(0.0465, 0.036),
    new THREE.Vector2(0.0452, 0.044),
    new THREE.Vector2(0.0452, 0.116),
    new THREE.Vector2(0.0428, 0.122),
    new THREE.Vector2(0.0452, 0.128),
    new THREE.Vector2(0.0452, 0.244),
    new THREE.Vector2(0.0428, 0.25),
    new THREE.Vector2(0.0452, 0.256),
    new THREE.Vector2(0.0452, 0.376),
    new THREE.Vector2(0.0428, 0.382),
    new THREE.Vector2(0.0452, 0.388),
    new THREE.Vector2(0.0452, length - 0.03)
  );
  addArcPoints(pts, 0.033, length - 0.026, 0.012, 0, Math.PI / 2, 6);
  pts.push(new THREE.Vector2(0.0, length - 0.014));

  const geo = new THREE.LatheGeometry(pts, 56);
  geo.rotateZ(-Math.PI / 2);
  geo.computeVertexNormals();
  return safeComputeTangents(geo);
}

/**
 * Domed optical sapphire crystal lens for barbell sleeve end-caps.
 */
function buildDomedLensGeometry(radius, domeHeight) {
  const pts = [];
  const steps = 12;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const ang = t * (Math.PI / 2);
    const r = Math.sin(ang) * radius;
    const y = Math.cos(ang) * domeHeight;
    pts.push(new THREE.Vector2(r, y));
  }
  pts.push(new THREE.Vector2(radius, -0.008));
  pts.push(new THREE.Vector2(0, -0.008));
  const geo = new THREE.LatheGeometry(pts, 44);
  geo.rotateZ(-Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Sculpted heavy-duty beveled J-Cup bracket.
 */
function buildJCupGeometry() {
  const shape = new THREE.Shape();
  shape.moveTo(-0.072, -0.092);
  shape.lineTo(0.018, -0.092);
  shape.quadraticCurveTo(0.026, -0.092, 0.026, -0.084);
  shape.lineTo(0.026, -0.045);
  shape.lineTo(0.116, -0.045);
  shape.quadraticCurveTo(0.128, -0.045, 0.134, -0.032);
  shape.lineTo(0.152, 0.014);
  shape.quadraticCurveTo(0.156, 0.028, 0.142, 0.035);
  shape.lineTo(0.122, 0.038);
  shape.quadraticCurveTo(0.11, 0.038, 0.105, 0.026);
  shape.lineTo(0.09, -0.009);
  shape.lineTo(0.026, -0.009);
  shape.lineTo(0.026, 0.084);
  shape.quadraticCurveTo(0.026, 0.092, 0.018, 0.092);
  shape.lineTo(-0.072, 0.092);
  shape.quadraticCurveTo(-0.08, 0.092, -0.08, 0.084);
  shape.lineTo(-0.08, -0.084);
  shape.quadraticCurveTo(-0.08, -0.092, -0.072, -0.092);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.096,
    bevelEnabled: true,
    bevelThickness: 0.009,
    bevelSize: 0.009,
    bevelSegments: 5,
    curveSegments: 12,
  });
  geo.center();
  geo.computeVertexNormals();
  return safeComputeTangents(geo);
}

/**
 * Chamfered triangular upright base gusset bracket.
 */
function buildGussetGeometry() {
  const s = new THREE.Shape();
  s.moveTo(-0.09, -0.11);
  s.lineTo(0.09, -0.11);
  s.lineTo(0.09, -0.055);
  s.lineTo(0.025, 0.11);
  s.lineTo(-0.045, 0.11);
  s.lineTo(-0.09, -0.04);
  s.closePath();

  const geo = new THREE.ExtrudeGeometry(s, {
    depth: 0.128,
    bevelEnabled: true,
    bevelThickness: 0.008,
    bevelSize: 0.008,
    bevelSegments: 4,
  });
  geo.center();
  geo.rotateY(Math.PI / 2);
  geo.computeVertexNormals();
  return safeComputeTangents(geo);
}

/**
 * Sculpted quick-lock collar split ring with beveled fillets.
 */
function buildCollarRingGeometry() {
  const pts = [new THREE.Vector2(0.0465, -0.029)];
  addArcPoints(pts, 0.062, -0.021, 0.008, -Math.PI / 2, 0, 5);
  pts.push(new THREE.Vector2(0.07, -0.008));
  pts.push(new THREE.Vector2(0.068, -0.004));
  pts.push(new THREE.Vector2(0.068, 0.004));
  pts.push(new THREE.Vector2(0.07, 0.008));
  addArcPoints(pts, 0.062, 0.021, 0.008, 0, Math.PI / 2, 5);
  pts.push(new THREE.Vector2(0.0465, 0.029));
  pts.push(new THREE.Vector2(0.0465, -0.029));

  const geo = new THREE.LatheGeometry(pts, 48);
  geo.rotateZ(Math.PI / 2);
  geo.computeVertexNormals();
  return safeComputeTangents(geo);
}

/**
 * Ergonomic curved cam-lock lever built from CatmullRomCurve3 + TubeGeometry.
 */
function buildCollarLeverGeometry() {
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0.004, 0.0),
    new THREE.Vector3(0, 0.012, 0.032),
    new THREE.Vector3(0, 0.009, 0.068),
    new THREE.Vector3(0, 0.001, 0.095),
  ]);
  const geo = new THREE.TubeGeometry(curve, 18, 0.0115, 14, false);
  geo.computeVertexNormals();
  return geo;
}

/* --------------------------------------------------------------------------
   Optical HDR Bokeh Depth-of-Field Post-Processing Shader (Zero-Dependency)
   -------------------------------------------------------------------------- */

const DOF_VERTEX_SHADER = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

const DOF_FRAGMENT_SHADER = `
  precision highp float;

  uniform sampler2D tColor;
  uniform sampler2D tDepth;
  uniform vec2 uResolution;
  uniform float uNear;
  uniform float uFar;
  uniform float uFocusDist;
  uniform float uFocusRange;
  uniform float uMaxBlur;
  uniform float uExposure;

  varying vec2 vUv;

  float linearizeDepth(float depthSample) {
    float z = depthSample * 2.0 - 1.0;
    return (2.0 * uNear * uFar) / (uFar + uNear - z * (uFar - uNear));
  }

  float computeCoC(float viewDist) {
    float delta = abs(viewDist - uFocusDist);
    float raw = max(0.0, delta - uFocusRange * 0.45) / max(0.01, uFocusRange * 2.35);
    // Slight attenuation for foreground softness so the barbell stays razor-crisp
    float nearBoost = viewDist < uFocusDist ? 0.65 : 1.0;
    return clamp(raw * nearBoost, 0.0, 1.0);
  }

  vec3 acesFilm(vec3 x) {
    const float a = 2.51;
    const float b = 0.03;
    const float c = 2.43;
    const float d = 0.59;
    const float e = 0.14;
    return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
  }

  vec3 linearToSRGB(vec3 col) {
    vec3 lo = col * 12.92;
    vec3 hi = 1.055 * pow(max(col, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055;
    return mix(lo, hi, step(vec3(0.0031308), col));
  }

  void main() {
    vec2 texel = 1.0 / uResolution;
    float centerDepth = linearizeDepth(texture2D(tDepth, vUv).x);
    float centerCoC = computeCoC(centerDepth);

    vec3 centerColor = texture2D(tColor, vUv).rgb;
    float radiusPx = centerCoC * uMaxBlur;

    vec3 accum = centerColor;
    float totalW = 1.0;

    if (radiusPx > 0.35) {
      // 24-tap Golden-Angle Vogel spiral for silky photographic circular bokeh
      const float GOLDEN_ANGLE = 2.39996323;
      for (int i = 1; i <= 24; i++) {
        float fi = float(i);
        float rNorm = sqrt(fi / 24.0);
        float theta = fi * GOLDEN_ANGLE;
        vec2 offset = vec2(cos(theta), sin(theta)) * rNorm * radiusPx * texel;
        vec2 sUv = clamp(vUv + offset, vec2(0.001), vec2(0.999));

        float sDepth = linearizeDepth(texture2D(tDepth, sUv).x);
        float sCoC = computeCoC(sDepth);
        vec3 sCol = texture2D(tColor, sUv).rgb;

        // Protect crisp foreground edges from background bleed
        float depthWeight = sDepth + 0.35 < centerDepth ? smoothstep(0.0, 0.25, sCoC) : 1.0;
        // Subtle bokeh highlight weight (gives bright metallic/glass glints dreamy roundness)
        float luma = dot(sCol, vec3(0.2126, 0.7152, 0.0722));
        float highlightW = 1.0 + smoothstep(0.75, 2.2, luma) * 0.65 * centerCoC;

        float w = depthWeight * highlightW;
        accum += sCol * w;
        totalW += w;
      }
    }

    vec3 hdr = (accum / totalW) * uExposure;

    // Gentle photographic edge vignette
    vec2 centered = vUv - 0.5;
    float vig = 1.0 - smoothstep(0.42, 0.92, dot(centered, centered) * 1.45) * 0.24;
    hdr *= vig;

    vec3 mapped = linearToSRGB(acesFilm(hdr));

    // Subtle 8-bit dither prevents charcoal gradient banding
    float dither = (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0;
    gl_FragColor = vec4(clamp(mapped + dither, 0.0, 1.0), 1.0);
  }
`;

function createDepthOfFieldPipeline(width, height, pixelRatio, camera) {
  const rtW = Math.max(1, Math.floor(width * pixelRatio));
  const rtH = Math.max(1, Math.floor(height * pixelRatio));

  const depthTexture = new THREE.DepthTexture(rtW, rtH);
  depthTexture.format = THREE.DepthFormat;
  depthTexture.type = THREE.UnsignedIntType;

  const sceneRT = new THREE.WebGLRenderTarget(rtW, rtH, {
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    type: THREE.HalfFloatType,
    depthBuffer: true,
    depthTexture,
    samples: 0,
  });

  const postScene = new THREE.Scene();
  const postCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  const dofMat = new THREE.ShaderMaterial({
    vertexShader: DOF_VERTEX_SHADER,
    fragmentShader: DOF_FRAGMENT_SHADER,
    uniforms: {
      tColor: { value: sceneRT.texture },
      tDepth: { value: depthTexture },
      uResolution: { value: new THREE.Vector2(rtW, rtH) },
      uNear: { value: camera.near },
      uFar: { value: camera.far },
      uFocusDist: { value: 7.4 },
      uFocusRange: { value: 2.1 },
      uMaxBlur: { value: 6.2 },
      uExposure: { value: 1.16 },
    },
    depthTest: false,
    depthWrite: false,
  });

  const quadGeo = new THREE.PlaneGeometry(2, 2);
  const quad = new THREE.Mesh(quadGeo, dofMat);
  postScene.add(quad);

  return {
    sceneRT,
    depthTexture,
    postScene,
    postCamera,
    dofMat,
    quadGeo,
    setSize(w, h, pr) {
      const nw = Math.max(1, Math.floor(w * pr));
      const nh = Math.max(1, Math.floor(h * pr));
      sceneRT.setSize(nw, nh);
      dofMat.uniforms.uResolution.value.set(nw, nh);
    },
    render(renderer, scene, cam, focusDist) {
      dofMat.uniforms.uNear.value = cam.near;
      dofMat.uniforms.uFar.value = cam.far;
      dofMat.uniforms.uFocusDist.value = focusDist;

      renderer.setRenderTarget(sceneRT);
      renderer.render(scene, cam);
      renderer.setRenderTarget(null);
      renderer.render(postScene, postCamera);
    },
    dispose() {
      sceneRT.dispose();
      depthTexture.dispose();
      dofMat.dispose();
      quadGeo.dispose();
    },
  };
}

/* --------------------------------------------------------------------------
   Main Controller
   -------------------------------------------------------------------------- */

export function initBarbellScene(container, fallbackEl) {
  if (!container) return null;

  const glInfo = detectSoftwareGl();
  const reducedMotionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
  let isReducedMotion = reducedMotionQuery.matches;

  const showFallback = () => {
    container.style.display = "none";
    if (fallbackEl) fallbackEl.hidden = false;
    container.dataset.sceneState = "fallback";
    document.body.dataset.sceneState = "fallback";
  };

  if (!glInfo.supported) {
    showFallback();
    return { setScrollProgress() {}, destroy() {} };
  }

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({
      antialias: !glInfo.software,
      alpha: false,
      powerPreference: "high-performance",
    });
  } catch {
    showFallback();
    return { setScrollProgress() {}, destroy() {} };
  }

  const isSoftwareGl = glInfo.software;
  // Use custom HDR Bokeh DOF on real GPUs with WebGL2 float targets
  const useDofPipeline = !isSoftwareGl && glInfo.webgl2;
  const useTransmission = !isSoftwareGl;

  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.16;
  renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = !isSoftwareGl;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.setClearColor(0x0d0e11, 1);

  container.appendChild(renderer.domElement);
  renderer.domElement.setAttribute("role", "presentation");

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0d0e11);
  scene.fog = new THREE.FogExp2(0x0d0e11, 0.068);

  const envRT = buildStudioEnvironment(renderer);
  scene.environment = envRT.texture;
  const maxAniso = renderer.capabilities.getMaxAnisotropy();

  const camera = new THREE.PerspectiveCamera(34, 1, 0.25, 45);

  /* ------------------------------------------------------------------------
     Studio Soft-Shadow Lighting Rig
     ------------------------------------------------------------------------ */

  const hemiLight = new THREE.HemisphereLight(0xdad4c8, 0x24201c, 1.2);
  scene.add(hemiLight);

  const keyLight = new THREE.DirectionalLight(0xfff1dc, 3.05);
  keyLight.position.set(4.6, 7.6, 5.4);
  if (!isSoftwareGl) {
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(2048, 2048);
    keyLight.shadow.camera.near = 2;
    keyLight.shadow.camera.far = 22;
    const d = 3.6;
    keyLight.shadow.camera.left = -d;
    keyLight.shadow.camera.right = d;
    keyLight.shadow.camera.top = d;
    keyLight.shadow.camera.bottom = -d;
    keyLight.shadow.bias = -0.00035;
    keyLight.shadow.normalBias = 0.028;
    keyLight.shadow.radius = 4.6; // Wide realistic softbox penumbra
  }
  scene.add(keyLight);

  const fillLight = new THREE.DirectionalLight(0xb5c8e2, 1.5);
  fillLight.position.set(-5.6, 3.6, 4.4);
  scene.add(fillLight);

  const rimLight = new THREE.DirectionalLight(0xef4444, 2.25);
  rimLight.position.set(-1.6, 3.1, -5.8);
  scene.add(rimLight);

  const warmCoveLight = new THREE.PointLight(0xffe0bc, 3.8, 8.2, 2);
  warmCoveLight.position.set(0.3, 3.05, 0.75);
  scene.add(warmCoveLight);

  const crimsonBackWash = new THREE.PointLight(0xdc2626, 1.85, 6.2, 2);
  crimsonBackWash.position.set(0, 0.55, -1.85);
  scene.add(crimsonBackWash);

  /* ------------------------------------------------------------------------
     PBR Material Library
     ------------------------------------------------------------------------ */

  const disposables = { geometries: [], materials: [], textures: [] };
  const trackGeo = (g) => (disposables.geometries.push(g), g);
  const trackMat = (m) => (disposables.materials.push(m), m);
  const trackTex = (t) => (disposables.textures.push(t), t);

  const powder = createPowderCoatMaps(maxAniso);
  trackTex(powder.normalMap);
  trackTex(powder.roughnessMap);

  const knurl = createKnurlMaps(maxAniso);
  trackTex(knurl.normalMap);
  trackTex(knurl.roughnessMap);

  const brushed = createBrushedMetalMaps(maxAniso);
  trackTex(brushed.normalMap);
  trackTex(brushed.roughnessMap);

  const rubberTex = createRubberDeckTextures(maxAniso);
  trackTex(rubberTex.map);
  trackTex(rubberTex.normalMap);

  const oakTex = createDarkOakTextures(maxAniso);
  trackTex(oakTex.map);
  trackTex(oakTex.normalMap);
  trackTex(oakTex.roughnessMap);

  const concreteTex = createArchitecturalConcreteTextures(maxAniso);
  trackTex(concreteTex.map);
  trackTex(concreteTex.normalMap);

  const emblemMap = trackTex(createCrossbeamEmblemTexture(maxAniso));
  const bearingMap = trackTex(createBearingRingTexture(maxAniso));
  const shadowTex = trackTex(createContactShadowTexture());
  const dustTex = trackTex(createDustSpriteTexture());

  const matRackSteel = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0x3f4653,
      metalness: 0.64,
      roughness: 0.44,
      normalMap: powder.normalMap,
      normalScale: new THREE.Vector2(0.55, 0.55),
      roughnessMap: powder.roughnessMap,
      clearcoat: 0.14,
      clearcoatRoughness: 0.42,
    })
  );

  const matRackTrim = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0x626b7b,
      metalness: 0.84,
      roughness: 0.28,
      normalMap: brushed.normalMap,
      normalScale: new THREE.Vector2(0.42, 0.42),
      roughnessMap: brushed.roughnessMap,
      anisotropy: 0.65,
      clearcoat: 0.18,
      clearcoatRoughness: 0.28,
    })
  );

  const matRedAnodized = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0xc81e1e,
      metalness: 0.72,
      roughness: 0.22,
      normalMap: brushed.normalMap,
      normalScale: new THREE.Vector2(0.18, 0.18),
      anisotropy: 0.55,
      clearcoat: 0.88,
      clearcoatRoughness: 0.12,
    })
  );

  const matEmblemPrint = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      map: emblemMap,
      metalness: 0.52,
      roughness: 0.28,
      clearcoat: 0.35,
      clearcoatRoughness: 0.25,
    })
  );

  const matUhmwPad = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0x131417,
      metalness: 0.04,
      roughness: 0.86,
      sheen: 0.2,
      sheenRoughness: 0.78,
      sheenColor: new THREE.Color(0x3a3d46),
    })
  );

  const matKnurledSteel = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0xc6ccd6,
      metalness: 0.94,
      roughness: 0.44,
      normalMap: knurl.normalMap,
      normalScale: new THREE.Vector2(1.15, 1.15),
      roughnessMap: knurl.roughnessMap,
    })
  );

  const matChrome = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0xe2e6ee,
      metalness: 0.98,
      roughness: 0.13,
      normalMap: brushed.normalMap,
      normalScale: new THREE.Vector2(0.15, 0.15),
      roughnessMap: brushed.roughnessMap,
      anisotropy: 0.82,
      clearcoat: 0.26,
      clearcoatRoughness: 0.12,
    })
  );

  const matBrass = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0xd6b36e,
      metalness: 0.95,
      roughness: 0.22,
      normalMap: brushed.normalMap,
      normalScale: new THREE.Vector2(0.22, 0.22),
      anisotropy: 0.72,
    })
  );

  const matBolt = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0xb0b8c5,
      metalness: 0.94,
      roughness: 0.2,
    })
  );

  const matHoleDark = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x07080a,
      metalness: 0.06,
      roughness: 0.95,
    })
  );

  const matRubber = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      map: rubberTex.map,
      normalMap: rubberTex.normalMap,
      normalScale: new THREE.Vector2(0.95, 0.95),
      roughness: 0.9,
      metalness: 0.04,
      sheen: 0.28,
      sheenRoughness: 0.85,
      sheenColor: new THREE.Color(0x464a55),
    })
  );

  const matOak = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      map: oakTex.map,
      normalMap: oakTex.normalMap,
      normalScale: new THREE.Vector2(0.75, 0.75),
      roughnessMap: oakTex.roughnessMap,
      roughness: 0.5,
      metalness: 0.04,
      clearcoat: 0.34,
      clearcoatRoughness: 0.32,
    })
  );

  const matWallConcrete = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: concreteTex.map,
      normalMap: concreteTex.normalMap,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughness: 0.88,
      metalness: 0.08,
    })
  );

  // Architectural Smoked Tempered Glass (transmissive refractive on GPU)
  const matSmokedGlass = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: useTransmission ? 0xd9e4ee : 0x566475,
      metalness: 0.0,
      roughness: 0.065,
      transmission: useTransmission ? 0.92 : 0,
      transparent: !useTransmission,
      opacity: useTransmission ? 1.0 : 0.28,
      ior: 1.52,
      thickness: 0.14,
      attenuationColor: new THREE.Color(0x7c8f9f),
      attenuationDistance: 1.4,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      envMapIntensity: 1.65,
      depthWrite: useTransmission,
    })
  );

  // Clear Optical Sapphire Lens Glass (emblem shield & barbell end-caps)
  const matOpticalGlass = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0xf4f8fc,
      metalness: 0.0,
      roughness: 0.025,
      transmission: useTransmission ? 0.96 : 0,
      transparent: !useTransmission,
      opacity: useTransmission ? 1.0 : 0.24,
      ior: 1.68,
      thickness: 0.055,
      attenuationColor: new THREE.Color(0xdbe8f5),
      attenuationDistance: 0.85,
      clearcoat: 1.0,
      clearcoatRoughness: 0.02,
      envMapIntensity: 2.0,
      depthWrite: useTransmission,
    })
  );

  // Frosted Diffuser Glass Lens over the recessed warm cove bar
  const matFrostedGlass = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0xffe8cc,
      emissive: 0xffd5a2,
      emissiveIntensity: 1.35,
      metalness: 0.0,
      roughness: 0.44,
      transmission: useTransmission ? 0.72 : 0,
      transparent: !useTransmission,
      opacity: useTransmission ? 1.0 : 0.82,
      ior: 1.49,
      thickness: 0.06,
      clearcoat: 0.35,
      clearcoatRoughness: 0.35,
    })
  );

  const matBearingDisc = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      map: bearingMap,
      metalness: 0.82,
      roughness: 0.24,
    })
  );

  const matRedWashStrip = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xb91c1c,
    })
  );

  /* ------------------------------------------------------------------------
     Architectural Studio Room & Smoked-Glass Partition Wings
     ------------------------------------------------------------------------ */

  const heroRoot = new THREE.Group();
  scene.add(heroRoot);

  const studioFloorGeo = trackGeo(new THREE.PlaneGeometry(46, 46));
  const studioFloorMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x111215,
      normalMap: concreteTex.normalMap,
      normalScale: new THREE.Vector2(0.32, 0.32),
      roughness: 0.76,
      metalness: 0.14,
    })
  );
  const studioFloor = new THREE.Mesh(studioFloorGeo, studioFloorMat);
  studioFloor.rotation.x = -Math.PI / 2;
  studioFloor.receiveShadow = true;
  heroRoot.add(studioFloor);

  // Concrete acoustic wall + beveled steel slats + flanking smoked glass wings
  const backdropGroup = new THREE.Group();
  const backWallGeo = trackGeo(buildBeveledBoxGeometry(4.9, 5.2, 0.2, 0.02, 0.015, 3));
  const backWall = new THREE.Mesh(backWallGeo, matWallConcrete);
  backWall.position.set(0, 2.6, -2.28);
  backWall.receiveShadow = true;
  backdropGroup.add(backWall);

  // Subtle vertical acoustic slats (beveled steel)
  const slatGeo = trackGeo(buildBeveledBoxGeometry(0.115, 4.92, 0.088, 0.012, 0.009, 3));
  const slatCount = 13;
  const slats = new THREE.InstancedMesh(slatGeo, matRackSteel, slatCount);
  const dummyObj = new THREE.Object3D();
  for (let i = 0; i < slatCount; i++) {
    const x = -2.16 + i * (4.32 / (slatCount - 1));
    dummyObj.position.set(x, 2.48, -2.14);
    dummyObj.updateMatrix();
    slats.setMatrixAt(i, dummyObj.matrix);
  }
  slats.instanceMatrix.needsUpdate = true;
  slats.computeBoundingSphere();
  slats.receiveShadow = true;
  backdropGroup.add(slats);

  // Flanking Smoked Tempered Glass Studio Partitions (refracts wall & red edge light)
  const glassPaneGeo = trackGeo(buildBeveledBoxGeometry(2.05, 4.55, 0.048, 0.018, 0.008, 3));
  const frameVertGeo = trackGeo(buildBeveledBoxGeometry(0.068, 4.72, 0.095, 0.01, 0.007, 3));
  const frameHorizGeo = trackGeo(buildBeveledBoxGeometry(2.18, 0.068, 0.095, 0.01, 0.007, 3));
  const clampGeo = trackGeo(new THREE.CylinderGeometry(0.024, 0.024, 0.08, 24));
  clampGeo.rotateX(Math.PI / 2);

  [-1, 1].forEach((side) => {
    const wing = new THREE.Group();
    const pane = new THREE.Mesh(glassPaneGeo, matSmokedGlass);
    pane.position.set(0, 2.38, 0);
    pane.renderOrder = 2;
    wing.add(pane);

    const fIn = new THREE.Mesh(frameVertGeo, matRackTrim);
    fIn.position.set(-side * 1.06, 2.38, 0);
    const fOut = new THREE.Mesh(frameVertGeo, matRackTrim);
    fOut.position.set(side * 1.06, 2.38, 0);
    const fTop = new THREE.Mesh(frameHorizGeo, matRackTrim);
    fTop.position.set(0, 4.7, 0);
    const fBot = new THREE.Mesh(frameHorizGeo, matRackTrim);
    fBot.position.set(0, 0.06, 0);
    wing.add(fIn, fOut, fTop, fBot);

    // Machined stainless spider-clamp standoffs
    [
      [-0.86, 0.65],
      [0.86, 0.65],
      [-0.86, 4.15],
      [0.86, 4.15],
    ].forEach(([cx, cy]) => {
      const sp = new THREE.Mesh(clampGeo, matChrome);
      sp.position.set(cx, cy, 0.01);
      wing.add(sp);
    });

    // Recessed vertical crimson edge-lit accent behind glass (shows gorgeous refraction!)
    const glowBarGeo = trackGeo(buildBeveledBoxGeometry(0.026, 3.8, 0.024, 0.006, 0.004, 2));
    const glowBar = new THREE.Mesh(glowBarGeo, matRedWashStrip);
    glowBar.position.set(-side * 0.62, 2.25, -0.32);
    wing.add(glowBar);

    wing.position.set(side * 3.55, 0, -1.96);
    wing.rotation.y = -side * 0.14;
    backdropGroup.add(wing);
  });

  // Recessed warm cove fixture + frosted glass diffuser lens (framed cleanly above rack)
  const coveHousingGeo = trackGeo(buildBeveledBoxGeometry(4.45, 0.088, 0.1, 0.012, 0.007, 3));
  const coveHousing = new THREE.Mesh(coveHousingGeo, matRackTrim);
  coveHousing.position.set(0, 3.36, -2.06);
  backdropGroup.add(coveHousing);

  const coveLensGeo = trackGeo(buildBeveledBoxGeometry(4.26, 0.044, 0.064, 0.012, 0.006, 3));
  const coveLens = new THREE.Mesh(coveLensGeo, matFrostedGlass);
  coveLens.position.set(0, 3.36, -2.02);
  backdropGroup.add(coveLens);

  const wallRedGeo = trackGeo(buildBeveledBoxGeometry(4.1, 0.024, 0.032, 0.005, 0.004, 2));
  const wallRedLine = new THREE.Mesh(wallRedGeo, matRedWashStrip);
  wallRedLine.position.set(0, 0.17, -2.09);
  backdropGroup.add(wallRedLine);

  heroRoot.add(backdropGroup);

  /* ------------------------------------------------------------------------
     Boutique Beveled Oak & Vulcanized-Rubber Lifting Platform
     ------------------------------------------------------------------------ */

  const platformGroup = new THREE.Group();
  const PLAT_H = 0.074;

  const sideRubberGeo = trackGeo(buildBeveledBoxGeometry(1.12, PLAT_H, 2.38, 0.014, 0.006, 3));
  const rubL = new THREE.Mesh(sideRubberGeo, matRubber);
  rubL.position.set(-1.38, PLAT_H / 2, 0);
  rubL.receiveShadow = true;
  rubL.castShadow = true;
  const rubR = new THREE.Mesh(sideRubberGeo, matRubber);
  rubR.position.set(1.38, PLAT_H / 2, 0);
  rubR.receiveShadow = true;
  rubR.castShadow = true;
  platformGroup.add(rubL, rubR);

  const oakCenterGeo = trackGeo(
    buildBeveledBoxGeometry(1.62, 2.38, PLAT_H + 0.003, 0.012, 0.005, 3)
  );
  oakCenterGeo.rotateX(-Math.PI / 2);
  // Normalize top/bottom plank UVs to [0, 1] so the 6 planks & center crimson stripe stay dead-center
  {
    const posAttr = oakCenterGeo.attributes.position;
    const uvAttr = oakCenterGeo.attributes.uv;
    for (let i = 0; i < posAttr.count; i++) {
      const px = posAttr.getX(i);
      const pz = posAttr.getZ(i);
      uvAttr.setXY(i, (px + 0.81) / 1.62, (pz + 1.19) / 2.38);
    }
    uvAttr.needsUpdate = true;
  }
  const oakDeck = new THREE.Mesh(oakCenterGeo, matOak);
  oakDeck.position.set(0, (PLAT_H + 0.003) / 2, 0);
  oakDeck.receiveShadow = true;
  platformGroup.add(oakDeck);

  // Beveled brushed steel perimeter edging + brass corner rivets
  const trimFBGeo = trackGeo(buildBeveledBoxGeometry(3.98, PLAT_H + 0.009, 0.062, 0.01, 0.007, 4));
  const trimF = new THREE.Mesh(trimFBGeo, matRackTrim);
  trimF.position.set(0, PLAT_H / 2, 1.2);
  trimF.receiveShadow = true;
  const trimB = new THREE.Mesh(trimFBGeo, matRackTrim);
  trimB.position.set(0, PLAT_H / 2, -1.2);
  trimB.receiveShadow = true;
  platformGroup.add(trimF, trimB);

  const trimLRGeo = trackGeo(buildBeveledBoxGeometry(0.062, PLAT_H + 0.009, 2.46, 0.01, 0.007, 4));
  const trimL = new THREE.Mesh(trimLRGeo, matRackTrim);
  trimL.position.set(-1.96, PLAT_H / 2, 0);
  const trimR = new THREE.Mesh(trimLRGeo, matRackTrim);
  trimR.position.set(1.96, PLAT_H / 2, 0);
  platformGroup.add(trimL, trimR);

  const cornerBoltGeo = trackGeo(new THREE.CylinderGeometry(0.012, 0.012, 0.016, 6));
  [
    [-1.95, 1.19],
    [1.95, 1.19],
    [-1.95, -1.19],
    [1.95, -1.19],
  ].forEach(([bx, bz]) => {
    const cb = new THREE.Mesh(cornerBoltGeo, matBrass);
    cb.position.set(bx, PLAT_H + 0.008, bz);
    platformGroup.add(cb);
  });

  const redEdgeGeo = trackGeo(buildBeveledBoxGeometry(1.62, 0.013, 0.032, 0.005, 0.003, 2));
  const redEdgeF = new THREE.Mesh(redEdgeGeo, matRedAnodized);
  redEdgeF.position.set(0, PLAT_H + 0.007, 1.15);
  platformGroup.add(redEdgeF);

  heroRoot.add(platformGroup);

  // Layered AO Contact Shadows (grounds rack & deck softly onto studio floor)
  const contactMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    })
  );
  const deckShadow = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(4.5, 2.55)), contactMat);
  deckShadow.rotation.x = -Math.PI / 2;
  deckShadow.position.y = PLAT_H + 0.008;
  heroRoot.add(deckShadow);

  const floorAoShadow = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(6.2, 3.8)),
    trackMat(
      new THREE.MeshBasicMaterial({
        map: shadowTex,
        transparent: true,
        opacity: 0.62,
        depthWrite: false,
      })
    )
  );
  floorAoShadow.rotation.x = -Math.PI / 2;
  floorAoShadow.position.y = 0.004;
  heroRoot.add(floorAoShadow);

  /* ------------------------------------------------------------------------
     Beveled Heavy-Duty Half-Rack Assembly
     ------------------------------------------------------------------------ */

  const FLOOR_Y = PLAT_H;
  const RACK_HALF_X = 0.79;
  const UPRIGHT_H = 2.54;
  const UPRIGHT_Z = -0.22;
  const BAR_Y = FLOOR_Y + 1.46;
  const BAR_Z = UPRIGHT_Z + 0.24;

  const skidGeo = trackGeo(buildBeveledBoxGeometry(0.148, 0.098, 1.42, 0.014, 0.009, 4));
  const skidCapGeo = trackGeo(buildBeveledBoxGeometry(0.172, 0.044, 0.132, 0.01, 0.007, 4));
  const anchorBoltGeo = trackGeo(new THREE.CylinderGeometry(0.013, 0.013, 0.026, 6));
  const washerGeo = trackGeo(new THREE.CylinderGeometry(0.022, 0.022, 0.006, 20));

  const createSkid = (side) => {
    const g = new THREE.Group();
    const beam = new THREE.Mesh(skidGeo, matRackSteel);
    beam.position.set(0, 0.049, 0.06);
    beam.castShadow = true;
    beam.receiveShadow = true;
    g.add(beam);

    const capF = new THREE.Mesh(skidCapGeo, matRedAnodized);
    capF.position.set(0, 0.022, 0.75);
    capF.castShadow = true;
    g.add(capF);

    const capB = new THREE.Mesh(skidCapGeo, matRackTrim);
    capB.position.set(0, 0.022, -0.63);
    capB.castShadow = true;
    g.add(capB);

    [-0.45, 0.56].forEach((z) => {
      const w = new THREE.Mesh(washerGeo, matRackTrim);
      w.position.set(0, 0.099, z);
      const ab = new THREE.Mesh(anchorBoltGeo, matBolt);
      ab.position.set(0, 0.106, z);
      g.add(w, ab);
    });

    g.position.set(side * RACK_HALF_X, FLOOR_Y, UPRIGHT_Z);
    return g;
  };

  const skidLeft = createSkid(-1);
  const skidRight = createSkid(1);
  heroRoot.add(skidLeft, skidRight);

  // Beveled Uprights + Gussets + Laser-cut Adjustment Holes + Brass Ticks
  const uprightGeo = trackGeo(buildBeveledBoxGeometry(0.12, UPRIGHT_H, 0.12, 0.014, 0.009, 4));
  const gussetGeo = trackGeo(buildGussetGeometry());
  const holeGeo = trackGeo(new THREE.CylinderGeometry(0.015, 0.015, 0.018, 16));
  holeGeo.rotateX(Math.PI / 2);
  const holeRimGeo = trackGeo(new THREE.TorusGeometry(0.0165, 0.0022, 8, 20));

  const holeCount = 17;
  const miniPlateGeo = trackGeo(buildBumperPlateGeometry(0.19, 0.032, 0.036));
  const miniPlateGeo2 = trackGeo(buildBumperPlateGeometry(0.15, 0.032, 0.028));

  const createUpright = (side) => {
    const g = new THREE.Group();
    const col = new THREE.Mesh(uprightGeo, matRackSteel);
    col.position.y = UPRIGHT_H / 2 + 0.04;
    col.castShadow = true;
    col.receiveShadow = true;
    g.add(col);

    const gusset = new THREE.Mesh(gussetGeo, matRackTrim);
    gusset.position.set(0, 0.15, 0.03);
    gusset.castShadow = true;
    gusset.receiveShadow = true;
    g.add(gusset);

    const holes = new THREE.InstancedMesh(holeGeo, matHoleDark, holeCount);
    const holeRims = new THREE.InstancedMesh(holeRimGeo, matRackTrim, holeCount);
    for (let i = 0; i < holeCount; i++) {
      const hy = 0.36 + i * 0.125;
      dummyObj.position.set(0, hy, 0.056);
      dummyObj.updateMatrix();
      holes.setMatrixAt(i, dummyObj.matrix);

      dummyObj.position.set(0, hy, 0.061);
      dummyObj.updateMatrix();
      holeRims.setMatrixAt(i, dummyObj.matrix);
    }
    holes.instanceMatrix.needsUpdate = true;
    holes.computeBoundingSphere();
    holeRims.instanceMatrix.needsUpdate = true;
    holeRims.computeBoundingSphere();
    g.add(holes, holeRims);

    const tickGeo = trackGeo(buildBeveledBoxGeometry(0.024, 0.008, 0.008, 0.002, 0.001, 2));
    [0.36, 0.985, 1.61, 2.235].forEach((ty) => {
      const tick = new THREE.Mesh(tickGeo, matBrass);
      tick.position.set(-side * 0.036, ty, 0.062);
      g.add(tick);
    });

    // Machined chrome storage horn + parked beveled change plates
    const pegGeo = trackGeo(new THREE.CylinderGeometry(0.028, 0.028, 0.36, 32));
    pegGeo.rotateZ(Math.PI / 2);
    const peg = new THREE.Mesh(pegGeo, matChrome);
    peg.position.set(side * 0.23, 0.48, -0.02);
    peg.castShadow = true;
    g.add(peg);

    const pegFlangeGeo = trackGeo(new THREE.CylinderGeometry(0.048, 0.048, 0.024, 32));
    pegFlangeGeo.rotateZ(Math.PI / 2);
    const pegFlange = new THREE.Mesh(pegFlangeGeo, matRedAnodized);
    pegFlange.position.set(side * 0.072, 0.48, -0.02);
    g.add(pegFlange);

    const mp1 = new THREE.Mesh(miniPlateGeo, matRackSteel);
    mp1.position.set(side * 0.12, 0.48, -0.02);
    mp1.castShadow = true;
    g.add(mp1);

    const mp2 = new THREE.Mesh(miniPlateGeo2, matChrome);
    mp2.position.set(side * 0.158, 0.48, -0.02);
    mp2.castShadow = true;
    g.add(mp2);

    g.position.set(side * RACK_HALF_X, FLOOR_Y, UPRIGHT_Z);
    return g;
  };

  const uprightLeft = createUpright(-1);
  const uprightRight = createUpright(1);
  heroRoot.add(uprightLeft, uprightRight);

  // Lower Rear Stabilizer Beam
  const lowerBeamGroup = new THREE.Group();
  const lowerBeamGeo = trackGeo(
    buildBeveledBoxGeometry(RACK_HALF_X * 2 - 0.08, 0.098, 0.094, 0.012, 0.008, 4)
  );
  const lowerBeam = new THREE.Mesh(lowerBeamGeo, matRackTrim);
  lowerBeam.castShadow = true;
  lowerBeam.receiveShadow = true;
  lowerBeamGroup.add(lowerBeam);
  lowerBeamGroup.position.set(0, FLOOR_Y + 0.24, UPRIGHT_Z - 0.01);
  heroRoot.add(lowerBeamGroup);

  // Upper Crossbeam + Crimson Anodized K7 Plate under Beveled Optical Glass Shield
  const topBeamGroup = new THREE.Group();
  const topBeamGeo = trackGeo(
    buildBeveledBoxGeometry(RACK_HALF_X * 2 + 0.15, 0.142, 0.13, 0.014, 0.009, 4)
  );
  const topBeam = new THREE.Mesh(topBeamGeo, matRackSteel);
  topBeam.castShadow = true;
  topBeamGroup.add(topBeam);

  // Back anodized red housing (raised slightly so the optical-glass K7 crest clears the pull-up bar)
  const emblemBackGeo = trackGeo(buildBeveledBoxGeometry(0.76, 0.104, 0.032, 0.012, 0.005, 3));
  const emblemBack = new THREE.Mesh(emblemBackGeo, matRedAnodized);
  emblemBack.position.set(0, 0.082, 0.058);
  topBeamGroup.add(emblemBack);

  // Printed brushed crimson K7 badge recessed inside glass shield
  const emblemFaceGeo = trackGeo(new THREE.PlaneGeometry(0.68, 0.084));
  const emblemFace = new THREE.Mesh(emblemFaceGeo, matEmblemPrint);
  emblemFace.position.set(0, 0.082, 0.078);
  topBeamGroup.add(emblemFace);

  // Thick beveled optical glass nameplate lens over the badge (physical transmission!)
  const emblemGlassGeo = trackGeo(buildBeveledBoxGeometry(0.74, 0.098, 0.022, 0.012, 0.006, 4));
  const emblemGlass = new THREE.Mesh(emblemGlassGeo, matOpticalGlass);
  emblemGlass.position.set(0, 0.082, 0.096);
  emblemGlass.renderOrder = 3;
  topBeamGroup.add(emblemGlass);

  // Knurled multi-grip pull-up bar with beveled support arms
  const pullupGeo = trackGeo(
    new THREE.CylinderGeometry(0.0225, 0.0225, RACK_HALF_X * 2 - 0.08, 32)
  );
  pullupGeo.rotateZ(Math.PI / 2);
  const pullupBar = new THREE.Mesh(pullupGeo, matKnurledSteel);
  pullupBar.position.set(0, -0.055, 0.23);
  pullupBar.castShadow = true;
  topBeamGroup.add(pullupBar);

  const armGeo = trackGeo(buildBeveledBoxGeometry(0.082, 0.082, 0.25, 0.012, 0.007, 4));
  const armL = new THREE.Mesh(armGeo, matRackTrim);
  armL.position.set(-RACK_HALF_X, -0.055, 0.12);
  const armR = new THREE.Mesh(armGeo, matRackTrim);
  armR.position.set(RACK_HALF_X, -0.055, 0.12);
  topBeamGroup.add(armL, armR);

  // Instanced flanged stainless steel hex bolts
  const boltGeo = trackGeo(new THREE.CylinderGeometry(0.0125, 0.0125, 0.156, 6));
  boltGeo.rotateX(Math.PI / 2);
  const bolts = new THREE.InstancedMesh(boltGeo, matBolt, 8);
  const boltOffsets = [
    [-RACK_HALF_X - 0.01, 0.038, 0],
    [-RACK_HALF_X - 0.01, -0.038, 0],
    [-RACK_HALF_X + 0.088, 0.038, 0],
    [-RACK_HALF_X + 0.088, -0.038, 0],
    [RACK_HALF_X + 0.01, 0.038, 0],
    [RACK_HALF_X + 0.01, -0.038, 0],
    [RACK_HALF_X - 0.088, 0.038, 0],
    [RACK_HALF_X - 0.088, -0.038, 0],
  ];
  boltOffsets.forEach((p, idx) => {
    dummyObj.position.set(p[0], p[1], p[2]);
    dummyObj.updateMatrix();
    bolts.setMatrixAt(idx, dummyObj.matrix);
  });
  bolts.instanceMatrix.needsUpdate = true;
  bolts.computeBoundingSphere();
  topBeamGroup.add(bolts);

  topBeamGroup.position.set(0, FLOOR_Y + UPRIGHT_H + 0.04, UPRIGHT_Z);
  heroRoot.add(topBeamGroup);

  // Sculpted Beveled J-Cups with UHMW pads & crimson lock pins
  const jCupGeo = trackGeo(buildJCupGeometry());
  const padGeo = trackGeo(buildBeveledBoxGeometry(0.094, 0.02, 0.118, 0.006, 0.003, 3));
  const pinGeo = trackGeo(new THREE.CylinderGeometry(0.0125, 0.0125, 0.064, 18));
  pinGeo.rotateZ(Math.PI / 2);

  const createJCup = (side) => {
    const g = new THREE.Group();
    const body = new THREE.Mesh(jCupGeo, matRackTrim);
    body.rotation.y = -Math.PI / 2;
    body.castShadow = true;
    body.receiveShadow = true;
    g.add(body);

    const pad = new THREE.Mesh(padGeo, matUhmwPad);
    pad.position.set(0, -0.012, 0.075);
    g.add(pad);

    const pin = new THREE.Mesh(pinGeo, matRedAnodized);
    pin.position.set(side * 0.074, 0.032, -0.02);
    g.add(pin);

    g.position.set(side * RACK_HALF_X, BAR_Y - 0.038, UPRIGHT_Z + 0.04);
    return g;
  };

  const jCupLeft = createJCup(-1);
  const jCupRight = createJCup(1);
  heroRoot.add(jCupLeft, jCupRight);

  /* ------------------------------------------------------------------------
     Olympic Barbell Assembly (with Domed Sapphire Optical End-Caps)
     ------------------------------------------------------------------------ */

  const barbellGroup = new THREE.Group();
  barbellGroup.position.set(0, BAR_Y, BAR_Z);
  heroRoot.add(barbellGroup);

  const SHAFT_LEN = 2.04;
  const shaftGeo = trackGeo(new THREE.CylinderGeometry(0.023, 0.023, SHAFT_LEN, 44));
  shaftGeo.rotateZ(Math.PI / 2);
  const shaftMesh = new THREE.Mesh(shaftGeo, matKnurledSteel);
  shaftMesh.castShadow = true;
  barbellGroup.add(shaftMesh);

  // Double IPF chrome grip rings & beveled crimson center band
  const ringGeo = trackGeo(new THREE.CylinderGeometry(0.0246, 0.0246, 0.014, 36));
  ringGeo.rotateZ(Math.PI / 2);
  [-0.58, -0.45, 0.45, 0.58].forEach((rx) => {
    const r = new THREE.Mesh(ringGeo, matChrome);
    r.position.x = rx;
    barbellGroup.add(r);
  });

  const centerBandGeo = trackGeo(new THREE.CylinderGeometry(0.0248, 0.0248, 0.038, 36));
  centerBandGeo.rotateZ(Math.PI / 2);
  const centerBand = new THREE.Mesh(centerBandGeo, matRedAnodized);
  barbellGroup.add(centerBand);

  const SLEEVE_LEN = 0.58;
  const sleeveGeo = trackGeo(buildSleeveGeometry(SLEEVE_LEN));
  const bushingGeo = trackGeo(new THREE.CylinderGeometry(0.046, 0.046, 0.026, 36));
  bushingGeo.rotateZ(Math.PI / 2);
  const bearingGeo = trackGeo(new THREE.CircleGeometry(0.033, 32));
  const domedCapGeo = trackGeo(buildDomedLensGeometry(0.034, 0.014));
  const capBezelGeo = trackGeo(new THREE.TorusGeometry(0.0345, 0.0042, 12, 32));
  capBezelGeo.rotateY(Math.PI / 2);

  const buildSleeveSide = (side) => {
    const g = new THREE.Group();
    const s = new THREE.Mesh(sleeveGeo, matChrome);
    if (side < 0) s.rotation.y = Math.PI;
    s.castShadow = true;
    g.add(s);

    const b = new THREE.Mesh(bushingGeo, matBrass);
    b.position.x = side * 0.018;
    g.add(b);

    // Watch-grade bearing dial revealed beneath domed sapphire glass end-cap
    const bearing = new THREE.Mesh(bearingGeo, matBearingDisc);
    bearing.position.x = side * (SLEEVE_LEN - 0.012);
    bearing.rotation.y = side > 0 ? Math.PI / 2 : -Math.PI / 2;
    g.add(bearing);

    const bezel = new THREE.Mesh(capBezelGeo, matBrass);
    bezel.position.x = side * (SLEEVE_LEN - 0.012);
    g.add(bezel);

    const lens = new THREE.Mesh(domedCapGeo, matOpticalGlass);
    lens.position.x = side * (SLEEVE_LEN - 0.012);
    if (side < 0) lens.rotation.y = Math.PI;
    lens.renderOrder = 3;
    g.add(lens);

    g.position.x = side * (SHAFT_LEN / 2 - 0.02);
    return g;
  };
  barbellGroup.add(buildSleeveSide(-1), buildSleeveSide(1));

  /* ------------------------------------------------------------------------
     High-Subdivision Beveled Bumper Plates & Hub Hardware
     ------------------------------------------------------------------------ */

  const plateSpecs = [
    {
      label: "25 KG",
      outerR: 0.44,
      width: 0.074,
      baseHex: "#b91c1c",
      ringHex: "#f5f3ef",
      textHex: "#ffffff",
      accentHex: "#f5f3ef",
      metalness: 0.14,
      roughness: 0.56,
      clearcoat: 0.35,
      sheen: 0.25,
      explodeDist: 0.24,
      seed: 101,
    },
    {
      label: "20 KG",
      outerR: 0.44,
      width: 0.058,
      baseHex: "#202329",
      ringHex: "#c8ceda",
      textHex: "#f5f3ef",
      accentHex: "#dc2626",
      metalness: 0.24,
      roughness: 0.52,
      clearcoat: 0.22,
      sheen: 0.32,
      explodeDist: 0.56,
      seed: 202,
    },
    {
      label: "15 KG",
      outerR: 0.37,
      width: 0.048,
      baseHex: "#2d323c",
      ringHex: "#dc2626",
      textHex: "#f5f3ef",
      accentHex: "#dc2626",
      metalness: 0.36,
      roughness: 0.42,
      clearcoat: 0.26,
      sheen: 0.2,
      explodeDist: 0.88,
      seed: 303,
    },
    {
      label: "5 KG",
      outerR: 0.255,
      width: 0.036,
      baseHex: "#bfc7d4",
      ringHex: "#dc2626",
      textHex: "#111214",
      accentHex: "#dc2626",
      metalness: 0.94,
      roughness: 0.18,
      clearcoat: 0.45,
      sheen: 0,
      explodeDist: 1.16,
      seed: 404,
    },
  ];

  const plateInstances = [];
  const innerHubGeo = trackGeo(new THREE.CylinderGeometry(0.106, 0.106, 0.048, 44));
  innerHubGeo.rotateZ(Math.PI / 2);
  const hubLipGeo = trackGeo(new THREE.TorusGeometry(0.106, 0.005, 10, 44));
  hubLipGeo.rotateY(Math.PI / 2);
  const hubBoltGeo = trackGeo(new THREE.CylinderGeometry(0.0085, 0.0085, 0.056, 6));
  hubBoltGeo.rotateZ(Math.PI / 2);

  let cursorOffset = SHAFT_LEN / 2 + 0.038;
  plateSpecs.forEach((spec, idx) => {
    const faceTex = createPlateFaceTextures(spec, maxAniso);
    trackTex(faceTex.map);
    trackTex(faceTex.normalMap);

    const bodyGeo = trackGeo(buildBumperPlateGeometry(spec.outerR, 0.052, spec.width));
    const bodyMat = trackMat(
      new THREE.MeshPhysicalMaterial({
        color: spec.baseHex,
        metalness: spec.metalness,
        roughness: spec.roughness,
        normalMap: powder.normalMap,
        normalScale: new THREE.Vector2(0.35, 0.35),
        clearcoat: spec.clearcoat,
        clearcoatRoughness: 0.28,
        sheen: spec.sheen,
        sheenRoughness: 0.8,
        sheenColor: new THREE.Color(0x555a66),
      })
    );

    const faceGeo = trackGeo(new THREE.CircleGeometry(spec.outerR - 0.038, 64));
    const faceMat = trackMat(
      new THREE.MeshPhysicalMaterial({
        color: 0xffffff,
        map: faceTex.map,
        normalMap: faceTex.normalMap,
        normalScale: new THREE.Vector2(0.85, 0.85),
        metalness: spec.metalness * 0.72,
        roughness: Math.min(0.84, spec.roughness + 0.04),
        clearcoat: spec.clearcoat * 0.75,
        clearcoatRoughness: 0.32,
      })
    );

    const hubScaleX = (spec.width + 0.008) / 0.048;
    const boltScaleX = (spec.width + 0.012) / 0.056;
    const plateCenterX = cursorOffset + spec.width / 2;
    cursorOffset += spec.width + 0.009;

    [-1, 1].forEach((side) => {
      const pGroup = new THREE.Group();
      const body = new THREE.Mesh(bodyGeo, bodyMat);
      body.castShadow = true;
      body.receiveShadow = true;
      pGroup.add(body);

      const hub = new THREE.Mesh(innerHubGeo, matChrome);
      hub.scale.x = hubScaleX;
      pGroup.add(hub);

      [-1, 1].forEach((hs) => {
        const lip = new THREE.Mesh(hubLipGeo, matBrass);
        lip.position.x = hs * (spec.width / 2 + 0.002);
        pGroup.add(lip);
      });

      const hubBolts = new THREE.InstancedMesh(hubBoltGeo, matBolt, 6);
      for (let b = 0; b < 6; b++) {
        const ang = (b / 6) * Math.PI * 2;
        dummyObj.position.set(0, Math.sin(ang) * 0.082, Math.cos(ang) * 0.082);
        dummyObj.scale.set(boltScaleX, 1, 1);
        dummyObj.updateMatrix();
        hubBolts.setMatrixAt(b, dummyObj.matrix);
      }
      dummyObj.scale.set(1, 1, 1);
      hubBolts.instanceMatrix.needsUpdate = true;
      hubBolts.computeBoundingSphere();
      pGroup.add(hubBolts);

      const faceOut = new THREE.Mesh(faceGeo, faceMat);
      faceOut.position.x = side * (spec.width / 2 - 0.0046);
      faceOut.rotation.y = side > 0 ? Math.PI / 2 : -Math.PI / 2;
      pGroup.add(faceOut);

      const faceIn = new THREE.Mesh(faceGeo, faceMat);
      faceIn.position.x = -side * (spec.width / 2 - 0.0046);
      faceIn.rotation.y = side > 0 ? -Math.PI / 2 : Math.PI / 2;
      pGroup.add(faceIn);

      pGroup.position.x = side * plateCenterX;
      barbellGroup.add(pGroup);

      plateInstances.push({
        group: pGroup,
        side,
        restX: side * plateCenterX,
        explodeDist: spec.explodeDist,
        order: idx,
      });
    });
  });

  /* ------------------------------------------------------------------------
     Sculpted Hinged Crimson Quick-Lock Collars
     ------------------------------------------------------------------------ */

  const collarGeo = trackGeo(buildCollarRingGeometry());
  const collarRingTrimGeo = trackGeo(new THREE.TorusGeometry(0.07, 0.0045, 12, 44));
  collarRingTrimGeo.rotateY(Math.PI / 2);
  const latchGeo = trackGeo(buildCollarLeverGeometry());
  const latchTipGeo = trackGeo(new THREE.SphereGeometry(0.0135, 18, 12));
  const hingePinGeo = trackGeo(new THREE.CylinderGeometry(0.007, 0.007, 0.048, 16));
  hingePinGeo.rotateZ(Math.PI / 2);
  const collarRestX = cursorOffset + 0.032;

  const collars = [-1, 1].map((side) => {
    const cg = new THREE.Group();
    const ring = new THREE.Mesh(collarGeo, matRedAnodized);
    ring.castShadow = true;
    cg.add(ring);

    const trim = new THREE.Mesh(collarRingTrimGeo, matChrome);
    cg.add(trim);

    const hinge = new THREE.Mesh(hingePinGeo, matBolt);
    hinge.position.set(0, 0.068, -0.025);
    cg.add(hinge);

    const latchPivot = new THREE.Group();
    latchPivot.position.set(0, 0.068, -0.025);
    const latch = new THREE.Mesh(latchGeo, matRackTrim);
    latchPivot.add(latch);
    const tip = new THREE.Mesh(latchTipGeo, matRedAnodized);
    tip.position.set(0, 0.001, 0.095);
    latchPivot.add(tip);
    cg.add(latchPivot);

    cg.position.x = side * collarRestX;
    barbellGroup.add(cg);
    return { group: cg, latchPivot, side, restX: side * collarRestX };
  });

  /* ------------------------------------------------------------------------
     Subtle Illuminated Chalk-Dust Atmosphere
     ------------------------------------------------------------------------ */

  const dustCount = 72;
  const dustBasePos = new Float32Array(dustCount * 3);
  const dustPos = new Float32Array(dustCount * 3);
  const dustPhase = new Float32Array(dustCount);
  const dustRand = seededRand(5512);
  for (let i = 0; i < dustCount; i++) {
    const bx = (dustRand() - 0.5) * 5.2;
    const by = 0.4 + dustRand() * 3.1;
    const bz = -1.2 + dustRand() * 2.8;
    dustBasePos[i * 3] = bx;
    dustBasePos[i * 3 + 1] = by;
    dustBasePos[i * 3 + 2] = bz;
    dustPos[i * 3] = bx;
    dustPos[i * 3 + 1] = by;
    dustPos[i * 3 + 2] = bz;
    dustPhase[i] = dustRand() * Math.PI * 2;
  }
  const dustGeo = trackGeo(new THREE.BufferGeometry());
  dustGeo.setAttribute("position", new THREE.BufferAttribute(dustPos, 3));
  const dustMat = trackMat(
    new THREE.PointsMaterial({
      map: dustTex,
      size: 0.055,
      transparent: true,
      opacity: 0.46,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
  );
  const dustPoints = new THREE.Points(dustGeo, dustMat);
  scene.add(dustPoints);

  /* ------------------------------------------------------------------------
     Optical Depth-of-Field Post-Pass (GPU WebGL2 only)
     ------------------------------------------------------------------------ */

  const dofPipeline = useDofPipeline
    ? createDepthOfFieldPipeline(
        Math.max(1, container.clientWidth),
        Math.max(1, container.clientHeight),
        Math.min(window.devicePixelRatio || 1, 2),
        camera
      )
    : null;

  /* ------------------------------------------------------------------------
     Responsive Framing & Render Function
     ------------------------------------------------------------------------ */

  let isMobileLayout = window.innerWidth < 900;
  const _lookTarget = new THREE.Vector3();
  const _barWorldPos = new THREE.Vector3();

  function renderFrame() {
    if (dofPipeline) {
      barbellGroup.getWorldPosition(_barWorldPos);
      const focusDist = camera.position.distanceTo(_barWorldPos);
      dofPipeline.render(renderer, scene, camera, focusDist);
    } else {
      renderer.render(scene, camera);
    }
  }

  const resize = () => {
    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);
    isMobileLayout = width < 900;
    const pr = isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2);

    camera.aspect = width / height;
    camera.fov = isMobileLayout ? 40 : 34;
    camera.updateProjectionMatrix();

    renderer.setPixelRatio(pr);
    renderer.setSize(width, height, false);
    if (dofPipeline) {
      dofPipeline.setSize(width, height, pr);
    }
    requestSingleRender();
  };

  /* ------------------------------------------------------------------------
     Animation State, Inertia Drag & Scroll Disassembly
     ------------------------------------------------------------------------ */

  let targetScroll = 0;
  let currentScroll = 0;
  let userYaw = 0;
  let targetYaw = 0;
  let userPitch = 0;
  let targetPitch = 0;
  let dragging = false;
  let lastPointerX = 0;
  let lastPointerY = 0;

  let assemblyTime = isReducedMotion ? 2.4 : 0;
  const ASSEMBLY_DURATION = 2.05;
  let assemblyStartTs = performance.now();
  let assemblyDone = isReducedMotion;

  let isInViewport = true;
  let isPageVisible = !document.hidden;
  let rafId = 0;
  let timeoutId = 0;
  let destroyed = false;
  let lastFrameTs = performance.now();
  let elapsedClock = 0;

  function applySceneTransforms(elapsed) {
    const p = isReducedMotion ? 1 : clamp01(assemblyTime / ASSEMBLY_DURATION);
    const exp = easeOutCubic(currentScroll);
    const introDolly = easeOutQuart(segment(p, 0.0, 0.92));

    const tPlat = easeOutCubic(segment(p, 0.0, 0.24));
    const tWall = easeOutCubic(segment(p, 0.04, 0.34));
    const tSkid = easeOutCubic(segment(p, 0.1, 0.34));
    const tUpright = easeOutCubic(segment(p, 0.18, 0.48));
    const tLower = easeOutCubic(segment(p, 0.28, 0.52));
    const tTop = easeOutCubic(segment(p, 0.34, 0.6));
    const tJCup = easeOutBack(segment(p, 0.44, 0.66));
    const tBar = easeOutBack(segment(p, 0.5, 0.72));

    platformGroup.position.y = (1 - tPlat) * -0.45;
    platformGroup.scale.setScalar(0.95 + 0.05 * tPlat);

    backdropGroup.position.z = (1 - tWall) * -1.1;

    skidLeft.position.x = -RACK_HALF_X - (1 - tSkid) * 0.9;
    skidRight.position.x = RACK_HALF_X + (1 - tSkid) * 0.9;

    uprightLeft.position.y = FLOOR_Y + (1 - tUpright) * 1.9;
    uprightRight.position.y = FLOOR_Y + (1 - tUpright) * 1.9;
    uprightLeft.position.x = -RACK_HALF_X - exp * 0.09;
    uprightRight.position.x = RACK_HALF_X + exp * 0.09;

    lowerBeamGroup.position.z = UPRIGHT_Z - 0.01 - (1 - tLower) * 0.9;
    topBeamGroup.position.y = FLOOR_Y + UPRIGHT_H + 0.04 + (1 - tTop) * 1.35 + exp * 0.22;

    jCupLeft.position.x = -RACK_HALF_X - (1 - tJCup) * 0.55 - exp * 0.1;
    jCupRight.position.x = RACK_HALF_X + (1 - tJCup) * 0.55 + exp * 0.1;
    jCupLeft.position.y = BAR_Y - 0.038 + exp * 0.025;
    jCupRight.position.y = BAR_Y - 0.038 + exp * 0.025;

    barbellGroup.position.y = BAR_Y + (1 - tBar) * 1.2 + exp * 0.3;
    barbellGroup.position.z = BAR_Z + exp * 0.28;

    for (let i = 0; i < plateInstances.length; i++) {
      const pi = plateInstances[i];
      const start = 0.56 + pi.order * 0.068;
      const tPlate = easeOutBack(segment(p, start, Math.min(0.92, start + 0.22)));
      pi.group.position.x =
        pi.restX + pi.side * ((1 - tPlate) * 1.12 + exp * pi.explodeDist);
      pi.group.rotation.x = pi.side * ((1 - tPlate) * 0.9 + exp * 0.42);
    }

    const tCollar = easeOutBack(segment(p, 0.78, 0.96));
    const tLatch = easeOutCubic(segment(p, 0.9, 1.0));
    for (let i = 0; i < collars.length; i++) {
      const c = collars[i];
      c.group.position.x = c.restX + c.side * ((1 - tCollar) * 0.85 + exp * 1.4);
      c.latchPivot.rotation.x = -((1 - tLatch) * 0.95 + exp * 0.95);
    }

    if (!isReducedMotion) {
      const attr = dustGeo.attributes.position;
      const arr = attr.array;
      for (let i = 0; i < dustCount; i++) {
        const ph = dustPhase[i];
        arr[i * 3] = dustBasePos[i * 3] + Math.sin(elapsed * 0.32 + ph) * 0.14;
        arr[i * 3 + 1] =
          dustBasePos[i * 3 + 1] + Math.cos(elapsed * 0.26 + ph * 1.3) * 0.12;
      }
      attr.needsUpdate = true;
    }

    const idleSway = isReducedMotion ? 0 : Math.sin(elapsed * 0.38) * 0.2;
    heroRoot.rotation.y = -0.3 + idleSway + userYaw;
    heroRoot.rotation.x = 0.035 + userPitch;

    warmCoveLight.intensity = isReducedMotion ? 3.8 : 3.55 + Math.sin(elapsed * 0.85) * 0.35;

    const dollyOffset = (1 - introDolly) * -0.85;
    if (isMobileLayout) {
      camera.position.set(0.18, 2.66 + exp * 0.24, 10.65 + dollyOffset + exp * 1.45);
      _lookTarget.set(0, 0.56 + exp * 0.08, -0.15);
    } else {
      camera.position.set(0.32, 2.24 + exp * 0.2, 7.6 + dollyOffset + exp * 1.3);
      _lookTarget.set(-0.96, 1.36 + exp * 0.06, -0.15);
    }
    camera.lookAt(_lookTarget);

    container.dataset.exploded = currentScroll.toFixed(2);
    if (!assemblyDone && p >= 1) {
      assemblyDone = true;
      container.dataset.sceneState = "ready";
      document.body.dataset.sceneState = "ready";
    }
  }

  function cancelPendingFrames() {
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
    if (timeoutId) {
      clearTimeout(timeoutId);
      timeoutId = 0;
    }
  }

  function afterDraw(cb) {
    const gl = renderer.getContext();
    if (!gl || typeof gl.fenceSync !== "function") {
      timeoutId = window.setTimeout(cb, 80);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (destroyed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const status = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (status === gl.UNSIGNALED) {
        timeoutId = window.setTimeout(poll, 8);
      } else {
        if (sync) gl.deleteSync(sync);
        timeoutId = window.setTimeout(cb, 85);
      }
    };
    timeoutId = window.setTimeout(poll, 8);
  }

  let renderBusy = false;
  let renderDirty = false;

  function requestSingleRender() {
    if (destroyed || !isInViewport || !isPageVisible) return;
    if (renderBusy) {
      renderDirty = true;
      return;
    }
    renderBusy = true;
    rafId = requestAnimationFrame(() => {
      rafId = 0;
      if (destroyed) return;
      applySceneTransforms(elapsedClock);
      renderFrame();
      const done = () => {
        renderBusy = false;
        if (renderDirty && isInViewport && isPageVisible && !destroyed) {
          renderDirty = false;
          requestSingleRender();
        }
      };
      if (isSoftwareGl) afterDraw(done);
      else done();
    });
  }

  function needsContinuousLoop() {
    if (isReducedMotion) return false;
    return isInViewport && isPageVisible && !destroyed;
  }

  function tick(now) {
    rafId = 0;
    if (destroyed || !isInViewport || !isPageVisible) return;

    const dt = Math.min(0.16, Math.max(0.001, (now - lastFrameTs) / 1000));
    lastFrameTs = now;
    elapsedClock += dt;

    if (!assemblyDone) {
      assemblyTime = (now - assemblyStartTs) / 1000;
    }

    currentScroll = THREE.MathUtils.damp(currentScroll, targetScroll, 6.2, dt);
    userYaw = THREE.MathUtils.damp(userYaw, targetYaw, 6.8, dt);
    userPitch = THREE.MathUtils.damp(userPitch, targetPitch, 6.8, dt);

    applySceneTransforms(elapsedClock);
    renderFrame();

    if (needsContinuousLoop()) {
      if (isSoftwareGl) {
        afterDraw(() => {
          if (!destroyed && isInViewport && isPageVisible) {
            tick(performance.now());
          }
        });
      } else {
        rafId = requestAnimationFrame(tick);
      }
    }
  }

  function startLoop() {
    cancelPendingFrames();
    if (destroyed || !isInViewport || !isPageVisible) return;
    lastFrameTs = performance.now();
    if (isReducedMotion) {
      requestSingleRender();
    } else {
      rafId = requestAnimationFrame(tick);
    }
  }

  /* ------------------------------------------------------------------------
     Pointer / Touch Drag Controls
     ------------------------------------------------------------------------ */

  const onPointerDown = (e) => {
    dragging = true;
    lastPointerX = e.clientX;
    lastPointerY = e.clientY;
  };

  const onPointerMove = (e) => {
    if (!dragging) return;
    const dx = e.clientX - lastPointerX;
    const dy = e.clientY - lastPointerY;
    lastPointerX = e.clientX;
    lastPointerY = e.clientY;

    targetYaw = THREE.MathUtils.clamp(targetYaw + dx * 0.0075, -0.95, 0.95);
    targetPitch = THREE.MathUtils.clamp(targetPitch + dy * 0.003, -0.16, 0.22);

    if (isReducedMotion) {
      userYaw = targetYaw;
      userPitch = targetPitch;
      requestSingleRender();
    }
  };

  const onPointerUp = () => {
    dragging = false;
  };

  container.addEventListener("pointerdown", onPointerDown, { passive: true });
  window.addEventListener("pointermove", onPointerMove, { passive: true });
  window.addEventListener("pointerup", onPointerUp, { passive: true });
  window.addEventListener("pointercancel", onPointerUp, { passive: true });

  const onContextLost = (e) => {
    e.preventDefault();
    cancelPendingFrames();
    showFallback();
  };

  const onContextRestored = () => {
    container.style.display = "";
    if (fallbackEl) fallbackEl.hidden = true;
    container.dataset.sceneState = assemblyDone ? "ready" : "assembling";
    document.body.dataset.sceneState = container.dataset.sceneState;
    startLoop();
  };

  renderer.domElement.addEventListener("webglcontextlost", onContextLost);
  renderer.domElement.addEventListener("webglcontextrestored", onContextRestored);

  const observer = new IntersectionObserver(
    (entries) => {
      const entry = entries[0];
      isInViewport = entry ? entry.isIntersecting : true;
      if (isInViewport) startLoop();
      else cancelPendingFrames();
    },
    { threshold: 0.01 }
  );
  observer.observe(container);

  const onVisibilityChange = () => {
    isPageVisible = !document.hidden;
    if (isPageVisible && isInViewport) startLoop();
    else cancelPendingFrames();
  };
  document.addEventListener("visibilitychange", onVisibilityChange);

  const onReducedMotionChange = (e) => {
    isReducedMotion = e.matches;
    if (isReducedMotion) {
      assemblyTime = ASSEMBLY_DURATION;
      assemblyDone = true;
      cancelPendingFrames();
      requestSingleRender();
    } else {
      startLoop();
    }
  };
  reducedMotionQuery.addEventListener("change", onReducedMotionChange);

  window.addEventListener("resize", resize);

  if (!isSoftwareGl) {
    renderer.compile(scene, camera);
  }

  container.dataset.sceneState = isReducedMotion ? "ready" : "assembling";
  container.dataset.dofActive = dofPipeline ? "true" : "fallback";
  document.body.dataset.sceneState = container.dataset.sceneState;
  resize();
  startLoop();

  return {
    setScrollProgress(progress) {
      const next = clamp01(progress);
      targetScroll = next;
      if (isReducedMotion) {
        currentScroll = next;
        requestSingleRender();
      }
    },
    destroy() {
      destroyed = true;
      cancelPendingFrames();
      observer.disconnect();
      document.removeEventListener("visibilitychange", onVisibilityChange);
      reducedMotionQuery.removeEventListener("change", onReducedMotionChange);
      window.removeEventListener("resize", resize);
      container.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerUp);
      renderer.domElement.removeEventListener("webglcontextlost", onContextLost);
      renderer.domElement.removeEventListener("webglcontextrestored", onContextRestored);

      if (dofPipeline) dofPipeline.dispose();
      disposables.geometries.forEach((g) => g.dispose());
      disposables.materials.forEach((m) => m.dispose());
      disposables.textures.forEach((t) => t.dispose());
      envRT.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    },
  };
}
