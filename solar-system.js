// Hero scene: a textured planet in focus plus the solar-system line-up, drawn with WebGL 2.
// Every body is a camera-facing square whose fragment shader solves the sphere exactly,
// so edges stay smooth at any size without meshes or a 3D library.
(() => {
  "use strict";

  const TWO_PI = Math.PI * 2;
  const DEG = Math.PI / 180;

  const FRAME_INTERVAL_MS = 1000 / 30;
  const SPIN_DEG_PER_SECOND = 3;
  const SPIN_RESUME_DELAY_MS = 2500;
  const MAX_PITCH = 75;
  const FADE_SECONDS = 0.35;
  const STAR_COUNT = 420;
  const MOON_ORBIT = 1.5;
  const MOON_SIZE = 0.11;
  const MOON_RAD_PER_SECOND = 0.16;
  const WIND_PARTICLES = 700;
  const WIND_TRAIL = 10;

  // Sunlight comes from the upper left, matching the Sun at the start of the line-up.
  const SUN = normalize([-0.66, 0.36, 0.66]);

  // `cell` is the position in planets.webp; `size` is the line-up radius in pixels (not to scale).
  const BODIES = {
    mercury: { cell: 0, size: 10, pitch: 8, roll: 0 },
    venus: { cell: 1, size: 15, pitch: 6, roll: 3 },
    earth: { size: 16, pitch: 16, lon: 108, roll: 0 },
    mars: { cell: 2, size: 12, pitch: 10, roll: -25 },
    jupiter: { cell: 3, size: 27, pitch: 6, roll: -3 },
    saturn: { cell: 4, size: 19, pitch: 17, roll: -20, ring: true },
    uranus: { cell: 5, size: 20, pitch: 8, roll: -80 },
    neptune: { cell: 6, size: 19, pitch: 10, roll: -28 },
  };
  const MOON_CELL = 7;

  const LAYERS = {
    surface: null,
    wind: {
      ramp: ["#4aa3d8", "#7cc7ea", "#bfe6f7", "#ffffff"],
      low: "Light",
      high: "Strong",
      note: "Idealized circulation: trade winds, westerlies, and polar easterlies.",
    },
    temperature: {
      ramp: ["#2c5fd0", "#37b3cf", "#f2c14e", "#e8542f"],
      low: "Cold",
      high: "Warm",
      note: "Idealized sea-surface temperature by latitude.",
    },
    tides: {
      ramp: ["#12326e", "#1f6bb5", "#35b6d6", "#d6fbff"],
      low: "Low water",
      high: "High water",
      note: "Equilibrium tide: water rises toward and away from the Moon.",
    },
    salinity: {
      ramp: ["#7ff0b2", "#22b3a6", "#2a6fc9", "#b9a4ff"],
      low: "Fresher",
      high: "Saltier",
      note: "Idealized salinity: dry subtropics, polar water, and river plumes.",
    },
  };
  const LAYER_INDEX = { surface: 0, wind: 1, temperature: 2, tides: 3, salinity: 4 };

  // The same cities as the world clocks.
  const CITIES = [
    { name: "Hanoi", lon: 105.8, lat: 21, left: true },
    { name: "Beijing", lon: 116.4, lat: 39.9, left: true },
    { name: "Seoul", lon: 127, lat: 37.6 },
    { name: "London", lon: -0.1, lat: 51.5, left: true },
    { name: "New York", lon: -74, lat: 40.7 },
  ];

  const VERTEX_SHADER = `#version 300 es
    in vec2 aCorner;
    uniform vec2 uViewport, uCenter;
    uniform float uRadius, uExtent;
    out vec2 vPoint;
    void main() {
      vPoint = aCorner * uExtent;
      vec2 pixel = uCenter + vec2(vPoint.x, -vPoint.y) * uRadius;
      gl_Position = vec4(pixel / uViewport * vec2(2.0, -2.0) + vec2(-1.0, 1.0), 0.0, 1.0);
    }`;

  const FRAGMENT_SHADER = `#version 300 es
    precision highp float;
    const float PI = 3.14159265;
    in vec2 vPoint;
    out vec4 outColor;

    uniform int uKind;          // 0 planet, 1 Earth, 2 Sun
    uniform int uLayer;
    uniform bool uRing;
    uniform float uRadius, uAlpha, uRoll, uCloudShift;
    uniform vec4 uRotation;     // cos/sin of longitude, cos/sin of pitch
    uniform vec4 uCell;         // texture offset and scale
    uniform vec3 uSun, uMoon;
    uniform vec3 uRamp[4];
    uniform sampler2D uMap, uNight, uClouds, uRingMap;

    vec2 rotate(vec2 p, float a) {
      return vec2(p.x * cos(a) + p.y * sin(a), p.y * cos(a) - p.x * sin(a));
    }

    vec3 toGeographic(vec3 n) {
      float y = n.y * uRotation.z + n.z * uRotation.w;
      float z = n.z * uRotation.z - n.y * uRotation.w;
      return vec3(n.x * uRotation.x + z * uRotation.y, y, z * uRotation.x - n.x * uRotation.y);
    }

    // Longitude jumps at the date line; taking the smaller derivative avoids a visible seam.
    vec4 sampleMap(sampler2D map, vec2 uv, vec4 cell) {
      vec2 dx = dFdx(uv), dy = dFdy(uv);
      float wrapped = fract(uv.x + 0.5);
      float dx2 = dFdx(wrapped), dy2 = dFdy(wrapped);
      if (abs(dx2) < abs(dx.x)) dx.x = dx2;
      if (abs(dy2) < abs(dy.x)) dy.x = dy2;
      vec2 inner = clamp(vec2(fract(uv.x), uv.y), 0.004, 0.996);
      if (cell.z == 1.0) inner = vec2(fract(uv.x), uv.y);
      return textureGrad(map, cell.xy + inner * cell.zw, dx * cell.zw, dy * cell.zw);
    }

    vec3 linear(vec3 c) { return pow(c, vec3(2.2)); }

    vec3 finish(vec3 c) {
      c = c / (1.0 + c * 0.28);
      return pow(clamp(c, 0.0, 1.0), vec3(1.0 / 2.2));
    }

    vec3 ramp(float v) {
      float p = clamp(v, 0.0, 1.0) * 3.0;
      if (p < 1.0) return mix(uRamp[0], uRamp[1], p);
      if (p < 2.0) return mix(uRamp[1], uRamp[2], p - 1.0);
      return mix(uRamp[2], uRamp[3], p - 2.0);
    }

    float plume(vec2 at, vec3 river) {
      vec2 d = (at - river.xy) * vec2(cos(at.y * PI / 180.0), 1.0) / river.z;
      return exp(-dot(d, d));
    }

    float salinity(float lon, float lat) {
      float a = abs(lat);
      float v = 0.5 + 0.45 * exp(-pow((a - 25.0) / 13.0, 2.0)) - 0.4 * clamp((a - 45.0) / 30.0, 0.0, 1.0);
      vec2 at = vec2(lon, lat);
      v -= 0.9 * plume(at, vec3(-49.0, 1.0, 9.0));    // Amazon
      v -= 0.6 * plume(at, vec3(-90.0, 28.5, 5.0));   // Mississippi
      v -= 0.75 * plume(at, vec3(107.0, 9.5, 5.0));   // Mekong
      v -= 0.8 * plume(at, vec3(90.0, 20.0, 8.0));    // Ganges-Brahmaputra
      v -= 0.65 * plume(at, vec3(123.0, 31.0, 5.0));  // Yangtze
      v -= 0.7 * plume(at, vec3(11.0, -6.0, 7.0));    // Congo
      return v;
    }

    vec4 earth(vec2 p, float edge) {
      float r = length(p);
      vec3 sky = vec3(0.16, 0.45, 1.0);
      if (r >= 1.0 + edge) {
        float lit = smoothstep(-0.55, 0.7, dot(p / r, uSun.xy));
        float glow = pow(clamp(1.0 - (r - 1.0) / 0.2, 0.0, 1.0), 5.0) * (0.03 + 0.5 * lit);
        return vec4(finish(sky * glow), glow * 0.6);
      }
      vec3 n = vec3(p, sqrt(max(0.0, 1.0 - r * r)));
      vec3 g = toGeographic(n);
      vec2 uv = vec2(atan(g.x, g.z) / (2.0 * PI) + 0.5, asin(clamp(g.y, -1.0, 1.0)) / PI + 0.5);
      vec4 whole = vec4(0.0, 0.0, 1.0, 1.0);

      vec3 day = sampleMap(uMap, uv, whole).rgb;
      float water = smoothstep(0.02, 0.12, day.b - day.r) * (1.0 - smoothstep(0.55, 0.75, day.r));
      vec3 surface = linear(day) * 1.7;
      float city = sampleMap(uNight, uv, whole).r;
      vec2 cloudUv = uv + vec2(uCloudShift, 0.0);
      float cloud = smoothstep(0.12, 0.95, sampleMap(uClouds, cloudUv, whole).r);
      float shadow = smoothstep(0.12, 0.95, sampleMap(uClouds, cloudUv + vec2(-0.0025, 0.0015), whole).r);

      float sun = dot(n, uSun);
      float light = smoothstep(-0.12, 0.35, sun) * (0.25 + 0.95 * max(sun, 0.0));
      float cloudAmount = 0.92;

      if (uLayer > 0) {
        light = max(light, 0.32);
        cloudAmount = uLayer == 1 ? 0.3 : 0.0;
      }
      if (uLayer > 1) {
        float lat = asin(clamp(g.y, -1.0, 1.0)) * 180.0 / PI;
        float lon = (uv.x - 0.5) * 360.0;
        float value = pow(cos(lat * PI / 180.0), 1.5);
        if (uLayer == 3) { float m = dot(n, uMoon); value = m * m; }
        if (uLayer == 4) value = salinity(lon, lat);
        surface = mix(surface * 0.75, ramp(value), water * 0.85);
      }

      vec3 color = surface * light * (1.0 - 0.4 * shadow * cloudAmount);
      vec3 halfway = normalize(uSun + vec3(0.0, 0.0, 1.0));
      float glint = pow(max(dot(n, halfway), 0.0), 70.0) * 0.55 + pow(max(dot(n, halfway), 0.0), 12.0) * 0.07;
      if (uLayer < 2) color += vec3(1.0, 0.9, 0.72) * glint * water * max(sun, 0.0) * (1.0 - cloud);
      color = mix(color, vec3(1.05) * light, cloud * cloudAmount);

      float night = 1.0 - smoothstep(-0.16, 0.12, sun);
      if (uLayer < 2) {
        color += vec3(1.0, 0.66, 0.3) * pow(max(city - 0.06, 0.0), 1.35) * 3.2 * night * (1.0 - 0.7 * cloud);
        color += vec3(0.004, 0.009, 0.022) * night;
      }

      float rim = pow(1.0 - n.z, 3.2);
      color += sky * rim * (0.03 + 0.7 * smoothstep(-0.25, 0.6, sun));
      return vec4(finish(color), 1.0);
    }

    vec4 ringAt(vec3 point) {
      float d = length(point);
      float t = (d - 1.24) / (2.27 - 1.24);
      if (t < 0.0 || t > 1.0) return vec4(0.0);
      vec4 c = textureLod(uRingMap, vec2(t, 0.5), clamp(log2(400.0 / uRadius), 0.0, 6.0));
      return vec4(linear(c.rgb), c.a);
    }

    vec4 planet(vec2 p, float edge) {
      float r = length(p);
      vec4 result = vec4(0.0);
      vec3 sunDir = vec3(rotate(uSun.xy, uRoll), uSun.z);
      vec3 axis = vec3(0.0, uRotation.z, uRotation.w);
      vec3 n = vec3(p, sqrt(max(0.0, 1.0 - r * r)));

      if (r < 1.0 + edge) {
        vec3 g = toGeographic(n);
        vec2 uv = vec2(atan(g.x, g.z) / (2.0 * PI) + 0.5, asin(clamp(g.y, -1.0, 1.0)) / PI + 0.5);
        vec3 color = linear(sampleMap(uMap, uv, uCell).rgb) * 1.5;
        float sun = dot(n, sunDir);
        float light = smoothstep(-0.08, 0.25, sun) * (0.12 + 1.05 * max(sun, 0.0)) + 0.012;
        if (uRing) {
          float along = -dot(n, axis) / dot(sunDir, axis);
          if (along > 0.0) light *= 1.0 - 0.7 * ringAt(n + sunDir * along).a;
        }
        color *= light * (0.72 + 0.28 * n.z);
        result = vec4(finish(color), 1.0) * (1.0 - smoothstep(1.0 - edge, 1.0 + edge, r));
      }

      if (uRing) {
        vec3 q = vec3(p, -(axis.x * p.x + axis.y * p.y) / axis.z);
        vec4 band = ringAt(q);
        if (band.a > 0.0 && (r >= 1.0 || q.z > n.z)) {
          float toward = dot(q, sunDir);
          float away = length(q - sunDir * toward);
          float shade = toward < 0.0 ? smoothstep(0.96, 1.03, away) : 1.0;
          vec4 c = vec4(finish(band.rgb * 1.25 * (0.06 + 0.94 * shade)), 1.0) * band.a * 0.95;
          result = c + result * (1.0 - c.a);
        }
      }
      return result;
    }

    vec4 sunDisc(vec2 p, float edge) {
      float r = length(p);
      float disc = 1.0 - smoothstep(1.0 - edge, 1.0 + edge, r);
      float glow = pow(clamp(1.0 - (r - 1.0) / 2.2, 0.0, 1.0), 3.5) * 0.55;
      vec3 core = mix(vec3(1.0, 0.72, 0.3), vec3(1.0, 0.96, 0.82), sqrt(max(0.0, 1.0 - r * r)));
      return mix(vec4(vec3(1.0, 0.6, 0.22) * glow, glow * 0.6), vec4(core, 1.0), disc);
    }

    void main() {
      float edge = 1.0 / uRadius;
      if (uKind == 1) {
        vec4 c = earth(vPoint, edge);
        float inside = 1.0 - smoothstep(1.0 - edge, 1.0 + edge, length(vPoint));
        outColor = (c.a == 1.0 ? vec4(c.rgb, 1.0) * max(inside, 0.55) : c) * uAlpha;
      } else if (uKind == 2) {
        outColor = sunDisc(vPoint, edge) * uAlpha;
      } else {
        outColor = planet(rotate(vPoint, uRoll), edge) * uAlpha;
      }
    }`;

  const STAR_VERTEX = `#version 300 es
    in vec3 aStar;
    uniform float uRatio;
    out float vBright;
    void main() {
      vBright = aStar.z;
      gl_Position = vec4(aStar.xy, 0.0, 1.0);
      gl_PointSize = (0.9 + aStar.z * 1.5) * uRatio;
    }`;
  const STAR_FRAGMENT = `#version 300 es
    precision mediump float;
    in float vBright;
    out vec4 outColor;
    void main() {
      float a = smoothstep(0.5, 0.15, length(gl_PointCoord - 0.5)) * (0.15 + 0.6 * vBright);
      outColor = vec4(vec3(0.85, 0.92, 1.0) * a, a);
    }`;

  function normalize(v) {
    const length = Math.hypot(...v);
    return v.map((c) => c / length);
  }

  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
  const wrapLon = (lon) => ((((lon + 180) % 360) + 360) % 360) - 180;

  function toVector(lon, lat) {
    const cosLat = Math.cos(lat * DEG);
    return [cosLat * Math.sin(lon * DEG), Math.sin(lat * DEG), cosLat * Math.cos(lon * DEG)];
  }

  function toLinearRgb(hex) {
    return [1, 3, 5].map((i) => (parseInt(hex.slice(i, i + 2), 16) / 255) ** 2.2);
  }

  // Three-cell circulation in arbitrary units (positive u is eastward).
  function windAt(lat) {
    const latitude = Math.abs(lat);
    const toEquator = lat >= 0 ? -1 : 1;
    const s = Math.sin(((latitude % 30) / 30) * Math.PI);
    if (latitude < 30) return { u: -0.35 - 0.55 * s, v: toEquator * 0.4 * s };
    if (latitude < 60) return { u: 0.15 + 1.05 * s, v: -toEquator * 0.25 * s };
    return { u: -0.15 - 0.4 * s, v: toEquator * 0.2 * s };
  }

  function createProgram(gl, vertexSource, fragmentSource) {
    const program = gl.createProgram();
    for (const [type, source] of [[gl.VERTEX_SHADER, vertexSource], [gl.FRAGMENT_SHADER, fragmentSource]]) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      const logs = gl.getAttachedShaders(program).map((shader) => gl.getShaderInfoLog(shader));
      throw new Error(`Hero scene shader failed: ${gl.getProgramInfoLog(program)} ${logs.join(" ")}`);
    }
    const uniforms = {};
    const count = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < count; i += 1) {
      const name = gl.getActiveUniform(program, i).name;
      uniforms[name.replace("[0]", "")] = gl.getUniformLocation(program, name);
    }
    return { program, uniforms };
  }

  class SolarSystem {
    constructor(hero, gl) {
      this.hero = hero;
      this.gl = gl;
      this.canvas = hero.querySelector("#spaceCanvas");
      this.overlay = hero.querySelector("#spaceOverlay");
      this.ctx = this.overlay.getContext("2d");
      this.stage = hero.querySelector("#spaceStage");
      this.sunSlot = hero.querySelector("#sunSlot");
      this.planetButtons = [...hero.querySelectorAll("button[data-planet]")];
      this.layerButtons = [...hero.querySelectorAll("button[data-layer]")];
      this.motionButton = hero.querySelector("#spaceMotion");
      this.readout = hero.querySelector("#spaceReadout");
      this.legend = hero.querySelector("#spaceLegend");

      this.focus = "earth";
      this.layer = "surface";
      this.lon = BODIES.earth.lon;
      this.pitch = BODIES.earth.pitch;
      this.time = 0;
      this.fade = 0;
      this.dragId = null;
      this.lastInteraction = -Infinity;
      this.lastFrame = 0;
      this.frameRequest = null;
      this.onScreen = true;
      this.motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
      this.paused = this.motionQuery.matches;
      this.textures = {};
      this.particles = Array.from({ length: WIND_PARTICLES }, () => this.spawnParticle());
      for (let i = 0; i < WIND_TRAIL * 2; i += 1) this.moveParticles(0.07);

      this.setUpGl();
      this.bindEvents();
      this.setPaused(this.paused);
      this.setLayer(this.layer);
      this.resize();
      this.loadTextures();
    }

    setUpGl() {
      const { gl } = this;
      this.body = createProgram(gl, VERTEX_SHADER, FRAGMENT_SHADER);
      this.stars = createProgram(gl, STAR_VERTEX, STAR_FRAGMENT);

      this.quadBuffer = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuffer);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);

      const stars = new Float32Array(STAR_COUNT * 3);
      for (let i = 0; i < STAR_COUNT; i += 1) {
        stars.set([Math.random() * 2 - 1, Math.random() * 2 - 1, Math.random() ** 4], i * 3);
      }
      this.starBuffer = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, this.starBuffer);
      gl.bufferData(gl.ARRAY_BUFFER, stars, gl.STATIC_DRAW);

      this.blank = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, this.blank);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));

      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.useProgram(this.body.program);
      ["uMap", "uNight", "uClouds", "uRingMap"].forEach((name, unit) => {
        gl.uniform1i(this.body.uniforms[name], unit);
      });
    }

    async loadTexture(name) {
      if (name in this.textures) return;
      this.textures[name] = null;
      const image = new Image();
      image.src = `/textures/${name}.webp`;
      await image.decode();
      const { gl } = this;
      const texture = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      const anisotropy = gl.getExtension("EXT_texture_filter_anisotropic");
      if (anisotropy) gl.texParameterf(gl.TEXTURE_2D, anisotropy.TEXTURE_MAX_ANISOTROPY_EXT, 4);
      this.textures[name] = texture;
      this.requestFrame();
    }

    async loadTextures() {
      const names = ["earth-day", "planets", "earth-clouds", "earth-night", "saturn-ring"];
      const results = await Promise.allSettled(names.map((name) => this.loadTexture(name)));
      for (const result of results) {
        if (result.status === "rejected") console.warn("A hero texture could not be loaded.", result.reason);
      }
    }

    bindEvents() {
      const { stage } = this;
      stage.addEventListener("pointerdown", (event) => this.startDrag(event));
      stage.addEventListener("pointermove", (event) => this.movePointer(event));
      stage.addEventListener("pointerup", (event) => this.endDrag(event));
      stage.addEventListener("pointercancel", (event) => this.endDrag(event));
      stage.addEventListener("pointerleave", () => this.showLocation(null));
      stage.addEventListener("keydown", (event) => this.handleKey(event));

      for (const button of this.planetButtons) {
        button.addEventListener("click", () => this.setFocus(button.dataset.planet));
      }
      for (const button of this.layerButtons) {
        button.addEventListener("click", () => this.setLayer(button.dataset.layer));
      }
      this.motionButton.addEventListener("click", () => this.setPaused(!this.paused));
      this.motionQuery.addEventListener("change", (event) => this.setPaused(event.matches));

      document.addEventListener("visibilitychange", () => this.requestFrame());
      this.canvas.addEventListener("webglcontextlost", () => {
        this.lost = true;
        this.hero.classList.replace("has-scene", "no-scene");
      });
      new ResizeObserver(() => this.resize()).observe(this.hero);
      // Drawing stops completely while the hero is scrolled out of view.
      new IntersectionObserver(([entry]) => {
        this.onScreen = entry.isIntersecting;
        this.requestFrame();
      }).observe(this.hero);
    }

    setFocus(name) {
      if (!BODIES[name] || name === this.focus) return;
      this.focus = name;
      this.lon = BODIES[name].lon ?? 0;
      this.pitch = BODIES[name].pitch;
      this.fade = this.motionQuery.matches ? 1 : 0;
      for (const button of this.planetButtons) {
        button.setAttribute("aria-pressed", String(button.dataset.planet === name));
      }
      this.stage.setAttribute("aria-label", `Rotatable 3D view of ${name[0].toUpperCase()}${name.slice(1)}`);
      this.hero.classList.toggle("is-earth", name === "earth");
      this.showLocation(null);
      if (name !== "earth") {
        this.loadTexture(name).catch((error) => {
          console.warn(`The detailed ${name} texture could not be loaded.`, error);
        });
      }
      this.requestFrame();
    }

    setLayer(name) {
      if (!(name in LAYERS)) return;
      this.layer = name;
      for (const button of this.layerButtons) {
        button.setAttribute("aria-pressed", String(button.dataset.layer === name));
      }
      const layer = LAYERS[name];
      this.legend.classList.toggle("is-empty", !layer);
      if (layer) {
        this.legend.querySelector("[data-legend=low]").textContent = layer.low;
        this.legend.querySelector("[data-legend=high]").textContent = layer.high;
        this.legend.querySelector("[data-legend=note]").textContent = layer.note;
        this.legend.querySelector("[data-legend=bar]").style.backgroundImage =
          `linear-gradient(90deg, ${layer.ramp.join(", ")})`;
        this.ramp = new Float32Array(layer.ramp.flatMap(toLinearRgb));
      }
      this.requestFrame();
    }

    setPaused(paused) {
      this.paused = paused;
      this.motionButton.setAttribute("aria-label", paused ? "Play animation" : "Pause animation");
      this.motionButton.dataset.state = paused ? "paused" : "playing";
      this.requestFrame();
    }

    resize() {
      const { clientWidth, clientHeight } = this.hero;
      const ratio = clamp(window.devicePixelRatio || 1, 1, 2);
      this.width = clientWidth;
      this.height = clientHeight;
      this.ratio = ratio;
      for (const canvas of [this.canvas, this.overlay]) {
        canvas.width = Math.round(clientWidth * ratio);
        canvas.height = Math.round(clientHeight * ratio);
      }
      this.ctx.setTransform(ratio, 0, 0, ratio, 0, 0);

      // Positions come from the page layout, so CSS alone decides where each body sits.
      const origin = this.hero.getBoundingClientRect();
      const place = (element) => {
        const rect = element.getBoundingClientRect();
        return {
          x: rect.left - origin.left + rect.width / 2,
          y: rect.top - origin.top + rect.height / 2,
          width: rect.width,
          height: rect.height,
        };
      };
      this.stageBox = place(this.stage);
      this.radius = Math.min(this.stageBox.width, this.stageBox.height) * 0.42;
      this.slots = this.planetButtons.map((button) => ({
        name: button.dataset.planet,
        ...place(button.querySelector(".planet-slot")),
      }));
      this.sunBox = place(this.sunSlot);
      this.draw();
    }

    /* Interaction */

    rotate(lonDelta, pitchDelta) {
      this.lon = wrapLon(this.lon + lonDelta);
      this.pitch = clamp(this.pitch + pitchDelta, -MAX_PITCH, MAX_PITCH);
      this.lastInteraction = performance.now();
      this.requestFrame();
    }

    startDrag(event) {
      if (event.button !== 0 || !event.isPrimary) return;
      this.dragId = event.pointerId;
      this.dragX = event.clientX;
      this.dragY = event.clientY;
      this.stage.setPointerCapture(event.pointerId);
    }

    movePointer(event) {
      if (!event.isPrimary) return;
      if (event.pointerId === this.dragId) {
        const degreesPerPixel = 1 / (this.radius * DEG);
        this.rotate((this.dragX - event.clientX) * degreesPerPixel, (event.clientY - this.dragY) * degreesPerPixel);
        this.dragX = event.clientX;
        this.dragY = event.clientY;
      }
      this.showLocation(this.focus === "earth" ? this.locate(event) : null);
    }

    endDrag(event) {
      if (event.pointerId !== this.dragId) return;
      this.dragId = null;
      this.lastInteraction = performance.now();
    }

    handleKey(event) {
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      const turns = { ArrowLeft: [-8, 0], ArrowRight: [8, 0], ArrowUp: [0, 6], ArrowDown: [0, -6] };
      if (!turns[event.key]) return;
      event.preventDefault();
      this.rotate(...turns[event.key]);
    }

    locate(event) {
      const origin = this.hero.getBoundingClientRect();
      const x = (event.clientX - origin.left - this.stageBox.x) / this.radius;
      const y = (this.stageBox.y - (event.clientY - origin.top)) / this.radius;
      const squared = x * x + y * y;
      if (squared > 1) return null;
      const z = Math.sqrt(1 - squared);
      const sin = Math.sin(this.pitch * DEG);
      const cos = Math.cos(this.pitch * DEG);
      return {
        lat: Math.asin(clamp(y * cos + z * sin, -1, 1)) / DEG,
        lon: wrapLon(Math.atan2(x, z * cos - y * sin) / DEG + this.lon),
      };
    }

    showLocation(location) {
      this.readout.textContent = location
        ? `${Math.abs(location.lat).toFixed(1)}° ${location.lat >= 0 ? "N" : "S"}, ` +
          `${Math.abs(location.lon).toFixed(1)}° ${location.lon >= 0 ? "E" : "W"}`
        : "Drag to rotate";
    }

    /* Animation */

    requestFrame() {
      if (this.frameRequest === null && this.onScreen && !document.hidden && !this.lost) {
        this.frameRequest = window.requestAnimationFrame((now) => this.frame(now));
      }
    }

    frame(now) {
      this.frameRequest = null;
      const elapsed = now - this.lastFrame;
      const fading = this.fade < 1;
      if (this.dragId === null && (fading || !this.paused) && elapsed < FRAME_INTERVAL_MS - 2) {
        this.requestFrame();
        return;
      }
      this.lastFrame = now;
      const seconds = Math.min(0.1, elapsed / 1000);
      if (this.focusTexture()) {
        this.fade = this.motionQuery.matches ? 1 : Math.min(1, this.fade + seconds / FADE_SECONDS);
      }
      if (!this.paused) {
        this.time += seconds;
        if (this.dragId === null && now - this.lastInteraction > SPIN_RESUME_DELAY_MS) {
          this.lon = wrapLon(this.lon + SPIN_DEG_PER_SECOND * seconds);
        }
        if (this.layer === "wind" && this.focus === "earth") this.moveParticles(seconds);
      }
      this.draw();
      if (!this.paused || (this.fade < 1 && this.focusTexture())) this.requestFrame();
    }

    spawnParticle() {
      return {
        lon: Math.random() * 360 - 180,
        lat: Math.asin(Math.random() * 1.96 - 0.98) / DEG,
        life: 1 + Math.random() * 4,
        speed: 0,
        trail: [],
      };
    }

    moveParticles(seconds) {
      const degreesPerUnit = 16 * seconds;
      this.particles.forEach((particle, index) => {
        particle.life -= seconds;
        if (particle.life <= 0 || Math.abs(particle.lat) > 84) {
          this.particles[index] = this.spawnParticle();
          return;
        }
        const wind = windAt(particle.lat);
        particle.lon = wrapLon(particle.lon + (wind.u * degreesPerUnit) / Math.max(0.2, Math.cos(particle.lat * DEG)));
        particle.lat += wind.v * degreesPerUnit;
        particle.speed = clamp(Math.hypot(wind.u, wind.v) / 1.2, 0, 1);
        particle.trail.push(toVector(particle.lon, particle.lat));
        if (particle.trail.length > WIND_TRAIL) particle.trail.shift();
      });
    }

    /* Drawing */

    focusTexture() {
      if (this.focus === "earth") return this.textures["earth-day"];
      return this.textures[this.focus] || this.textures.planets;
    }

    moonDirection() {
      const angle = this.time * MOON_RAD_PER_SECOND - 0.55;
      return normalize([Math.cos(angle), Math.sin(angle) * -0.42, Math.sin(angle)]);
    }

    draw() {
      if (!this.width || this.lost) return;
      const { gl } = this;
      gl.viewport(0, 0, this.canvas.width, this.canvas.height);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      this.drawStars();

      gl.useProgram(this.body.program);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuffer);
      const corner = gl.getAttribLocation(this.body.program, "aCorner");
      gl.enableVertexAttribArray(corner);
      gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);
      gl.uniform2f(this.body.uniforms.uViewport, this.width, this.height);
      gl.uniform3fv(this.body.uniforms.uSun, SUN);

      this.drawFocus();
      this.drawLineUp();
      this.drawOverlay();
    }

    drawStars() {
      const { gl, stars } = this;
      gl.useProgram(stars.program);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.starBuffer);
      const location = gl.getAttribLocation(stars.program, "aStar");
      gl.enableVertexAttribArray(location);
      gl.vertexAttribPointer(location, 3, gl.FLOAT, false, 0, 0);
      gl.uniform1f(stars.uniforms.uRatio, this.ratio);
      gl.drawArrays(gl.POINTS, 0, STAR_COUNT);
    }

    drawBody({ kind = 0, x, y, radius, extent = 1.08, lon = 0, pitch = 0, roll = 0, alpha = 1, ring = false, cell, maps, layer = 0 }) {
      const { gl } = this;
      const { uniforms } = this.body;
      gl.uniform1i(uniforms.uKind, kind);
      gl.uniform1i(uniforms.uLayer, layer);
      gl.uniform1i(uniforms.uRing, ring ? 1 : 0);
      gl.uniform2f(uniforms.uCenter, x, y);
      gl.uniform1f(uniforms.uRadius, radius);
      gl.uniform1f(uniforms.uExtent, extent);
      gl.uniform1f(uniforms.uAlpha, alpha);
      gl.uniform1f(uniforms.uRoll, roll * DEG);
      gl.uniform4f(uniforms.uRotation, Math.cos(lon * DEG), Math.sin(lon * DEG), Math.cos(pitch * DEG), Math.sin(pitch * DEG));
      if (cell === undefined) gl.uniform4f(uniforms.uCell, 0, 0, 1, 1);
      // Textures are flipped on upload, so atlas rows count from the bottom.
      else gl.uniform4f(uniforms.uCell, (cell % 2) * 0.5, 0.75 - Math.floor(cell / 2) * 0.25, 0.5, 0.25);
      maps.forEach((texture, unit) => {
        gl.activeTexture(gl.TEXTURE0 + unit);
        gl.bindTexture(gl.TEXTURE_2D, texture || this.blank);
      });
      gl.activeTexture(gl.TEXTURE0);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }

    drawEarthBody(options) {
      const { textures } = this;
      if (!textures["earth-day"]) return;
      this.drawBody({
        kind: 1,
        extent: 1.22,
        maps: [textures["earth-day"], textures["earth-night"], textures["earth-clouds"], null],
        ...options,
      });
    }

    drawPlanet(name, options) {
      const body = BODIES[name];
      const detailed = options.detailed && this.textures[name];
      if (!detailed && !this.textures.planets) return;
      this.drawBody({
        extent: body.ring ? 2.35 : 1.08,
        roll: body.roll,
        ring: Boolean(body.ring && this.textures["saturn-ring"]),
        cell: detailed ? undefined : body.cell,
        maps: [detailed || this.textures.planets, null, null, this.textures["saturn-ring"]],
        ...options,
      });
    }

    drawFocus() {
      const { x, y } = this.stageBox;
      const eased = 1 - (1 - this.fade) ** 3;
      const view = { x, y, lon: this.lon, pitch: this.pitch, alpha: eased };
      const scale = 0.94 + 0.06 * eased;

      if (this.focus !== "earth") {
        const ringScale = BODIES[this.focus].ring ? 0.56 : 0.92;
        this.drawPlanet(this.focus, { ...view, radius: this.radius * scale * ringScale, detailed: true });
        return;
      }

      const { gl } = this;
      const moon = this.moonDirection();
      gl.uniform3fv(this.body.uniforms.uMoon, moon);
      if (this.ramp) gl.uniform3fv(this.body.uniforms.uRamp, this.ramp);
      gl.uniform1f(this.body.uniforms.uCloudShift, this.time * 0.0004);

      const drawMoon = () => {
        if (!this.textures.planets) return;
        this.drawBody({
          x: x + moon[0] * this.radius * MOON_ORBIT,
          y: y - moon[1] * this.radius * MOON_ORBIT,
          radius: this.radius * MOON_SIZE * (1 + moon[2] * 0.12),
          lon: 0,
          cell: MOON_CELL,
          alpha: eased,
          maps: [this.textures.planets, null, null, null],
        });
      };
      if (moon[2] < 0) drawMoon();
      this.drawEarthBody({ ...view, radius: this.radius * scale, layer: LAYER_INDEX[this.layer] });
      if (moon[2] >= 0) drawMoon();
    }

    drawLineUp() {
      const slotScale = Math.min(1, this.slots[0].width / 92);
      this.drawBody({
        kind: 2,
        x: this.sunBox.x,
        y: this.sunBox.y,
        radius: this.sunBox.height / 2,
        extent: 3.2,
        maps: [null, null, null, null],
      });
      for (const slot of this.slots) {
        const body = BODIES[slot.name];
        const view = {
          x: slot.x,
          y: slot.y,
          radius: body.size * slotScale,
          lon: this.time * 9 + (body.lon ?? 0),
          pitch: body.pitch,
        };
        if (slot.name === "earth") this.drawEarthBody(view);
        else this.drawPlanet(slot.name, view);
      }
    }

    project([x, y, z]) {
      const { cosLon, sinLon, cosPitch, sinPitch } = this.view;
      const turnedX = x * cosLon - z * sinLon;
      const turnedZ = x * sinLon + z * cosLon;
      return {
        x: this.stageBox.x + turnedX * this.radius,
        y: this.stageBox.y - (y * cosPitch - turnedZ * sinPitch) * this.radius,
        depth: y * sinPitch + turnedZ * cosPitch,
      };
    }

    drawOverlay() {
      const { ctx } = this;
      ctx.clearRect(0, 0, this.width, this.height);
      if (this.focus !== "earth" || this.fade < 1) return;
      this.view = {
        cosLon: Math.cos(this.lon * DEG),
        sinLon: Math.sin(this.lon * DEG),
        cosPitch: Math.cos(this.pitch * DEG),
        sinPitch: Math.sin(this.pitch * DEG),
      };
      if (this.layer === "wind") this.drawWind();
      this.drawCities();
    }

    drawWind() {
      const { ctx } = this;
      const { ramp } = LAYERS.wind;
      const paths = ramp.map(() => new Path2D());
      for (const { trail, speed } of this.particles) {
        const path = paths[Math.round(speed * (ramp.length - 1))];
        let drawing = false;
        for (const vector of trail) {
          const point = this.project(vector);
          if (point.depth <= 0.05) {
            drawing = false;
          } else if (drawing) {
            path.lineTo(point.x, point.y);
          } else {
            path.moveTo(point.x, point.y);
            drawing = true;
          }
        }
      }
      ctx.lineWidth = 1.3;
      ctx.lineCap = "round";
      ctx.globalAlpha = 0.8;
      paths.forEach((path, index) => {
        ctx.strokeStyle = ramp[index];
        ctx.stroke(path);
      });
      ctx.globalAlpha = 1;
    }

    drawCities() {
      const { ctx } = this;
      ctx.font = '700 12px "Be Vietnam Pro", system-ui, sans-serif';
      ctx.textBaseline = "middle";
      ctx.lineJoin = "round";
      for (const city of CITIES) {
        const point = this.project(toVector(city.lon, city.lat));
        if (point.depth < 0.25) continue;
        ctx.globalAlpha = clamp((point.depth - 0.25) / 0.2, 0, 1);
        ctx.beginPath();
        ctx.arc(point.x, point.y, 3.5, 0, TWO_PI);
        ctx.fillStyle = "#ffffff";
        ctx.fill();
        ctx.beginPath();
        ctx.arc(point.x, point.y, 7, 0, TWO_PI);
        ctx.strokeStyle = "rgba(255, 255, 255, 0.65)";
        ctx.lineWidth = 1.25;
        ctx.stroke();

        ctx.textAlign = city.left ? "right" : "left";
        const labelX = point.x + (city.left ? -13 : 13);
        ctx.strokeStyle = "rgba(3, 10, 24, 0.75)";
        ctx.lineWidth = 3.5;
        ctx.strokeText(city.name, labelX, point.y);
        ctx.fillText(city.name, labelX, point.y);
      }
      ctx.globalAlpha = 1;
    }
  }

  const hero = document.getElementById("hero");
  const gl = hero.querySelector("#spaceCanvas").getContext("webgl2", { antialias: false, premultipliedAlpha: true });
  if (gl) {
    // Shown before the scene is built, because it measures the controls' layout.
    hero.classList.add("has-scene", "is-earth");
    try {
      new SolarSystem(hero, gl);
    } catch (error) {
      console.error("The 3D scene could not start.", error);
      hero.classList.replace("has-scene", "no-scene");
    }
  } else {
    hero.classList.add("no-scene");
  }
})();
