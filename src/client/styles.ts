/**
 * Styles for the SuperMax composer control.
 *
 * Active (ON) visual architecture (Style A1):
 *   1. Pure 1D horizontal dual-speed overtaking fluid waves (`smx_wave_base` +
 *      `smx_wave_overtake`), seamless left-to-right with zero vertical banding or Y motion.
 *   2. Feathered inner frosted-glass rim (`smx_frost_rim`) with `backdrop-filter` blur
 *      diffusing the flowing liquid near the capsule perimeter.
 *   3. Subtle sandblasted matte micro-grain (`smx_frost_grain`).
 */
export const CSS = `
@keyframes smx-flow { from { background-position: 0px 0; } to { background-position: 240px 0; } }
@keyframes smx-lr-240 { 0% { transform: translate3d(-240px, 0, 0); } 100% { transform: translate3d(0px, 0, 0); } }
@keyframes smx-lr-180 { 0% { transform: translate3d(-180px, 0, 0); } 100% { transform: translate3d(0px, 0, 0); } }
@keyframes smx-pulse { 0%, 100% { opacity: 1; } 50% { opacity: .55; } }

.smx_root { display: inline-flex; align-items: center; gap: 8px; min-width: 0; flex-shrink: 1; }

.smx_btn {
  position: relative; isolation: isolate;
  display: inline-flex; align-items: center; justify-content: center;
  height: 28px; padding: 0 13px 0 10.5px; flex: none;
  border-radius: 999px; border: 1px solid var(--dsw-alias-border-l2, #DED9CF);
  background-color: transparent; color: var(--dsw-alias-label-secondary, #6B6660);
  font: inherit; font-size: 12px; font-weight: 700; letter-spacing: .2px;
  cursor: pointer; user-select: none;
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

.smx_clip, .smx_frost_rim, .smx_frost_grain { display: none; pointer-events: none; }

.smx_btn[data-on="false"]:hover:not(:disabled) {
  color: #D97757; border-color: #D97757; background-color: rgba(217,119,87,.08);
}

.smx_btn[data-on="true"],
.smx_btn[data-on="true"]:hover:not(:disabled) {
  color: #FFFDF9;
  border-color: rgba(255, 236, 220, .52);
  background-color: #B85232;
  background-image: repeating-linear-gradient(90deg, #7C280E 0px, #B84F2F 55px, #E47D52 115px, #FFCFA0 155px, #CE623C 198px, #7C280E 240px);
  background-size: 240px 100%;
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
  display: block; position: absolute; inset: 0;
  border-radius: 999px; overflow: hidden; z-index: 1;
}
.smx_wave_base {
  position: absolute; top: -8px; bottom: -8px; left: 0; width: 720px;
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
  position: absolute; top: -8px; bottom: -8px; left: 0; width: 720px;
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

.smx_btn[data-on="true"] .smx_frost_rim {
  display: block; position: absolute; inset: 0;
  border-radius: 999px; z-index: 2;
  backdrop-filter: blur(5.5px) saturate(1.12);
  -webkit-backdrop-filter: blur(5.5px) saturate(1.12);
  background: rgba(255, 242, 230, .18);
  -webkit-mask-image: radial-gradient(closest-side, transparent 54%, rgba(0, 0, 0, .45) 78%, #000 96%);
  mask-image: radial-gradient(closest-side, transparent 54%, rgba(0, 0, 0, .45) 78%, #000 96%);
  box-shadow: inset 0 0 8px 2.5px rgba(255, 244, 234, .42), inset 0 0 2px 1px rgba(255, 250, 245, .35);
}

.smx_btn[data-on="true"] .smx_frost_grain {
  display: block; position: absolute; inset: 0;
  border-radius: 999px; z-index: 3;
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
  color: #B85C3E; font-weight: 600; font-variant-numeric: tabular-nums;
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
}
`
