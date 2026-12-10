/** Aussehen des Players. Liegt im Shadow DOM, berührt also die umgebende Seite nicht. */
export const CSS = /* css */ `
:host { display: block; min-width: 0; }
.lb {
  --bg: #ffffff; --stage: #f5f7f8; --text: #1b2530; --muted: #56636f; --line: #cfd7dd; --box: #ffffff; --box-line: #9aa8b3;
  --accent: #0b6e66; --on-accent: #ffffff; --hl-fill: #fff1cf; --hl-line: #b76a00; --hl-text: #5a3600; --group: rgba(11, 110, 102, 0.05); --group-line: #a9c4c1;
  --code: #ffffff; --danger: #a13222; --th: #e6f0ef; --grid: #dde3e7;
  box-sizing: border-box; color: var(--text); background: var(--bg); color-scheme: light;
  font: 16px/1.5 ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
  padding: 16px; outline: none; border-radius: 12px; container-type: inline-size; -webkit-text-size-adjust: 100%;
}
.lb[data-theme="dark"] {
  --bg: #15191d; --stage: #1c2227; --text: #e8edf0; --muted: #a3b0ba; --line: #39444d; --box: #262e35; --box-line: #5c6b77;
  --accent: #63c7bb; --on-accent: #07211e; --hl-fill: #443410; --hl-line: #e5ae45; --hl-text: #ffe6b3; --group: rgba(99, 199, 187, 0.06); --group-line: #3f5f5c;
  --code: #20272d; --danger: #ff9b8a; --th: #263533; --grid: #333d45; color-scheme: dark;
}
.lb *, .lb *::before { box-sizing: border-box; }
.lb:focus-visible { box-shadow: inset 0 0 0 2px var(--accent); }
[hidden] { display: none !important; }

.head { display: flex; align-items: baseline; gap: 16px; justify-content: space-between; margin: 0 0 12px; }
.topic { font-size: 18px; line-height: 1.3; font-weight: 650; margin: 0; overflow-wrap: anywhere; text-wrap: balance; }
.count { color: var(--muted); font-size: 13px; white-space: nowrap; font-variant-numeric: tabular-nums; }

.stage { position: relative; background: var(--stage); border-radius: 10px; overflow: hidden; height: 300px; }
.stage > svg { position: absolute; inset: 0; width: 100%; height: 100%; display: block; }
.note { position: absolute; left: 12px; right: 12px; bottom: 9px; text-align: center; font-size: 14px; line-height: 20px; color: var(--muted); font-weight: 550; opacity: 0; transition: opacity 0.25s; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; pointer-events: none; }
.note.on { opacity: 1; }
.cover { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 12px; background: var(--stage); padding: 16px; text-align: center; color: var(--muted); }
.cover p { margin: 0; max-width: 34em; }
.measure { position: absolute; visibility: hidden; left: 0; top: 0; width: max-content; pointer-events: none; }

.caption { margin: 12px 2px 10px; min-height: 48px; font-size: 16px; line-height: 24px; color: var(--muted); text-wrap: pretty; }
.caption .now { color: var(--text); }

.progress { display: flex; gap: 3px; margin: 0 0 8px; }
.mark { flex: 1 1 0; min-width: 0; height: 24px; padding: 9px 0; border: 0; background: none; cursor: pointer; border-radius: 4px; }
.mark i { display: block; height: 6px; border-radius: 3px; background: var(--line); transition: background 0.25s; }
.mark:hover i { background: var(--muted); }
.mark.done i { background: var(--accent); opacity: 0.55; }
.mark.current i { background: var(--accent); }
.mark.inserted i { background-image: repeating-linear-gradient(90deg, transparent 0 4px, var(--bg) 4px 6px); }

.controls { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; }
button { font: inherit; color: inherit; -webkit-tap-highlight-color: transparent; }
button:focus-visible, textarea:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
.ctl { display: inline-flex; align-items: center; justify-content: center; height: 40px; min-width: 40px; padding: 0 8px; border: 0; border-radius: 8px; background: none; cursor: pointer; font-size: 14px; font-variant-numeric: tabular-nums; }
.ctl:hover:not(:disabled) { background: var(--stage); }
.ctl:disabled { opacity: 0.4; cursor: default; }
.ctl svg { width: 20px; height: 20px; fill: currentColor; display: block; }
.ctl.main { background: var(--accent); color: var(--on-accent); min-width: 48px; }
.ctl.main:hover:not(:disabled) { background: var(--accent); filter: brightness(1.08); }
.space { flex: 1 1 auto; }
.sound { display: inline-flex; align-items: center; gap: 2px; }
.volume { -webkit-appearance: none; appearance: none; width: 84px; height: 40px; margin: 0 6px 0 0; padding: 0; background: none; cursor: pointer; }
.volume:disabled { opacity: 0.4; cursor: default; }
.volume:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; border-radius: 4px; }
.volume::-webkit-slider-runnable-track { height: 4px; border-radius: 2px; background: linear-gradient(to right, var(--accent) var(--fill, 100%), var(--line) var(--fill, 100%)); }
.volume::-webkit-slider-thumb { -webkit-appearance: none; width: 14px; height: 14px; margin-top: -5px; border-radius: 50%; border: 0; background: var(--accent); }
.volume::-moz-range-track { height: 4px; border-radius: 2px; background: var(--line); }
.volume::-moz-range-progress { height: 4px; border-radius: 2px; background: var(--accent); }
.volume::-moz-range-thumb { width: 14px; height: 14px; border-radius: 50%; border: 0; background: var(--accent); }
select.ctl { appearance: none; -webkit-appearance: none; border: 1px solid var(--line); background: var(--bg) url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 10 6'%3E%3Cpath d='M0 0h10L5 6z' fill='%2356636f'/%3E%3C/svg%3E") no-repeat right 9px center / 9px 6px; padding: 0 26px 0 10px; color: var(--text); font: inherit; font-size: 14px; max-width: 140px; }
select.ctl:hover { background-color: var(--stage); }
select.ctl:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
.loading { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 12px; margin: 10px 0 0; font-size: 14px; line-height: 20px; color: var(--muted); }
.loading progress { flex: 1 1 160px; height: 6px; appearance: none; -webkit-appearance: none; border: 0; border-radius: 3px; background: var(--line); overflow: hidden; color: var(--accent); }
.loading progress::-webkit-progress-bar { background: var(--line); }
.loading progress::-webkit-progress-value { background: var(--accent); }
.loading progress::-moz-progress-bar { background: var(--accent); }
.primary, .secondary { display: inline-flex; align-items: center; justify-content: center; gap: 8px; min-height: 40px; padding: 8px 16px; border-radius: 8px; cursor: pointer; font-weight: 600; font-size: 15px; line-height: 20px; }
.primary { border: 1px solid var(--accent); background: var(--accent); color: var(--on-accent); }
.primary:hover { filter: brightness(1.08); }
.primary:disabled { opacity: 0.5; cursor: default; filter: none; }
.primary svg { width: 18px; height: 18px; fill: currentColor; }
.primary.big { min-height: 48px; padding: 10px 24px; font-size: 17px; }
.secondary { border: 1px solid var(--box-line); background: none; color: var(--text); }
.secondary:hover { background: var(--stage); }
@container (max-width: 460px) { .ask-open { flex: 1 1 100%; margin-top: 4px; } .space { display: none; } }

.ask { margin-top: 10px; border-top: 1px solid var(--line); padding-top: 12px; }
.ask label { display: block; font-weight: 600; font-size: 15px; margin-bottom: 6px; }
.ask textarea { width: 100%; min-height: 64px; resize: vertical; font: inherit; color: var(--text); background: var(--bg); border: 1px solid var(--box-line); border-radius: 8px; padding: 8px 10px; }
.ask .row { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 8px; }
.ask .hint { color: var(--muted); font-size: 14px; margin: 6px 0 0; }
.setup { margin-top: 10px; border-top: 1px solid var(--line); padding-top: 12px; }
.setup h3 { margin: 0 0 4px; font-size: 16px; line-height: 22px; }
.setup .hint { color: var(--muted); font-size: 14px; line-height: 20px; margin: 0 0 10px; }
.setup label { display: block; font-weight: 600; font-size: 14px; margin: 10px 0 4px; }
.setup input, .setup select { width: 100%; min-height: 40px; font: inherit; font-size: 15px; color: var(--text); background: var(--bg); border: 1px solid var(--box-line); border-radius: 8px; padding: 6px 10px; }
.setup input:focus-visible, .setup select:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
.setup .pair { display: grid; grid-template-columns: 1fr 1fr; gap: 0 12px; }
@container (max-width: 460px) { .setup .pair { grid-template-columns: 1fr; } }
.setup .error { color: var(--danger); font-size: 14px; margin: 8px 0 0; min-height: 0; }
.setup .error:empty { display: none; }
.setup .note { color: var(--accent); font-size: 14px; font-weight: 600; margin: 0 0 6px; }
.setup .note:empty { display: none; }
.setup .row { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 12px; align-items: center; }
.setup .link { border: 0; background: none; color: var(--muted); text-decoration: underline; cursor: pointer; padding: 8px 4px; font-size: 14px; }
.notice { margin: 10px 0 0; font-size: 14px; line-height: 20px; color: var(--muted); display: flex; gap: 8px; justify-content: space-between; align-items: flex-start; }
.notice button { border: 0; background: none; cursor: pointer; color: var(--muted); text-decoration: underline; padding: 0; white-space: nowrap; }

text { fill: var(--text); transition: fill 0.25s; }
.t-box { font: 550 15px/20px ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif; }
.t-label, .t-edge { font: 500 13px/17px ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif; }
.t-label { fill: var(--muted); }
.t-edge, .t-group { paint-order: stroke; stroke: var(--stage); stroke-width: 5px; stroke-linejoin: round; }
.t-group { font: 600 13px/17px ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif; fill: var(--muted); }
.t-code { font: 13px/20px ui-monospace, "Cascadia Mono", "SF Mono", Menlo, Consolas, monospace; white-space: pre; }
.t-code tspan { transition: opacity 0.25s; }
.t-code .dim { opacity: 0.5; }
.t-lang { font: 500 11px/14px ui-sans-serif, system-ui, "Segoe UI", sans-serif; fill: var(--muted); }
.box rect, .formula-block rect, .code-block > rect { stroke-width: 1.4; transition: fill 0.25s, stroke 0.25s, stroke-width 0.25s; }
.box rect { fill: var(--box); stroke: var(--box-line); }
.box.hl rect { fill: var(--hl-fill); stroke: var(--hl-line); stroke-width: 2.4; }
.box.hl text { fill: var(--hl-text); }
.group rect { fill: var(--group); stroke: var(--group-line); stroke-width: 1.2; stroke-dasharray: 5 4; }
.arrow .line { stroke: var(--muted); stroke-width: 1.8; transition: stroke 0.25s, stroke-width 0.25s; }
.arrow .head { fill: var(--muted); transition: fill 0.25s; }
.arrow.hl .line { stroke: var(--hl-line); stroke-width: 2.8; }
.arrow.hl .head { fill: var(--hl-line); }
.arrow.hl text, .label.hl text { fill: var(--hl-line); font-weight: 650; }
.code-block > rect { fill: var(--code); stroke: var(--line); }
.code-block.hl > rect, .formula-block.hl rect { stroke: var(--hl-line); stroke-width: 2.4; }
.code-block .mark { fill: var(--hl-fill); }
.formula-block rect { fill: transparent; stroke: transparent; }
.formula-block.hl rect { fill: var(--hl-fill); }
.formula { display: flex; align-items: center; justify-content: center; font-size: 21px; line-height: 1.35; color: var(--text); padding: 2px; }
foreignObject .formula { height: 100%; }
.formula math { font-size: 1em; }
.formula .katex-display { margin: 0; }
.formula-raw { font: 14px/20px ui-monospace, Consolas, monospace; }
.t-cell, .t-head { font: 500 14px/19px ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif; }
.t-head { font-weight: 650; }
.t-cell.hot, .t-head.hot { fill: var(--hl-text); }
.table-block .bg { fill: var(--code); }
.table-block .head-bg { fill: var(--th); }
.table-block .grid { stroke: var(--grid); stroke-width: 1; }
.table-block .rule { stroke: var(--box-line); stroke-width: 1.2; }
.table-block .frame { stroke: var(--line); stroke-width: 1.4; transition: stroke 0.25s, stroke-width 0.25s; }
.table-block.hl .frame { stroke: var(--hl-line); stroke-width: 2.4; }
.table-block .cell-mark { fill: var(--hl-fill); stroke: var(--hl-line); stroke-width: 1; stroke-opacity: 0.45; }
@media (prefers-reduced-motion: reduce) { .lb * { transition: none !important; } }
`;

