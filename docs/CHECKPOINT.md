# Checkpoint and roadmap

Read this first when continuing work on the portfolio. Update it with every
release.

## Checkpoint: 22 December 2026

The site was redesigned around a 3D solar system.

**Changed in this release**

- The dotted globe became a textured 3D Earth, and the planets returned.
- Projects gained an interactive estuary sketch, and the KN Origin Lab text now
  matches what that site offers.
- Personal Note became an animated coast with a lighthouse and rotating quotes.
- Contact uses icon cards. The email address appears only after a click.
- Added a 404 page, favicon, social preview image, sitemap, Content Security
  Policy, and an automated check script.

**Decisions by the owner**

- The world clocks and Personal Note are personal favourites and stay.
- CV and education live on LinkedIn, not on this site.
- Studies that need a running model belong on KN Origin Lab. Its Coastal Model
  Lab requires sign-in.
- Do not list the technology behind KN Origin Lab here.
- Do not show the email address directly on the page.

## Verification

| Check | Result |
| --- | --- |
| `node scripts/check.mjs` | Passed |
| No horizontal overflow at 360, 768, 1024, and 1440 px | Checked in an emulated browser |
| Controls, keyboard rotation, pause buttons, and quote selection | Checked |
| Reduced motion, and the fallback when WebGL is lost | Checked |
| Scenes stop drawing when off screen | Checked |
| First load | About 770 KB, excluding the flags |
| Live site after deployment: 3D scene, clocks, flags, and Personal Note | Checked on 22 December 2026 |
| Real phone, Safari, and Firefox | **Not run** |
| Lighthouse and Core Web Vitals | **Not run** |
| Screen reader | **Not run** |
| "Copy address" success message | **Not run**; only the blocked case was seen |

## Known limitations

- The email address is only hidden from view and from simple scrapers. Anyone
  reading the page source can reassemble it.
- GitHub Pages cannot send custom headers. The policy is set in the page, so
  protection against framing (`frame-ancestors`) is not available.
- Flags load from `flagcdn.com`, which therefore sees visitor requests.
- The pause-button logic exists in both `solar-system.js` and `scenes.js`.
- If the browser drops the WebGL context, the 3D scene returns only after a
  page reload.

## Roadmap

### Next

1. **Finish verification.** Test on a real phone, Safari, and Firefox, with a
   screen reader, and with Lighthouse. Done when every row above has a result;
   targets are LCP up to 2.5 s, INP up to 200 ms, and CLS up to 0.1.
2. **Host the flags locally.** Done when the policy no longer needs
   `flagcdn.com`.
3. **Run the checks on GitHub.** Add a workflow, with pinned action versions,
   that runs `scripts/check.mjs` on every push.

### Later

4. **Research case study.** One salinity study with its question, method, and
   real validation figures, linking to KN Origin Lab. Needs results that the
   owner is allowed to publish.
5. **Publications and talks.** Add only with real, linkable entries.
6. **Vietnamese and Korean versions.** Needs text reviewed by the owner.
7. **Real environmental data.** Replace an illustrative Earth layer with a
   published dataset, showing its source and date.

## Continuing the work

1. Read this file and `README.md`, then run `git status` and
   `git log -5 --oneline`.
2. Preview with `python -m http.server 8000`.
3. Raise the `?v=` number in both HTML files after changing CSS or JavaScript.
4. Run `node scripts/check.mjs`, then look at the page at desktop and phone
   widths in both themes.
5. Update this checkpoint, commit, and push.
