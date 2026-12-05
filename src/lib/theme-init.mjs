// No-flash theme bootstrap (BRAND-TOKENS.md): LIGHT by default, unless the user stored a choice
// or the OS prefers dark. Inlined in <head> by src/layouts/Base.astro; its sha256 is whitelisted in
// the CSP by scripts/write-headers.mjs. Keep it tiny and dependency-free.
export const THEME_INIT =
  "(function(){var d=document.documentElement,t=null;try{t=localStorage.getItem('alire-theme')}catch(e){}" +
  "if(t!=='light'&&t!=='dark'){t=window.matchMedia&&matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'}" +
  "d.setAttribute('data-theme',t)})();";
