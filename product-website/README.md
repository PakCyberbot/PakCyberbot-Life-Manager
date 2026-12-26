# Product website

The public page for PakCyberbot Life Manager. Plain HTML, CSS and JavaScript: no build step and no outside scripts or fonts. Open `index.html` to look at it.

## Put it online with GitHub Pages

From the main folder of the repository, after committing your changes:

```
git subtree push --prefix product-website origin gh-pages
```

This copies only this folder to a branch called `gh-pages`. Then, once: GitHub → **Settings → Pages → Deploy from a branch → `gh-pages`, `/ (root)`**. The page appears at `https://pakcyberbot.github.io/PakCyberbot-Life-Manager/`. Run the same command again after every change.

- The repository must be public, or visitors can't download anything (and Pages needs a paid plan for private ones).
- With another address or your own domain, change it in the `og:image` lines and in the `<base>` line of `404.html`.

## Change things

- **Tutorial video**: put its YouTube id in `TUTORIAL` at the top of `assets/site.js`. The section appears by itself.
- **New version**: the download page asks GitHub for the newest release and updates its links and sizes. The version, links, sizes and SHA-256 written in `download.html` are what people get when GitHub doesn't answer, so update them now and then (`certutil -hashfile <file> SHA256`), with "New in 2.1".
- **Recordings** in `assets/video` show the real app with example data. Never record your own data for this page.
- **Characters** are rows of 8 frames in `assets/chars`; sizes and foot points are at the end of `assets/site.css`. PakCyberBot is never mirrored.
- Visitors who asked their system for less motion get a still version of every scene.

Fonts: Chakra Petch and Figtree (SIL Open Font License). Icons: Lucide (ISC).
