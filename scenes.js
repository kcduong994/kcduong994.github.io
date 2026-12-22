// The two smaller animated scenes: the estuary cross-section and the Personal Note coast.
(() => {
  "use strict";

  const TWO_PI = Math.PI * 2;
  const FRAME_INTERVAL_MS = 1000 / 30;
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
  const mix = (a, b, t) => a + (b - a) * t;

  // Runs a scene only while it is visible, and gives it a pause button.
  // `scene` provides resize(width, height), update(seconds), and draw(ctx).
  function runScene(canvas, button, scene) {
    const ctx = canvas.getContext("2d");
    let paused = reducedMotion.matches;
    let visible = false;
    let request = null;
    let last = 0;

    function frame(now) {
      request = null;
      const elapsed = now - last;
      if (!paused && elapsed < FRAME_INTERVAL_MS - 2) {
        requestDraw();
        return;
      }
      last = now;
      if (!paused) scene.update(Math.min(0.1, elapsed / 1000));
      scene.draw(ctx);
      if (!paused) requestDraw();
    }

    function requestDraw() {
      if (request === null && visible && !document.hidden) request = window.requestAnimationFrame(frame);
    }

    function setPaused(value) {
      paused = value;
      button.dataset.state = paused ? "paused" : "playing";
      button.setAttribute("aria-label", paused ? "Play animation" : "Pause animation");
      requestDraw();
    }

    button.addEventListener("click", () => setPaused(!paused));
    reducedMotion.addEventListener("change", (event) => setPaused(event.matches));
    document.addEventListener("visibilitychange", requestDraw);
    new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      requestDraw();
    }).observe(canvas);
    new ResizeObserver(() => {
      const ratio = clamp(window.devicePixelRatio || 1, 1, 2);
      canvas.width = Math.round(canvas.clientWidth * ratio);
      canvas.height = Math.round(canvas.clientHeight * ratio);
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      scene.resize(canvas.clientWidth, canvas.clientHeight);
      scene.draw(ctx);
    }).observe(canvas);

    setPaused(paused);
    return { requestDraw };
  }

  /* Estuary: fresh water flows seaward over a salt wedge that retreats as river flow grows. */

  const SURFACE = 0.2;
  const FIELD_WIDTH = 200;
  const FIELD_HEIGHT = 110;
  const TRACER_COUNT = 190;
  const TRACER_TRAIL = 9;
  const TIDE_PERIOD_SECONDS = 14;
  // Fresh to salt; dark enough for white labels everywhere.
  const SALINITY_STOPS = [[19, 122, 134], [28, 98, 184], [14, 42, 116]];

  class Estuary {
    constructor(slider) {
      this.slider = slider;
      this.flow = this.targetFlow();
      this.time = 0;
      this.field = document.createElement("canvas");
      this.field.width = FIELD_WIDTH;
      this.field.height = FIELD_HEIGHT;
      this.fieldCtx = this.field.getContext("2d");
      this.pixels = this.fieldCtx.createImageData(FIELD_WIDTH, FIELD_HEIGHT);
      this.tracers = Array.from({ length: TRACER_COUNT }, () => ({ x: Math.random(), depth: Math.random(), trail: [] }));
      for (let i = 0; i < TRACER_TRAIL; i += 1) this.moveTracers(0.05);
    }

    targetFlow() {
      return Number(this.slider.value) / 100;
    }

    resize(width, height) {
      this.width = width;
      this.height = height;
    }

    bed(x) {
      const slope = x * x * (3 - 2 * x);
      return 0.56 + 0.32 * slope + 0.01 * Math.sin(x * 15);
    }

    toe() {
      return mix(0.1, 0.64, this.flow) - 0.045 * Math.sin((this.time / TIDE_PERIOD_SECONDS) * TWO_PI);
    }

    salinity(x, y, toe) {
      const bed = this.bed(x);
      const rise = x > toe ? 0.88 * ((x - toe) / (1 - toe)) ** 0.62 : (x - toe) * 3;
      const interfaceY = bed - (bed - SURFACE) * rise;
      return 1 / (1 + Math.exp((interfaceY - y) / (0.018 + 0.022 * x)));
    }

    update(seconds) {
      this.time += seconds;
      this.flow += (this.targetFlow() - this.flow) * Math.min(1, seconds * 2.5);
      this.moveTracers(seconds);
    }

    moveTracers(seconds) {
      const toe = this.toe();
      const river = mix(0.05, 0.14, this.flow);
      for (const tracer of this.tracers) {
        const bed = this.bed(tracer.x);
        const y = mix(SURFACE, bed, tracer.depth);
        const salt = this.salinity(tracer.x, y, toe);
        tracer.x += mix(river, -0.045, salt) * seconds;
        // Salt water mixes upward near the toe and leaves with the river flow.
        tracer.depth -= salt * 0.035 * seconds * (1 + 3 * Math.max(0, 1 - Math.abs(tracer.x - toe) * 6));
        tracer.trail.push([tracer.x, mix(SURFACE, this.bed(tracer.x), tracer.depth)]);
        if (tracer.trail.length > TRACER_TRAIL) tracer.trail.shift();
        if (tracer.x > 1.02 || tracer.x < -0.02 || tracer.depth < 0.03) {
          const fromSea = Math.random() < 0.4;
          tracer.x = fromSea ? 1 : 0;
          tracer.depth = fromSea ? mix(0.35, 0.97, Math.random()) : mix(0.05, 0.95, Math.random());
          tracer.trail.length = 0;
        }
      }
    }

    paintField() {
      const { data } = this.pixels;
      const toe = this.toe();
      for (let row = 0; row < FIELD_HEIGHT; row += 1) {
        const y = mix(SURFACE, 1, row / (FIELD_HEIGHT - 1));
        for (let column = 0; column < FIELD_WIDTH; column += 1) {
          const position = this.salinity(column / (FIELD_WIDTH - 1), y, toe) * 2;
          const low = position < 1 ? 0 : 1;
          const from = SALINITY_STOPS[low];
          const to = SALINITY_STOPS[low + 1];
          const index = (row * FIELD_WIDTH + column) * 4;
          for (let channel = 0; channel < 3; channel += 1) {
            data[index + channel] = mix(from[channel], to[channel], position - low);
          }
          data[index + 3] = 255;
        }
      }
      this.fieldCtx.putImageData(this.pixels, 0, 0);
    }

    draw(ctx) {
      const { width, height } = this;
      if (!width) return;
      // Without animation, the slider still has to take effect at once.
      if (reducedMotion.matches) this.flow = this.targetFlow();

      const sky = ctx.createLinearGradient(0, 0, 0, SURFACE * height);
      sky.addColorStop(0, "#0b1730");
      sky.addColorStop(1, "#1d3a68");
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, width, height);

      this.paintField();
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(0, height);
      for (let x = 0; x <= width; x += 6) ctx.lineTo(x, this.surfaceY(x));
      ctx.lineTo(width, this.surfaceY(width));
      ctx.lineTo(width, height);
      ctx.clip();
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(this.field, 0, SURFACE * height - 4, width, (1 - SURFACE) * height + 4);
      this.drawTracers(ctx);
      ctx.restore();

      ctx.beginPath();
      for (let x = 0; x <= width + 6; x += 6) ctx.lineTo(x, this.surfaceY(x));
      ctx.strokeStyle = "rgba(226, 240, 255, 0.85)";
      ctx.lineWidth = 1.5;
      ctx.stroke();
      this.drawBed(ctx);
    }

    surfaceY(x) {
      return SURFACE * this.height + 1.6 * Math.sin(x * 0.035 - this.time * 1.4) + Math.sin(x * 0.081 + this.time * 0.9);
    }

    drawTracers(ctx) {
      const { width, height } = this;
      ctx.beginPath();
      for (const { trail } of this.tracers) {
        trail.forEach(([x, y], index) => {
          if (index === 0) ctx.moveTo(x * width, y * height);
          else ctx.lineTo(x * width, y * height);
        });
      }
      ctx.strokeStyle = "rgba(232, 244, 255, 0.5)";
      ctx.lineWidth = 1.4;
      ctx.lineCap = "round";
      ctx.stroke();
    }

    drawBed(ctx) {
      const { width, height } = this;
      const layers = [["#a58a5c", 0], ["#6f5a3b", 0.022], ["#4a3c29", 0.07]];
      for (const [color, offset] of layers) {
        ctx.beginPath();
        ctx.moveTo(0, height);
        for (let x = 0; x <= width + 6; x += 6) ctx.lineTo(x, (this.bed(x / width) + offset) * height);
        ctx.lineTo(width, height);
        ctx.fillStyle = color;
        ctx.fill();
      }
    }
  }

  const estuaryCanvas = document.getElementById("estuaryCanvas");
  const flowSlider = document.getElementById("riverFlow");
  const estuaryRun = runScene(estuaryCanvas, document.getElementById("estuaryMotion"), new Estuary(flowSlider));
  flowSlider.addEventListener("input", () => estuaryRun.requestDraw());

  /* Personal Note: rotating quotes above a dusk coast with a lighthouse. */

  const QUOTE_SECONDS = 8;
  const WORD_DELAY_MS = 70;
  const BEAM_RAD_PER_SECOND = 0.55;
  const NIGHT_STARS = 130;
  const GLINTS = 120;

  class Coast {
    constructor(quotes, buttons) {
      this.quotes = quotes;
      this.buttons = buttons;
      this.time = 0.6;
      this.quoteAge = 0;
      this.active = 0;
      this.stars = Array.from({ length: NIGHT_STARS }, () => ({
        x: Math.random(),
        y: Math.random() ** 1.4,
        size: 0.5 + Math.random() ** 5 * 1.3,
        phase: Math.random() * TWO_PI,
      }));
      this.glints = Array.from({ length: GLINTS }, () => ({
        spread: Math.random() + Math.random() - 1,
        depth: Math.random(),
        phase: Math.random() * TWO_PI,
        speed: 0.7 + Math.random() * 1.3,
      }));

      for (const quote of quotes) {
        const words = quote.textContent.trim().split(/\s+/);
        quote.replaceChildren(...words.flatMap((word, index) => {
          const span = document.createElement("span");
          span.textContent = word;
          span.style.animationDelay = `${index * WORD_DELAY_MS}ms`;
          return [span, " "];
        }));
      }
      buttons.forEach((button, index) => button.addEventListener("click", () => this.show(index)));
    }

    show(index) {
      this.active = index;
      this.quoteAge = 0;
      this.quotes.forEach((quote, i) => quote.classList.toggle("is-active", i === index));
      this.buttons.forEach((button, i) => button.setAttribute("aria-pressed", String(i === index)));
    }

    resize(width, height) {
      this.width = width;
      this.height = height;
      this.horizon = height - clamp(height * 0.24, 100, 170);
      this.tower = clamp(width * 0.11, 72, 150);
      this.lampX = width * 0.85;
      this.land = this.tower * 0.22;
      this.lampY = this.horizon - this.land - this.tower * 0.86;
    }

    update(seconds) {
      this.time += seconds;
      this.quoteAge += seconds;
      if (this.quoteAge > QUOTE_SECONDS) this.show((this.active + 1) % this.quotes.length);
    }

    draw(ctx) {
      if (!this.width) return;
      this.drawSky(ctx);
      this.drawBeam(ctx);
      this.drawSea(ctx);
      this.drawLighthouse(ctx);
    }

    drawSky(ctx) {
      const { width, horizon } = this;
      const sky = ctx.createLinearGradient(0, 0, 0, horizon);
      sky.addColorStop(0, "#071126");
      sky.addColorStop(0.6, "#12264a");
      sky.addColorStop(0.86, "#33486b");
      sky.addColorStop(1, "#c08a68");
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, width, horizon + 2);

      ctx.fillStyle = "#e8f0ff";
      for (const star of this.stars) {
        ctx.globalAlpha = (0.3 + 0.25 * Math.sin(this.time * 0.9 + star.phase)) * (1 - star.y);
        ctx.beginPath();
        ctx.arc(star.x * width, star.y * horizon * 0.8, star.size, 0, TWO_PI);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }

    // Two opposite beams turn about a vertical axis, so their visible length follows the cosine.
    drawBeam(ctx) {
      const { lampX, lampY, width } = this;
      const turn = Math.cos(this.time * BEAM_RAD_PER_SECOND);
      for (const direction of [turn, -turn]) {
        const reach = direction * width * 0.85;
        const spread = Math.abs(reach) * 0.075 + 4;
        const light = ctx.createLinearGradient(lampX, 0, lampX + reach, 0);
        light.addColorStop(0, "rgba(255, 226, 170, 0.42)");
        light.addColorStop(0.35, "rgba(255, 226, 170, 0.12)");
        light.addColorStop(1, "rgba(255, 226, 170, 0)");
        ctx.fillStyle = light;
        ctx.beginPath();
        ctx.moveTo(lampX, lampY - 2);
        ctx.lineTo(lampX + reach, lampY - spread);
        ctx.lineTo(lampX + reach, lampY + spread);
        ctx.lineTo(lampX, lampY + 2);
        ctx.fill();
      }
    }

    drawSea(ctx) {
      const { width, height, horizon, time } = this;
      const depth = height - horizon;
      const sea = ctx.createLinearGradient(0, horizon, 0, height);
      sea.addColorStop(0, "#5d5f70");
      sea.addColorStop(0.18, "#24365a");
      sea.addColorStop(1, "#050b1a");
      ctx.fillStyle = sea;
      ctx.fillRect(0, horizon, width, depth);

      for (const glint of this.glints) {
        const shine = Math.max(0, Math.sin(time * glint.speed + glint.phase)) ** 3;
        if (shine < 0.02) continue;
        const y = horizon + 3 + glint.depth ** 1.5 * depth * 0.7;
        const x = this.lampX - width * 0.03 + glint.spread * (14 + glint.depth * width * 0.2);
        ctx.globalAlpha = shine * 0.7 * (1 - glint.depth * 0.6);
        ctx.fillStyle = "#ffd9a3";
        ctx.fillRect(x, y, 5 + glint.depth * 20, 1 + glint.depth);
      }
      ctx.globalAlpha = 1;

      const swells = [
        { at: 0.3, height: 2.5, length: 0.022, speed: 0.5, color: "rgba(20, 38, 72, 0.6)" },
        { at: 0.5, height: 4, length: 0.014, speed: -0.42, color: "rgba(12, 25, 52, 0.7)" },
        { at: 0.72, height: 6, length: 0.009, speed: 0.36, color: "#050b1a" },
      ];
      for (const swell of swells) {
        ctx.beginPath();
        ctx.moveTo(0, height);
        for (let x = 0; x <= width + 8; x += 8) {
          const wave = Math.sin(x * swell.length + time * swell.speed) +
            0.45 * Math.sin(x * swell.length * 2.3 - time * swell.speed * 1.6);
          ctx.lineTo(x, horizon + depth * swell.at + wave * swell.height);
        }
        ctx.lineTo(width, height);
        ctx.fillStyle = swell.color;
        ctx.fill();
      }
    }

    drawLighthouse(ctx) {
      const { width, horizon, tower, lampX, lampY, land } = this;
      ctx.fillStyle = "#060d1d";
      ctx.beginPath();
      ctx.moveTo(lampX - tower * 1.5, horizon + 5);
      ctx.bezierCurveTo(lampX - tower, horizon - 2, lampX - tower * 0.6, horizon - land * 1.1, lampX, horizon - land);
      ctx.bezierCurveTo(lampX + tower * 0.6, horizon - land * 1.1, lampX + tower, horizon - land * 2.2, width + 4, horizon - land * 2);
      ctx.lineTo(width + 4, horizon + 9);
      ctx.fill();

      const base = horizon - land + 2;
      const half = tower * 0.085;
      const gallery = lampY + tower * 0.09;
      ctx.beginPath();
      ctx.moveTo(lampX - half * 1.35, base);
      ctx.lineTo(lampX - half * 0.8, gallery);
      ctx.lineTo(lampX + half * 0.8, gallery);
      ctx.lineTo(lampX + half * 1.35, base);
      ctx.fill();
      ctx.fillRect(lampX - half * 1.2, gallery - 2, half * 2.4, 3);
      ctx.beginPath();
      ctx.moveTo(lampX - half * 0.9, lampY - tower * 0.055);
      ctx.lineTo(lampX, lampY - tower * 0.14);
      ctx.lineTo(lampX + half * 0.9, lampY - tower * 0.055);
      ctx.fill();

      // The lamp is brightest when a beam points at the viewer.
      const facing = Math.abs(Math.sin(this.time * BEAM_RAD_PER_SECOND)) ** 6;
      const radius = tower * (0.14 + 0.3 * facing);
      const glow = ctx.createRadialGradient(lampX, lampY, 0, lampX, lampY, radius);
      glow.addColorStop(0, "rgba(255, 244, 214, 1)");
      glow.addColorStop(0.2, `rgba(255, 226, 170, ${0.5 + 0.4 * facing})`);
      glow.addColorStop(1, "rgba(255, 226, 170, 0)");
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(lampX, lampY, radius, 0, TWO_PI);
      ctx.fill();
    }
  }

  runScene(
    document.getElementById("noteCanvas"),
    document.getElementById("noteMotion"),
    new Coast(
      [...document.querySelectorAll("#quotes li")],
      [...document.querySelectorAll("button[data-quote]")],
    ),
  );
})();
