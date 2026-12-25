# getfit-360.com landing page

A static site with no build step: `index.html`, `styles.css`, `main.js` and `assets/`.
To preview it, open `index.html` in a browser.

| What | Where |
|------|-------|
| Play Store link (every "Get the app" button) | `PLAY_STORE_URL` at the top of `main.js` |
| Demo length per screen | `SCENE_MS` in `main.js` (7 s) |
| Real screen recordings | Put an MP4 in `assets/videos/` and set `data-video="assets/videos/snap.mp4"` on that `.scene` in `index.html`. The video takes the place of the animation, and the tab moves on when the video ends. If the file is missing, the animation plays instead. Portrait recordings (9:19.5) fit best |
| Footer links | `/privacy` and `/terms` (these pages still need to be added) and `hello@getfit-360.com` |

## Hosting

Upload the folder as it is to any static host (Vercel, Netlify, Cloudflare Pages, or the
server's public folder). On Vercel, create a project with root directory `website` and no
framework preset, then add the domain `getfit-360.com`.
