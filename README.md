# Calypsion FDD

AHU fault detection and diagnostics for Tower A, built from the `AHU_Cockpit_UI_mockups`.
The mockup screens (building overview, AHU cockpit, reports) are now a working
web app with a real rule engine and analytics. The app also covers the 13 customer
problem statements, which came from 14 requests with the two gas items merged.

## Run it

Requires Node 20+.

```bash
npm install
```

```bash
npm run dev
```

- Web app: http://localhost:5173 (proxies `/api` to the server)
- API: http://localhost:4000

Production (one process that serves the built web app and the API):

```bash
npm run build
```

```bash
npm start
```

Then open http://localhost:4000.

Detection tests (each problem statement must be found, and healthy units must stay quiet):

```bash
npm test
```

### Clock and data

There is no BMS connection yet. A simulator (`server/src/sim`) generates every point,
and the UI labels it **DEMO**. The simulator models fan affinity laws, a counter-flow coil (UA/LMTD), duct
leakage, filter loading, motor wear, drive trips, room CO₂ mass balance, occupancy,
weather, gas detectors, UV-C lamps and thermal cameras. Scenarios inject the faults.

| Env var | Default | Effect |
|---|---|---|
| `SIM_MODE` | `demo` | `demo` starts the clock at 14:30 on the latest weekday, so the scenarios are mid-story. `realtime` uses the wall clock. |
| `SIM_TIME` | – | Start the clock at a given ISO instant. |
| `SITE_UTC_OFFSET_MIN` | `330` | Site time zone. |
| `GRID_EF` | `0.71` | Grid emission factor, kgCO₂e/kWh. |
| `TARIFF`, `CURRENCY` | `9.5`, `₹` | Energy cost. |
| `PORT` | `4000` | API port. |

## Where each problem statement is solved

Each point now covers the whole site (AHUs, fresh-air units, VRV, chillers, pumps, cooling towers, heat pumps), not only the AHUs.

| # | Customer ask | In the app | How |
|---|---|---|---|
| P01 | Motor monitoring | Equipment › Motors (41 motors), Plant, Electrical | AHU and TFA fans, cooling-tower fans, CHW and CW pumps: power vs fan/pump curve, ISO 10816 vibration zones, bearing temperature. Diagnoses bearing/gearbox wear, impeller wear or cavitation, belt slip, imbalance |
| P02 | Coils internal | Equipment › Coils, AHU › Analyse, Diagnose | Coil air-side ΔP normalised for airflow, approach, drain-pan level, and pipework sweating at the energy valve (leak sensor + dew point) |
| P03 | Scaling factor for chilled water | Equipment › Coils & Chillers, Plant | Two places: AHU coil UA from energy-valve flow and ΔT, and chiller condenser approach with fouling factor vs the 0.044 m²K/kW allowance, traced to cooling-tower water treatment (conductivity, blow-down) |
| P04 | Air leakage in ducts | Equipment › Ducts, AHU › Analyse | Supply airflow vs Σ VAV airflow; branch gap and static locate the leak; 60-day trend; fan energy penalty and cost |
| P05 | Power tripping identification | Electrical | Trips across AHU drives, tower fans, pumps and VRV; clustered by time and feeder (common cause vs single unit); recurrence; feeder voltage sag; MCC thermography; single-unit trips cross-checked against motor condition |
| P06 | Energy per unit: prediction and insights | Energy & Carbon, AHU › Analyse | A model per unit for all 49 units (27 AHUs, 4 TFAs, 16 VRV, 2 heat pumps). Expected energy uses each unit's own schedule, so extra run hours show; 7-day forecast; central plant kWh and kW/TR, shared out by chilled water drawn |
| P07 | CO₂ in congested meeting rooms | Comfort & IAQ › Meeting rooms | Room CO₂ vs bookings, ASHRAE 62.1 need, root cause (over-booking, AHU damper shut), booking-linked DCV what-if, and CO₂ sensor drift from empty-room night readings |
| P08 | Occupancy-based scenarios | Comfort & IAQ › Occupancy | Runtime vs measured occupancy; setback / optimal-start / CO₂-reset playbooks with savings; VRV systems left on overnight in amenity rooms |
| P09 | Sustainability | Energy & Carbon › Sustainability, ESG CSV | All HVAC (AHUs, TFAs, VRV, heat pumps) monthly kWh and tCO₂e by type; intensity; cooling-tower water use incl. the passing make-up valve; Scope 1 refrigerant estimates; carbon at risk |
| P10 | UV-C for airborne bacteria | Safety › UV-C | Lamp banks, intensity, hours vs rated life, door interlock, weekly coverage (share of fan hours at full output). Verifies the lamps, not kill rate |
| P11 | Gas leakage by zone / gas detection | Safety › Gas, Refrigerant | Certified-panel detector levels by zone with response verification; refrigerant inventory by room: full-leak concentration vs the EN 378 / ISO 5149 practical limit, where detectors are needed, leaks in progress |
| P12 | Light glare / headaches | Comfort & IAQ › Glare, Complaints | Sun-position glare forecast per façade with a blind schedule; complaints joined to lux, CO₂, temperature, RH, TVOC with lift vs baseline; integration recommendations |
| P13 | Thermography for rodents | Safety › Pest & thermal, Electrical | Partner thermal-camera detections per night; new-location alerts; the same integration watches MCC panels for hot spots |

