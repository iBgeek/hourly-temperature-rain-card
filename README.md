# 24-Hour Temperature & Rain Card

A standalone dark-glass Home Assistant hourly forecast chart combining a smooth temperature curve, high and low markers, rain probability bars, per-hour rainfall badges, and summary pills. Works with any Home Assistant weather entity that provides an hourly forecast.

## Screenshots

All screenshots show v1.0.4 with made-up demo data. The YAML snippets below can be combined with the full configuration example further down.

### Standard layout

Default 24-hour forecast with a stacked header, 12-hour time, and the legend at the bottom.

![Standard layout](docs/images/view-standard.png)

```yaml
hours: 24
density: standard
header_layout: stacked
legend_position: bottom
time_format: 12h
```

### Inline header with top legend

Puts the summary pills beside the title and moves the legend into the header.

![Inline header with top legend](docs/images/view-inline.png)

```yaml
title: Demo Station
header_layout: inline
legend_position: top
```

### Compact 12-hour forecast

A shorter chart for the next 12 hours.

![Compact 12-hour forecast](docs/images/view-compact.png)

```yaml
title: Next 12 Hours
hours: 12
density: compact
time_format: 12h
```

### Comfortable layout with metric units

A taller chart with 24-hour time and all six summary pills. Temperature and rainfall units come from the weather entity.

![Comfortable layout with metric units](docs/images/view-comfortable.png)

```yaml
title: Demo Station
density: comfortable
time_format: 24h
legend_position: top
show_pill_range: true
```

### 36-hour forecast

An inline header with the legend at the bottom. With automatic time format, the card follows Home Assistant's time settings.

![36-hour forecast](docs/images/view-36-hours.png)

```yaml
title: Next 36 Hours
hours: 36
header_layout: inline
legend_position: bottom
time_format: auto
```

### 48-hour forecast

Two days of forecast data, with day labels where the date changes.

![48-hour forecast](docs/images/view-48-hours.png)

```yaml
title: Next 48 Hours
hours: 48
time_format: 24h
```

### Narrow and mobile layout

The card adapts automatically to narrow widths, such as a phone or a single dashboard column.

![Narrow and mobile layout](docs/images/view-mobile.png)

```yaml
title: Demo Station
hours: 12
density: compact
show_pill_peak_rain: false
```

### Chart-only layout

Hides the header, summary pills, legend, and rain percentage and amount labels. This example uses only a weather entity.

![Chart-only layout](docs/images/view-minimal.png)

```yaml
show_header: false
show_summary: false
show_legend: false
show_rain_labels: false
```

### Temperature-only layout

Hides rain data and the title icon, and adds the temperature range pill.

![Temperature-only layout](docs/images/view-temperature-only.png)

```yaml
title: Temperature
show_title_icon: false
show_rain_bars: false
show_rain_labels: false
show_pill_peak_rain: false
show_pill_rain_total: false
show_pill_range: true
```

### Hourly details tooltip

Hover over or tap the chart to see details for that hour. This example hides the hourly temperature labels while keeping the High and Low markers.

![Hourly details tooltip](docs/images/view-tooltip.png)

```yaml
title: Demo Station
time_format: 12h
show_temp_labels: false
```

## Card picker preview

When you add the card from the Home Assistant card picker, it shows a built-in demo forecast.

![24-Hour Temperature & Rain Card picker preview](docs/images/view-picker-preview.png)

## Visual editor settings

Edit the card in the dashboard editor to change every setting without writing YAML. The settings are grouped into three collapsible sections:

- **General & Layout:** title, forecast hours, density, time format, header layout, and legend position.
- **Entities:** weather entity and optional live temperature sensor. **Auto-Detect Entities** finds matching entities, and **Clear Entities** removes the selection.
- **Visible Elements:** switches for the header, summary pills, rain bars, labels, and legend.

### General, layout, and entity settings

![24-Hour Temperature & Rain Card general and entity settings](docs/images/view-editor.png)

### Visibility settings

![24-Hour Temperature & Rain Card visibility settings](docs/images/view-editor-visibility.png)

## Features

- Smooth hourly temperature curve with automatic High and Low callout markers
- Optional live outdoor temperature sensor for the "Now" pill and dashed reference line
- Rain probability bars with non-overlapping staggered hourly rainfall badges
- Configurable summary pills: Now, High, Low, Range, Peak Rain, and Total Rain
- Supports 12, 24, 36, or 48 forecast hours, 12h/24h time format, and stacked or inline header layouts
- Full visual editor with Auto-Detect Entities and built-in demo preview in the card picker

## Installation

### Marketplace

Once **24-Hour Temperature & Rain Card** is available in the Marketplace, you can install it by searching for it:

1. Open **Settings > Marketplace** (HACS).
2. Search for **24-Hour Temperature & Rain Card**.
3. Open it and click **Download**.
4. Reload your browser.

Until then, use the custom repository steps below.

### Manual: add as a custom repository

1. Open the Marketplace (**Settings > Marketplace**) or **HACS**.
2. Open the top-right menu and choose **Custom repositories**.
3. Add `https://github.com/iBgeek/hourly-temperature-rain-card` and set the category to **Dashboard**.
4. Install **24-Hour Temperature & Rain Card**.
5. Refresh your browser if prompted.

### Manual

1. Copy `hourly-temperature-rain-card.js` to `/config/www/hourly-temperature-rain-card/hourly-temperature-rain-card.js`.
2. Add a dashboard resource (**Settings > Dashboards > ⋮ > Resources**):

```yaml
url: /local/hourly-temperature-rain-card/hourly-temperature-rain-card.js
type: module
```

3. Refresh your browser and add **24-Hour Temperature & Rain Card** from the card picker.

## Configuration

| Option | Default | Description |
| --- | --- | --- |
| `title` | `24-Hour Temperature & Rain` | Card header title. |
| `weather_entity` | none | Weather entity with an hourly forecast. |
| `temperature_entity` | none | Optional live outdoor temperature sensor. |
| `hours` | `24` | Number of hours shown (`12`, `24`, `36`, or `48`). |
| `density` | `standard` | `compact`, `standard`, or `comfortable`. |
| `time_format` | `auto` | `auto`, `12h`, or `24h`. |
| `header_layout` | `stacked` | `stacked` or `inline`. |
| `legend_position` | `bottom` | `bottom` or `top`. |

Visibility toggles (default `true`, except `show_pill_range` which defaults to `false`): `show_header`, `show_title_icon`, `show_summary`, `show_pill_now`, `show_pill_high`, `show_pill_low`, `show_pill_range`, `show_pill_peak_rain`, `show_pill_rain_total`, `show_rain_bars`, `show_rain_labels`, `show_temp_labels`, `show_legend`.

The temperature and rainfall units are read automatically from the selected weather entity.

### YAML example

```yaml
type: custom:hourly-temperature-rain-card
title: 24-Hour Temperature & Rain
hours: 24
density: standard
weather_entity: weather.demo_station
temperature_entity: sensor.demo_temperature
```

## License

MIT. See [LICENSE](LICENSE).
