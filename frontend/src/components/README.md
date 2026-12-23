# Components

The pieces every page is built from. Run `npm run dev` and open `/components` to see them all with the real data.

| Component | Use |
| --- | --- |
| `Section` | One idea: a heading that states the finding, then its content |
| `ChartFrame` | Around every chart: title, subtitle, source line and the "Show data" table |
| `DataTable` | Any table. Scrolls inside its own frame when it is too wide |
| `MetricWithInterval` | A measured value with its 95% interval |
| `ModelLegend`, `ModelMarker` | A model's fixed colour and shape. Never use a model colour for anything else |
| `RiskBadge` | A risk band, always with its name written out |
| `Choice`, `SliderField` | Controls: one option from a short list, and a slider with a number box |

Charts are in `../charts`. `IntervalChart` is plain SVG, and the build also draws it for the link preview image.
`PlotChart` downloads Observable Plot when a page needs it.

Headings that state a result come from `../data/headings.ts`, not from the page.
