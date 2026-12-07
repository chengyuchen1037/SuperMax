/**
 * Styles for the SuperMax composer control & floating 2/4/8 soft-iteration tier popover.
 *
 * Active (ON) visual architecture (Style A1):
 *   1. Pure 1D horizontal dual-speed overtaking fluid waves (`smx_wave_base` +
 *      `smx_wave_overtake`), seamless left-to-right with zero vertical banding or Y motion.
 *   2. Feathered inner frosted-glass rim (`smx_frost_rim`) rendered via pure gradient +
 *      inset glow (no `backdrop-filter` or `mask-image`, avoiding macOS WebKit/Blink
 *      compositor corner bleed and offscreen dark-edge sampling).
 *   3. Subtle sandblasted matte micro-grain (`smx_frost_grain`).
 *   4. Floating capsule popover (`.smx_tier_pop`) anchored directly above `.smx_btn`
 *      exposing `2`, `4`, and `8` soft iteration preference tiers.
 */
export const CSS = `
@keyframes smx-flow { from { background-position: 0px 0; } to { background-position: 240px 0; } }
@keyframes smx-lr-240 { 0% { transform: translate3d(-240px, 0, 0); } 100% { transform: translate3d(0px, 0, 0); } }
@keyframes smx-lr-180 { 0% { transform: translate3d(-180px, 0, 0); } 100% { transform: translate3d(0px, 0, 0); } }
@keyframes smx-pulse { 0%, 100% { opacity: 1; } 50% { opacity: .55; } }

.smx_root { position: relative; display: inline-flex; align-items: center; gap: 8px; min-width: 0; flex-shrink: 1; }
.smx_anchor { position: relative; display: inline-flex; align-items: center; flex: none; }

.smx_tier_pop {
  position: absolute;
  bottom: calc(100% + 7px);
  left: 0;
  z-index: 50;
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 3px 4px;
  border-radius: 999px;
  border: 1px solid var(--dsw-alias-border-l2, #E2DDD3);
  background-color: var(--dsw-specific-input-major, #FAF9F6);
  box-shadow: 0 6px 18px rgba(31, 30, 29, .14), 0 1px 4px rgba(184, 92, 62, .16);
  white-space: nowrap;
  user-select: none;
  transform-origin: bottom left;
  transition: opacity .16s ease, transform .16s ease, visibility .16s ease;
}
.smx_tier_pop::after {
  content: '';
  position: absolute;
  left: 0;
  right: 0;
  top: 100%;
  height: 10px;
}
.smx_tier_pop[data-open="false"] {
  opacity: 0;
  visibility: hidden;
  pointer-events: none;
  transform: translateY(5px) scale(.95);
}
.smx_tier_pop[data-open="true"] {
  opacity: 1;
  visibility: visible;
  pointer-events: auto;
  transform: translateY(0) scale(1);
}

.smx_tier_tag {
  padding: 0 5px 0 6px;
  font-size: 10.5px;
  font-weight: 600;
  color: var(--dsw-alias-label-tertiary, #8A847D);
  letter-spacing: .1px;
}

.smx_tier_opt {
  appearance: none; -webkit-appearance: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 26px;
  height: 21px;
  padding: 0 7px;
  border-radius: 999px;
  border: 1px solid transparent;
  background-color: transparent;
  color: var(--dsw-alias-label-secondary, #6B6660);
  font: inherit;
  font-size: 11px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  cursor: pointer;
  transition: color .15s ease, background-color .15s ease, border-color .15s ease, box-shadow .15s ease, transform .1s ease;
}
.smx_tier_opt:hover:not(:disabled) {
  color: #D97757;
  background-color: rgba(217, 119, 87, .10);
}
.smx_tier_opt:active:not(:disabled) {
  transform: scale(.94);
}
.smx_tier_opt:focus-visible {
  outline: 2px solid #D97757;
  outline-offset: 1px;
}
.smx_tier_opt[data-active="true"],
.smx_tier_opt[data-active="true"]:hover:not(:disabled) {
  color: #FFFDF9;
  border-color: rgba(255, 236, 220, .45);
  background-color: #D97757;
  background-image: linear-gradient(135deg, #B85232 0%, #D97757 58%, #E9936C 100%);
  box-shadow: 0 1px 4px rgba(150, 58, 28, .28);
  text-shadow: 0 1px 1px rgba(58, 16, 4, .36);
}
.smx_tier_opt:disabled {
  opacity: .55;
  cursor: default;
}

.smx_btn {
  appearance: none; -webkit-appearance: none;
  position: relative; isolation: isolate;
  display: inline-flex; align-items: center; justify-content: center;
  height: 28px; padding: 0 13px 0 10.5px; flex: none;
  border-radius: 999px; border: 1px solid var(--dsw-alias-border-l2, #DED9CF);
  background-color: transparent; background-clip: padding-box;
  color: var(--dsw-alias-label-secondary, #6B6660);
  font: inherit; font-size: 12px; font-weight: 700; letter-spacing: .2px;
  cursor: pointer; user-select: none;
  -webkit-tap-highlight-color: transparent;
  transition: color .2s ease, border-color .2s ease, box-shadow .2s ease, background-color .2s ease, transform .12s ease;
}
.smx_btn:active:not(:disabled) { transform: scale(.96); }
.smx_btn:focus-visible { outline: 2px solid #D97757; outline-offset: 2px; }
.smx_btn:disabled { cursor: default; }

.smx_fg {
  position: relative; z-index: 4;
  display: inline-flex; align-items: center; gap: 5.5px;
}
.smx_fg svg { flex: none; }

.smx_clip { display: none; pointer-events: none; }
.smx_frost_rim, .smx_frost_grain { pointer-events: none; }

.smx_btn[data-on="false"]:hover:not(:disabled) {
  color: #D97757; border-color: #D97757; background-color: rgba(217,119,87,.08);
}

.smx_btn[data-on="true"],
.smx_btn[data-on="true"]:hover:not(:disabled) {
  color: #FFFDF9;
  border-color: transparent;
  background-color: transparent;
  background-image: none;
  animation: smx-flow 1.03s linear infinite;
  box-shadow: 0 1px 4px rgba(150, 58, 28, .22), 0 0 12px rgba(217, 119, 87, .28);
  text-shadow: 0 1px 2px rgba(58, 16, 4, .52);
}
.smx_btn[data-on="true"]:hover:not(:disabled) {
  box-shadow: 0 2px 6px rgba(150, 58, 28, .32), 0 0 16px rgba(229, 130, 88, .45);
}
.smx_btn[data-on="true"] .smx_fg svg {
  filter: drop-shadow(0 1px 1.5px rgba(58, 16, 4, .48));
}

.smx_btn[data-on="true"] .smx_clip {
  display: block; position: absolute; inset: -1px;
  border-radius: 999px;
  overflow: hidden;
  overflow: clip;
  -webkit-clip-path: inset(0 round 999px);
  clip-path: inset(0 round 999px);
  isolation: isolate;
  transform: translateZ(0);
  background-color: #B85232;
  z-index: 1;
}
.smx_wave_base {
  position: absolute; top: -8px; bottom: -8px; left: 0; width: 720px; z-index: 1;
  background-image: repeating-linear-gradient(
    90deg,
    #7C280E 0px,
    #B84F2F 55px,
    #E47D52 115px,
    #FFCFA0 155px,
    #CE623C 198px,
    #7C280E 240px
  );
  animation: smx-lr-240 1.03s linear infinite;
  will-change: transform;
}
.smx_wave_overtake {
  position: absolute; top: -8px; bottom: -8px; left: 0; width: 720px; z-index: 2;
  mix-blend-mode: soft-light; opacity: .92;
  background-image: repeating-linear-gradient(
    90deg,
    rgba(56, 12, 0, .85) 0px,
    rgba(196, 88, 52, .25) 52px,
    rgba(255, 234, 192, .95) 108px,
    rgba(217, 110, 68, .35) 146px,
    rgba(56, 12, 0, .85) 180px
  );
  animation: smx-lr-180 0.64s linear infinite;
  will-change: transform;
}

.smx_frost_rim {
  position: absolute; inset: 0; z-index: 3;
  border-radius: 999px;
  background: radial-gradient(
    closest-side,
    rgba(255, 242, 230, 0) 54%,
    rgba(255, 242, 230, .09) 78%,
    rgba(255, 244, 234, .22) 100%
  );
  box-shadow:
    inset 0 0 0 1px rgba(255, 236, 220, .54),
    inset 0 0 8px 2px rgba(255, 244, 234, .40),
    inset 0 0 2px 1px rgba(255, 250, 245, .32);
}

.smx_frost_grain {
  position: absolute; inset: 0; z-index: 4;
  border-radius: 999px;
  opacity: .08; mix-blend-mode: overlay;
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='90' height='90'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='2' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E");
  background-size: 72px 72px;
}

.smx_btn[data-pending="true"] .smx_label { animation: smx-pulse 1s ease-in-out infinite; }

.smx_hint {
  font-size: 11.5px; line-height: 15px; white-space: nowrap;
  color: var(--dsw-alias-label-tertiary, #8A847D);
  overflow: hidden; text-overflow: ellipsis; min-width: 0; user-select: none;
}
.smx_hint[data-on="true"] {
  color: #B85C3E; font-weight: 600; font-variant-numeric: tabular-nums; cursor: pointer;
}
.smx_hint_short { display: none; }
.smx_err { font-size: 11px; color: var(--dsw-alias-label-error, #C0392B); white-space: nowrap; }

@media (max-width: 640px) {
  .smx_hint[data-on="false"] .smx_hint_long { display: none; }
  .smx_hint[data-on="false"] .smx_hint_short { display: inline; }
}

@media (prefers-reduced-motion: reduce) {
  .smx_btn[data-on="true"],
  .smx_btn[data-on="true"]:hover:not(:disabled),
  .smx_wave_base,
  .smx_wave_overtake,
  .smx_btn[data-pending="true"] .smx_label { animation: none; }
  .smx_tier_pop,
  .smx_tier_opt { transition: none; }
}
`