const path = (d: string) => `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="${d}"/></svg>`;
export const ICONS = {
  play: path("M7 4.5v15a1 1 0 0 0 1.5.86l12-7.5a1 1 0 0 0 0-1.72l-12-7.5A1 1 0 0 0 7 4.5z"),
  pause: path("M7 4h3.5v16H7zM13.5 4H17v16h-3.5z"),
  prev: path("M6 5h2.4v14H6zM19 5.6v12.8a.8.8 0 0 1-1.25.66l-8.9-6.4a.8.8 0 0 1 0-1.32l8.9-6.4A.8.8 0 0 1 19 5.6z"),
  next: path("M15.6 5H18v14h-2.4zM5 5.6v12.8a.8.8 0 0 0 1.25.66l8.9-6.4a.8.8 0 0 0 0-1.32l-8.9-6.4A.8.8 0 0 0 5 5.6z"),
  sound: path("M3 9.5v5a1 1 0 0 0 1 1h3l4.3 3.7a1 1 0 0 0 1.7-.75V5.55a1 1 0 0 0-1.7-.75L7 8.5H4a1 1 0 0 0-1 1zM15.5 8.2l1.2-1.5a7 7 0 0 1 0 10.6l-1.2-1.5a5 5 0 0 0 0-7.6z"),
  gear: path("M19.4 13a7.6 7.6 0 0 0 0-2l2.1-1.6a.5.5 0 0 0 .1-.6l-2-3.5a.5.5 0 0 0-.6-.2l-2.5 1a7.4 7.4 0 0 0-1.7-1l-.4-2.6a.5.5 0 0 0-.5-.5h-4a.5.5 0 0 0-.5.4l-.4 2.7a7.4 7.4 0 0 0-1.7 1l-2.5-1a.5.5 0 0 0-.6.2l-2 3.5a.5.5 0 0 0 .1.6L4.6 11a7.6 7.6 0 0 0 0 2l-2.1 1.6a.5.5 0 0 0-.1.6l2 3.5a.5.5 0 0 0 .6.2l2.5-1a7.4 7.4 0 0 0 1.7 1l.4 2.6a.5.5 0 0 0 .5.5h4a.5.5 0 0 0 .5-.4l.4-2.7a7.4 7.4 0 0 0 1.7-1l2.5 1a.5.5 0 0 0 .6-.2l2-3.5a.5.5 0 0 0-.1-.6zM12 15.5a3.5 3.5 0 1 1 0-7 3.5 3.5 0 0 1 0 7z"),
  muted: path("M3 9.5v5a1 1 0 0 0 1 1h3l4.3 3.7a1 1 0 0 0 1.7-.75V5.55a1 1 0 0 0-1.7-.75L7 8.5H4a1 1 0 0 0-1 1zM15.3 9.7l1.4-1.4 2.1 2.1 2.1-2.1 1.4 1.4-2.1 2.1 2.1 2.1-1.4 1.4-2.1-2.1-2.1 2.1-1.4-1.4 2.1-2.1z"),
};
