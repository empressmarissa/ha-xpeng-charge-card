# XPENG Garage

A Home Assistant dashboard card for the XPENG P7+ and Shelly EVE01. See battery level, range, charger status, power and session energy at a glance. Tap the car or the charger to open its details.

![XPENG Garage showing an active charge and a scheduled start](docs/garage.png)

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

**For a read-only card, omit both `start_time` and `schedule`.** If you include them, the time picker updates your existing helper in Home Assistant time. The switch enables or disables future triggers of the automation. Switching it off leaves a running charge alone. Use a dedicated charging automation because the switch affects every trigger in that automation.

The card uses your existing Home Assistant integrations and session. The artwork is bundled in the dashboard module.

## Explore the readings

- Tap **XPENG P7+** to see the charge target, time remaining, doors, windows and cabin temperature. Expand **Tyre pressures** to check all four wheels.
- Tap **Shelly** to see energy and duration for the charging session. Expand **Current by phase** to check each phase against the configured current limit.

![Vehicle and charger detail panels with simulated readings](docs/details.png)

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
