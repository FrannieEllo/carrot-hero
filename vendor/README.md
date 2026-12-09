# Vendored libraries

Committed here so the game doesn't depend on `p5play.org` being reachable or
on an unversioned `/v3/` URL that can change under us.

| File | Version | Source |
|---|---|---|
| `p5play.js` | 3.35 | https://p5play.org/v3/p5play.js |
| `planck.min.js` | 1.4.2 (MIT) | https://p5play.org/v3/planck.min.js |
| `fonts/press-start-2p-latin.woff2` | Press Start 2P, Latin subset (SIL OFL 1.1) | https://fonts.google.com/specimen/Press+Start+2P |

p5play 3.35 is the version the game was tested against. To upgrade, replace
both files together (they ship as a pair), then play both levels, since
p5play 3.35 changed `group.remove()` to delete the group itself.

p5 and p5.sound are still loaded from jsDelivr, pinned to 1.11.4.

Press Start 2P is the pixel font for the credit line on the arcade cabinet. The OFL allows
bundling it with the game.
