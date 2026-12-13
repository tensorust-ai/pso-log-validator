# pso-log-validator

Validates Protected Species Observer (PSO) sighting, effort and trackline logs (CSV/TSV) against BOEM's
Protected Species Project Criteria (Gulf of America, June 2026), Attachment 1: A.1.9 data collection,
A.1.10 reporting (WGS84/UTC trackline shapefiles) and A.1.11 (monthly interim report to BSEE).

Hosted, in-browser version (files never leave your machine): https://pso.tensorust.com/pso/

```js
const PSO = require('./psolib.js');
const r = PSO.validateSightings(csvText, { exclusionZoneM: 500, region: 'goa' });
console.log(r.pass, r.counts, r.issues);
const pack = PSO.reportPack({ sightings, effort, track, project: { permit: 'L26-014' } }); // pack.zip = Uint8Array
```

Tests: `node test/psolib.test.js`. No dependencies. Not affiliated with BOEM, BSEE or NOAA; checks format and
internal consistency only and does not replace the lead PSO's review or your permit terms.
