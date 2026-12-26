# People cards

Two Home Assistant dashboard cards for the people of a home. One shows a person's photo with where they are, and the
other plays the routes of everyone's day on a map.

[![GitHub Release][releases-shield]][releases] [![GitHub Release Date][release-date-shield]][releases] [![Downloads][downloads-shield]][releases] [![Marketplace][marketplace-shield]][marketplace] [![License][license-shield]](LICENSE)

<p>
  <picture>
    <source
      media="(prefers-color-scheme: dark)"
      srcset="https://raw.githubusercontent.com/jesmak/people-cards/main/docs/images/photos-dark.png"
    />
    <img
      src="https://raw.githubusercontent.com/jesmak/people-cards/main/docs/images/photos-light.png"
      width="400"
      alt="Two photo cards side by side. Anna has been home since 5:02 PM and her phone is charging at 82%. Matti is on the way, his photo grey, with 37% of battery and 6.9 km to home"
    />
  </picture>
  <picture>
    <source
      media="(prefers-color-scheme: dark)"
      srcset="https://raw.githubusercontent.com/jesmak/people-cards/main/docs/images/routes-dark.png"
    />
    <img
      src="https://raw.githubusercontent.com/jesmak/people-cards/main/docs/images/routes-light.png"
      width="400"
      alt="The routes card with the day's routes of Anna and Matti on a map around Tampere, and under it a strip of the day for each of them"
    />
  </picture>
</p>

## What is it?

Home Assistant knows where the people of a home are, and its recorder remembers where they have been. These cards show
both, each in its own way.

- **The person photo card** is about now. It has a photo of the person, where they are and since when, how far from home
  that is, and how much battery their phone has left. The photo turns grey while they are away.
- **The people routes card** is about the day. It draws the ways people have travelled on a map, with a strip of the day
  for each of them under it, and plays the day from the first departure on.

Both are in one file and are installed together. They need nothing but persons that are followed by their phones, such
as with the Home Assistant app. No helpers, templates or other integrations are needed for the distances, the times or
the battery.

## Installation

### With the Marketplace

1. Open Settings › Marketplace, choose Add from link and paste `https://github.com/jesmak/people-cards`
2. Open People cards in the Marketplace and choose Install
3. Refresh your browser

### Manual

1. Take `dist/people-cards.js` from the source code of the [latest release][releases] and copy it to the `config/www`
   folder of your Home Assistant installation
2. In Home Assistant settings, open dashboards, click the three dots at the top right and open resources
3. Add a new resource with the path `/local/people-cards.js` and type JavaScript
4. Refresh your browser

The cards need Home Assistant 2026.9.3 or newer. Home Assistant serves the map tiles the routes card draws since 2026.9.

## Options

