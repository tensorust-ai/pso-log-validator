const assert = require('assert'), fs = require('fs'), path = require('path');
const PSO = require('../psolib.js');
const S = f => fs.readFileSync(path.join(__dirname, '../samples', f), 'utf8');
let n = 0; const t = (name, fn) => { fn(); n++; console.log('ok', name); };
const codes = r => r.issues.filter(i => i.level !== 'info').map(i => i.code + '@' + i.row);

t('good sightings pass with zero errors', () => {
  const r = PSO.validateSightings(S('sightings.csv'), { region: 'goa' });
  assert.strictEqual(r.counts.error, 0, JSON.stringify(r.issues));
  assert.strictEqual(r.rowCount, 3);
  assert.strictEqual(Object.keys(r.columns).length >= 27, true);
});
t('bad sightings flag each defect', () => {
  const r = PSO.validateSightings(S('sightings_bad.csv'), { region: 'goa' });
  const c = codes(r);
  for (const want of ['S042@2', 'S022@2', 'S061@2', 'S053@2', 'S010@3', 'S020@3', 'S032@3', 'S050@3', 'S052@3', 'S051@3', 'S062@3', 'S030@4', 'S031@4', 'S070@4'])
    assert(c.includes(want), 'missing ' + want + ' in ' + c.join(' '));
  assert(!c.includes('S062@2'), 'CPA 1600 m is outside EZ, no mitigation needed');
  assert(c.includes('S062@4'), '"No action" with CPA 400 inside 500 m EZ while active');
});
t('missing columns reported against Attachment 1 items', () => {
  const r = PSO.validateSightings('Species,Latitude\nSperm whale,27\n');
  const miss = r.issues.filter(i => i.code === 'S001').map(i => i.field);
  for (const f of ['datetime_utc', 'cpa_m', 'mitigation_action', 'count_min', 'species_reliability']) assert(miss.includes(f), f);
  assert(!miss.includes('species'));
});
t('custom exclusion zone changes the mitigation check', () => {
  const r = PSO.validateSightings(S('sightings_bad.csv'), { exclusionZoneM: 200 });
  assert(!codes(r).includes('S062@4'));
});
t('UTC parsing: offsets converted and flagged; invalid dates rejected', () => {
  assert.strictEqual(PSO.parseUTC('2026-11-03T09:05:00-05:00').t, Date.UTC(2026, 10, 3, 14, 5));
  assert(PSO.parseUTC('2026-11-03T09:05:00-05:00').nonUTC);
  assert(isNaN(PSO.parseUTC('2026-02-30 10:00').t));
  assert(isNaN(PSO.parseUTC('03/11/2026 10:00').t));
});
t('CSV parser handles quotes, embedded commas, CRLF, BOM, tabs', () => {
  const p = PSO.parseCSV('\uFEFFa,b\r\n"x, y","he said ""hi"""\r\n');
  assert.deepStrictEqual([p.records[0].a, p.records[0].b], ['x, y', 'he said "hi"']);
  const q = PSO.parseCSV('a\tb\n1\t2\n'); assert.strictEqual(q.records[0].b, '2');
});
t('effort: good file passes; overlap, >4 h watch and bad Beaufort caught', () => {
  assert.strictEqual(PSO.validateEffort(S('effort.csv')).counts.error, 0);
  const bad = S('effort.csv').replace('2026-11-03 14:00:00Z,2026-11-03 16:00:00Z,J. Rivera', '2026-11-03 13:30:00Z,2026-11-03 18:00:00Z,J. Rivera').replace(',3,8,', ',13,8,');
  const c = codes(PSO.validateEffort(bad));
  assert(c.includes('E050@3') && c.includes('E012@3') && c.includes('E030@4'), c.join(' '));
});
t('trackline: gap while active warned, order checked', () => {
  const r = PSO.validateTrack(S('trackline.csv'));
  assert.strictEqual(r.counts.error, 0); assert(codes(r).some(x => x.startsWith('T050')));
  const lines = S('trackline.csv').trim().split('\n'); [lines[5], lines[6]] = [lines[6], lines[5]];
  assert(codes(PSO.validateTrack(lines.join('\n'))).some(x => x.startsWith('T040')));
});
t('monthly interim report groups by UTC month with CPA', () => {
  const m = PSO.monthlyReports(PSO.validateSightings(S('sightings.csv')), { permit: 'L26-001' });
  assert.strictEqual(m.length, 1); assert.strictEqual(m[0].month, '2026-11'); assert.strictEqual(m[0].count, 3);
  assert(m[0].csv.includes('protectedspecies@bsee.gov') && m[0].csv.includes('Closest approach to source (m)') && m[0].csv.includes('GOA-002'));
  assert(/Atlantic spotted dolphin,1,12,150,1/.test(m[0].csv), 'species summary with in-EZ count');
});
t('report pack zip contains reports + 8 shapefile parts, CRCs valid', () => {
  const pk = PSO.reportPack({ sightings: S('sightings.csv'), effort: S('effort.csv'), track: S('trackline.csv'), project: { permit: 'L26-001' } });
  const names = Object.keys(pk.files);
  assert(names.includes('BSEE_monthly_interim_2026-11.csv') && names.filter(x => x.startsWith('shapefiles/')).length === 8);
  fs.mkdirSync(path.join(__dirname, 'out'), { recursive: true });
  fs.writeFileSync(path.join(__dirname, 'out/pack.zip'), pk.zip);
  for (const k of names.filter(x => x.startsWith('shapefiles/'))) fs.writeFileSync(path.join(__dirname, 'out', path.basename(k)), pk.files[k]);
  const crc = PSO.crc32(Buffer.from('123456789')); assert.strictEqual(crc, 0xCBF43926);
});
console.log(n + ' tests passed');
