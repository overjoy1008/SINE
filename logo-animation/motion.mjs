import { glyphs } from "./glyphs.mjs";

export const duration = 4.5;
export const width = 1920;
export const height = 1080;

function clamp(value) {
  return Math.min(1, Math.max(0, value));
}

function ease(progress) {
  const t = clamp(progress);
  return t ** 3 * (10 - 15 * t + 6 * t ** 2);
}

// Spaces count toward the stagger even though they have no ink.
const words = "Suno Is Not Enough".split(" ");
let glyphIndex = 0;
const letters = words.flatMap((word, wordIndex) =>
  Array.from(word, (_, indexInWord) => {
    const index = glyphIndex++;
    return { ...glyphs[index], wordIndex, indexInWord, characterIndex: index + wordIndex };
  })
);

export function sampleLogo(seconds) {
  return letters.map(letter => {
    const elapsed = Math.max(0, seconds - 0.03 - 0.08 * letter.characterIndex);
    // Unit-mass spring with stiffness 100, damping 12, and zero initial velocity.
    const falloff = Math.exp(-6 * elapsed);
    const offset = elapsed > 1.15 ? 0 : falloff * (Math.cos(8 * elapsed) + 0.75 * Math.sin(8 * elapsed));
    const fade = ease((seconds - 2.36 - letter.wordIndex * 0.045 - letter.indexInWord * 0.017) / 0.42);
    const gather = ease((seconds - 2.46 - letter.wordIndex * 0.045) / 1.05);
    const initial = letter.finalX !== null;
    return {
      ...letter,
      x: initial ? letter.x + (letter.finalX - letter.x) * gather : letter.x - 12 * fade,
      y: letter.y + 20 * offset,
      opacity: clamp(1 - offset) * (initial ? 1 : 1 - fade),
    };
  });
}
