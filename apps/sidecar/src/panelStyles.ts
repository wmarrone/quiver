import { DOCK_Z, LAUNCHER_PX } from './dock.js'

export const PANEL_CSS = `
  :host {
    all: initial; position: fixed; z-index: ${DOCK_Z}; display: block;
    box-sizing: border-box; pointer-events: auto;
    font-family: ui-sans-serif, system-ui, -apple-system, sans-serif;
    font-size: 13px; line-height: 1.45; color: #2a364e;
  }
  :host([data-quiver-dock='right']) { top: 0; right: 0; height: 100vh; }
  :host([data-quiver-dock='bottom']) { left: 0; bottom: 0; width: 100vw; }
  :host([data-quiver-dock='min']) {
    right: 16px; bottom: 16px; width: ${LAUNCHER_PX}px; height: ${LAUNCHER_PX}px;
  }
  .quiver-rail {
    position: relative; box-sizing: border-box; display: flex; flex-direction: column;
    height: 100%; background: #faf9f5; color: #2a364e; overflow: hidden;
  }
  :host([data-quiver-dock='min']) .quiver-rail { display: none; }
  :host([data-quiver-dock='right']) .quiver-rail { border-left: 1px solid #d5dbe6; }
  :host([data-quiver-dock='bottom']) .quiver-rail { border-top: 1px solid #d5dbe6; }
  .quiver-dock-resize { position: absolute; z-index: 2; touch-action: none; }
  :host([data-quiver-dock='right']) .quiver-dock-resize {
    top: 0; left: 0; width: 8px; height: 100%; cursor: col-resize;
  }
  :host([data-quiver-dock='bottom']) .quiver-dock-resize {
    top: 0; left: 0; width: 100%; height: 8px; cursor: row-resize;
  }
  .quiver-topbar {
    flex: none; display: flex; align-items: center; gap: 8px; height: 36px;
    padding: 0 8px 0 12px; background: #2a364e; color: #f4f6fa;
  }
  :host([data-quiver-dock='bottom']) .quiver-topbar { margin-top: 8px; }
  .quiver-brand { font-size: 12px; font-weight: 700; letter-spacing: 0.02em; white-space: nowrap; }
  .quiver-dock-edges { margin-left: auto; display: flex; align-items: center; gap: 2px; }
  .quiver-dock-edges button {
    width: 24px; height: 24px; padding: 4px; border: 0; border-radius: 4px;
    background: transparent; color: #e8ecf4; cursor: pointer;
  }
  .quiver-dock-edges button[aria-pressed='true'] { background: #ffbd27; color: #2a364e; }
  .quiver-dock-edges svg { display: block; width: 100%; height: 100%; }
  .quiver-shell-slot { flex: 1; min-height: 0; display: flex; flex-direction: column; }
  .quiver-shell-body {
    flex: 1; min-height: 0; overflow: auto; display: flex; flex-direction: column;
    gap: 12px; padding: 12px 14px;
  }
  .quiver-header-meta {
    display: flex; align-items: flex-start; justify-content: space-between; gap: 8px;
    border-bottom: 1px solid #e4e7ee; padding-bottom: 10px;
  }
  .quiver-viewer-block { min-width: 0; display: flex; flex-direction: column; gap: 2px; }
  .quiver-viewer-name { margin: 0; font-size: 13px; font-weight: 600; color: #1f2a40; }
  .quiver-viewer-subline { margin: 0; font-size: 11px; color: #5a667d; }
  .quiver-clinic-pill {
    display: inline-block; align-self: flex-start; margin-top: 4px; padding: 2px 8px;
    border-radius: 999px; background: #eef1f7; color: #364561; font-size: 11px; font-weight: 600;
  }
  .quiver-refresh-btn {
    flex: none; padding: 4px 10px; border: 1px solid #c7cfde; border-radius: 5px;
    background: #fff; color: #2a364e; font: inherit; font-size: 12px; font-weight: 600;
    cursor: pointer;
  }
  .quiver-refresh-btn:disabled { opacity: 0.55; cursor: default; }
  .quiver-card {
    padding: 12px; border: 1px solid #dfe4ee; border-radius: 8px; background: #fff;
  }
  .quiver-card-message { margin: 0; font-size: 13px; color: #2a364e; }
  .quiver-arrow-sign-in {
    display: inline-block; margin-top: 10px; padding: 6px 12px; border: 0; border-radius: 5px;
    background: #ffbd27; color: #2a364e; font: inherit; font-size: 13px; font-weight: 700;
    cursor: pointer;
  }
  .quiver-patient-name { margin: 0; font-size: 15px; font-weight: 700; color: #1c273d; }
  .quiver-patient-dob { margin: 4px 0 0; font-size: 13px; color: #46546f; }
  .quiver-launch-slot { margin-top: 10px; display: flex; flex-direction: column; gap: 8px; }
  .quiver-launch-primary {
    display: inline-block; align-self: flex-start; padding: 6px 12px; border-radius: 5px;
    background: #ffbd27; color: #2a364e; font-size: 13px; font-weight: 700;
    text-decoration: none; cursor: pointer;
  }
  .quiver-launch-secondary {
    display: inline-block; align-self: flex-start; padding: 5px 10px; border: 1px solid #c7cfde;
    border-radius: 5px; background: #fff; color: #2a364e; font-size: 12px; font-weight: 600;
    text-decoration: none; cursor: pointer;
  }
  .quiver-visit-list {
    margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 6px;
  }
  .quiver-visit-link {
    display: block; padding: 6px 10px; border: 1px solid #d5dbe6; border-radius: 6px;
    background: #f8f9fc; color: #1f2a40; font-size: 12px; font-weight: 600;
    text-decoration: none; cursor: pointer;
  }
  .quiver-launch-note { margin: 0; font-size: 12px; color: #46546f; }
  .quiver-last-sync { margin: 6px 0 0; font-size: 11px; color: #5a667d; }
  .quiver-opens-as { margin: 2px 0 0; font-size: 11px; color: #5a667d; }
  .quiver-diag-footer { margin-top: auto; border-top: 1px solid #e4e7ee; padding-top: 8px; }
  .quiver-diag-toggle {
    padding: 2px 0; border: 0; background: transparent; color: #5a667d;
    font: inherit; font-size: 11px; font-weight: 600; cursor: pointer;
  }
  .quiver-diag-list {
    margin: 6px 0 0; padding: 8px; border-radius: 6px; background: #f1f3f8;
    display: grid; grid-template-columns: auto 1fr; gap: 4px 10px;
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 11px;
  }
  .quiver-diag-list[hidden] { display: none; }
  .quiver-diag-list dt { color: #5a667d; }
  .quiver-diag-list dd { margin: 0; color: #2a364e; word-break: break-word; }
  .quiver-launcher {
    display: none; width: ${LAUNCHER_PX}px; height: ${LAUNCHER_PX}px; padding: 8px;
    border: 0; border-radius: 50%; background: #2a364e; color: #fff;
    box-shadow: 0 4px 16px rgba(0, 0, 0, 0.28); cursor: pointer;
  }
  :host([data-quiver-dock='min']) .quiver-launcher { display: block; }
  .quiver-launcher svg { display: block; width: 100%; height: 100%; }
`
