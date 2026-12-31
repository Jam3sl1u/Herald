# Ten looks for Herald

Landing page designs for Herald: six directions, then four that each combine two of them. Every one is a full page, with a working alert and copy taken from what the bot does. All but Night watch and Vigil also let you test your own post against the bot's scoring rules.

```bash
npm install
```

```bash
npm run dev
```

Open the address it prints. The first page lists all ten.

| Design | Idea | Made with |
| --- | --- | --- |
| Counterfeit | The page is printed like a banknote, and an ultraviolet lamp shows what a fake hides | three.js line shaders |
| Counterweight | Rules hang on a mobile that tips when a post is a scam | three.js and a balance simulation |
| Blazon | Every rule has a heraldic sign, and every post gets a shield on a cloth banner | three.js cloth |
| Pneumatic | Posts travel through pipes to a gauge, a sorter, and a tray | three.js, N8AO |
| Night watch | One scam, followed from 1:47 am until it is forgotten 30 days later | three.js ribbons and sky |
| Tidings | A folded paper angel flies with the reader over Bethlehem, with more trumpets the worse the news | three.js paper folding |
| True colors (Counterfeit and Blazon) | Shields engraved in one ink, where line patterns stand for colors | three.js engraving shader |
| Marble run (Pneumatic and Counterweight) | Marbles sized by risk roll along the headings into the right bin | Matter.js, three.js |
| Lantern (Night watch and Counterfeit) | A wall of carved posts, where scams turn to fool's gold in the light | three.js, postprocessing |
| Vigil (Night watch and Tidings) | One night over a paper town, where an angel holds a scroll for each channel and the moon keeps time | three.js paper scrolls |

All of them use GSAP for scroll and text motion and Lenis for smooth scrolling. With reduced motion on, the pages hold still. Without WebGL, they drop the 3D and keep the words, the alert, and the tester.

## Where things are

- `<name>.html`, `src/designs/<name>.css` and `.ts`: one design each. Deleting these three removes a design (also take it out of `src/index.ts` and `tests/browser.ts`).
- `src/kit`: parts that designs share, such as the alert, the tester, and the 3D pieces.
- `src/rules`: a copy of the bot's scoring rules, because the bot is not on `main` yet. Once it is, import those files instead and delete this folder.

## Checks

```bash
npm test
```

```bash
npm run build && npm run test:pages
```

`npm test` checks the scoring rules. `test:pages` opens every page on desktop, on a phone, with reduced motion, and without WebGL, and works the alert and the tester from the keyboard. It needs Playwright and its Chromium installed on your machine. `npm run previews` makes the pictures on the first page again.
