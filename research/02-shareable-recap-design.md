# What Makes a Year in Review Fun and Shareable

Research notes for a rider "year in review" feature. Covers story-card format, insight types, share mechanics, and design trends, drawn from Spotify Wrapped, YouTube Music Recap, Strava Year in Sport, Duolingo Year in Review, Apple Music Replay, GitHub Unwrapped, Reddit Recap, and the Uber and Lyft campaigns.

Researched December 2026. Claims marked "unverified" come from secondary sources or user reports.

---

## TL;DR

1. **Make the user the hero.** Wrapped works because it is about the listener's identity, not about Spotify. People share to belong and to stand out at the same time.
2. **One big number per card.** A single bold stat reads at a glance. Charts and dense layouts do not get shared.
3. **End on a persona.** Duolingo found that adding a "learner style" gave people a second thing to share and "significantly increased share rates." Uber (14 profiles), Spotify (Clubs), YouTube (music character) and Reddit (ability card) all do this.
4. **Percentiles drive sharing, but only for the top.** Duolingo added the XP percentile to the share card and shares went up, mostly among top learners. In 2020 the top 10% made more than half of all shares. Give everyone a stat they can brag about.
5. **Every card is its own share card.** Spotify, YouTube Music, and Strava put a share button on every slide. Strava has no "export all," so each slide must stand alone.
6. **On the web, use `navigator.share({ files })` with a PNG, and fall back to download.** Instagram's own Stories deep link needs a native app and a Facebook App ID, so it is not an option for a pure web page.
7. **Keep text out of the top ~250px and bottom ~340px** of a 1080x1920 card, and never put exact addresses on a shared card.

---

## 1. Uber and Lyft: what actually exists

| Brand | Rider recap? | Notes |
|---|---|---|
| **Uber** | Yes, but only from **2025** ("YOUBER 2025") | Launched in the US on Monday, Dec 15, 2025. Covers rides and Uber Eats in one recap. Shows rides taken, rating, dishes delivered, Uber One savings, and habits like "you often chose Comfort." Each user gets one of **14 "Uber Personality Profiles,"** such as "Planning Prodigy" (Reserve users), "Delivery Darling," and "Rise & Shiner." In-app entry from a home screen banner and the account page. Share button inside, with a nudge to tag @Uber and @UberEats. |
| **Uber 2023/2024** | **Not found.** | The only "best of 2024: our year in review" page from Uber is a product roundup for Uber for Business, not a personal rider recap. We found no 2023 or 2024 rider recap. Press in 2025 framed YOUBER as new ("Even Uber has an end-of-year wrap-up now"). |
| **Lyft** | Riders: email only, years ago | "Your 2017 with Lyft" was a personal email with miles traveled and member tenure. In 2025 Lyft shipped "Year in Motion," but for **drivers**, not riders. Lyft also posts company-wide "year in data" blog posts. |
| **Lime** (bonus) | Yes | "2025 Ride Replay" frames the year as a personal "astrology chart" of your "year on two wheels." A good model for a playful mobility recap. |

