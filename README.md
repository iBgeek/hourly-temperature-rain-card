# 24-Hour Temperature & Rain Card

A standalone dark-glass Home Assistant hourly forecast chart combining a smooth temperature curve, high and low markers, rain probability bars, per-hour rainfall badges, and summary pills. Works with any Home Assistant weather entity that provides an hourly forecast.

## Screenshots

All screenshots use demo data.

### Standard layout

![24-Hour Temperature & Rain Card standard layout](docs/images/view-standard.png)

### Visual editor

![24-Hour Temperature & Rain Card visual editor](docs/images/view-editor.png)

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

### YAML example

```yaml
type: custom:hourly-temperature-rain-card
title: 24-Hour Temperature & Rain
hours: 24
density: standard
weather_entity: weather.harbor_station
temperature_entity: sensor.harbor_temperature
```

## License

MIT. See [LICENSE](LICENSE).
