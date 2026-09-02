/**
 * Alle UI-Styles als String – werden einmalig per <style> in den Kopf injiziert.
 * Größen basieren auf der Einheit `--u` (1/100 einer 16:9-angepassten Breite),
 * damit HUD und Menüs auf 1280×720, FullHD und Ultrawide gleich proportioniert sind.
 */

export const STYLE_ID = 'kart-rush-ui-styles';

export const UI_STYLES = `
.kr-ui {
  --u: min(1vw, 1.7777vh);
  --kr-yellow: #ffd23f;
  --kr-orange: #ff7a1a;
  --kr-red: #ff3d3d;
  --kr-blue: #2f80ff;
  --kr-sky: #5bd1ff;
  --kr-green: #46d36b;
  --kr-purple: #a55bff;
  --kr-pink: #ff3fd6;
  --kr-ink: #1c1640;
  --kr-ink-soft: rgba(28, 22, 64, 0.75);
  --kr-white: #ffffff;
  --kr-gold: #ffc531;
  --kr-silver: #d9dfe8;
  --kr-bronze: #d98a4a;
  --kr-font-head: 'Bangers', 'Impact', 'Arial Black', sans-serif;
  --kr-font-text: 'Fredoka', 'Nunito', 'Segoe UI', sans-serif;

  position: absolute;
  inset: 0;
  overflow: hidden;
  pointer-events: none;
  z-index: 10;
  font-family: var(--kr-font-text);
  color: var(--kr-white);
  user-select: none;
  -webkit-user-select: none;
  line-height: 1.2;
}
.kr-ui *, .kr-ui *::before, .kr-ui *::after { box-sizing: border-box; }
:where(.kr-ui) button { font: inherit; color: inherit; background: none; border: 0; padding: 0; margin: 0; cursor: pointer; }
.kr-ui :focus { outline: none; }
.kr-ui :focus-visible { outline: calc(var(--u) * 0.35) solid var(--kr-white); outline-offset: calc(var(--u) * 0.3); border-radius: calc(var(--u) * 1.5); }
.kr-ui svg { display: block; }

/* ------------------------------------------------------------------ */
/* Screens & Übergänge                                                 */
/* ------------------------------------------------------------------ */
.kr-screen {
  position: absolute;
  inset: 0;
  isolation: isolate;
  pointer-events: auto;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  animation: kr-screen-in 0.45s cubic-bezier(0.2, 0.9, 0.3, 1.2) both;
}
.kr-screen--exit { animation: kr-screen-out 0.3s ease-in both; pointer-events: none; }
@keyframes kr-screen-in { from { opacity: 0; transform: scale(1.04); } to { opacity: 1; transform: scale(1); } }
@keyframes kr-screen-out { from { opacity: 1; transform: scale(1); } to { opacity: 0; transform: scale(0.97); } }

/* Menü-Hintergrund: Verlauf + bewegte Diagonalstreifen + Bodenband */
.kr-bg {
  position: absolute;
  inset: 0;
  z-index: -1;
  overflow: hidden;
  background:
    radial-gradient(120% 80% at 50% 0%, rgba(255,255,255,0.25), transparent 60%),
    linear-gradient(160deg, #2f80ff 0%, #5bd1ff 45%, #46d36b 100%);
}
.kr-bg--warm { background: radial-gradient(120% 80% at 50% 0%, rgba(255,255,255,0.28), transparent 60%), linear-gradient(160deg, #ff7a1a 0%, #ff3d3d 50%, #a55bff 100%); }
.kr-bg--night { background: radial-gradient(120% 80% at 50% 0%, rgba(255,255,255,0.12), transparent 60%), linear-gradient(160deg, #1c1640 0%, #4a1f8f 55%, #2f80ff 100%); }
.kr-bg::before {
  content: '';
  position: absolute;
  inset: -50%;
  background: repeating-linear-gradient(-35deg, rgba(255,255,255,0.10) 0 calc(var(--u) * 6), transparent calc(var(--u) * 6) calc(var(--u) * 12));
  animation: kr-stripes 14s linear infinite;
}
.kr-bg::after {
  content: '';
  position: absolute;
  left: 0; right: 0; bottom: 0;
  height: calc(var(--u) * 5);
  background:
    linear-gradient(to bottom, rgba(0,0,0,0.25), transparent 30%),
    repeating-conic-gradient(var(--kr-ink) 0 25%, #fff 0 50%) 0 0 / calc(var(--u) * 5) calc(var(--u) * 5);
  animation: kr-checker 1.6s linear infinite;
}
@keyframes kr-stripes { to { transform: translateX(calc(var(--u) * 17)); } }
@keyframes kr-checker { to { background-position: 0 0, calc(var(--u) * 5) 0; } }

/* schwebende Deko-Blasen im Hintergrund */
.kr-bg-bubble {
  position: absolute;
  border-radius: 50%;
  background: radial-gradient(circle at 35% 35%, rgba(255,255,255,0.55), rgba(255,255,255,0.08) 70%);
  animation: kr-float 9s ease-in-out infinite;
}
@keyframes kr-float { 0%, 100% { transform: translateY(0); } 50% { transform: translateY(calc(var(--u) * -3)); } }

/* ------------------------------------------------------------------ */
/* Typografie                                                          */
/* ------------------------------------------------------------------ */
.kr-head {
  position: relative;
  font-family: var(--kr-font-head);
  font-weight: 400;
  letter-spacing: 0.04em;
  line-height: 1;
  color: var(--kr-white);
  text-shadow:
    0 calc(var(--u) * 0.35) 0 var(--kr-ink),
    0 calc(var(--u) * 0.7) calc(var(--u) * 1.2) rgba(0,0,0,0.35);
  -webkit-text-stroke: calc(var(--u) * 0.18) var(--kr-ink);
  paint-order: stroke fill;
}
.kr-head--gold { color: var(--kr-yellow); }
.kr-head--sm { font-size: calc(var(--u) * 3.2); }
.kr-head--md { font-size: calc(var(--u) * 5); }
.kr-head--lg { font-size: calc(var(--u) * 7.5); }

.kr-text-outline { text-shadow: 0 0.06em 0 var(--kr-ink), 0 0.12em 0.3em rgba(0,0,0,0.4); }

/* Panel im Glas-Look */
.kr-panel {
  position: relative;
  background: linear-gradient(180deg, rgba(255,255,255,0.22), rgba(255,255,255,0.08));
  border: calc(var(--u) * 0.25) solid rgba(255,255,255,0.65);
  border-radius: calc(var(--u) * 2.2);
  box-shadow: 0 calc(var(--u) * 1) calc(var(--u) * 2.5) rgba(0,0,0,0.35), inset 0 calc(var(--u) * 0.2) 0 rgba(255,255,255,0.4);
  backdrop-filter: blur(calc(var(--u) * 1.2));
  -webkit-backdrop-filter: blur(calc(var(--u) * 1.2));
}

/* ------------------------------------------------------------------ */
/* Buttons                                                             */
/* ------------------------------------------------------------------ */
.kr-btn {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: calc(var(--u) * 0.8);
  min-width: calc(var(--u) * 22);
  padding: calc(var(--u) * 1.1) calc(var(--u) * 3);
  font-family: var(--kr-font-head);
  font-size: calc(var(--u) * 2.8);
  letter-spacing: 0.06em;
  color: var(--kr-white);
  text-shadow: 0 0.08em 0 var(--kr-ink);
  -webkit-text-stroke: 0.02em var(--kr-ink);
  background: linear-gradient(180deg, #5bd1ff, #2f80ff 55%, #1f5fd1);
  border: calc(var(--u) * 0.3) solid var(--kr-ink);
  border-radius: calc(var(--u) * 5);
  box-shadow: 0 calc(var(--u) * 0.6) 0 var(--kr-ink), 0 calc(var(--u) * 1) calc(var(--u) * 1.5) rgba(0,0,0,0.35), inset 0 calc(var(--u) * 0.25) 0 rgba(255,255,255,0.55);
  transition: transform 0.12s ease, box-shadow 0.12s ease, filter 0.12s ease;
  pointer-events: auto;
}
.kr-btn:hover, .kr-btn.is-active {
  transform: translateY(calc(var(--u) * -0.25)) scale(1.04);
  filter: brightness(1.12);
  box-shadow: 0 calc(var(--u) * 0.85) 0 var(--kr-ink), 0 calc(var(--u) * 1.4) calc(var(--u) * 2) rgba(0,0,0,0.4), inset 0 calc(var(--u) * 0.25) 0 rgba(255,255,255,0.55), 0 0 calc(var(--u) * 2) rgba(255,255,255,0.5);
}
.kr-btn:active { transform: translateY(calc(var(--u) * 0.3)); box-shadow: 0 calc(var(--u) * 0.2) 0 var(--kr-ink); }
.kr-btn--yellow { background: linear-gradient(180deg, #ffe97a, #ffd23f 55%, #f5a623); color: var(--kr-ink); text-shadow: 0 0.06em 0 rgba(255,255,255,0.5); -webkit-text-stroke: 0; }
.kr-btn--red { background: linear-gradient(180deg, #ff8a80, #ff3d3d 55%, #c62828); }
.kr-btn--green { background: linear-gradient(180deg, #8fe36b, #46d36b 55%, #2e9e4a); }
.kr-btn--ghost { background: linear-gradient(180deg, rgba(255,255,255,0.25), rgba(255,255,255,0.1)); }
.kr-btn.is-active::before {
  content: '';
  position: absolute;
  left: calc(var(--u) * -3);
  top: 50%;
  width: 0; height: 0;
  border-style: solid;
  border-width: calc(var(--u) * 1) 0 calc(var(--u) * 1) calc(var(--u) * 1.6);
  border-color: transparent transparent transparent var(--kr-yellow);
  transform: translateY(-50%);
  filter: drop-shadow(0 0.1em 0 var(--kr-ink));
  animation: kr-nudge 0.6s ease-in-out infinite alternate;
}
@keyframes kr-nudge { from { transform: translate(0, -50%); } to { transform: translate(calc(var(--u) * 0.5), -50%); } }

/* Tastenkacheln */
.kr-keys { display: flex; flex-wrap: wrap; justify-content: center; gap: calc(var(--u) * 1.6) calc(var(--u) * 2.4); }
.kr-key-group { display: flex; align-items: center; gap: calc(var(--u) * 0.6); font-size: calc(var(--u) * 1.5); font-weight: 600; color: var(--kr-white); text-shadow: 0 0.08em 0 var(--kr-ink); }
.kr-key {
  display: inline-flex; align-items: center; justify-content: center;
  min-width: calc(var(--u) * 2.6); height: calc(var(--u) * 2.6); padding: 0 calc(var(--u) * 0.6);
  font-family: var(--kr-font-text); font-weight: 700; font-size: calc(var(--u) * 1.3);
  color: var(--kr-ink); background: linear-gradient(180deg, #fff, #dfe6f2);
  border: calc(var(--u) * 0.18) solid var(--kr-ink); border-radius: calc(var(--u) * 0.6);
  box-shadow: 0 calc(var(--u) * 0.3) 0 var(--kr-ink);
  text-shadow: none;
}
.kr-key--arrows { display: inline-grid; grid-template-columns: repeat(3, auto); gap: calc(var(--u) * 0.2); }
.kr-key--arrows .kr-key:first-child { grid-column: 2; }

/* ------------------------------------------------------------------ */
/* Titelbildschirm                                                     */
/* ------------------------------------------------------------------ */
.kr-title { gap: calc(var(--u) * 1.2); padding-bottom: calc(var(--u) * 16); }
.kr-logo {
  position: relative;
  font-family: var(--kr-font-head);
  font-size: calc(var(--u) * 11.5);
  line-height: 0.82;
  letter-spacing: 0.02em;
  transform: rotate(-4deg);
  filter: drop-shadow(0 calc(var(--u) * 0.5) 0 var(--kr-ink)) drop-shadow(0 calc(var(--u) * 1.2) calc(var(--u) * 1.2) rgba(0,0,0,0.45));
  animation: kr-logo-bounce 2.6s ease-in-out infinite;
}
/* Basis-Ebene: dicke dunkle Kontur; ::after legt die Verlaufsfüllung darüber */
.kr-logo-word {
  position: relative;
  display: block;
  color: var(--kr-ink);
  -webkit-text-stroke: calc(var(--u) * 0.9) var(--kr-ink);
}
.kr-logo-word::after {
  content: attr(data-text);
  position: absolute;
  inset: 0;
  color: transparent;
  -webkit-text-stroke: 0;
  --kr-logo-fill: linear-gradient(180deg, #fff9c4 0%, #ffd23f 45%, #ff7a1a 100%);
  background:
    linear-gradient(105deg, transparent 42%, rgba(255,255,255,0.75) 50%, transparent 58%) -150% 0 / 300% 100% no-repeat,
    var(--kr-logo-fill);
  -webkit-background-clip: text;
  background-clip: text;
  animation: kr-shine 4.5s ease-in-out infinite;
}
.kr-logo-word--second { margin-left: calc(var(--u) * 5); }
.kr-logo-word--second::after { --kr-logo-fill: linear-gradient(180deg, #e3f6ff 0%, #5bd1ff 45%, #2f80ff 100%); animation-delay: 0.25s; }
@keyframes kr-shine { 0% { background-position: -150% 0, 0 0; } 45%, 100% { background-position: 250% 0, 0 0; } }
@keyframes kr-logo-bounce { 0%, 100% { transform: rotate(-4deg) translateY(0) scale(1); } 50% { transform: rotate(-4deg) translateY(calc(var(--u) * -1)) scale(1.02); } }
.kr-subtitle { margin-top: calc(var(--u) * 1.5); font-size: calc(var(--u) * 2.4); font-weight: 700; letter-spacing: 0.12em; text-transform: uppercase; text-shadow: 0 0.08em 0 var(--kr-ink), 0 0.2em 0.5em rgba(0,0,0,0.35); }
.kr-press {
  margin-top: calc(var(--u) * 1);
  padding: calc(var(--u) * 0.8) calc(var(--u) * 3);
  font-family: var(--kr-font-head);
  font-size: calc(var(--u) * 3.4);
  letter-spacing: 0.08em;
  color: var(--kr-yellow);
  text-shadow: 0 0.08em 0 var(--kr-ink), 0 0 calc(var(--u) * 2) rgba(255,210,63,0.6);
  -webkit-text-stroke: 0.02em var(--kr-ink);
  animation: kr-blink 1.4s ease-in-out infinite;
  cursor: pointer;
  pointer-events: auto;
}
@keyframes kr-blink { 0%, 100% { opacity: 1; transform: scale(1); } 50% { opacity: 0.35; transform: scale(0.97); } }
.kr-title-controls { position: absolute; left: 0; right: 0; bottom: calc(var(--u) * 11.5); display: flex; justify-content: center; padding: 0 calc(var(--u) * 4); }
.kr-title-controls .kr-panel { padding: calc(var(--u) * 1.2) calc(var(--u) * 3); }
.kr-version { position: absolute; right: calc(var(--u) * 1.5); bottom: calc(var(--u) * 5.6); font-size: calc(var(--u) * 1.2); font-weight: 600; opacity: 0.8; text-shadow: 0 0.1em 0 var(--kr-ink); }

/* Deko-Kart, das über den Titel fährt */
.kr-title-kart { position: absolute; bottom: calc(var(--u) * 4.6); width: calc(var(--u) * 9); animation: kr-drive 9s linear infinite; filter: drop-shadow(0 0.3em 0.3em rgba(0,0,0,0.4)); }
@keyframes kr-drive { from { left: -15%; transform: translateY(0); } 50% { transform: translateY(calc(var(--u) * -0.4)); } to { left: 110%; transform: translateY(0); } }

/* ------------------------------------------------------------------ */
/* Auswahl-Bildschirme                                                 */
/* ------------------------------------------------------------------ */
.kr-select { justify-content: flex-start; padding: calc(var(--u) * 2) calc(var(--u) * 4) calc(var(--u) * 6.5); gap: calc(var(--u) * 1.4); }
.kr-select-header { display: flex; align-items: baseline; gap: calc(var(--u) * 2); flex: none; }
.kr-select-header .kr-head { font-size: calc(var(--u) * 4.4); }
.kr-select-hint { font-size: calc(var(--u) * 1.5); font-weight: 600; opacity: 0.9; text-shadow: 0 0.08em 0 var(--kr-ink); }
.kr-select-body { display: flex; gap: calc(var(--u) * 3); width: 100%; max-width: calc(var(--u) * 100); flex: 1; min-height: 0; align-items: stretch; }
.kr-char-grid { display: grid; grid-template-columns: repeat(4, 1fr); grid-auto-rows: 1fr; gap: calc(var(--u) * 1.4); flex: 1.5; min-width: 0; }

.kr-card {
  position: relative;
  display: flex; flex-direction: column;
  border: calc(var(--u) * 0.3) solid var(--kr-ink);
  border-radius: calc(var(--u) * 1.8);
  overflow: hidden;
  background: #fff;
  color: var(--kr-ink);
  box-shadow: 0 calc(var(--u) * 0.5) 0 var(--kr-ink), 0 calc(var(--u) * 0.9) calc(var(--u) * 1.5) rgba(0,0,0,0.35);
  transition: transform 0.16s cubic-bezier(0.2, 0.9, 0.3, 1.3), box-shadow 0.16s ease;
  cursor: pointer;
  pointer-events: auto;
  animation: kr-card-in 0.5s cubic-bezier(0.2, 0.9, 0.3, 1.3) both;
  animation-delay: calc(var(--i, 0) * 60ms);
}
@keyframes kr-card-in { from { opacity: 0; transform: translateY(calc(var(--u) * 3)) scale(0.8); } to { opacity: 1; transform: none; } }
.kr-card:hover { transform: translateY(calc(var(--u) * -0.3)); }
.kr-card.is-selected {
  transform: scale(1.07);
  z-index: 2;
  border-color: var(--kr-yellow);
  box-shadow: 0 calc(var(--u) * 0.5) 0 var(--kr-ink), 0 0 0 calc(var(--u) * 0.35) var(--kr-ink), 0 0 calc(var(--u) * 2.5) calc(var(--u) * 0.4) rgba(255,210,63,0.8), 0 calc(var(--u) * 1.2) calc(var(--u) * 2) rgba(0,0,0,0.4);
  animation: kr-card-wobble 0.45s ease both;
}
@keyframes kr-card-wobble { 0% { transform: scale(1.07) rotate(0); } 30% { transform: scale(1.1) rotate(-2deg); } 60% { transform: scale(1.08) rotate(2deg); } 100% { transform: scale(1.07) rotate(0); } }
.kr-card-art { position: relative; flex: 1; min-height: calc(var(--u) * 5); display: flex; align-items: center; justify-content: center; overflow: hidden; }
.kr-card-art::after { content: ''; position: absolute; inset: 0; background: radial-gradient(60% 60% at 50% 30%, rgba(255,255,255,0.35), transparent 70%); }
.kr-card-art svg { width: 80%; max-height: 90%; position: relative; z-index: 1; filter: drop-shadow(0 0.2em 0.15em rgba(0,0,0,0.35)); }
.kr-card-body { padding: calc(var(--u) * 0.5) calc(var(--u) * 0.9); background: #fff; flex: none; }
.kr-card-name { font-family: var(--kr-font-head); font-size: calc(var(--u) * 2); letter-spacing: 0.05em; line-height: 1; }
.kr-card-tag { font-size: calc(var(--u) * 1.05); font-weight: 600; opacity: 0.7; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.kr-stats { display: grid; grid-template-columns: auto 1fr; gap: calc(var(--u) * 0.15) calc(var(--u) * 0.6); margin-top: calc(var(--u) * 0.35); font-size: calc(var(--u) * 0.95); font-weight: 700; align-items: center; }
.kr-stat-bar { height: calc(var(--u) * 0.6); background: #e6e9f2; border-radius: calc(var(--u) * 0.5); overflow: hidden; border: 1px solid rgba(28,22,64,0.25); }
.kr-stat-fill { height: 100%; width: 0; border-radius: inherit; background: linear-gradient(90deg, var(--kr-sky), var(--kr-blue)); transition: width 0.6s cubic-bezier(0.2, 0.9, 0.3, 1.2); }
.kr-stat-fill--speed { background: linear-gradient(90deg, #ff8a80, var(--kr-red)); }
.kr-stat-fill--accel { background: linear-gradient(90deg, #ffe97a, var(--kr-orange)); }
.kr-stat-fill--handling { background: linear-gradient(90deg, #8fe36b, #2e9e4a); }
.kr-stat-fill--weight { background: linear-gradient(90deg, #c9a4ff, var(--kr-purple)); }

.kr-preview { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: space-between; padding: calc(var(--u) * 2); min-width: calc(var(--u) * 24); }
.kr-preview-art { position: relative; width: 100%; flex: 1; display: flex; align-items: center; justify-content: center; }
.kr-preview-art svg { width: 90%; max-height: 100%; filter: drop-shadow(0 0.4em 0.3em rgba(0,0,0,0.4)); animation: kr-preview-pop 0.4s cubic-bezier(0.2, 0.9, 0.3, 1.4) both; }
.kr-preview-ring { position: absolute; width: 70%; aspect-ratio: 1; border-radius: 50%; background: radial-gradient(circle, rgba(255,255,255,0.45), rgba(255,255,255,0.05) 70%); animation: kr-spin 12s linear infinite; }
.kr-preview-ring::before { content: ''; position: absolute; inset: -6%; border-radius: 50%; border: calc(var(--u) * 0.5) dashed rgba(255,255,255,0.5); }
@keyframes kr-spin { to { transform: rotate(360deg); } }
@keyframes kr-preview-pop { from { transform: scale(0.6) rotate(-8deg); opacity: 0; } to { transform: none; opacity: 1; } }
.kr-preview-name { font-size: calc(var(--u) * 5); animation: kr-pop 0.35s cubic-bezier(0.2, 0.9, 0.3, 1.4) both; }
.kr-preview-tag { font-size: calc(var(--u) * 1.6); font-weight: 600; text-shadow: 0 0.08em 0 var(--kr-ink); margin-bottom: calc(var(--u) * 1.5); }
@keyframes kr-pop { from { transform: scale(0.5); opacity: 0; } 70% { transform: scale(1.12); } to { transform: scale(1); opacity: 1; } }

.kr-track-row { display: grid; grid-template-columns: repeat(4, 1fr); gap: calc(var(--u) * 2); width: 100%; max-width: calc(var(--u) * 100); flex: 1; min-height: 0; align-items: center; }
.kr-track-card { max-height: calc(var(--u) * 40); height: 100%; }
.kr-track-card .kr-card-art { flex: 1.4; }
.kr-track-card .kr-card-art svg { width: 100%; height: 100%; filter: none; }
.kr-track-card .kr-card-art::after { display: none; }
.kr-track-card .kr-card-body { flex: 1; display: flex; flex-direction: column; gap: calc(var(--u) * 0.4); }
.kr-track-desc { font-size: calc(var(--u) * 1.25); font-weight: 600; opacity: 0.8; line-height: 1.3; flex: 1; }
.kr-track-meta { display: flex; justify-content: space-between; align-items: center; font-size: calc(var(--u) * 1.15); font-weight: 700; }
.kr-pill { display: inline-flex; align-items: center; gap: calc(var(--u) * 0.4); padding: calc(var(--u) * 0.25) calc(var(--u) * 0.8); border-radius: calc(var(--u) * 2); background: var(--kr-ink); color: #fff; }
.kr-card-art--meadow { background: linear-gradient(160deg, #5bd1ff 0%, #8fe36b 60%, #3fae4a 100%); }
.kr-card-art--desert { background: linear-gradient(160deg, #ffe08a 0%, #ff9a3d 55%, #e0a94f 100%); }
.kr-card-art--snow { background: linear-gradient(160deg, #ffffff 0%, #bfe9ff 55%, #6fc3ff 100%); }
.kr-card-art--night { background: linear-gradient(160deg, #1c1640 0%, #5b2bb0 55%, #ff3fd6 100%); }
.kr-select-footer { display: flex; gap: calc(var(--u) * 2); flex: none; }

/* ------------------------------------------------------------------ */
/* Laden                                                               */
/* ------------------------------------------------------------------ */
.kr-loading { background: rgba(28,22,64,0.92); gap: calc(var(--u) * 2); }
.kr-loading-wheel { width: calc(var(--u) * 10); animation: kr-spin 0.9s linear infinite; }
.kr-loading-text { font-size: calc(var(--u) * 3.5); }
.kr-loading-bar { width: calc(var(--u) * 36); height: calc(var(--u) * 1.4); border-radius: calc(var(--u) * 1); border: calc(var(--u) * 0.2) solid #fff; overflow: hidden; }
.kr-loading-bar::after { content: ''; display: block; width: 40%; height: 100%; background: linear-gradient(90deg, var(--kr-yellow), var(--kr-orange)); border-radius: inherit; animation: kr-loading-slide 1.1s ease-in-out infinite; }
@keyframes kr-loading-slide { from { transform: translateX(-100%); } to { transform: translateX(260%); } }

/* ------------------------------------------------------------------ */
/* Countdown                                                           */
/* ------------------------------------------------------------------ */
.kr-countdown {
  position: absolute; left: 50%; top: 42%;
  transform: translate(-50%, -50%);
  font-family: var(--kr-font-head);
  font-size: calc(var(--u) * 24);
  line-height: 1;
  color: var(--kr-white);
  -webkit-text-stroke: calc(var(--u) * 0.5) var(--kr-ink);
  paint-order: stroke fill;
  text-shadow: 0 calc(var(--u) * 0.8) 0 var(--kr-ink), 0 0 calc(var(--u) * 4) rgba(255,255,255,0.5);
  opacity: 0;
  pointer-events: none;
}
.kr-countdown.is-visible { animation: kr-count-pop 0.9s cubic-bezier(0.2, 0.9, 0.3, 1.3) both; }
.kr-countdown--3 { color: var(--kr-red); }
.kr-countdown--2 { color: var(--kr-yellow); }
.kr-countdown--1 { color: var(--kr-yellow); }
.kr-countdown--go { color: var(--kr-green); font-size: calc(var(--u) * 28); }
@keyframes kr-count-pop {
  0% { opacity: 0; transform: translate(-50%, -50%) scale(2.4) rotate(-6deg); }
  25% { opacity: 1; transform: translate(-50%, -50%) scale(1) rotate(2deg); }
  70% { opacity: 1; transform: translate(-50%, -50%) scale(1.05) rotate(0); }
  100% { opacity: 0; transform: translate(-50%, -50%) scale(0.7); }
}

/* ------------------------------------------------------------------ */
/* HUD                                                                 */
/* ------------------------------------------------------------------ */
.kr-hud { position: absolute; inset: 0; opacity: 0; transition: opacity 0.35s ease; }
.kr-hud.is-visible { opacity: 1; }
.kr-hud-corner { position: absolute; }

/* Position */
.kr-pos { left: calc(var(--u) * 3); bottom: calc(var(--u) * 3); display: flex; align-items: baseline; gap: calc(var(--u) * 0.6); }
.kr-pos-num { font-family: var(--kr-font-head); font-size: calc(var(--u) * 12); line-height: 0.85; color: #fff; -webkit-text-stroke: calc(var(--u) * 0.35) var(--kr-ink); paint-order: stroke fill; text-shadow: 0 calc(var(--u) * 0.6) 0 var(--kr-ink), 0 calc(var(--u) * 1) calc(var(--u) * 1.5) rgba(0,0,0,0.5); }
.kr-pos-total { font-family: var(--kr-font-head); font-size: calc(var(--u) * 4); color: #fff; -webkit-text-stroke: calc(var(--u) * 0.15) var(--kr-ink); paint-order: stroke fill; text-shadow: 0 calc(var(--u) * 0.3) 0 var(--kr-ink); opacity: 0.9; }
.kr-pos--1 .kr-pos-num { color: var(--kr-gold); }
.kr-pos--2 .kr-pos-num { color: var(--kr-silver); }
.kr-pos--3 .kr-pos-num { color: var(--kr-bronze); }
.kr-pos-num.kr-anim-pop { animation: kr-pop 0.4s cubic-bezier(0.2, 0.9, 0.3, 1.4) both; }

/* Runde / Zeiten */
.kr-laps { right: calc(var(--u) * 3); top: calc(var(--u) * 2.5); text-align: right; display: flex; flex-direction: column; align-items: flex-end; gap: calc(var(--u) * 0.6); }
.kr-lap-label { font-family: var(--kr-font-head); font-size: calc(var(--u) * 4.2); letter-spacing: 0.05em; -webkit-text-stroke: calc(var(--u) * 0.15) var(--kr-ink); paint-order: stroke fill; text-shadow: 0 calc(var(--u) * 0.35) 0 var(--kr-ink), 0 calc(var(--u) * 0.6) calc(var(--u) * 1) rgba(0,0,0,0.4); }
.kr-lap-label.kr-anim-pop { animation: kr-pop 0.4s cubic-bezier(0.2, 0.9, 0.3, 1.4) both; }
.kr-times { display: grid; grid-template-columns: auto auto; gap: calc(var(--u) * 0.2) calc(var(--u) * 1.2); padding: calc(var(--u) * 0.8) calc(var(--u) * 1.4); font-size: calc(var(--u) * 1.9); font-weight: 700; font-variant-numeric: tabular-nums; border-radius: calc(var(--u) * 1.2); background: linear-gradient(180deg, rgba(28,22,64,0.55), rgba(28,22,64,0.4)); border-color: rgba(255,255,255,0.5); }
.kr-times dt { opacity: 0.85; text-transform: uppercase; letter-spacing: 0.08em; font-size: calc(var(--u) * 1.2); align-self: center; }
.kr-times dd { margin: 0; text-align: right; text-shadow: 0 0.08em 0 var(--kr-ink); }
.kr-times dd.kr-time--best { color: var(--kr-yellow); }

/* Item-Slot */
.kr-item { left: calc(var(--u) * 3); top: calc(var(--u) * 2.5); }
.kr-item-slot {
  position: relative;
  width: calc(var(--u) * 11); height: calc(var(--u) * 11);
  border-radius: 50%;
  background: radial-gradient(circle at 50% 40%, rgba(255,255,255,0.35), rgba(255,255,255,0.08) 70%);
  border: calc(var(--u) * 0.45) solid #fff;
  box-shadow: 0 0 0 calc(var(--u) * 0.3) var(--kr-ink), 0 calc(var(--u) * 0.6) calc(var(--u) * 1.2) rgba(0,0,0,0.4), inset 0 0 calc(var(--u) * 1.5) rgba(0,0,0,0.3);
  display: flex; align-items: center; justify-content: center;
  transition: box-shadow 0.2s ease;
}
.kr-item-slot.is-rolling { box-shadow: 0 0 0 calc(var(--u) * 0.3) var(--kr-ink), 0 0 calc(var(--u) * 2) rgba(255,255,255,0.7), 0 calc(var(--u) * 0.6) calc(var(--u) * 1.2) rgba(0,0,0,0.4); }
.kr-item-slot.has-item { border-color: var(--kr-yellow); box-shadow: 0 0 0 calc(var(--u) * 0.3) var(--kr-ink), 0 0 calc(var(--u) * 2.2) rgba(255,210,63,0.75), 0 calc(var(--u) * 0.6) calc(var(--u) * 1.2) rgba(0,0,0,0.4); }
.kr-item-icon { width: 70%; height: 70%; filter: drop-shadow(0 0.15em 0.1em rgba(0,0,0,0.4)); opacity: 0; transform: scale(0.6); }
.kr-item-icon.is-visible { opacity: 1; transform: scale(1); }
.kr-item-icon.kr-anim-pop { animation: kr-item-pop 0.45s cubic-bezier(0.2, 0.9, 0.3, 1.5) both; }
.kr-item-icon.is-rolling { animation: kr-item-roll 0.09s linear infinite; }
@keyframes kr-item-pop { 0% { transform: scale(0.4) rotate(-20deg); opacity: 0; } 60% { transform: scale(1.25) rotate(6deg); opacity: 1; } 100% { transform: scale(1) rotate(0); opacity: 1; } }
@keyframes kr-item-roll { 0% { transform: translateY(35%) scale(0.85); opacity: 0.4; } 50% { transform: translateY(0) scale(1); opacity: 1; } 100% { transform: translateY(-35%) scale(0.85); opacity: 0.4; } }
.kr-item-count {
  position: absolute; right: calc(var(--u) * -0.4); bottom: calc(var(--u) * -0.4);
  min-width: calc(var(--u) * 3.4); height: calc(var(--u) * 3.4); padding: 0 calc(var(--u) * 0.6);
  border-radius: calc(var(--u) * 2); background: var(--kr-yellow); color: var(--kr-ink);
  border: calc(var(--u) * 0.25) solid var(--kr-ink);
  font-family: var(--kr-font-head); font-size: calc(var(--u) * 2.2);
  display: flex; align-items: center; justify-content: center;
  opacity: 0; transform: scale(0.5); transition: opacity 0.15s ease, transform 0.2s cubic-bezier(0.2, 0.9, 0.3, 1.5);
}
.kr-item-count.is-visible { opacity: 1; transform: scale(1); }
.kr-item-name { margin-top: calc(var(--u) * 0.6); text-align: center; font-size: calc(var(--u) * 1.4); font-weight: 700; text-shadow: 0 0.08em 0 var(--kr-ink); opacity: 0; transition: opacity 0.2s ease; }
.kr-item-name.is-visible { opacity: 1; }

/* Tacho */
.kr-speedo { right: calc(var(--u) * 3); bottom: calc(var(--u) * 2.5); width: calc(var(--u) * 24); display: flex; flex-direction: column; align-items: center; }
.kr-speedo svg { width: 100%; overflow: visible; }
.kr-speedo-track { fill: none; stroke: rgba(28,22,64,0.75); stroke-width: 14; stroke-linecap: round; }
.kr-speedo-fill { fill: none; stroke: url(#kr-speedo-grad); stroke-width: 14; stroke-linecap: round; transition: stroke-dashoffset 0.08s linear; filter: drop-shadow(0 0 3px rgba(255,255,255,0.35)); }
.kr-speedo-glow { fill: none; stroke: var(--kr-orange); stroke-width: 22; stroke-linecap: round; opacity: 0; transition: opacity 0.25s ease; filter: blur(6px); }
.kr-speedo.is-boost .kr-speedo-glow { opacity: 0.85; animation: kr-glow-pulse 0.5s ease-in-out infinite alternate; }
@keyframes kr-glow-pulse { from { opacity: 0.5; } to { opacity: 1; } }
.kr-speedo-ticks { stroke: #fff; stroke-width: 3; stroke-linecap: round; opacity: 0.9; }
.kr-speedo-needle { transform-origin: 100px 100px; transition: transform 0.08s linear; }
.kr-speedo-needle path { fill: var(--kr-red); stroke: var(--kr-ink); stroke-width: 2.5; stroke-linejoin: round; }
.kr-speedo-hub { fill: #fff; stroke: var(--kr-ink); stroke-width: 3; }
.kr-speedo-value { font-family: var(--kr-font-head); font-size: 34px; fill: #fff; stroke: var(--kr-ink); stroke-width: 3; paint-order: stroke fill; text-anchor: middle; }
.kr-speedo-unit { font-family: var(--kr-font-text); font-weight: 700; font-size: 13px; fill: #fff; text-anchor: middle; opacity: 0.85; }
.kr-speedo.is-boost .kr-speedo-value { fill: var(--kr-yellow); }

/* Drift-Anzeige */
.kr-drift { position: absolute; right: calc(var(--u) * 28); bottom: calc(var(--u) * 5); display: flex; flex-direction: column; align-items: center; gap: calc(var(--u) * 0.5); opacity: 0; transform: translateY(calc(var(--u) * 1)); transition: opacity 0.2s ease, transform 0.2s ease; }
.kr-drift.is-visible { opacity: 1; transform: none; }
.kr-drift-pips { display: flex; gap: calc(var(--u) * 0.5); }
.kr-drift-pip { width: calc(var(--u) * 2.2); height: calc(var(--u) * 1.2); border-radius: calc(var(--u) * 0.4); border: calc(var(--u) * 0.2) solid var(--kr-ink); background: rgba(255,255,255,0.25); transition: background 0.15s ease, box-shadow 0.15s ease; transform: skewX(-15deg); }
.kr-drift-pip.is-on { background: var(--drift-color, #fff); box-shadow: 0 0 calc(var(--u) * 1.2) var(--drift-color, #fff); }
.kr-drift-label { font-family: var(--kr-font-head); font-size: calc(var(--u) * 2); letter-spacing: 0.08em; color: var(--drift-color, #fff); -webkit-text-stroke: 0.03em var(--kr-ink); paint-order: stroke fill; text-shadow: 0 0.1em 0 var(--kr-ink), 0 0 0.5em var(--drift-color, #fff); }
.kr-drift-sparks { position: absolute; inset: -30%; pointer-events: none; }
.kr-drift-spark { position: absolute; left: 50%; top: 50%; width: calc(var(--u) * 0.6); height: calc(var(--u) * 0.6); border-radius: 50%; background: var(--drift-color, #fff); box-shadow: 0 0 calc(var(--u) * 0.6) var(--drift-color, #fff); opacity: 0; }
.kr-drift.is-charged .kr-drift-spark { animation: kr-spark 0.7s ease-out infinite; }
.kr-drift-spark:nth-child(1) { --dx: -3; --dy: -2; animation-delay: 0s; }
.kr-drift-spark:nth-child(2) { --dx: 3; --dy: -2.5; animation-delay: 0.12s; }
.kr-drift-spark:nth-child(3) { --dx: -2; --dy: 2.5; animation-delay: 0.25s; }
.kr-drift-spark:nth-child(4) { --dx: 2.5; --dy: 2; animation-delay: 0.38s; }
.kr-drift-spark:nth-child(5) { --dx: 0; --dy: -3.2; animation-delay: 0.5s; }
.kr-drift-spark:nth-child(6) { --dx: 0.5; --dy: 3; animation-delay: 0.6s; }
@keyframes kr-spark { 0% { opacity: 1; transform: translate(0, 0) scale(1); } 100% { opacity: 0; transform: translate(calc(var(--dx) * var(--u)), calc(var(--dy) * var(--u))) scale(0.2); } }

/* Minimap */
.kr-minimap { left: calc(var(--u) * 24); bottom: calc(var(--u) * 3); width: calc(var(--u) * 17); height: calc(var(--u) * 17); }
.kr-minimap canvas { width: 100%; height: 100%; filter: drop-shadow(0 0.2em 0.4em rgba(0,0,0,0.45)); }

/* Falsche Richtung */
.kr-wrongway {
  position: absolute; left: 50%; top: 28%;
  transform: translate(-50%, -50%);
  display: flex; align-items: center; gap: calc(var(--u) * 1.2);
  padding: calc(var(--u) * 0.8) calc(var(--u) * 2.5);
  border-radius: calc(var(--u) * 3);
  background: linear-gradient(180deg, #ff5252, #c62828);
  border: calc(var(--u) * 0.3) solid var(--kr-ink);
  box-shadow: 0 calc(var(--u) * 0.5) 0 var(--kr-ink), 0 0 calc(var(--u) * 2) rgba(255,61,61,0.6);
  font-family: var(--kr-font-head); font-size: calc(var(--u) * 3.6); letter-spacing: 0.06em;
  text-shadow: 0 0.08em 0 var(--kr-ink);
  opacity: 0; pointer-events: none;
  transition: opacity 0.2s ease;
}
.kr-wrongway.is-visible { opacity: 1; animation: kr-wrongway-blink 0.8s ease-in-out infinite; }
.kr-wrongway svg { width: calc(var(--u) * 4); animation: kr-spin-back 1.6s linear infinite; }
@keyframes kr-wrongway-blink { 0%, 100% { transform: translate(-50%, -50%) scale(1); } 50% { transform: translate(-50%, -50%) scale(1.06); filter: brightness(1.25); } }
@keyframes kr-spin-back { to { transform: rotate(-360deg); } }

/* Banner-Benachrichtigungen */
.kr-banner-layer { position: absolute; left: 0; right: 0; top: 18%; display: flex; flex-direction: column; align-items: center; pointer-events: none; }
.kr-banner {
  font-family: var(--kr-font-head);
  letter-spacing: 0.06em;
  color: #fff;
  -webkit-text-stroke: calc(var(--u) * 0.2) var(--kr-ink);
  paint-order: stroke fill;
  text-shadow: 0 calc(var(--u) * 0.4) 0 var(--kr-ink), 0 calc(var(--u) * 0.8) calc(var(--u) * 1.2) rgba(0,0,0,0.45);
  padding: calc(var(--u) * 0.6) calc(var(--u) * 4);
  animation: kr-banner 2.2s cubic-bezier(0.2, 0.9, 0.3, 1.2) both;
}
.kr-banner--info { font-size: calc(var(--u) * 4.5); }
.kr-banner--lap { font-size: calc(var(--u) * 5.5); }
.kr-banner--finalLap { font-size: calc(var(--u) * 9); color: var(--kr-yellow); -webkit-text-stroke: calc(var(--u) * 0.35) var(--kr-ink); animation-name: kr-banner-final; animation-duration: 2.6s; }
.kr-banner-stripe {
  position: absolute; left: -10%; right: -10%; height: calc(var(--u) * 14); top: 50%; transform: translateY(-50%) rotate(-2deg);
  background: repeating-linear-gradient(90deg, rgba(28,22,64,0.55) 0 calc(var(--u) * 4), rgba(255,255,255,0.15) calc(var(--u) * 4) calc(var(--u) * 8));
  z-index: -1;
  animation: kr-banner-stripe 2.6s ease both;
}
@keyframes kr-banner { 0% { opacity: 0; transform: translateX(-60vw) skewX(-12deg); } 18% { opacity: 1; transform: translateX(0) skewX(0); } 80% { opacity: 1; transform: translateX(0); } 100% { opacity: 0; transform: translateX(60vw) skewX(12deg); } }
@keyframes kr-banner-final { 0% { opacity: 0; transform: scale(3) rotate(-8deg); } 20% { opacity: 1; transform: scale(1) rotate(0); } 30% { transform: scale(1.06); } 80% { opacity: 1; transform: scale(1); } 100% { opacity: 0; transform: scale(0.6); } }
@keyframes kr-banner-stripe { 0% { opacity: 0; transform: translateY(-50%) rotate(-2deg) scaleX(0); } 20% { opacity: 1; transform: translateY(-50%) rotate(-2deg) scaleX(1); } 80% { opacity: 1; } 100% { opacity: 0; } }

/* ------------------------------------------------------------------ */
/* Pause                                                               */
/* ------------------------------------------------------------------ */
.kr-pause { background: rgba(10, 8, 30, 0.72); backdrop-filter: blur(calc(var(--u) * 0.6)); -webkit-backdrop-filter: blur(calc(var(--u) * 0.6)); gap: calc(var(--u) * 3); }
.kr-pause .kr-panel { display: flex; flex-direction: column; align-items: center; gap: calc(var(--u) * 1.4); padding: calc(var(--u) * 3) calc(var(--u) * 5); }
.kr-pause-hint { font-size: calc(var(--u) * 1.4); font-weight: 600; opacity: 0.8; margin-top: calc(var(--u) * 0.8); }

/* ------------------------------------------------------------------ */
/* Ergebnisse                                                          */
/* ------------------------------------------------------------------ */
.kr-results { justify-content: flex-start; gap: calc(var(--u) * 0.8); padding: calc(var(--u) * 1.2) calc(var(--u) * 3) calc(var(--u) * 6); }
.kr-results .kr-result-heading { font-size: calc(var(--u) * 5); flex: none; }
.kr-results-table { width: min(calc(var(--u) * 78), 96%); display: flex; flex-direction: column; gap: calc(var(--u) * 0.3); flex: 0 1 auto; min-height: 0; }
.kr-result-row {
  display: grid; grid-template-columns: calc(var(--u) * 6) calc(var(--u) * 4.5) 1fr auto auto; align-items: center; gap: calc(var(--u) * 1.5);
  padding: calc(var(--u) * 0.15) calc(var(--u) * 1.4);
  border-radius: calc(var(--u) * 1.5);
  background: linear-gradient(90deg, rgba(255,255,255,0.22), rgba(255,255,255,0.1));
  border: calc(var(--u) * 0.2) solid rgba(255,255,255,0.5);
  box-shadow: 0 calc(var(--u) * 0.3) calc(var(--u) * 0.8) rgba(0,0,0,0.3);
  font-size: calc(var(--u) * 1.6); font-weight: 700; line-height: 1;
  animation: kr-row-in 0.5s cubic-bezier(0.2, 0.9, 0.3, 1.3) both;
  animation-delay: calc(var(--i, 0) * 110ms + 250ms);
}
@keyframes kr-row-in { from { opacity: 0; transform: translateX(calc(var(--u) * -12)) scale(0.9); } to { opacity: 1; transform: none; } }
.kr-result-row.is-player { background: linear-gradient(90deg, rgba(255,210,63,0.6), rgba(255,122,26,0.4)); border-color: var(--kr-yellow); box-shadow: 0 0 calc(var(--u) * 2) rgba(255,210,63,0.6), 0 calc(var(--u) * 0.3) calc(var(--u) * 0.8) rgba(0,0,0,0.3); }
.kr-result-pos { font-family: var(--kr-font-head); font-size: calc(var(--u) * 3); text-shadow: 0 0.08em 0 var(--kr-ink); -webkit-text-stroke: 0.02em var(--kr-ink); display: flex; align-items: center; justify-content: center; }
.kr-medal { width: calc(var(--u) * 2.9); height: calc(var(--u) * 2.9); border-radius: 50%; display: flex; align-items: center; justify-content: center; font-family: var(--kr-font-head); font-size: calc(var(--u) * 2); color: var(--kr-ink); border: calc(var(--u) * 0.25) solid var(--kr-ink); box-shadow: inset 0 calc(var(--u) * -0.5) 0 rgba(0,0,0,0.25), 0 0 calc(var(--u) * 1) rgba(255,255,255,0.5); position: relative; }
.kr-medal::before { content: ''; position: absolute; top: calc(var(--u) * -1); left: 50%; transform: translateX(-50%); width: calc(var(--u) * 1.4); height: calc(var(--u) * 1.4); background: linear-gradient(90deg, var(--kr-red) 50%, var(--kr-blue) 50%); clip-path: polygon(0 0, 100% 0, 100% 100%, 50% 70%, 0 100%); z-index: -1; }
.kr-medal--1 { background: radial-gradient(circle at 35% 30%, #fff3b0, var(--kr-gold) 60%, #c58a00); }
.kr-medal--2 { background: radial-gradient(circle at 35% 30%, #fff, var(--kr-silver) 60%, #8f9aa8); }
.kr-medal--3 { background: radial-gradient(circle at 35% 30%, #ffd1a8, var(--kr-bronze) 60%, #8a4b1c); }
.kr-result-swatch { width: calc(var(--u) * 2.6); height: calc(var(--u) * 2.6); border-radius: 50%; border: calc(var(--u) * 0.25) solid var(--kr-ink); box-shadow: inset 0 calc(var(--u) * -0.5) 0 rgba(0,0,0,0.25); position: relative; }
.kr-result-swatch::after { content: ''; position: absolute; inset: 25%; border-radius: 50%; background: var(--accent, #fff); border: 2px solid var(--kr-ink); }
.kr-result-name { font-family: var(--kr-font-head); font-size: calc(var(--u) * 2.2); letter-spacing: 0.05em; text-shadow: 0 0.08em 0 var(--kr-ink); -webkit-text-stroke: 0.02em var(--kr-ink); display: flex; align-items: center; gap: calc(var(--u) * 1); }
.kr-you { font-family: var(--kr-font-text); font-size: calc(var(--u) * 1.1); padding: calc(var(--u) * 0.15) calc(var(--u) * 0.7); border-radius: calc(var(--u) * 1); background: var(--kr-ink); color: var(--kr-yellow); text-shadow: none; -webkit-text-stroke: 0; letter-spacing: 0.05em; }
.kr-result-time { font-variant-numeric: tabular-nums; text-shadow: 0 0.08em 0 var(--kr-ink); text-align: right; }
.kr-result-time small { font-size: 0.65em; opacity: 0.8; margin-right: 0.4em; text-transform: uppercase; letter-spacing: 0.05em; }
.kr-results-buttons { display: flex; gap: calc(var(--u) * 2.5); margin-top: calc(var(--u) * 0.4); flex: none; animation: kr-screen-in 0.5s ease both; animation-delay: 1.2s; }
.kr-result-heading { animation: kr-heading-in 0.7s cubic-bezier(0.2, 0.9, 0.3, 1.4) both; }
@keyframes kr-heading-in { from { opacity: 0; transform: scale(3) rotate(-6deg); } to { opacity: 1; transform: rotate(-2deg); } }

/* Konfetti */
.kr-confetti { position: absolute; inset: 0; overflow: hidden; pointer-events: none; }
.kr-confetti span { position: absolute; top: -5%; width: calc(var(--u) * 1.2); height: calc(var(--u) * 0.7); border-radius: 2px; opacity: 0.95; animation: kr-confetti-fall linear infinite; }
@keyframes kr-confetti-fall {
  0% { transform: translateY(0) rotate(0) rotateY(0); }
  100% { transform: translateY(115vh) rotate(720deg) rotateY(900deg); }
}

/* ------------------------------------------------------------------ */
/* Responsiv                                                            */
/* ------------------------------------------------------------------ */
@media (max-aspect-ratio: 4/3) {
  .kr-ui { --u: min(1.25vw, 1.7777vh); }
  .kr-char-grid { grid-template-columns: repeat(4, 1fr); }
  .kr-select-body { flex-direction: column; }
  .kr-preview { min-height: calc(var(--u) * 20); }
}
@media (prefers-reduced-motion: reduce) {
  .kr-ui *, .kr-ui *::before, .kr-ui *::after { animation-duration: 0.01ms !important; animation-iteration-count: 1 !important; transition-duration: 0.01ms !important; }
}
`;

/** Injiziert die Styles einmalig in das Dokument. */
export function injectStyles(): void {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = UI_STYLES;
  document.head.appendChild(style);
}
