# GetFit 360 landing page

A static site with no build step: `index.html`, `styles.css`, `main.js` and `assets/`.
To preview it, open `index.html` in a browser.

| What | Where |
|------|-------|
| Code link (every "View the code" button) | `CODE_URL` at the top of `main.js` |
| Demo length per screen | `SCENE_MS` in `main.js` (7 s) |
| Real screen recordings | Put an MP4 in `assets/videos/` and set `data-video="assets/videos/snap.mp4"` on that `.scene` in `index.html`. The video takes the place of the animation, and the tab moves on when the video ends. If the file is missing, the animation plays instead. Portrait recordings (9:19.5) fit best |
| Privacy and terms | `privacy.html` and `terms.html`, copied from `privacyPolicyHtml()` and `termsHtml()` in the server. Copy them again when the text changes |

## Hosting

Live on Vercel at https://getfit360-sarvam.vercel.app. To publish a change, run `npm run build:guest` in `frontend/`, then
`npm run build:site` in `server/`, then `npx vercel deploy --prod` in the `site-dist/` folder it makes.
The Vercel project needs `SARVAM_API_KEY` in its environment.
