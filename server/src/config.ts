// Site configuration. Everything site-specific lives here so a real deployment
// only has to change this file and swap the data source.
export const SITE = {
  code: 'TWA',
  lat: Number(process.env.SITE_LAT ?? 12.97), // used for sun position (glare forecast)
  lon: Number(process.env.SITE_LON ?? 77.59),
  name: 'Tower A',
  description: '14 levels + B1 + roof · 27 air handlers · Sauter BMS → LinkEdge → LinkIoT',
  utcOffsetMin: Number(process.env.SITE_UTC_OFFSET_MIN ?? 330), // local time = UTC + offset
  gfaM2: 29_170,
  gridEfKgPerKwh: Number(process.env.GRID_EF ?? 0.71), // grid emission factor, kgCO2e/kWh
  tariffPerKwh: Number(process.env.TARIFF ?? 9.5),
  currency: process.env.CURRENCY ?? '₹',
  plantKwPerTr: 0.68, // chiller plant efficiency used to convert coil load to electrical kW
  occupied: { startMin: 7 * 60, endMin: 19 * 60, days: [1, 2, 3, 4, 5, 6] }, // Mon–Sat
};

export const THRESHOLDS = {
  satDevK: 2, // SAT − SP
  valveSatPct: 95,
  dspOverPa: 50,
  vfdMismatchHz: 5,
  filterDpWarnPa: 250,
  co2WarnPpm: 1000,
  co2CritPpm: 1400,
  vibrationAlertMmS: 2.8, // ISO 10816-3 zone B/C boundary
  vibrationDangerMmS: 7.1, // zone C/D boundary
  motorResidualWarnPct: 10,
  coilDpRatioWarn: 1.5, // normalised coil ΔP vs clean
  uaLossWarnPct: 15,
  leakageWarnPct: 10,
  energyDeviationWarnPct: 12,
  uvIntensityReplacePct: 70,
  uvLampLifeH: 9000,
  glareLux: 2000,
  refrigerantL1Ppm: 300,
  refrigerantL2Ppm: 1000,
  coL1Ppm: 30,
  coL2Ppm: 100,
  lpgL1PctLel: 10,
  lpgL2PctLel: 20,
  busbarHotC: 70,
};
