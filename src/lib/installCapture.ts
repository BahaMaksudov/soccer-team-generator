/**
 * Install App — the inline <head> script (a plain module, so the server layout gets the STRING; a
 * value imported from a client-component module would arrive as a client reference). The browser’s
 * `beforeinstallprompt` can fire before React hydrates: it's kept on window.__tbpInstallPrompt
 * (and the automatic mini-infobar is suppressed — the Install App entries offer it instead);
 * `appinstalled` clears it. src/components/install/installStore.ts reads both.
 */
export const INSTALL_EVENT = "tbp:install-state";

export const INSTALL_CAPTURE_SCRIPT = `(function(){var w=window;function n(){w.dispatchEvent(new Event(${JSON.stringify(INSTALL_EVENT)}))}w.addEventListener("beforeinstallprompt",function(e){e.preventDefault();w.__tbpInstallPrompt=e;n()});w.addEventListener("appinstalled",function(){w.__tbpInstallPrompt=null;w.__tbpAppInstalled=true;n()})})();`;
