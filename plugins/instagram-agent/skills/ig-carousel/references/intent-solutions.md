# Intent Solutions carousels

Jerami approved this look on 2026-12-02 (Basecamp Day 1, v4). Use it for every
Intent Solutions carousel. Follow the general design rules in
[upstream.md](upstream.md) too.

## Colors

From intentsolutions.io:

- Yellow `#ffc21a` is the canvas on every inside slide.
- Black `#151513` is the text and the dark fix box.
- White `#fff` boxes with a 3px black border and 6px corners hold facts.
- Cream `#f6f4ee` is text on photos and inside black boxes.
- Red `#b3261e` is only for a strike line through the wrong answer.

## Type

Overpass only.

- Label: 800 weight, 34px, capitals, 0.08em spacing.
- Headline: 800 weight, 96px, 1.02 line height.
- Body: 400 weight, 48px.
- Big stat: 900 weight, 320px, with a 400 weight 130px tail ("6/21 right").

## Grid (1080x1350)

- Label and a 3px black rule at top 140px, 110px side margins.
- Content zone from 260px to 200px above the bottom.
- Swipe arrow » at right 100px, bottom 76px, 64px.
- 20px progress bar on the bottom edge, black on a faint black track.
- Faint black dot grid on the yellow, 40px apart.

## Slides

- Cover: a recognizable CC0 photo tied to the event, dark fade, yellow label,
  cream and yellow headline, cream logo mark.
- Inside: 1 hero each. Either a big stat or 1 black line-drawing prop.
- Fix or payoff: 1 black box with a yellow label.
- Last slide: a photo under a dark overlay, 2 centered lines, cream logo mark.

## Writing

Plain words for people new to AI. No jargon. No handle on the slides.

## Template

- Source: `motion-studio/comps/basecamp-day1-carousel/index-v4.html`.
- Render: `node comps/basecamp-day1-carousel/render.mjs index-v4.html <prefix>`
  from `motion-studio`.
- Assets and renders: `/Volumes/HomeSSD/Active Work/INTENT_SOLUTIONS/renders/2026-12-01-basecamp-day1-carousel/`.
- References: `motion-studio/jobs/intent-solutions/2026-12-02-carousel-type-color-references.md`.
