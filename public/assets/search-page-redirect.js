// /search.html?q=... -> ./crates.html?q=... (keeps the whole query string and fragment: q, sort, and the old ?page, which the crates page drops).
// The old search page; the crates page replaced it. Framework-free, no eval. Loaded synchronously from <head>: the redirect happens before paint.
// Without JS the <noscript> meta refresh and the visible link lead to the crates page (a static page cannot carry the query string over).
location.replace('./crates.html' + location.search + location.hash);