The **Customer asks** page in the app shows all 13 with live findings and links.

## Seen on the site walk (S01–S07)

The site photos and BMS screens showed plant and problems beyond the customer's list. The demo now models that plant and the app detects these:

| # | What the photos showed | In the app | How |
|---|---|---|---|
| S01 | Water dripping at a chilled-water energy valve, insulation cut back, drain hoses hung underneath | Safety › Water leaks, building issues | Leak-sensor wet periods matched against chilled-water flow through the nearby coil; room dew point vs CHW supply temperature. Tells condensation apart from a pipe leak |
| S02 | BMS water-leak page (WLD 01–35, two ALARM cells) | Safety › Water leaks, floor panel | Same 36 sensors; each alarm classified from its 48 h pattern: continuous leak, wet during use, condensation, or broken sensor cable |
| S03 | Rooftop cooling towers and condenser piping | Plant › Cooling towers | Approach to the weather-station wet bulb per cell; make-up flow and basin level (passing valve, water wasted) |
| S04 | Air-source heat pumps and hot-water tanks | Plant › Hot water | Tank top/bottom vs the 25–45 °C Legionella band; weekly 60 °C disinfection tracking; heat-pump COP |
| S05 | Rows of VRV outdoor units | Plant › VRV systems | Gateway error codes (E3, U0, U4), compressor load, discharge superheat |
| S06 | Rooftop treated-fresh-air units | Plant › Fresh-air units | Supply dew point vs target over 24 h; CHW valve command vs feedback |
| S07 | Stair pressurisation fan | Plant › Life-safety fans | Weekly auto-test age and result from the fire panel |

The weather station (dry bulb, RH, pressure, wind, rain, as on the BMS page) now drives the simulator's climate (≈900 m, ~913 hPa) and adds wet bulb, dew point and enthalpy. It shows on the Plant page, the building view and the top bar.

### 3D roof plant

The site photos were used as reference to model the roof plant in 3D (`web/src/lib/roof3d.ts`, three.js, no photos or external models): the cooling-tower bank with its condenser headers and valves, heat pumps and hot-water tanks, the curved row of VRV units on cable trays, fresh-air units with rain hoods, and the stair-pressurisation fans. Units are coloured by live fault status, fans spin with their speed, and the passing make-up valve shows as an overflow. It is on the Plant page; click a unit for its data and findings. The condensation case has its own 3D detail of the energy valve (`web/src/lib/pipe3d.ts`) on Safety › Water leaks. The photos themselves are not used by the app.

## Finding your way around

- The sidebar groups pages by Overview, Systems, Spaces, Performance and Work. Numbers next to a page are its open critical and warning issues. Collapse it to icons with the button at the bottom; on a phone it opens from the menu button.
- **Issues** lists every open finding across the site in one place, with search, severity toggles, category and customer-ask filters, grouping by severity, category or floor, and a work-order button on each row.
- Press **Ctrl K** (⌘ K on a Mac) anywhere to jump to a page, an air handler, a plant unit or an open issue.
- Approvals, playbooks and work orders confirm with a toast. If the server can't be reached, a banner says so and the clock turns red until it reconnects.

## What the demo building shows

