# OVERTONE · design system

The intent behind the look. The values live in code: colors in the `:root` variables of `src/styles.css`, the spectrogram scale in `src/components/palette.ts`, fonts in `src/main.tsx`. `checks/repo-rules.test.ts` and the browser tests in `tests/` enforce the measurable rules (the 9px type floor, 150–220 ms state changes, no purple, reduced motion, phone target size, no horizontal scrolling).

## Identity: quiet instrument, luminous sound

Swiss editorial type meets a dark recording studio and the amber phosphor of a scientific instrument. The spectrogram is the main visual asset, and every picture of sound (spectrogram, waveform, thumbnails) is computed from real audio. Use understated hardware details, a confident oversize title, thin rules and considered spacing. The working surface dominates the page.

## Judgment calls

- Amber is the accent and green the secondary; the spectrogram's heat scale is the only multicolor element.
- Anything a person has to read to use the studio is 11px or larger; 9–10px is for secondary readouts and labels.
- Uppercase tracked labels sparingly. Thin, subtle lines; radius 4–12px.
- The Removed view is the exact difference signal and is never styled as a special effect.
- Every canvas interaction has a numeric or keyboard equivalent and a plain-text summary.
- New phone controls should be 44px tall. Existing ones are 24–42px tall; the check enforces 24 by 24px.

## Avoid

A rainbow dashboard, a marketing section before the studio, fake telemetry, decorative waveforms or spectrograms, vague AI claims, neon glows on every border, repeated generic cards, or decoration that resembles controls.
