# whyslow landing

Static marketing site for [whyslow](../README.md).

## Local preview

```bash
cd landing
npx serve .
# or: python3 -m http.server 4173
```

Open `http://localhost:3000` (or the port `serve` prints).

## Deploy to Vercel

1. Push this repo to GitHub.
2. Import the project in [Vercel](https://vercel.com/new).
3. Set **Root Directory** to `landing`.
4. Framework Preset: **Other** (static).
5. Build Command: leave empty. Output: `.`
6. Deploy.

Or from the CLI:

```bash
cd landing
npx vercel
```

## Customize

- Set the real GitHub URL in `main.js` (`github.href`).
- After you publish to npm, update the install section in `index.html` if needed.
