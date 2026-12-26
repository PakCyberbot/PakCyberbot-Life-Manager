# Product website

The public page for PakCyberbot Life Manager. Plain HTML, CSS and JavaScript: no build step and no outside scripts or fonts. Open `index.html` to look at it.

## How it gets online

`.github/workflows/website.yml` runs when something in this folder is pushed to `main`. It copies the folder to the `gh-pages` branch, and GitHub Pages shows that branch. Never edit `gh-pages` by hand: every run replaces it.

Address: `https://pakcyberbot.com/PakCyberbot-Life-Manager/`. The portfolio repository owns the domain, and GitHub serves this repository's page under it, at the repository's name. So **don't** add a `CNAME` file or a custom domain here.

Once, the first time:

1. Make the repository public (free accounts need that for Pages, and visitors need it to download the app).
2. Push `main`, and wait until the "Website" run is green under **Actions**.
3. **Settings → Pages → Deploy from a branch → `gh-pages`, `/ (root)` → Save.**
4. If the page isn't there after a few minutes, start the workflow again: **Actions → Website → Run workflow**.

If the repository gets another name, the address changes with it: update the `og:image` lines, and the `<base>` line of `404.html`.

## Change things

- **Tutorial video**: the section `#watch` in `index.html`. For a new video change its YouTube id (`data-yt` and the two links) and the picture `assets/img/tutorial.webp`. YouTube is contacted only after pressing play.
- **New version**: the download page asks GitHub for the newest release and updates its links and sizes. The version, links, sizes and SHA-256 written in `download.html` are what people get when GitHub doesn't answer, so update them now and then (`certutil -hashfile <file> SHA256`), with "New in 2.1".
- **Recordings** in `assets/video` show the real app with example data. Never record your own data for this page.
- **Buy me a coffee**: the text of the popup is at the end of `index.html` and `download.html`. Without JavaScript the button goes straight to the coffee page.
- **Characters** are rows of 8 frames in `assets/chars`; sizes and foot points are at the end of `assets/site.css`. PakCyberBot is never mirrored.
- Visitors who asked their system for less motion get a still version of every scene.

Fonts: Chakra Petch and Figtree (SIL Open Font License). Icons: Lucide (ISC).
