# Moon (beta): the one app

The app was renamed from Nice to Moon (owner, Dec 31). This folder is the web app; there is no APK yet (owner: not for now).

- `web/` the shell: welcome, consent, home, places, call request, recovery, guide, 3D nose (coming soon), my looks, settings.
- `build.py` + `pages.py` put it together in `dist/` with the two lenses taken exactly as published (`origin/gh-pages`: `lips/`, `nose/`, `nose_live/`), restyled by `web/skin.css` and `web/mirror.js`.
- `crop.py` cuts the pictures out of the owner's design images (not in git).
- Published: https://danial954.github.io/nice/moon/ (branch `gh-pages`, folder `moon/`; publish only with the owner's yes).

Beta limits: places, prices and recovery text are samples or wait for a doctor; a call request is only stored on the phone;
the nose mirror has men's forms only; light theme covers the app screens, not the mirrors; "tell me" for 3D nose is only stored.
