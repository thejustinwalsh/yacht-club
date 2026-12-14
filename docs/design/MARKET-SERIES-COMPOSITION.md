# Market series composition

Reference: `10-investment-decisions.png` (1536×1024), holding price card and
violet price comparison; `04-current-afterhours-light.png` establishes the paired
surface language. Reuse the actual font roles, not generated image lettering.

The Investments page gains a market context card: instrument/source, a large
Anton last-trade amount, compact freshness controls, then a wide price-history
plot. The chart occupies most of the card. DOM time/price labels frame the plot;
selection reveals exact candle values without a floating panel covering it.
Use violet marks, restrained volume bars and an acid selected point. Approximate
insets are 20–24px, radius 16px, with 12–16px internal groups.

Composition: Surface → SectionHeading / Amount / Status / Cluster → MarketSeries.
The public feed is not a holding, an execution price, or a recommendation. Initial
coverage is explicitly BTC-USD on Gemini; it does not imply ownership.
Five-minute historical candles and sampled last trades are labeled separately.
No fabricated ticks or interpolation presented as market observations.

On narrow cards, controls wrap, the amount scales, and the plot retains a useful
height. Touch and keyboard can inspect the same candle as a pointer. Theme follows
the system. Data stays in exact provider strings; floating point is confined to
plot geometry. Koota owns inspection and transient arrival state. TypeGPU draws
Slug paths; text stays in the DOM. The existing shared scheduler owns all frames.

Acceptance: authenticated Investments route, real public response, renderer and
draw counter observation, selection, idle/hidden behavior, failure retaining a
clearly stale snapshot, phone/tablet/desktop and light/dark captures. Real-device
Safari performance remains a separate gate. Provider failures cannot turn into
synthetic charts or silent fallbacks to made-up quotes.

### Shader motion and candle readout

The price line uses a finite TypeGPU fragment-shader reveal and a soft moving
light band on confirmed data changes. Koota stores presentation timing in a
separate trait module; a shared frame uniform drives the effect without rebuilding
curve buffers or rendering React per frame. The data's vertices are not displaced.
Reduced motion bypasses the effect; the demand scheduler stops after settling
and suppresses offscreen work. Fresh data still uses the 60-second cadence, but
no cadence badge or pause button is shown in the product.

Open/high/low/close are semantic DOM definition-list fields. The latest candle is
shown by default; pointer, touch and keyboard inspection select another candle.
The readout uses four columns on wider views and two on phones. Labels, values,
axis text, timestamps and the accessible table all stay in the DOM. Slug never
renders text.
