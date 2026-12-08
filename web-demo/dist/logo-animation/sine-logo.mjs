import { duration, height, sampleLogo, width } from "./motion.mjs";

const atlas = new Image();
atlas.src = new URL("./letters.png", import.meta.url).href;

class SineLogo extends HTMLElement {
  static observedAttributes = ["ink", "background"];

  constructor() {
    super();
    const shadow = this.attachShadow({ mode: "open" });
    shadow.innerHTML = `<style>
      :host { display: block; }
      canvas { display: block; width: 100%; height: auto; }
    </style><canvas aria-hidden="true"></canvas>`;
    this.canvas = shadow.querySelector("canvas");
    this.canvas.width = width;
    this.canvas.height = height;
    this.context = this.canvas.getContext("2d");
    this.time = 0;
    this.frame = 0;
    this.generation = 0;
  }

  connectedCallback() {
    if (!this.hasAttribute("role")) this.setAttribute("role", "img");
    if (!this.hasAttribute("aria-label")) this.setAttribute("aria-label", "Suno Is Not Enough — SINE");
    this.play();
  }

  disconnectedCallback() {
    this.generation++;
    cancelAnimationFrame(this.frame);
  }

  attributeChangedCallback() {
    if (atlas.complete && atlas.naturalWidth) this.draw(this.time);
  }

  async play() {
    const generation = ++this.generation;
    cancelAnimationFrame(this.frame);
    await atlas.decode();
    if (!this.isConnected || generation !== this.generation) return;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
      this.draw(duration);
      return;
    }
    const start = performance.now();
    const tick = now => {
      this.draw(Math.min(duration, Math.max(0, (now - start) / 1000)));
      if (this.time < duration) this.frame = requestAnimationFrame(tick);
    };
    tick(start);
  }

  draw(seconds) {
    this.time = seconds;
    const ctx = this.context;
    ctx.clearRect(0, 0, width, height);
    for (const glyph of sampleLogo(seconds)) {
      if (glyph.opacity === 0) continue;
      ctx.globalAlpha = glyph.opacity;
      ctx.drawImage(atlas, glyph.sourceX, 0, glyph.sourceWidth, glyph.sourceHeight,
        glyph.x, glyph.y, glyph.width, glyph.height);
    }
    ctx.globalAlpha = 1;
    const white = this.getAttribute("ink") === "white";
    if (white) {
      ctx.globalCompositeOperation = "source-in";
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, width, height);
    }
    if (this.getAttribute("background") === "solid") {
      ctx.globalCompositeOperation = "destination-over";
      ctx.fillStyle = white ? "#000" : "#fff";
      ctx.fillRect(0, 0, width, height);
    }
    ctx.globalCompositeOperation = "source-over";
  }
}

customElements.define("sine-logo", SineLogo);
