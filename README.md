# XPENG Garage

A Home Assistant dashboard card for the XPENG P7+ and Shelly EVE01. See battery level, range, charger status, power and session energy at a glance. Tap the car for vehicle details or the charger to start or stop charging.

![XPENG Garage showing scheduled charging under Shelly and separate cabin controls](docs/garage.png)

## Install from Home Assistant Marketplace

1. Open **Settings → Marketplace → Add from link**.
2. Enter `https://github.com/empressmarissa/ha-xpeng-charge-card` and select **Add**. Choose **Dashboard** if prompted.
3. Open **XPENG Garage**, install it and reload the dashboard.
4. Edit your dashboard, add a **Manual** card and paste the configuration below. Replace the examples with your own entity names.

See the [Marketplace guide](https://www.home-assistant.io/integrations/marketplace/#custom-repositories) for help adding a custom repository.

## Configure the card

```yaml
type: custom:xpeng-charge-card
vehicle: xpeng_p7
charger: shelly_ev
start_time: input_datetime.ev_charge_start
schedule: automation.ev_scheduled_start
```

Find the entity IDs under **Settings → Devices & services → Entities**. The first two settings use the shared part of each device's entity IDs.

| Setting | What to enter |
| --- | --- |
| `vehicle` | For `sensor.xpeng_p7_battery` and `sensor.xpeng_p7_range`, use `xpeng_p7`. |
| `charger` | For `sensor.shelly_ev_charger_state` and `sensor.shelly_ev_power`, use `shelly_ev`. |
| `start_time` | The full ID of a time-only `input_datetime` helper. |
| `schedule` | The full ID of the automation that starts charging at the helper's time. |
| `charging_switch` | Optional Shelly switch ID, `true` for the standard ID, or `false` to hide manual charging. |

**For a read-only card, omit `start_time`, `schedule`, `charging_switch` and `climate`.**

Tap **Charge at** or the time inside the Shelly panel to edit your charging schedule. The time picker updates your existing helper in Home Assistant time. The switch enables or disables future triggers of the automation. Switching it off leaves a running charge alone. Use a dedicated charging automation because the switch affects every trigger in that automation.

The card uses your existing Home Assistant integrations and session. The artwork is bundled in the dashboard module.

## Manual charging

Tap **Shelly** or the wall charger in the illustration. Use **Start charging** to charge now or **Stop charging** to end the current session. Each tap sends one command to the [Shelly charging switch](https://github.com/home-assistant/core/blob/dev/homeassistant/components/shelly/switch.py). Your scheduled time and automation stay unchanged, so the next scheduled start can still run.

With a schedule configured, the card looks for `switch.{charger}_charging` automatically. For a renamed switch, use the full ID of the **Charging** switch on the Shelly device. For example, add this line to the card configuration.

```yaml
charging_switch: switch.garage_wallbox_charging
```

Without a schedule, set `charging_switch: true` or provide the switch ID to enable manual control. Set `charging_switch: false` to keep only the schedule.

The button waits for Home Assistant to confirm the switch change. Check the power reading to see if the car is drawing power. The car can still pause charging or enforce its charge limit. Controls stay disabled while unplugged, offline, in a fault state or missing a reliable switch reading.

## Garage sky and weather

![Garage at sunrise, during the day, at sunset and at night](docs/garage-skies.png)

The view through the window follows the elevation and direction of [Home Assistant’s sun](https://www.home-assistant.io/integrations/sun/) at your home. The sky and interior lighting change gradually. The dashboard theme controls the text and buttons independently. Without elevation data, the card uses the horizon state. If the sun is unavailable, it uses clear day or night weather when available and otherwise follows the theme.

The card reads current [weather conditions](https://www.home-assistant.io/integrations/weather/) from `weather.forecast_home` by default. To use a different source, add its entity ID to your card configuration.

```yaml
weather: weather.garden
```

Set `weather: false` to keep the solar lighting and disable weather effects. A missing weather source leaves the basic sky visible. Rain, snow and drifting clouds respect your device's reduced-motion preference. The artwork uses existing Home Assistant state updates and makes no external requests.

## Smart climate

Add `climate: true` to the card configuration to show the cabin controls. This setting is independent of the Shelly charging schedule.

- While parked, tap **Heat to** or **Cool to** to start a timed session. The default is 21 °C for 15 minutes. **Stop** appears when the parked car reports active climate control. The card shows time remaining only if the car reports a countdown.
- Tap the cabin reading or **•••** to set a temperature and a run time of 10, 15 or 20 minutes for the next start. These choices reset when you reload or reconfigure the card.
- Front defrost and the seat and steering-wheel heat controls appear when their entities are available. These commands apply immediately.

Timed sessions use [Xpengtk climate services](https://xpengtoolkit.github.io/xpengtoolkit/reference/services#climate-and-comfort). Your installation needs `xpeng.climate_on` and `xpeng.climate_off` with `vehicle_entity_id` support, permission for climate commands and a climate state for the configured vehicle. The main button displays **Unavailable** when the actions or state are missing. See the [entity reference](https://xpengtoolkit.github.io/xpengtoolkit/reference/entities) for available controls.

| Reading or control | Entity IDs |
| --- | --- |
| Climate state | `climate.{vehicle}_climate` or `binary_sensor.{vehicle}_climate` |
| Countdown | `sensor.{vehicle}_left_comfort_preon_countdown` in seconds |
| Front defrost | `climate.{vehicle}_climate` with the `defrost` and `none` presets, `switch.{vehicle}_front_defrost`, or `binary_sensor.{vehicle}_defrost` with `xpeng.defrost_on` and `xpeng.defrost_off` |
| Seat and wheel heat | `select.{vehicle}_driver_seat_heating`, `select.{vehicle}_steering_wheel_heating` |

If the front defrost button is missing, check **Developer tools → States** for your car’s climate entity. In [Xpengtk compact mode](https://xpengtoolkit.github.io/xpengtoolkit/reference/entities#compact-controllers-and-climate-modes), look for `defrost` and `none` under `preset_modes`. The button follows the reported `preset_mode` and stays disabled while the state is unknown. Turning off defrost clears the preset and leaves the charging schedule untouched.

### When the car is in use

![Read-only cabin status while driving, with the Shelly schedule still available](docs/in-use.png)

**Car in use** replaces the cabin controls with climate status and cabin temperature. An open comfort menu closes. This leaves the driver’s climate settings alone. You can still view both detail panels and edit the Shelly schedule. When the car reports that it is parked, controls return even away from home.

The card checks [Xpengtk driving sensors](https://xpengtoolkit.github.io/xpengtoolkit/reference/entities#range-trip-and-driving) for the configured vehicle. Drive, Reverse, Neutral, movement or a driving mode take priority over a conflicting Park reading. If available, [vehicle activity](https://github.com/xpengtoolkit/xpengtoolkit/blob/main/custom_components/xpeng/activity.py) also blocks controls when the car is switched on in Park (`on_in_p`).

**Park status unknown** keeps the cabin read-only. In **Developer tools → States**, check for `sensor.{vehicle}_shift_state` reporting P, `sensor.{vehicle}_vehicle_mode` reporting Parked, or `sensor.{vehicle}_vehicle_activity` reporting asleep or charging. A zero reading on `sensor.{vehicle}_speed` alone is insufficient. If activity reports `not_answering` or `not_ready`, the controls stay hidden.

This only affects commands sent through this card. It relies on the latest Home Assistant readings, which can lag behind the car.

## Explore the readings

The caption below the car shows the latest door and window readings. An open door takes priority over the lock reading. Amber text flags an issue such as an unlocked car or an open window. Unknown readings stay explicit. Tap the caption or car to check the details and the last vehicle update.

- Tap **XPENG P7+** to see the charge target, time remaining, doors, windows and cabin temperature. Expand **Tyre pressures** to check all four wheels.
- Tap **Shelly** to see energy and duration for the charging session. Expand **Current by phase** to check each phase against the configured current limit.

| Vehicle | Plugged in | Charging |
| --- | --- | --- |
| ![Vehicle details](docs/details.png) | ![Start charging](docs/shelly-start.png) | ![Stop charging](docs/shelly-stop.png) |

<details>
<summary>Expected entity names</summary>

Replace `{vehicle}` and `{charger}` with the prefixes from your configuration. Missing readings appear as a dash or an unknown state. The card expects the following naming conventions.

| Group | Entity IDs |
| --- | --- |
| Battery | `sensor.{vehicle}_battery`, `sensor.{vehicle}_range`, `number.{vehicle}_charge_limit` |
| Charging | `binary_sensor.{vehicle}_plugged_in`, `sensor.{vehicle}_charge_time_remaining` |
| Cabin and access | `sensor.{vehicle}_cabin_temperature`, `binary_sensor.{vehicle}_doors`, `lock.{vehicle}_door_lock`, `cover.{vehicle}_windows` |
| Tyres | `sensor.{vehicle}_tyre_pressure_front_left` and the corresponding `front_right`, `rear_left` and `rear_right` sensors |
| Vehicle timestamp | `sensor.{vehicle}_last_data_update` |
| Charger | `sensor.{charger}_charger_state`, `sensor.{charger}_power` |
| Manual charging | `switch.{charger}_charging` or the configured `charging_switch` |
| Session | `sensor.{charger}_session_energy`, `sensor.{charger}_session_duration` |
| Current | `number.{charger}_current_limit`, `sensor.{charger}_phase_a_current`, `sensor.{charger}_phase_b_current`, `sensor.{charger}_phase_c_current` |

The charger state should report Shelly values such as `charger_free`, `charger_insert` and `charger_charging`.

</details>

## Manual installation

Download `xpeng-charge-card.js` from the [latest release](https://github.com/empressmarissa/ha-xpeng-charge-card/releases/latest) and copy it to `config/www/`. Add `/local/xpeng-charge-card.js` as a JavaScript module in your dashboard resources, then reload the dashboard. Skip this step if you installed from Marketplace.

## Development

Build the single-file module with `node src/build.mjs`. For the browser tests, use Node.js 20 or later and run the following commands.

```sh
npm ci
npx playwright install chromium
npm run build
npm test
```

Tests and screenshots use simulated states and service calls. The car illustrations are AI-generated. This is an independent community project.