| Unit / place | Scenario |
|---|---|
| 10F AHU 01 | Original mockup case: CHW lost at 10:12, drive stuck at 50 Hz, filter clogged, energy-valve points frozen, chiller/OAT unmapped |
| 7F AHU 02 | Bearing wear developing over 3 weeks (P01) |
| 5F AHU 01 / 9F AHU 02 | Coil air-side fouling / drain pan backing up (P02) |
| 8F AHU 01 | Water-side scaling, UA −26 %, CHW ΔT 1.7 K (P03) |
| 6F AHU 02 | Duct joint open on branch VAV 07–12, 17 % of air lost (P04, P06) |
| 3F AHU 01/02, 4F AHU 01 | Tripped together twice on MCC-1/F1; hot lug on feeder F1 (P05) |
| 4F AHU 01 | Fresh-air damper stuck shut, so CO₂ is high in MR-04A (P07) |
| MR-11A | 14 people booked into a 12-seat room (P07) |
| 13F | 8 % occupied, both units on full schedule (P08) |
| 8F / 9F / 12F AHU 02 | UV bank failed / lamps end-of-life / door interlock event (P10) |
| B1 chiller room | R-134a leak, exhaust fan EF-B1-02 did not start (P11) |
| 9F west | Blinds up: glare and headache complaints on sunny afternoons (P12) |
| 6F ceiling void | New rodent activity (P13) |
| CT-02 fan / CWP-02 | Gearbox wear / pump impeller wear (P01) |
| CH-02 + tower water | Condenser scaling, 4.1 K approach; blow-down stopped, 2,900 µS/cm (P03) |
| CT-02 fan, VRV-07 | Single-unit trips alongside the feeder trips (P05) |
| VRV-11 / VRV-13 | Amenity rooms left on 24/7 (P06, P08) |
| MR-08B | CO₂ sensor reading ~+190 ppm (P07) |
| VRV-15 | Charge too large for the small BMS room, no detector (P11) |
| WLD 31 near 5F AHU 02 | Condensation at the energy valve (S01) |
| WLD 02 / WLD 15 / WLD 27 | Continuous leak / pantry overflow at lunch / broken sensor cable (S02) |
| CT-03 / CT-04 | Fouled fill, approach 6.5 K / make-up valve passing (S03) |
| HWT-02 | Missed 60 °C cycle, tank bottom in the Legionella band (S04) |
| VRV-07 / VRV-03 / VRV-12 | E3 high-pressure trip / U0 refrigerant shortage / U4 comms (S05) |
| TFA-02 | Coil valve stuck part-open, humid mornings (S06) |
| SPF-21 | Weekly stair-pressurisation test overdue (S07) |

## Architecture

```
server/src
  config.ts            site constants and rule thresholds
  model.ts             building topology (floors, AHUs, zones, rooms, feeders, detectors, cameras)
  sim/                 data source: weather, occupancy, AHU physics, spaces, scenarios, overrides
  fdd/rules.ts         sample rules (condition + persistence timer + hypotheses + checks)
  fdd/engine.ts        24 h evaluation, onset search, analytics faults, building issue list
  analytics/           equipment (P01–P04), electrical (P05), energy & carbon (P06, P09),
                       spaces (P07, P08, P12), safety (P10, P11, P13), plant & leaks (S01–S07)
  api/                 REST routes, SSE live stream, approvals, playbooks, work orders, CSV
web/src
  pages/Building.tsx   3D building, levels, floor-plate layers (temp / CO₂ / people / lux)
  pages/Ahu.tsx        cockpit shell: live schematic + 24 h replay
  pages/ahu/*          Monitor · Control · Diagnose · Analyse · Insights
  pages/*              Customer asks · Plant · Energy & Carbon · Equipment · Electrical · Comfort & IAQ · Safety · Reports · Approvals
```

Analytics and rules only see `ahuSample()` and the point list. To go live, add a data
source that reads the BMS (BACnet/IP via LinkEdge or the LinkIoT API) and returns the
same sample shape. Then swap it in for `sim/ahu.ts`, `sim/spaces.ts` and the event log
used by `analytics/electrical.ts`.

## Not built yet

- Real BMS integration and authentication. Approvals, playbooks and work orders persist to `server/data/state.json` (`STATE_FILE` to change; gitignored). Approvals can be self-approved in demo mode.
- Writes are simulated (they change the simulator, not a BMS).
- Thresholds and the cause ranking are engineering defaults, not yet reviewed by the expert. The questionnaire still applies.
- Thermal-camera, gas-panel and booking integrations are modelled as data feeds; vendor connectors are not written.
