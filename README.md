# Kart Rush

Ein Kart-Rennspiel im Stil von Mario Kart, komplett im Browser mit **Three.js** und **TypeScript**.
Alle Modelle, Texturen, Strecken, Partikel und Sounds werden prozedural erzeugt – es werden keine externen Assets geladen.

## Features

- 8 Fahrer mit eigenen Stats (Speed, Beschleunigung, Handling, Gewicht) und individuellen Kart-Modellen
- 4 handgestaltete Strecken mit eigenen Themes: Sonnen-Rundkurs, Dünen-Drift, Frostgipfel, Neon-Nacht
- Arcade-Fahrphysik mit Hop, Drift und dreistufigem Mini-Turbo, Boost-Pads, Off-Road, Sprüngen und Wänden
- 8 Items: Banane, grüner und roter Panzer, Pilz, Triple-Pilz, Stern, Blitz, Bob-omb – mit positionsabhängiger Verteilung
- 7 KI-Gegner mit Ideallinie, Drifts, Item-Einsatz, Ausweichen und Rubber-Banding
- Partikel-Effekte (Drift-Funken, Boost-Flammen, Staub, Explosionen, Konfetti), Bloom und Speed-Blur
- Vollständiges UI: Titel, Charakter- und Streckenwahl, Countdown, HUD mit Tacho, Minimap, Item-Roulette, Pause, Ergebnis
- Prozedurale Musik pro Strecke und dynamischer Motorsound per WebAudio
- Tastatur- und Gamepad-Steuerung

## Steuerung

| Aktion | Tastatur | Gamepad |
|---|---|---|
| Gas / Bremse | W / S oder ↑ / ↓ | RT / LT |
| Lenken | A / D oder ← / → | Linker Stick |
| Drift / Hop | Shift oder Leertaste | A / RB |
| Item einsetzen | E, Strg oder X | X / LB |
| Item nach hinten | Item + S / ↓ | Item + Stick nach unten |
| Rückblick | R oder C | Y |
| Pause | Esc oder P | Start |
| Ton an/aus | M | – |

## Entwicklung

```bash
npm install
npm run dev
```

Produktions-Build:

```bash
npm run build
npm run preview
```

## Architektur

```
src/
  core/      Verträge (types.ts), EventBus, Konstanten, Input, Game-Loop
  kart/      Fahrphysik, Drift, Kollisionen, Runden-/Positions-Tracking
  track/     Streckenbau (Spline-Straße, Terrain, Deko, Himmel, Licht)
  items/     Item-Boxen, Projektile, Gefahren
  ai/        KI-Fahrer
  ui/        DOM-Overlay: Menüs, HUD, Minimap, Ergebnisse
  audio/     Prozedurale Musik und Soundeffekte (WebAudio)
  vfx/       Kart-Modelle, Partikel, Kamera, Post-Processing
```

Die Subsysteme kommunizieren über den typisierten EventBus in `src/core/events.ts` und die Schnittstellen in `src/core/types.ts`.