Both cards have a visual editor, and both are found in the card picker. The options can also be written by hand, and
those in [Options set in YAML only](#options-set-in-yaml-only) only by hand.

### Person photo card

| Name                | Type    | Description                                                                                                                                                                                         | Default             |
| ------------------- | ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------- |
| `type`              | string  | `custom:person-photo-card`                                                                                                                                                                          | required            |
| `entity`            | string  | The person, such as `person.anna`                                                                                                                                                                   | required            |
| `image`             | string  | The photo's address, such as `/local/anna.jpg`, or a picture picked or uploaded in the visual editor. Without it the card shows the person's own picture in Home Assistant                          |                     |
| `image_zoom`        | number  | How large the photo is drawn, in percent, from 100 to 400. At 100 it just fills its place                                                                                                           | `100`               |
| `image_x`           | number  | The part of the photo shown sideways, from 0 for its left edge to 100 for its right edge                                                                                                            | `50`                |
| `image_y`           | number  | The part of the photo shown up and down, from 0 for its top edge to 100 for its bottom edge                                                                                                         | `50`                |
| `show_battery`      | boolean | Shows the battery of the person's phone                                                                                                                                                             | `true`              |
| `battery`           | string  | The battery's sensor. Without it the card finds the battery of the phone that follows the person                                                                                                    |                     |
| `show_distance`     | boolean | Shows the distance to home while the person is away                                                                                                                                                 | `true`              |
| `pills`             | string  | Where the battery and the distance are on the photo. `top` and `bottom` put them side by side at that edge, and `top_left`, `top_right`, `bottom_left` and `bottom_right` stack them in that corner | `top`               |
| `tap_action`        | object  | What a tap does, as for Home Assistant's own cards                                                                                                                                                  | `action: more-info` |
| `hold_action`       | object  | What a hold does                                                                                                                                                                                    | `action: none`      |
| `double_tap_action` | object  | What a double tap does                                                                                                                                                                              | `action: none`      |

### People routes card

| Name            | Type    | Description                                                                                                                                                                                 | Default  |
| --------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| `type`          | string  | `custom:people-routes-card`                                                                                                                                                                 | required |
| `people`        | list    | The persons shown, 6 at most. Their order decides their colours                                                                                                                             | required |
| `show_map`      | boolean | Shows the map. It and `show_timeline` can't both be `false`                                                                                                                                 | `true`   |
| `show_player`   | boolean | Shows the line of the play button, the time and the day's arrows. Without it the day shown is told at the top right, if the timeline is shown                                               | `true`   |
| `show_timeline` | boolean | Shows the strips of the day                                                                                                                                                                 | `true`   |
| `map_style`     | string  | The map's look. `default` is Home Assistant's own map, and the others are `colorful`, `natural`, `muted`, `gray` and `toner`, which has a high contrast. Each is light or dark by the theme | `muted`  |

### Options set in YAML only

These hold a card to a height where a sections view's layout tab can't, such as in a masonry or panel view or a stack.

| Name     | Type   | Description                                                                                                                             | Default |
| -------- | ------ | --------------------------------------------------------------------------------------------------------------------------------------- | ------- |
| `rows`   | number | Holds the card to this many rows of a sections view, where there is no layout tab to do it. Rows set in the layout tab are used instead |         |
| `height` | number | Holds the card to this many pixels instead, for a dashboard fitted by the pixel. `rows` is used instead when both are set               |         |

The least each card can be held to is in [Sizes](#sizes).

## What it shows

### Where a person is

Both cards name a place the same way.

- **A zone** is shown by its name and icon.
- **On the way** is somebody moving outside every zone. A stop of less than 15 minutes on the way belongs to it, and so
  does a zone only driven through.
- **Away** is a stop of 15 minutes or more outside every zone.

The positions of phones aren't perfect, so the cards look past a position that jumps far off and straight back, and past
a phone that loses its place for less than five minutes. A phone on the road can also be silent for a long time. The
cards then count how long the way takes and leave only the rest of the silence for a stop.

A person followed only by something without a position, such as a router, is either home or away.

### The photo card

The line under the place tells since when the person has been there. It is a time today, a day and a time within a week,
and a date from then on. A person who has been in the same place for as long as the history goes back has the day it
begins.

The battery's icon follows its level and shows when the phone charges. At 20% or less it turns to the theme's warning
colour, unless the phone is charging. The distance to home is as the crow flies, in kilometres or miles by Home
Assistant's settings.

The card has the photo as it is, so a wide one can be framed with `image_zoom`, `image_x` and `image_y`.

### The routes card

<picture>
  <source
    media="(prefers-color-scheme: dark)"
    srcset="https://raw.githubusercontent.com/jesmak/people-cards/main/docs/images/playing-dark.png"
  />
  <img
    src="https://raw.githubusercontent.com/jesmak/people-cards/main/docs/images/playing-light.png"
    width="410"
    alt="The routes card at 8:11 AM, Anna at the office and Matti on the way, the ways they have travelled so far drawn over the paler ones of the whole day"
  />
</picture>

Each person has a colour, in the ring around their picture, in their way on the map and in their strip. On the strip a
pale part is home, a full one with an icon is a zone, a striped one is a stop elsewhere and a thin line is the way
between them. Pointing at a part, or tapping it, tells the place, its times and how long it lasted.

- **Playing:** the button under the map plays the day from just before the first departure to its end. The time passes
  faster while nobody is on the way.
- **Any time of the day:** drag along the strips, or move with the arrow keys once they have the focus. The map shows
  where everyone was and the way they had come, and the places are listed in its corner. With four people or more, those
  at home are left out of the list. The button beside the time goes back to the whole day, or to now.
- **Other days:** the arrows go back as far as the recorder does, 30 days at most. A day or a time left as it is for ten
  minutes is let go, so a wall panel doesn't stay on an old one.

The map, the line of the playback buttons and the timeline can each be hidden, though not the map and the timeline both.
Without the line of the playback buttons the day shown is told at the top right and can't be changed. The time dragged to
is then told under the strips, and dragging to the end goes back to the whole day, or to now. The map by itself doesn't
tell the day.

The card opens on today. While nobody has been out today, it shows the latest day somebody was, and changes to today as
soon as somebody leaves. A day being played or dragged stays until it is let go.

Two people in the same place are drawn side by side. The colours of the first three people are told apart in the common
forms of colour blindness. From the fourth on, the pictures tell the people apart.

The map moves with two fingers, or with Ctrl and the mouse wheel, so it doesn't catch the page's own scrolling.

### Sizes

In a sections view the photo card is half a section wide and three rows high, and can be made wider and higher. The
photo takes the height added.

The routes card is a section wide at the least. Its height follows the number of people and the parts shown, and in a
height set for it the map takes what the other parts leave. Without the map its rows can't be changed in the layout tab.

The table has the rows of the routes card by itself, and in brackets the least it can be held to.

| Hidden                            | 1 or 2 people | 3 people | 4 people | 5 people | 6 people |
| --------------------------------- | ------------- | -------- | -------- | -------- | -------- |
| Nothing                           | 5 (4)         | 6 (4)    | 6 (5)    | 7 (5)    | 7 (6)    |
| `show_player`                     | 5 (3)         | 5 (4)    | 6 (4)    | 6 (5)    | 6 (6)    |
| `show_timeline`                   | 4 (3)         | 4 (3)    | 4 (3)    | 4 (3)    | 4 (3)    |
| `show_player` and `show_timeline` | 4 (2)         | 4 (2)    | 4 (2)    | 4 (2)    | 4 (2)    |
| `show_map`                        | 2 (2)         | 3 (3)    | 3 (3)    | 4 (4)    | 4 (4)    |
| `show_map` and `show_player`      | 2 (2)         | 3 (3)    | 3 (3)    | 3 (3)    | 4 (4)    |

The least `height` in pixels is 64 for each of the least rows, less 8, so 184 for the photo card's three rows and 248 for
four.

## Examples

Two people's photos side by side and the routes of both under them, in a section of a sections view.

```yaml
type: grid
cards:
  - type: custom:person-photo-card
    entity: person.anna
    image: /local/anna.jpg
    image_zoom: 120
    image_x: 70
    pills: top_left
  - type: custom:person-photo-card
    entity: person.matti
    image: /local/matti.jpg
    pills: top_right
  - type: custom:people-routes-card
    people:
      - person.anna
      - person.matti
```

A photo without the battery, which opens a dashboard's view when tapped.

```yaml
type: custom:person-photo-card
entity: person.anna
show_battery: false
tap_action:
  action: navigate
  navigation_path: /lovelace/anna
```

## Data

The places and the routes come from Home Assistant's own recorder, so they stay in your home. The recorder keeps ten days
unless told otherwise with
[`purge_keep_days`](https://www.home-assistant.io/integrations/recorder/). A person left out of the
recorder has no history, and the photo card then shows only their place now.

The map comes from Home Assistant, which fetches it from [OpenStreetMap](https://www.openstreetmap.org/copyright).

## Translating

The cards' texts are in `src/localize/languages/`, one JSON file per language, named by its language code, such as
`en.json` and `fi.json`. To add a language, copy `en.json` to the new language's code, such as `sv.json`, and translate
the values. A file may name a region, such as `pt-br.json`. It is used for `pt-BR`, falling back to a file for the
language alone (`pt.json`), and then to English. Nothing else needs changing. The cards find the file by themselves and
use it when Home Assistant is set to that language. A text left out falls back to English.

| Language | State      |
| -------- | ---------- |
| English  | Up to date |
| Finnish  | Up to date |

A language that is up to date has every text of the latest release. One that matches an older version was complete
for that version, and shows the texts added or changed since then in English, or as they were. A translation is
accepted when it has every text `en.json` has, and it brings its language up to date. The table is updated at each
release, so leave it as it is in a pull request.

## Development

Requires Node 22.13 or newer.

```
npm install
npm run check
```

`npm run check` typechecks, lints, checks formatting, runs the tests and builds `dist/people-cards.js`, which is the file
the Marketplace installs and is committed to the repository. MapLibre is bundled with the cards, its worker included, so
they stay one file.

The README's screenshots are made from made-up data. `docs/screenshots.json` is the plan they are taken from, and
`docs/people` has its people.

| Path                                                                  | What it contains                                           |
| --------------------------------------------------------------------- | ---------------------------------------------------------- |
| `src/people-cards.ts`                                                 | The file's start, which adds both cards to the card picker |
| `src/person-photo-card.ts`, `src/people-routes-card.ts`               | The cards                                                  |
| `src/person-photo-card-editor.ts`, `src/people-routes-card-editor.ts` | Their visual editors                                       |
| `src/options.ts`                                                      | The cards' options, checked when they are set              |
| `src/history.ts`                                                      | Reading people's history from the recorder                 |
| `src/track.ts`                                                        | Places, ways and positions worked out from the history     |
| `src/places.ts`                                                       | A place's and a person's name, icon and picture            |
| `src/battery.ts`                                                      | Finding the battery of a person's phone                    |
| `src/format.ts`                                                       | Times, days and distances in the viewer's language         |
| `src/actions.ts`                                                      | Tap, hold and double tap                                   |
| `src/routes-map.ts`                                                   | The map, its lines and the people on it                    |
| `src/map-tiles.ts`                                                    | Home Assistant's map tiles and styles                      |
| `src/map-theme.ts`                                                    | Home Assistant's map colours and themes                    |
| `src/visibility.ts`                                                   | Waiting until a card is nearly in view                     |
| `src/look.ts`, `src/list-size.ts`, `src/editor-parts.ts`              | Looks, heights and editor parts shared with my other cards |
| `src/hass.ts`                                                         | The parts of Home Assistant's objects the cards use        |
| `src/localize/languages/`                                             | The cards' texts, one JSON file per language               |
| `tests/`                                                              | Tests, run with vitest                                     |

## Contributing

Pull requests are welcome. Open them against the `dev` branch, where the work for the next release is collected.
`main` holds the latest release and moves only when a new one is made, so this README always describes the released
version.

## Support

Hey dude! Help me out for a couple of :beers: or a :coffee:!

<a href="https://www.buymeacoffee.com/jesmak"><img src="https://cdn.buymeacoffee.com/buttons/v2/default-black.png" height="40" alt="Buy me a coffee"></a>

## Thanks

The map is drawn with [MapLibre GL JS](https://maplibre.org/) (BSD 3-Clause, see
[LICENSE-maplibre-gl](LICENSE-maplibre-gl)), and its styles are built with
[VersaTiles style](https://github.com/versatiles-org/versatiles-style) (MIT, see
[LICENSE-versatiles-style](LICENSE-versatiles-style)), both bundled with the cards. Home Assistant's map colours and
the table of its themes' map colours come from the [Home Assistant frontend](https://github.com/home-assistant/frontend)
(Apache 2.0, see [LICENSE-home-assistant-frontend](LICENSE-home-assistant-frontend)), so the map looks like Home
Assistant's own.

## License

MIT, see [LICENSE](LICENSE).

[releases-shield]: https://img.shields.io/github/release/jesmak/people-cards.svg?style=for-the-badge
[release-date-shield]: https://img.shields.io/github/release-date/jesmak/people-cards?style=for-the-badge
[releases]: https://github.com/jesmak/people-cards/releases
[downloads-shield]: https://img.shields.io/github/downloads/jesmak/people-cards/total.svg?style=for-the-badge
[marketplace-shield]: https://img.shields.io/badge/Marketplace-Custom-orange.svg?style=for-the-badge
[marketplace]: https://my.home-assistant.io/redirect/marketplace_repository/?owner=jesmak&repository=people-cards&category=plugin
[license-shield]: https://img.shields.io/github/license/jesmak/people-cards.svg?style=for-the-badge