Sources: [Uber newsroom, YOUBER 2025](https://www.uber.com/newsroom/introducing-youber-2025), [Engadget](https://www.engadget.com/apps/even-uber-has-an-end-of-year-wrap-up-now-120035274.html), [Fast Company](https://www.fastcompany.com/91462137/uber-eats-snl-spotify-wrapped), [Primetimer](https://www.primetimer.com/news/what-is-youber-all-you-need-to-know-about-ubers-new-year-in-review-recap-feature), [Uber for Business, best of 2024](https://www.uber.com/gb/en/business/support/product-updates/winter-2024/), [Lyft 2017 email](https://reallygoodemails.com/emails/your-2017-with-lyft/text), [Lyft Year in Motion for drivers](https://www.lyft.com/blog/posts/top-drivers-2025), [Lyft 2022 year in data](https://www.lyft.com/blog/posts/the-year-in-data-how-when-and-where-we-got-around-in-2022), [Lime Ride Replay 2025](https://www.li.me/blog/2025-ride-replay-a-celestial-year-in-motion)

**Takeaway:** the rideshare space is still thin. Uber's first real rider recap is one year old, and Lyft has none for riders. A strong rider recap has room to stand out.

---

## 2. Story-card format

### The shape everyone uses

- **Vertical 9:16 cards, full screen,** in the same style as Instagram Stories. Spotify's cards are "Instagram Story like cards, with motion design bringing each to life" ([Medium, Design Bootcamp](https://medium.com/design-bootcamp/why-spotify-wrapped-keeps-you-engaged-and-goes-viral-every-year-bba52a1042b5)).
- **Tap to advance, segmented progress bar on top, auto-advance on a timer.** This is the standard Stories control set. Instagram shows a photo story for about 5 seconds by default; most recaps use a similar 5 to 8 seconds, with longer time on the "big reveal" cards. (No public source gives Spotify's exact timing. User reports show slide speed on Android depends on the system "Animator duration scale," so respect reduced motion settings: [Spotify Community](https://community.spotify.com/t5/Android/Changing-animation-speed-on-Android-devices/td-p/5452989).)
- **Sound.** Spotify's first in-app version (2019) shipped as "a stories container with audio and static stories" before any animation was added ([Spotify Engineering](https://engineering.atspotify.com/2020/9/spotify-unwrapped-2019-how-we-built-an-in-app-experience-just-for-you)). Audio is core for a music app. For a ride app, sound is optional: start muted, offer a toggle, and keep every card readable without it.
- **Motion.** Spotify uses native animation for data and user actions (for example a card flip whose image varies per user) and Lottie for brand visuals ([Spotify Engineering, 2023 Wrapped](https://engineering.atspotify.com/2024/1/exploring-the-animation-landscape-of-2023-wrapped)). In 2025 Spotify moved the motion layer to Rive, with designers building with dummy data and engineers wiring real data ([Rive case study](https://rive.app/blog/spotify-used-rive-for-spotify-wrapped-2025)). On the web, CSS transitions plus a small Lottie or Rive file for the persona reveal is enough.
- **A template.** Each card follows the same layout, so viewers know where to look ([Medium, Design Bootcamp](https://medium.com/design-bootcamp/why-spotify-wrapped-keeps-you-engaged-and-goes-viral-every-year-bba52a1042b5)).

### How many cards

No brand publishes a count. In practice recaps run about **8 to 15 cards**. Two lessons on length:

- Spotify got pushback that 2024 was "too minimalist," then added "nearly a dozen new features" in 2025 ([Axios](https://www.axios.com/2025/12/03/spotify-wrapped-2025-new-features), [Fortune](https://fortune.com/2025/12/04/spotify-wrapped-2025-less-about-ai/)). Too thin feels lazy.
- Strava's recap is a slideshow with share on every slide and at the end, but no way to export the full recap ([Strava support](https://support.strava.com/th/articles/15401959-ปีแห-งกีฬาของคุณ)). Too long and people only share one card anyway.

**Suggestion for rides:** 8 to 10 cards, about 60 seconds total, with a skip-to-summary option.

### Reveal order: build to the big stat

Patterns seen across products:

1. **Hook / intro card.** "Your 2026 in rides." Brand moment, no data.
2. **Warm-up totals.** Trips, miles, minutes. One number per card.
3. **Relatable unit.** "That is like driving from NYC to LA 3 times."
4. **Guess-then-reveal.** Spotify's 2025 "Top Song Quiz" makes you guess your top song before the answer ([TechCrunch](https://techcrunch.com/2025/12/03/spotifys-2025-wrapped-becomes-a-multiplayer-experience)). Spotify's Rosie Rothery says Wrapped turns top lists into a quiz and a visual "race" to invite people to "react, guess, argue" ([Fast Company](https://www.fastcompany.com/91453511/spotify-wrapped-genius-marketing)).
5. **Top-5 list and timeline.** Spotify's "Top Artist Sprint" shows how your top five moved month by month ([Spotify newsroom](https://newsroom.spotify.com/tag/top-artist-sprint/)). YouTube Music uses lines like "January was your top month with Charli XCX" ([TechCrunch](https://techcrunch.com/2024/11/25/youtube-musics-2024-recaps-are-out-heres-how-to-see-yours)).
6. **Percentile / rank.** "Top 3% of riders in Chicago."
7. **Persona reveal.** The climax. Uber, Reddit, YouTube Music, Duolingo and Spotify all save the identity card for last or near last. Reddit's final card was a "Superpower Reddit Ability" with Rare, Epic, or Legendary tiers ([TechCrunch](https://techcrunch.com/2022/12/08/reddits-end-of-year-recap-experience-rolls-out-with-personalized-shareable-cards)).
8. **Summary card.** One poster with the top stats and persona. This is the card most people share.

---

## 3. Insight types that work

| Type | Example from the wild | Rider version |
|---|---|---|
| **Persona / archetype** | Uber: "Rise & Shiner," "Planning Prodigy." Spotify 2025: six "Clubs" plus a role (leader, scout, archivist). YouTube Music: "The Hometown Hero," "The Hopeless Romantic." Duolingo: learner styles. Reddit: "Game Knight." | "Night Owl" (most trips after 10pm), "Early Bird," "Airport Regular," "Weekend Explorer," "Loyal Commuter," "Planner" (scheduled rides). Aim for 8 to 15 personas so friends get different ones. |
| **Percentile vs others** | Duolingo XP percentile ("top 1% learner"), Spotify "Listening Age" vs peers | "Top 5% of riders in your city." Only show it when it flatters. Give low users a different brag ("one of the first riders of 2026"). |
| **Relatable units** | Reddit: "how many bananas you scrolled" ([TechRadar](https://techradar.com/computing/social-media/reddit-recap-2024-is-live-heres-how-to-see-how-your-recap-and-find-out-how-many-bananas-you-scrolled-this-year)) | Miles as "laps of Manhattan," minutes as "episodes of a sitcom," CO2 saved as "trees." |
| **Superlatives** | Spotify Party awards: "most obsessed fan," "early bird," "picky listener" | "Your longest ride," "your latest night out," "your busiest month." |
| **Streaks** | Duolingo's longest streak (user posts show "554-day longest streak," unverified) | "5 weeks in a row with a Monday commute." |
| **Top-5 lists** | Spotify top artists and songs, YouTube Music top podcasts | Top 5 neighborhoods (not addresses), top 5 drivers' first names (opt in only), top ride types. |
| **Discovery / firsts** | Apple Music 2025 added "Discovery" (new artists) and "Loyalty" ([Engadget](https://www.engadget.com/entertainment/music/apple-music-replay-2025-is-here-to-highlight-your-unimpeachable-music-taste-151224318.html)) | "New cities you rode in," "first ride of the year." |
| **Social / multiplayer** | Spotify Wrapped Party: invite up to 9 friends, get group awards | "Compare with a friend" link. Phase 2. |

**Duolingo data, the clearest evidence on what drives shares** ([Duolingo blog](https://blog.duolingo.com/year-in-review-behind-the-scenes)):

- Showing the XP percentile on the share card (2021) raised share rates, "especially for our top learners."
- In 2020 the top 10% of XP earners made more than half of all shares. So they worked to make sharing appealing to everyone.
- Adding learner styles (personas) as a second shareable item "significantly increased share rates."
- In 2022 they gave a badge as a reward for sharing.

**Scale signal:** Rive's case study reports Spotify cited 2025 Wrapped at 300M+ users engaged (up 20%) and 630M+ shares (up 42%) ([Rive](https://rive.app/blog/spotify-used-rive-for-spotify-wrapped-2025); vendor source).

---

## 4. Share mechanics

### What native apps do

- **Share button on every card**, plus a final share. YouTube Music lets you send each card to socials, DMs, or save it to the device ([SoundGuys](https://soundguys.com/youtube-music-recap-129397)). Apple Music Replay 2025 has a "Highlight Reel" of images and a video built for Instagram Stories, Reels, and TikTok ([MacRumors](https://www.macrumors.com/2025/12/02/apple-music-replay-2025-fully-available/), [TechRadar](https://www.techradar.com/audio/apple-music/apple-music-replay-2025-is-live-ahead-of-spotify-wrapped-heres-how-to-get-your-recap)).
- **Video exports.** GitHub Unwrapped (by Remotion) renders a personal MP4 per user with Next.js, Remotion, and AWS Lambda, caches renders, and uses a DB lock so the same user is not rendered twice ([GitHub repo](https://github.com/remotion-dev/github-unwrapped-2023)). Note: Remotion needs a paid license for companies.
- **Instagram Stories deep link (native only).** Meta's "Sharing to Stories" uses `instagram-stories://share?source_application=<AppID>` with the iOS pasteboard, or the Android intent `com.instagram.share.ADD_TO_STORY`. Since January 2023 a **Facebook App ID is required.** Background image: JPG or PNG, at least 720x1280, 9:16 recommended. Background video: up to 1080p and 20 seconds. You can set `backgroundTopColor` and `backgroundBottomColor` for a gradient around a sticker ([Meta docs](https://developers.facebook.com/docs/instagram-platform/sharing-to-stories/)). Both flows need native code (intents with local content URIs, or `UIPasteboard`). **A mobile web page cannot use this.**

### What a web page can do

1. **Web Share API with files** (`navigator.share({ files })`):
   ```js
   const blob = await toBlob(cardEl);          // see rendering below
   const file = new File([blob], "my-2026-rides.png", { type: "image/png" });
   const data = { files: [file] };              // leave title/text empty for IG
   if (navigator.canShare?.(data)) {
     await navigator.share(data);               // must run inside a tap handler
   } else {
     downloadPng(blob);                         // fallback
   }
   ```
   - HTTPS only, gated by the `web-share` Permissions-Policy, and must be called from a user gesture ([MDN canShare](https://developer.mozilla.org/en-US/docs/Web/API/Navigator/canShare), [web.dev](https://web.dev/articles/web-share)).
   - Works well on Android Chrome and on iOS Safari 15+. On iOS 14 file sharing was not supported ([WebKit bug 234187](https://bugs.webkit.org/show_bug.cgi?id=234187)). Firefox desktop has no support ([caniuse](https://caniuse.com/web-share)).
   - The OS share sheet then lists Instagram, and the user picks Stories, Feed, or DM. That is two taps more than a native deep link, but it works.
   - Known iOS quirk: adding `title` or `text` with a file can make some targets receive text instead of the image. Developers fixed this by sending files only or a blank title ([Apple forums](https://developer.apple.com/forums/thread/665812)). **Test Instagram on a real iPhone.**
   - Generate the PNG **before** the tap (prerender when the card shows). Slow async work between the tap and `share()` can lose the user gesture.
2. **Download PNG** as the fallback for desktop and Firefox. On iOS, a long-press "Save to Photos" on an `<img>` of the card is also a reliable fallback.
3. **Copy link** to a public, privacy-safe version of the summary card with good Open Graph tags (see Satori below).

### Rendering cards to images

| Approach | Where | Pros | Cons |
|---|---|---|---|
| **html-to-image / dom-to-image** (`toPng`, `toBlob`) | Browser | Reuses the live DOM and CSS | The README says Safari is not supported because of `<foreignObject>` rules. Blank images and missing fonts are common on iOS. A common trick is to await `document.fonts.ready` and call `toPng` twice, but reports say it does not fix Safari ([html-to-image](https://github.com/bubkoo/html-to-image), [DEV](https://dev.to/x_kernel27795/katex-html-to-image-outputs-a-blank-white-image-heres-why-and-how-to-fix-it-2ikd), [issue report](https://lightrun.com/answers/bubkoo-html-to-image-generating-a-blank-image-in-safari-browser)) |
| **Hand-drawn Canvas 2D** | Browser | Most reliable on iOS, full control, fast | You redo the layout in code; text wrapping is manual. Watch iOS canvas memory limits on large canvases. |
| **Satori** (JSX to SVG) + Sharp/resvg to PNG | Server or edge (also runs in browser via WASM) | Same JSX for every card, crisp text, great for OG images and links | Needs font files passed in, supports a CSS subset, no `@keyframes`, does not "100% match" browser output ([Satori](https://github.com/vercel/satori)) |
| **Server headless browser** | Server | Pixel-perfect | Cost. Spotify 2019 rendered share cards on a backend with HTML templates in a headless engine and pre-generated about **535 million images** in a 42-hour job before launch ([Spotify Engineering](https://engineering.atspotify.com/2020/9/spotify-unwrapped-2019-how-we-built-an-in-app-experience-just-for-you)). |

**Recommendation:** render share images with **Satori on the server** (or a Canvas 2D path on the client), not by screenshotting the animated DOM. Keep the animated story as HTML/CSS, and keep a separate static "share layout" per card. Spotify does the same: share cards are "static images that summarize the information" from each story ([Spotify Engineering interview](https://engineering.atspotify.com/2022/3/jordan-loeser-web-engineer)).

### Safe zones for Instagram Stories (1080x1920)

- Top **~250px (14%)**: profile name, progress bars, close button.
- Bottom **~340px (about 18 to 20%)**: reply bar, share, and stickers. Some guides say 250 to 320px for organic Stories; Meta's newer unified ad guidance asks for more at the bottom (up to 35%). Use 340px as a floor ([maketecheasier](https://maketecheasier.com/instagram-story-reel-safe-zone), [Lilach Bullock](https://www.lilachbullock.com/correct-instagram-story-sizes-different-platforms/), [adnabu](https://blog.adnabu.com/meta-ads/meta-safe-zones/), [Oberlo](https://www.oberlo.com/blog/instagram-story-dimensions)).
- Sides: about 6% (65px).
- Put the big number and persona in the center **1080x1320** band. Put the logo and URL just inside the safe zone, not at the very edge.

### Privacy on shared cards

- **No exact addresses, pickup pins, or full routes.** Use neighborhood or city names, or abstract map art with no street grid.
- **No exact timestamps** of single rides. Use buckets ("after 10pm").
- **No driver last names or photos.**
- **Hide-identity toggle.** Reddit let users swap their username and avatar for a generic "Redditor" and default avatar before sharing ([TechCrunch](https://techcrunch.com/2022/12/08/reddits-end-of-year-recap-experience-rolls-out-with-personalized-shareable-cards)). Offer "Show my first name" off by default.
- **Recap is private by default.** Strava's recap is visible only to you until you share a slide ([Strava support](https://support.strava.com/th/articles/15401959-ปีแห-งกีฬาของคุณ)). Public share links should carry only what is on the card, with an unguessable ID.
- **Hide embarrassing stats.** Press coverage of YOUBER joked about "embarrassing Eats orders" ([AOL](https://www.aol.com/lifestyle/uber-launches-youber-personalized-review-113000735.html)). Let users hide any card from the summary.
- **Eligibility floor.** Duolingo required at least 10 lessons; Strava required 3 activities. Set a minimum ride count so recaps are never empty or sad.

---

## 5. Design trends

- **Bold, huge type.** One stat fills the card. Analysts call these "BANs" (big numbers) and credit them for instant reading ([Figures and Figures](https://figuresandfigures.substack.com/p/how-spotify-wrapped-nails-data-storytelling)).
- **A new color per card.** Wrapped uses bold colors, dynamic type, and loud gradients, with each frame designed to be shared on its own ([Figures and Figures](https://figuresandfigures.substack.com/p/how-spotify-wrapped-nails-data-storytelling)). Spotify 2025 called its look a "visual mixtape" with a highly graphic system that travels from in-app to share cards ([Rive](https://rive.app/blog/spotify-used-rive-for-spotify-wrapped-2025)).
- **Playful copy that teases.** Short, second-person lines with a wink. Uber leaned on puns ("YOUnique Insights," "Delivery Darling"). Duolingo localizes persona names into 25 languages and checks each against the art and the space on screen ([Duolingo blog](https://blog.duolingo.com/year-in-review-behind-the-scenes)).
- **Simplicity wins sharing.** "Simplicity is everything when it comes to shareability" (Spotify's Rosie Rothery, via [Fast Company](https://www.fastcompany.com/91453511/spotify-wrapped-genius-marketing)).
- **Collectible feel.** Trading cards with rarity tiers (Reddit), badges for sharing (Duolingo), club roles (Spotify). It makes people compare.
- **Brand stays small.** Logo in a corner. The user's name, stat, and persona are the content.
- **Watch the AI angle.** Spotify 2025 used an LLM to add narrative, but stressed the experience was "not made with AI" after users found 2024 felt thin ([TechCrunch](https://techcrunch.com/2025/12/03/spotifys-2025-wrapped-becomes-a-multiplayer-experience), [Fortune](https://fortune.com/2025/12/04/spotify-wrapped-2025-less-about-ai/)). Keep copy hand-written with data slots.
- **Paywall backlash.** Strava put the personal recap behind its subscription and got bad press ([road.cc](https://road.cc/content/news/strava-year-sport-now-only-subscribers-317425), [Ars Technica via Harvard tagteam](https://tagteam.harvard.edu/hub_feeds/3415/feed_items/17132945/content)). Keep the recap free.

---

## 6. Ideas to steal for a rider recap

1. **Rider persona as the climax card,** with 8 to 15 named types and a pun-friendly voice ("Night Owl," "Airport Regular," "Planning Prodigy").
2. **Guess-then-reveal** on one card ("Which month did you ride most?") before the answer.
3. **One giant number per card** and a fresh gradient each time.
4. **Relatable units** for miles and minutes ("3 trips from NYC to LA").
5. **Flattering percentile,** shown only when it is a brag, with a fallback brag for light riders.
6. **Share button on every card plus a summary poster.** Web: prerendered PNG into `navigator.share({ files })`, with download fallback.
7. **Server-rendered share images** (Satori) at 1080x1920 with safe zones baked in, separate from the animated story.
8. **Privacy by default:** neighborhoods not addresses, hide-name toggle, hide-a-card option, private by default.
9. **Reward the share** (a badge or promo), as Duolingo did.
10. **Keep it free and keep it short:** 8 to 10 cards, about 60 seconds, skip to summary.

---

## Source list

- Spotify Engineering, "Spotify Unwrapped 2019: How We Built an In-App Experience Just for You": https://engineering.atspotify.com/2020/9/spotify-unwrapped-2019-how-we-built-an-in-app-experience-just-for-you
- Spotify Engineering, "Exploring the Animation Landscape of 2023 Wrapped": https://engineering.atspotify.com/2024/1/exploring-the-animation-landscape-of-2023-wrapped
- Spotify Engineering, Jordan Loeser interview (share cards): https://engineering.atspotify.com/2022/3/jordan-loeser-web-engineer
- Spotify newsroom, Top Artist Sprint: https://newsroom.spotify.com/tag/top-artist-sprint/
- Rive, "Spotify used Rive for Spotify Wrapped 2025": https://rive.app/blog/spotify-used-rive-for-spotify-wrapped-2025
- TechCrunch, Spotify 2025 Wrapped multiplayer: https://techcrunch.com/2025/12/03/spotifys-2025-wrapped-becomes-a-multiplayer-experience
- Axios, Wrapped 2025 features: https://www.axios.com/2025/12/03/spotify-wrapped-2025-new-features
- Fortune, Wrapped 2025 and AI: https://fortune.com/2025/12/04/spotify-wrapped-2025-less-about-ai/
- Fast Company, Wrapped marketing: https://www.fastcompany.com/91453511/spotify-wrapped-genius-marketing
- Figures and Figures, Wrapped data storytelling: https://figuresandfigures.substack.com/p/how-spotify-wrapped-nails-data-storytelling
- Medium Design Bootcamp, why Wrapped goes viral: https://medium.com/design-bootcamp/why-spotify-wrapped-keeps-you-engaged-and-goes-viral-every-year-bba52a1042b5
- Spotify Community, slide speed and animator scale: https://community.spotify.com/t5/Android/Changing-animation-speed-on-Android-devices/td-p/5452989
- Duolingo blog, Year in Review behind the scenes: https://blog.duolingo.com/year-in-review-behind-the-scenes
- YouTube blog, 2024 Music Recap: https://blog.youtube/news-and-events/2024-music-recap-youtube/
- TechCrunch, YouTube Music 2024 recap: https://techcrunch.com/2024/11/25/youtube-musics-2024-recaps-are-out-heres-how-to-see-yours
- SoundGuys, YouTube Music Recap: https://soundguys.com/youtube-music-recap-129397
- MacRumors, Apple Music Replay 2025: https://www.macrumors.com/2025/12/02/apple-music-replay-2025-fully-available/
- TechRadar, Apple Music Replay 2025: https://www.techradar.com/audio/apple-music/apple-music-replay-2025-is-live-ahead-of-spotify-wrapped-heres-how-to-get-your-recap
- Engadget, Apple Music Replay 2025: https://www.engadget.com/entertainment/music/apple-music-replay-2025-is-here-to-highlight-your-unimpeachable-music-taste-151224318.html
- Strava support, Year in Sport: https://support.strava.com/th/articles/15401959-ปีแห-งกีฬาของคุณ
- road.cc, Year in Sport paywall: https://road.cc/content/news/strava-year-sport-now-only-subscribers-317425
- Ars Technica (mirror), Strava $80 paywall: https://tagteam.harvard.edu/hub_feeds/3415/feed_items/17132945/content
- 9to5Mac, Strava personalized Year in Sport 2023: https://9to5mac.com/2023/12/15/stravas-personalized-year-in-sport-now-available/
- Remotion, GitHub Unwrapped 2023 repo: https://github.com/remotion-dev/github-unwrapped-2023
- TechCrunch, Reddit Recap 2022 cards: https://techcrunch.com/2022/12/08/reddits-end-of-year-recap-experience-rolls-out-with-personalized-shareable-cards
- TechRadar, Reddit Recap 2024: https://techradar.com/computing/social-media/reddit-recap-2024-is-live-heres-how-to-see-how-your-recap-and-find-out-how-many-bananas-you-scrolled-this-year
- Uber newsroom, YOUBER 2025: https://www.uber.com/newsroom/introducing-youber-2025
- Engadget, Uber wrap-up: https://www.engadget.com/apps/even-uber-has-an-end-of-year-wrap-up-now-120035274.html
- Fast Company, Uber Eats and Wrapped: https://www.fastcompany.com/91462137/uber-eats-snl-spotify-wrapped
- Primetimer, what is YOUBER: https://www.primetimer.com/news/what-is-youber-all-you-need-to-know-about-ubers-new-year-in-review-recap-feature
- AOL, YOUBER launch: https://www.aol.com/lifestyle/uber-launches-youber-personalized-review-113000735.html
- Uber for Business, best of 2024: https://www.uber.com/gb/en/business/support/product-updates/winter-2024/
- Lyft, Year in Motion (drivers): https://www.lyft.com/blog/posts/top-drivers-2025
- Lyft, 2022 year in data: https://www.lyft.com/blog/posts/the-year-in-data-how-when-and-where-we-got-around-in-2022
- Really Good Emails, "Your 2017 with Lyft": https://reallygoodemails.com/emails/your-2017-with-lyft/text
- Lime, 2025 Ride Replay: https://www.li.me/blog/2025-ride-replay-a-celestial-year-in-motion
- Meta, Sharing to Stories: https://developers.facebook.com/docs/instagram-platform/sharing-to-stories/
- MDN, Navigator.canShare: https://developer.mozilla.org/en-US/docs/Web/API/Navigator/canShare
- web.dev, Web Share API: https://web.dev/articles/web-share
- caniuse, Web Share: https://caniuse.com/web-share
- WebKit bug 234187: https://bugs.webkit.org/show_bug.cgi?id=234187
- Apple Developer Forums, navigator.share image on iOS: https://developer.apple.com/forums/thread/665812
- html-to-image: https://github.com/bubkoo/html-to-image
- html-to-image Safari blank report: https://lightrun.com/answers/bubkoo-html-to-image-generating-a-blank-image-in-safari-browser
- DEV, html-to-image blank output fix: https://dev.to/x_kernel27795/katex-html-to-image-outputs-a-blank-white-image-heres-why-and-how-to-fix-it-2ikd
- Satori: https://github.com/vercel/satori
- Make Tech Easier, IG safe zone: https://maketecheasier.com/instagram-story-reel-safe-zone
- Lilach Bullock, IG Story sizes: https://www.lilachbullock.com/correct-instagram-story-sizes-different-platforms/
- adnabu, Meta safe zones: https://blog.adnabu.com/meta-ads/meta-safe-zones/
- Oberlo, IG Story dimensions: https://www.oberlo.com/blog/instagram-story-dimensions
