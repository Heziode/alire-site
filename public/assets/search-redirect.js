// /search/?q=... -> ../crates.html?q=... (keeps the whole query string and fragment: q, s, sort). Framework-free, no eval.
// Loaded synchronously from <head> of /search/ so the redirect happens before the page is painted.
location.replace('../crates.html' + location.search + location.hash);
