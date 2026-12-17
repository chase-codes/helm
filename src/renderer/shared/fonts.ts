// Self-hosted typefaces for the slide + reading canvases (SlideCanvas, ReadingCanvas).
// These three families are what the audience output is designed in; none ship with
// Windows (or a stock Mac), so without bundling them the projected text silently falls
// back to system fonts. Importing the @fontsource CSS here inlines the @font-face rules
// and gets the woff2 files copied into the build — no runtime network, works on any box.
//
// Weights match what the canvases actually use (Hanken 700, JetBrains 500/800,
// Newsreader 400) plus the unweighted default (400) and a little headroom, so any
// fontWeight referenced in the renderer resolves to a real face rather than a synthetic
// bold/regular.
import '@fontsource/hanken-grotesk/400.css';
import '@fontsource/hanken-grotesk/500.css';
import '@fontsource/hanken-grotesk/700.css';
import '@fontsource/hanken-grotesk/800.css';
import '@fontsource/jetbrains-mono/400.css';
import '@fontsource/jetbrains-mono/500.css';
import '@fontsource/jetbrains-mono/700.css';
import '@fontsource/jetbrains-mono/800.css';
import '@fontsource/newsreader/400.css';
import '@fontsource/newsreader/500.css';
import '@fontsource/newsreader/700.css';
// The screen look's faces (Settings → Screen look, shared/screenLook.ts): any of the four
// families can carry songs (700, titles 800, list points 600) or scripture (400) and
// quotes (400 italic), so each needs those weights as real faces, bundled like the rest.
import '@fontsource/hanken-grotesk/600.css';
import '@fontsource/hanken-grotesk/400-italic.css';
import '@fontsource/newsreader/600.css';
import '@fontsource/newsreader/800.css';
import '@fontsource/newsreader/400-italic.css';
import '@fontsource/montserrat/400.css';
import '@fontsource/montserrat/600.css';
import '@fontsource/montserrat/700.css';
import '@fontsource/montserrat/800.css';
import '@fontsource/montserrat/400-italic.css';
import '@fontsource/lora/400.css';
import '@fontsource/lora/600.css';
import '@fontsource/lora/700.css';
import '@fontsource/lora/400-italic.css';

// The app's two typeface stacks, tokenized like the color tokens in theme.ts: the
// typeface is one decision, not 60 string literals. Canvas faces (Newsreader) stay
// literal at their two canvas sites.
export const MONO = "'JetBrains Mono',monospace";
export const SANS = "'Hanken Grotesk', system-ui, sans-serif";
