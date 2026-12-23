# Tsuzuku website

Plain HTML and CSS. `build.mjs` puts the shared header and footer around each page and fills in the release versions. It needs Node and nothing else.

| Path | What it is |
|---|---|
| `releases.json` | The current version of each app |
| `src/pages/` | One file per page |
| `src/layout.html` | Header and footer |
| `src/static/` | Styles, fonts, images, roadmap items |
| `public/`, `vercel.json` | Built. Don't edit by hand |

## New release

1. Edit `releases.json`.
2. Add what changed to `src/pages/whats-new.html`, and move finished items in `src/static/js/roadmap-items.js`.
3. `node build.mjs`, commit, push. Vercel serves `public/`.

`/apk`, `/apk-universal`, `/tv` and `/atlas` hand over the newest files. The apps, the Discord bot and the Downloader code all use them. The old `/tsuzuku/...` addresses redirect, because installed apps still open them.

## Preview

```
node build.mjs && python3 -m http.server 8000 -d public
```
