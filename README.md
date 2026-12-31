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

| # | Customer ask | In the app | How |
|---|---|---|---|
| P01 | Motor monitoring | Equipment › Motors, AHU › Analyse, Electrical | Fan power vs affinity curve (fitted per unit, corrected for filter ΔP); ISO 10816 vibration zones; bearing temperature; health score and diagnosis (bearing wear / belt slip / imbalance) |
| P02 | Coils internal | Equipment › Coils, AHU › Analyse, Diagnose | Coil air-side ΔP normalised to design airflow vs clean reference; approach; drain-pan high-level rule |
| P03 | Scaling factor for chilled water | Equipment › Coils, AHU › Analyse | Coil UA from duty and LMTD, normalised for part load, trended 6 months; fouling factor; low CHW ΔT. Shows *unknown* when energy-valve data is untrustworthy |
| P04 | Air leakage in ducts | Equipment › Ducts, AHU › Analyse, schematic | Supply airflow vs Σ VAV airflow; branch gap and static locate the leak; fan energy penalty and cost |
| P05 | Power tripping identification | Electrical | Trip events from SF_TRIP + VFD fault code; clustered across units within 10 s; shared feeder → common-cause verdict; recurrence; feeder voltage sag; MCC thermography |
| P06 | Energy per unit: prediction and insights | Energy & Carbon, AHU › Analyse / Insights | Per-unit regression baseline (run hours, degree-hours, occupancy) on a clean reference month; actual vs expected split into fan and cooling; 7-day forecast |
| P07 | CO₂ in congested meeting rooms | Comfort & IAQ › Meeting rooms, floor plate CO₂ layer | Room CO₂ vs bookings; ASHRAE 62.1 ventilation need; cause (over-booked / AHU fresh-air damper closed); booking-linked DCV playbook with a simulated what-if |
| P08 | Occupancy-based scenarios | Comfort & IAQ › Occupancy, floor plate occupancy layer | Runtime vs measured occupancy; empty-run hours and kWh; setback, optimal-start and CO₂-reset playbooks with annual savings; approved playbooks change the live simulation |
| P09 | Sustainability | Energy & Carbon › Sustainability, ESG CSV | Monthly HVAC kWh and tCO₂e for 12 months; intensity per m²; carbon at risk from open faults; refrigerant Scope 1 note |
| P10 | UV-C for airborne bacteria | Safety › UV-C, AHU schematic | Lamp bank status, intensity, hours vs rated life, door-interlock events. Verifies the lamps work, not the kill rate |
| P11 | Gas leakage by zone / gas detection | Safety › Gas, building issues | Detector levels and alarms from the certified panel; checks that each programmed response happened (e.g. exhaust fan failed to start) |
| P12 | Light glare / headaches | Comfort & IAQ › Complaints, floor plate lux layer | Complaint log joined to lux, CO₂, temperature, RH and TVOC at that time and place; factor lift vs baseline; integration recommendations (blinds, DALI/KNX, flicker survey) |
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

### Site photos

The app shows site photos next to the matching findings, loaded from `web/public/site/*.jpg`. That folder is **gitignored** because this repository is public. The app hides a photo when its file is missing, so it works without them. Expected file names: `cooling-towers`, `cooling-towers-2`, `heat-pumps`, `hot-water-tanks`, `stair-fan`, `tfa-vrv`, `vrv-units`, `tfa-units`, `energy-valve-insulation`, `energy-valve-hoses`, `energy-valve-drip`, `energy-valve-actuator`, `bms-weather`, `bms-leaks`.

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

- Real BMS integration, persistence (state is in memory) and authentication. Approvals can be self-approved in demo mode.
- Writes are simulated (they change the simulator, not a BMS).
- Thresholds and the cause ranking are engineering defaults, not yet reviewed by the expert. The questionnaire still applies.
- Thermal-camera, gas-panel and booking integrations are modelled as data feeds; vendor connectors are not written.
