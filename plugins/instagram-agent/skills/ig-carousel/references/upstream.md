---
name: ig-carousel
description: >-
  Build an Instagram carousel - the cover that earns the swipe, slide-by-slide
  copy, and the 1080x1350 files to upload. Use when the user says "carousel",
  "slides", "swipe post", "turn this into a carousel", or has a list-shaped or
  step-shaped idea that would die as a single image.
---

# ig-carousel

Carousels are the highest-dwell format on the grid, because a swipe is an
interaction and a scroll is not. They also get a second chance: Instagram can
show a carousel again starting from a later slide to someone who did not engage
the first time, so slide two has to stand on its own as well.

The format rewards one idea broken into steps. It punishes a caption cut into
pieces.

## When to use it instead of a Reel

Use a carousel when the idea has **sequence and needs to be re-read**: steps, a
framework with parts, a before and after, a list worth screenshotting. Use a
Reel when the idea has motion, a face, or a payoff that has to be seen
happening.

If the idea is one claim, it is neither. Hand it to `$ig-reel` and say so.

## Structure

6 to 10 slides. The cap is 20 and 20 is almost always a book nobody finishes.
Under 5 and the swipe never starts.

```
1         COVER     the hook. 6 words or fewer, at a size that is legible in
                    the grid at thumbnail. One line of promise under it.
2         THE STAKE why this matters, in one sentence. This slide is also a
                    second cover, so it cannot be setup.
3 to N    ONE IDEA PER SLIDE. A headline of 3 to 7 words, at most 25 words
                    under it. If a slide needs a paragraph, it is two slides.
N+1       RECAP     the whole thing as a list. This is the screenshot slide.
LAST      CTA       one action. Save, comment a keyword, or follow. One.
```

## Slide copy rules

- **The cover is 80% of the result.** Six words. Big. Nothing on the deck saves
  a cover nobody swipes.
- **Design for the grid crop.** The profile grid crops to a portrait rectangle
  that is taller than it is wide, and the exact ratio has moved more than once.
  Build at 1080x1350 and keep the cover text well inside the middle, clear of
  the outer 120 pixels on every side, and the crop stops mattering.
- **Show the swipe, not slide numbers.** Put a thin progress bar on the bottom
  edge that grows each slide, and a swipe arrow (») bottom right on every
  slide but the last.
- **No slide is a paragraph.** If it cannot be said in 25 words, split it.
- **The recap slide is the one people screenshot and send.** Sends are the
  strongest signal you can earn. Make it standalone and readable with no
  context.
- **No handle on every slide.** Put the brand mark on the cover and last slide
  only.
- **Alt text on the cover at minimum.** It is read by screen readers and by
  Instagram.

## Design rules

Jerami approved these on 2026-12-02 after the Intent Solutions Basecamp Day 1
carousel.

- **Use the brand's own page color as the canvas.** If the site is yellow with
  black text, the slides are too. Never flip it to a dark slide with brand-color
  text.
- **Use 3 text styles only.** A small heavy label in capitals, 1 big heavy
  headline size and 1 regular body size. Big numbers are the only exception.
- **Pair heavy with regular.** Headlines are heavy. Body text is regular weight.
  Every line heavy tires the eye.
- **Lock 1 grid.** The label and a rule sit at the same spot on every inside
  slide. Content sits in 1 fixed zone below. The arrow and bar sit in the same
  spot on every slide, the cover included.
- **Put facts in boxes that look like the brand.** Copy the site's cards: same
  fill, border and corner. Use 1 dark box per slide for the fix or the payoff.
- **Give each slide 1 hero.** That is 1 big stat or 1 real prop. Props are real
  CC0 drawings or cut-outs. Record the source and SHA-256 of each one.
- **Photos on the cover and last slide only.** Pick a free, recognizable photo
  tied to the post. Use a dark fade so the text reads.
- **Pull type and color references first.** When a set looks off and nobody can
  say why, gather 2 or 3 real carousels and the brand site. Compare them, then
  fix.

Client looks: [Intent Solutions](intent-solutions.md).

## Building the files

Instagram wants 1080x1350 (4:5), JPEG or PNG, up to 20 items. Build it as HTML
and print each slide:

```bash
# one <section> per slide, 1080x1350, page-break-after: always
# then Chrome headless --print-to-pdf, or any HTML-to-image you already use
```

Write the HTML with `width:1080px; height:1350px`, a single accent colour, and
type no smaller than 32px, because this is read on a phone at a third of its
real size. If the project has a brand skill or a design system, use it and do
not invent a palette.

## Output

The slide-by-slide copy first, as a numbered list the user can read in ten
seconds and edit before anything is rendered. Then the **caption**, which for a
carousel is Job B in `$ig-caption`: the caption is doing work here, because the
cover has already used its six words.

Run both through `$ig-human`. Build the files only after the user approves the
copy.

```
CAROUSEL  ·  8 slides

1  COVER   THE $18,000 CLAUSE
           One line I now put in every contract.
2  STAKE   I approved the work. They asked for the money back nine days later.
3          WHAT IT SAYS
           Payment on delivery, not on approval.
...
7  RECAP   All four lines, in order.
8  CTA     Comment CONTRACT and I will send the full clause.

Caption: Job B, hook in line 1, one ask, 3 tags.
```

Nothing is uploaded. The user posts it.
