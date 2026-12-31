# Herald's landing page

One night over a paper town. An angel holds a scroll for each Discord channel, four copies of a scam go into its trumpet, and one call comes out. The page scrolls from 1:47 am until Herald forgets the post 30 days later, and the alert in the middle works.

```bash
npm install
```

```bash
npm run dev
```

`npm run build` writes the finished site to `dist`. It is plain files, so any static host can serve it.

## Where things are

- `index.html`: all the words. Each `section` is one moment, and `data-time` sets its clock, in minutes after midnight.
- `src/style.css`: colors, type, and layout.
- `src/main.ts`: the scene. The `MOMENTS` table says where the angel, scrolls, moon, and town are at each moment, one row per section.
- `src/alert.ts`: the alert's buttons and what they say.
- The other files in `src` each build one thing from paper, such as `angel.ts` or `town.ts`. There are no model files to load.

With reduced motion on, the page holds still between scrolls. Without WebGL, it drops the 3D and keeps the words and the alert.

## Checks

```bash
npm run typecheck
```

```bash
npm run build && npm test
```

`npm test` opens the page on desktop, on a phone, with reduced motion, and without WebGL or web fonts. It needs Playwright and its Chromium installed on your machine. `npm run shots` saves a picture of each moment in `shots`.
