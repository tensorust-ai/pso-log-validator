/* psolib.js - Protected Species Observer (PSO) log validator + report builder.
 * Rules follow BOEM "Protected Species Project Criteria" (Gulf of America, June 2026),
 * Attachment 1 sections A.1.9 (Data Collection), A.1.10 (Reporting) and A.1.11 (monthly
 * interim report to BSEE: all protected species observations with closest approach distance).
 * Runs in the browser (window.PSO) and in Node (module.exports). No dependencies.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.PSO = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ---------- CSV ----------
  function parseCSV(text) {
    text = String(text).replace(/^﻿/, '');
    var delim = ',';
    var firstLine = text.split(/\r?\n/, 1)[0] || '';
    if ((firstLine.match(/\t/g) || []).length > (firstLine.match(/,/g) || []).length) delim = '\t';
    else if ((firstLine.match(/;/g) || []).length > (firstLine.match(/,/g) || []).length) delim = ';';
    var rows = [], row = [], field = '', i = 0, q = false, c;
    while (i < text.length) {
      c = text[i];
      if (q) {
        if (c === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else q = false; }
        else field += c;
      } else if (c === '"') q = true;
      else if (c === delim) { row.push(field); field = ''; }
      else if (c === '\n' || c === '\r') {
        if (c === '\r' && text[i + 1] === '\n') i++;
        row.push(field); field = ''; rows.push(row); row = [];
      } else field += c;
      i++;
    }
    if (field !== '' || row.length) { row.push(field); rows.push(row); }
    rows = rows.filter(function (r) { return r.some(function (v) { return String(v).trim() !== ''; }); });
    if (!rows.length) return { headers: [], records: [] };
    var headers = rows[0].map(function (h) { return String(h).trim(); });
    var records = rows.slice(1).map(function (r, idx) {
      var o = { __row: idx + 2 };
      headers.forEach(function (h, j) { o[h] = r[j] === undefined ? '' : String(r[j]).trim(); });
      return o;
    });
    return { headers: headers, records: records };
  }

  function norm(h) { return String(h).toLowerCase().replace(/[^a-z0-9]/g, ''); }

  // ---------- field dictionaries (canonical -> accepted header aliases) ----------
  var SIGHTING_FIELDS = {
    sighting_id: { ref: '-', req: false, alias: ['sightingid', 'sightingno', 'sightingnumber', 'id', 'detectionid', 'sighting'] },
    datetime_utc: { ref: '16d', req: true, alias: ['datetimeutc', 'datetimegmt', 'timestamputc', 'datetime', 'sightingtimeutc', 'firstdetectionutc'] },
    date_utc: { ref: '16d', req: false, alias: ['dateutc', 'dategmt', 'date', 'sightingdate'] },
    time_utc: { ref: '16d', req: false, alias: ['timeutc', 'timegmt', 'time', 'sightingtime', 'timefirstdetected'] },
    watch_status: { ref: '16a', req: true, alias: ['watchstatus', 'effortstatus', 'oneffort', 'watch', 'effort'] },
    vessel_activity: { ref: '16b', req: true, alias: ['vesselactivity', 'surveyactivity', 'platformactivity', 'activity', 'sourceactivity'] },
    observer: { ref: '16c', req: true, alias: ['observer', 'pso', 'psoname', 'observername', 'sightedby'] },
    detection_method: { ref: '16e', req: true, alias: ['detectionmethod', 'initialdetectionmethod', 'detectedby', 'method'] },
    sighting_cue: { ref: '16f', req: true, alias: ['sightingcue', 'cue', 'initialcue'] },
    lat: { ref: '16g', req: true, alias: ['lat', 'latitude', 'latdd', 'vessellat', 'vessellatitude', 'latitudedd'] },
    lon: { ref: '16g', req: true, alias: ['lon', 'long', 'longitude', 'londd', 'vessellon', 'vessellongitude', 'longitudedd'] },
    water_depth_m: { ref: '16h', req: true, alias: ['waterdepthm', 'waterdepth', 'depthm', 'depth'] },
    vessel_heading: { ref: '16i', req: true, alias: ['vesselheading', 'heading', 'vesselcourse', 'course', 'directionofvesseltravel'] },
    vessel_speed_kn: { ref: '16j', req: true, alias: ['vesselspeedkn', 'vesselspeedkt', 'vesselspeedkts', 'vesselspeed', 'speedkn', 'speed', 'sog'] },
    animal_direction: { ref: '16k', req: true, alias: ['animaldirection', 'animaltravel', 'directionofanimaltravel', 'relativedirection', 'animalheading', 'direction'] },
    species: { ref: '16l', req: true, alias: ['species', 'speciesname', 'commonname', 'scientificname', 'taxon', 'identification'] },
    species_reliability: { ref: '16m', req: true, alias: ['speciesreliability', 'reliability', 'idreliability', 'idconfidence', 'confidence'] },
    distance_m: { ref: '16n', req: true, alias: ['distancem', 'initialdistancem', 'distance', 'rangem', 'range', 'initialrange'] },
    distance_method: { ref: '16n', req: true, alias: ['distancemethod', 'rangemethod', 'distanceestimationmethod', 'rangingmethod'] },
    count_best: { ref: '16o', req: true, alias: ['countbest', 'bestcount', 'groupsizebest', 'number', 'count', 'numberbest', 'groupsize'] },
    count_min: { ref: '16o', req: true, alias: ['countmin', 'mincount', 'countlow', 'groupsizemin', 'groupsizelow', 'numbermin', 'numberlow'] },
    count_max: { ref: '16o', req: true, alias: ['countmax', 'maxcount', 'counthigh', 'groupsizemax', 'groupsizehigh', 'numbermax', 'numberhigh'] },
    cohort: { ref: '16p', req: true, alias: ['cohort', 'composition', 'groupcomposition', 'agecomposition', 'adults'] },
    description: { ref: '16q', req: true, alias: ['description', 'features', 'identifyingfeatures', 'distinguishingfeatures'] },
    behavior: { ref: '16r', req: true, alias: ['behavior', 'behaviour', 'behaviors', 'behaviours', 'initialbehavior'] },
    cpa_m: { ref: '16s', req: true, alias: ['cpam', 'cpa', 'closestapproachm', 'closestapproach', 'closestdistancem', 'closestdistancetosourcem', 'cpatosourcem'] },
    source_status: { ref: '15', req: true, alias: ['sourcestatus', 'sourceactive', 'airgunstatus', 'arraystatus', 'sourceonoff', 'sourcestate'] },
    mitigation_action: { ref: '16t', req: true, alias: ['mitigationaction', 'mitigation', 'actiontaken', 'actions', 'mitigationtaken', 'response'] },
    mitigation_time_utc: { ref: '16t', req: false, alias: ['mitigationtimeutc', 'mitigationtime', 'actiontimeutc', 'shutdowntimeutc'] },
    pam_encounter_id: { ref: '17u', req: false, alias: ['pamencounterid', 'acousticencounterid', 'encounterid', 'acousticid'] },
    pam_linked_visual: { ref: '17u', req: false, alias: ['pamlinkedvisual', 'linkedvisual', 'linkedtovisual'] },
    pam_first_heard_utc: { ref: '17v', req: false, alias: ['pamfirstheardutc', 'firstheardutc', 'firstheard'] },
    pam_last_heard_utc: { ref: '17v', req: false, alias: ['pamlastheardutc', 'lastheardutc', 'lastheard'] },
    pam_sound_types: { ref: '17w', req: false, alias: ['pamsoundtypes', 'soundtypes', 'vocalizations', 'soundsheard'] }
  };

  var EFFORT_FIELDS = {
    start_utc: { ref: '8', req: true, alias: ['startutc', 'onutc', 'oneffortutc', 'shiftstartutc', 'starttimeutc', 'start'] },
    end_utc: { ref: '8', req: true, alias: ['endutc', 'offutc', 'offeffortutc', 'shiftendutc', 'endtimeutc', 'end'] },
    observer: { ref: '4', req: true, alias: ['observer', 'pso', 'psoname', 'observers'] },
    start_lat: { ref: '9', req: true, alias: ['startlat', 'startlatitude', 'onlat'] },
    start_lon: { ref: '9', req: true, alias: ['startlon', 'startlongitude', 'onlon'] },
    end_lat: { ref: '9', req: true, alias: ['endlat', 'endlatitude', 'offlat'] },
    end_lon: { ref: '9', req: true, alias: ['endlon', 'endlongitude', 'offlon'] },
    start_heading: { ref: '11', req: true, alias: ['startheading', 'headingstart'] },
    end_heading: { ref: '11', req: true, alias: ['endheading', 'headingend'] },
    start_speed_kn: { ref: '11', req: true, alias: ['startspeedkn', 'startspeed', 'speedstart'] },
    end_speed_kn: { ref: '11', req: true, alias: ['endspeedkn', 'endspeed', 'speedend'] },
    beaufort: { ref: '13', req: true, alias: ['beaufort', 'bss', 'beaufortseastate', 'seastate'] },
    visibility_km: { ref: '13', req: true, alias: ['visibilitykm', 'visibility', 'vis'] },
    glare: { ref: '13', req: false, alias: ['glare', 'sunglare'] },
    cloud_cover: { ref: '13', req: false, alias: ['cloudcover', 'cloud', 'cloudpct'] },
    impairments: { ref: '14', req: false, alias: ['impairments', 'impairment', 'impairedobservation', 'factors'] },
    platform_height_m: { ref: '7', req: true, alias: ['platformheightm', 'eyeheightm', 'observationheightm', 'heightm', 'eyeheight'] },
    equipment: { ref: '6', req: true, alias: ['equipment', 'visualequipment', 'optics', 'binoculars'] }
  };

  var TRACK_FIELDS = {
    datetime_utc: { ref: '10', req: true, alias: ['datetimeutc', 'timestamputc', 'datetime', 'utc', 'timeutc', 'time'] },
    lat: { ref: '10', req: true, alias: ['lat', 'latitude', 'latdd'] },
    lon: { ref: '10', req: true, alias: ['lon', 'long', 'longitude', 'londd'] },
    source_status: { ref: 'A.1.10', req: true, alias: ['sourcestatus', 'sourceactive', 'airgunstatus', 'arraystatus', 'status'] }
  };

  function mapHeaders(headers, dict) {
    var map = {}, used = {}, unknown = [];
    var nh = headers.map(norm);
    Object.keys(dict).forEach(function (canon) {
      var aliases = [norm(canon)].concat(dict[canon].alias);
      for (var k = 0; k < aliases.length; k++) {
        var j = nh.indexOf(aliases[k]);
        if (j >= 0 && !used[j]) { map[canon] = headers[j]; used[j] = true; break; }
      }
    });
    headers.forEach(function (h, j) { if (!used[j] && h !== '') unknown.push(h); });
    return { map: map, unknown: unknown };
  }

  // ---------- value parsing ----------
  function num(v) {
    if (v === null || v === undefined) return NaN;
    var s = String(v).trim().replace(/,/g, '');
    if (s === '') return NaN;
    return /^[-+]?\d*\.?\d+(e[-+]?\d+)?$/i.test(s) ? parseFloat(s) : NaN;
  }

  // Accepts ISO 8601 (2026-11-03T14:05:00Z / 2026-11-03 14:05:00), date+time split.
  // Returns ms epoch (UTC) or NaN. Rejects explicit non-UTC offsets via flag.
  function parseUTC(v) {
    var s = String(v || '').trim();
    if (!s) return { t: NaN };
    var m = s.match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{1,2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?\s*(Z|UTC|GMT|[+-]\d{2}:?\d{2})?$/i);
    if (!m) {
      var d = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
      if (d) return { t: Date.UTC(+d[1], +d[2] - 1, +d[3]), dateOnly: true };
      return { t: NaN };
    }
    var off = m[7] ? m[7].toUpperCase() : '';
    var nonUTC = off && off !== 'Z' && off !== 'UTC' && off !== 'GMT' && !/^[+-]00:?00$/.test(off);
    var t = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], m[6] ? +m[6] : 0);
    var chk = new Date(t);
    if (chk.getUTCMonth() !== +m[2] - 1 || chk.getUTCDate() !== +m[3] || +m[4] > 23 || +m[5] > 59) return { t: NaN };
    if (nonUTC) {
      var om = off.match(/^([+-])(\d{2}):?(\d{2})$/);
      var mins = (+om[2]) * 60 + (+om[3]);
      t -= (om[1] === '+' ? 1 : -1) * mins * 60000;
    }
    return { t: t, nonUTC: !!nonUTC, noZone: !off };
  }

  function iso(t) { return new Date(t).toISOString().replace('.000Z', 'Z'); }

  var SOURCE_ACTIVE = /^(1|y|yes|true|on|active|firing|shooting|full|fullarray|full array|ramp ?up|rampup|mitigation ?gun|single ?gun|testing|operating)$/i;
  var SOURCE_INACTIVE = /^(0|n|no|false|off|inactive|silent|not firing|none|offline|down)$/i;
  function sourceState(v) {
    var s = String(v || '').trim();
    if (SOURCE_ACTIVE.test(s)) return 'active';
    if (SOURCE_INACTIVE.test(s)) return 'inactive';
    return 'unknown';
  }

  var MITIGATION_TAKEN = /(shut ?down|shutdown|power ?down|powerdown|delay|delayed|stop|ceas|halt|pause|reduc|avoid|alter|slow|turn)/i;
  var NO_ACTION = /^(none|no action|n\/?a|na|-|nil|0|no)$/i;

  // ---------- validation ----------
  function issue(list, level, code, row, field, msg) {
    list.push({ level: level, code: code, row: row, field: field || '', msg: msg });
  }

  function getter(rec, map) { return function (canon) { return map[canon] ? rec[map[canon]] : ''; }; }

  function validateSightings(text, opts) {
    opts = opts || {};
    var ez = opts.exclusionZoneM != null ? +opts.exclusionZoneM : 500;
    var parsed = parseCSV(text);
    var hm = mapHeaders(parsed.headers, SIGHTING_FIELDS);
    var map = hm.map, issues = [], rows = [];
    if (!parsed.records.length) issue(issues, 'error', 'S000', 0, '', 'No sighting rows found (first line must be a header row).');
    var hasDT = !!map.datetime_utc || (!!map.date_utc && !!map.time_utc);
    Object.keys(SIGHTING_FIELDS).forEach(function (k) {
      var f = SIGHTING_FIELDS[k];
      if (k === 'datetime_utc') { if (!hasDT) issue(issues, 'error', 'S001', 1, k, 'Missing column for sighting date/time in UTC (Attachment 1 item 16d). Provide datetime_utc, or date_utc + time_utc.'); return; }
      if (f.req && !map[k]) issue(issues, 'error', 'S001', 1, k, 'Missing required column "' + k + '" (Attachment 1 item ' + f.ref + ').');
    });
    hm.unknown.forEach(function (h) { issue(issues, 'info', 'S002', 1, h, 'Column "' + h + '" not recognised; it is kept in raw data but not checked.'); });

    var seenIds = {};
    parsed.records.forEach(function (rec) {
      var g = getter(rec, map), r = rec.__row;
      var dt = map.datetime_utc ? parseUTC(g('datetime_utc')) : parseUTC((g('date_utc') + ' ' + g('time_utc')).trim());
      if (hasDT) {
        if (isNaN(dt.t) || dt.dateOnly) issue(issues, 'error', 'S010', r, 'datetime_utc', 'Sighting time is missing or not a valid UTC date-time (use YYYY-MM-DD HH:MM[:SS]Z).');
        else if (dt.nonUTC) issue(issues, 'warning', 'S011', r, 'datetime_utc', 'Time has a non-UTC offset; converted to UTC. Attachment 1 requires Greenwich Mean Time.');
      }
      var lat = num(g('lat')), lon = num(g('lon'));
      if (map.lat && (isNaN(lat) || lat < -90 || lat > 90)) issue(issues, 'error', 'S020', r, 'lat', 'Latitude must be decimal degrees between -90 and 90 (item 16g). Got "' + g('lat') + '".');
      if (map.lon && (isNaN(lon) || lon < -180 || lon > 180)) issue(issues, 'error', 'S021', r, 'lon', 'Longitude must be decimal degrees between -180 and 180 (item 16g). Got "' + g('lon') + '".');
      if (opts.region === 'goa' && !isNaN(lon) && lon > 0) issue(issues, 'warning', 'S022', r, 'lon', 'Positive longitude in the Gulf of America; western longitudes must be negative.');
      if (opts.region === 'atlantic' && !isNaN(lon) && lon > 0) issue(issues, 'warning', 'S022', r, 'lon', 'Positive longitude on the US Atlantic OCS; western longitudes must be negative.');

      ['water_depth_m', 'vessel_speed_kn', 'distance_m', 'cpa_m'].forEach(function (k) {
        if (!map[k]) return;
        var v = num(g(k));
        if (g(k) === '') issue(issues, 'error', 'S030', r, k, 'Required value "' + k + '" is blank (item ' + SIGHTING_FIELDS[k].ref + ').');
        else if (isNaN(v) || v < 0) issue(issues, 'error', 'S031', r, k, '"' + k + '" must be a non-negative number. Got "' + g(k) + '".');
      });
      if (map.vessel_heading) {
        var h = num(g('vessel_heading'));
        var hs = String(g('vessel_heading')).trim();
        if (hs === '') issue(issues, 'error', 'S030', r, 'vessel_heading', 'Vessel direction of travel is blank (item 16i).');
        else if (isNaN(h) ? !/^(N|NNE|NE|ENE|E|ESE|SE|SSE|S|SSW|SW|WSW|W|WNW|NW|NNW)$/i.test(hs) : (h < 0 || h >= 360)) issue(issues, 'error', 'S032', r, 'vessel_heading', 'Vessel heading must be 0-359 degrees or a compass point. Got "' + hs + '".');
      }
      var cb = num(g('count_best')), cmin = num(g('count_min')), cmax = num(g('count_max'));
      ['count_best', 'count_min', 'count_max'].forEach(function (k) {
        if (!map[k]) return;
        var v = num(g(k));
        if (g(k) === '') issue(issues, 'error', 'S040', r, k, 'Group size "' + k + '" is blank (item 16o needs high/low/best).');
        else if (isNaN(v) || v < 1 || Math.floor(v) !== v) issue(issues, 'error', 'S041', r, k, '"' + k + '" must be a whole number >= 1. Got "' + g(k) + '".');
      });
      if (!isNaN(cb) && !isNaN(cmin) && !isNaN(cmax) && !(cmin <= cb && cb <= cmax)) issue(issues, 'error', 'S042', r, 'count_best', 'Group size must satisfy low <= best <= high (got ' + cmin + ' / ' + cb + ' / ' + cmax + ').');

      ['watch_status', 'vessel_activity', 'observer', 'detection_method', 'sighting_cue', 'animal_direction', 'species', 'species_reliability', 'distance_method', 'cohort', 'description', 'behavior', 'source_status', 'mitigation_action'].forEach(function (k) {
        if (map[k] && String(g(k)).trim() === '') issue(issues, 'error', 'S050', r, k, 'Required value "' + k + '" is blank (Attachment 1 item ' + SIGHTING_FIELDS[k].ref + ').');
      });
      if (map.species_reliability && g('species_reliability') !== '') {
        var rel = String(g('species_reliability')).trim();
        if (!/^(1|2|3|certain|probable|possible|definite|high|medium|moderate|low|unsure|confirmed)$/i.test(rel)) issue(issues, 'warning', 'S051', r, 'species_reliability', 'Unrecognised species reliability "' + rel + '"; use 1-3 or certain/probable/possible.');
      }
      if (map.species && /^(unk|unknown|\?)$/i.test(String(g('species')).trim())) issue(issues, 'warning', 'S052', r, 'species', 'Use the lowest identifiable taxon, e.g. "Unidentified dolphin" or "Unidentified baleen whale", not "unknown" (item 16l).');
      if (map.description && String(g('description')).trim().length > 0 && String(g('description')).trim().length < 10) issue(issues, 'warning', 'S053', r, 'description', 'Description is very short; item 16q asks for as many distinguishing features as possible.');
      if (map.behavior && String(g('behavior')).trim().length > 0 && String(g('behavior')).trim().length < 4) issue(issues, 'warning', 'S054', r, 'behavior', 'Behavior is very short; item 16r asks for detailed behavior observations.');

      var src = sourceState(g('source_status'));
      if (map.source_status && g('source_status') !== '' && src === 'unknown') issue(issues, 'warning', 'S060', r, 'source_status', 'Unrecognised acoustic source status "' + g('source_status') + '"; use active/inactive (or full array, ramp-up, off).');
      var cpa = num(g('cpa_m')), dist = num(g('distance_m'));
      if (!isNaN(cpa) && !isNaN(dist) && cpa > dist) issue(issues, 'warning', 'S061', r, 'cpa_m', 'Closest approach (' + cpa + ' m) is greater than the initial distance (' + dist + ' m). Check both values.');
      var act = String(g('mitigation_action')).trim();
      var inEZ = !isNaN(cpa) && cpa <= ez;
      if (inEZ && src === 'active' && map.mitigation_action && (act === '' || NO_ACTION.test(act) || !MITIGATION_TAKEN.test(act))) {
        issue(issues, 'error', 'S062', r, 'mitigation_action', 'Animal came within the ' + ez + ' m exclusion zone (CPA ' + cpa + ' m) while the source was active, but no shutdown/power-down/delay is recorded. Record the action taken, or describe why mitigation was not implemented (A.1.9).');
      }
      if (inEZ && src === 'active' && MITIGATION_TAKEN.test(act) && map.mitigation_time_utc !== undefined && String(g('mitigation_time_utc')).trim() === '') {
        issue(issues, 'warning', 'S063', r, 'mitigation_time_utc', 'Mitigation was taken; item 16t asks for the time and location of the action.');
      }
      var sid = String(g('sighting_id')).trim();
      if (sid) { if (seenIds[sid]) issue(issues, 'error', 'S070', r, 'sighting_id', 'Duplicate sighting id "' + sid + '" (also row ' + seenIds[sid] + ').'); else seenIds[sid] = r; }
      if (map.pam_encounter_id && String(g('pam_encounter_id')).trim() !== '') {
        if (!map.pam_first_heard_utc || isNaN(parseUTC(g('pam_first_heard_utc')).t)) issue(issues, 'warning', 'S080', r, 'pam_first_heard_utc', 'PAM detection without a valid first-heard UTC time (item 17v).');
        if (!map.pam_sound_types || String(g('pam_sound_types')).trim() === '') issue(issues, 'warning', 'S081', r, 'pam_sound_types', 'PAM detection without sound types (item 17w).');
      }
      rows.push({
        row: r, id: sid || ('S' + (rows.length + 1)), t: dt.t, lat: lat, lon: lon,
        species: String(g('species')).trim(), count_best: cb, count_min: cmin, count_max: cmax,
        distance_m: dist, cpa_m: cpa, source: src, source_raw: String(g('source_status')).trim(),
        action: act, mitigation_time: String(g('mitigation_time_utc')).trim(), watch: String(g('watch_status')).trim(),
        activity: String(g('vessel_activity')).trim(), observer: String(g('observer')).trim(),
        detection: String(g('detection_method')).trim(), behavior: String(g('behavior')).trim(), inEZ: inEZ
      });
    });
    return summarise('sightings', parsed, hm, issues, rows);
  }

  function validateEffort(text, opts) {
    opts = opts || {};
    var parsed = parseCSV(text);
    var hm = mapHeaders(parsed.headers, EFFORT_FIELDS);
    var map = hm.map, issues = [], rows = [];
    Object.keys(EFFORT_FIELDS).forEach(function (k) {
      if (EFFORT_FIELDS[k].req && !map[k]) issue(issues, 'error', 'E001', 1, k, 'Missing required effort column "' + k + '" (Attachment 1 item ' + EFFORT_FIELDS[k].ref + ').');
    });
    hm.unknown.forEach(function (h) { issue(issues, 'info', 'E002', 1, h, 'Column "' + h + '" not recognised.'); });
    parsed.records.forEach(function (rec) {
      var g = getter(rec, map), r = rec.__row;
      var s = parseUTC(g('start_utc')), e = parseUTC(g('end_utc'));
      if (map.start_utc && (isNaN(s.t) || s.dateOnly)) issue(issues, 'error', 'E010', r, 'start_utc', 'Effort start is not a valid UTC date-time.');
      if (map.end_utc && (isNaN(e.t) || e.dateOnly)) issue(issues, 'error', 'E010', r, 'end_utc', 'Effort end is not a valid UTC date-time.');
      if (!isNaN(s.t) && !isNaN(e.t)) {
        if (e.t <= s.t) issue(issues, 'error', 'E011', r, 'end_utc', 'Effort end is not after effort start.');
        else if (e.t - s.t > 4 * 3600000) issue(issues, 'warning', 'E012', r, 'end_utc', 'Visual watch longer than 4 hours (' + ((e.t - s.t) / 3600000).toFixed(1) + ' h). NMFS rules typically cap a PSO watch at 4 h; split shifts or check the times.');
      }
      [['start_lat', -90, 90], ['end_lat', -90, 90], ['start_lon', -180, 180], ['end_lon', -180, 180]].forEach(function (x) {
        if (!map[x[0]]) return; var v = num(g(x[0]));
        if (isNaN(v) || v < x[1] || v > x[2]) issue(issues, 'error', 'E020', r, x[0], x[0] + ' must be decimal degrees (item 9). Got "' + g(x[0]) + '".');
      });
      ['start_heading', 'end_heading'].forEach(function (k) {
        if (!map[k]) return; var v = num(g(k));
        if (isNaN(v) || v < 0 || v >= 360) issue(issues, 'error', 'E021', r, k, k + ' must be 0-359 degrees (item 11).');
      });
      ['start_speed_kn', 'end_speed_kn', 'visibility_km', 'platform_height_m'].forEach(function (k) {
        if (!map[k]) return; var v = num(g(k));
        if (isNaN(v) || v < 0) issue(issues, 'error', 'E022', r, k, k + ' must be a non-negative number.');
      });
      if (map.beaufort) {
        var b = num(g('beaufort'));
        if (isNaN(b) || b < 0 || b > 12 || Math.floor(b) !== b) issue(issues, 'error', 'E030', r, 'beaufort', 'Beaufort sea state must be a whole number 0-12 (item 13).');
      }
      if (map.observer && !String(g('observer')).trim()) issue(issues, 'error', 'E040', r, 'observer', 'Observer name is blank (item 4).');
      if (map.equipment && !String(g('equipment')).trim()) issue(issues, 'error', 'E041', r, 'equipment', 'Visual monitoring equipment is blank (item 6).');
      rows.push({ row: r, start: s.t, end: e.t, observer: String(g('observer')).trim() });
    });
    rows.sort(function (a, b) { return a.start - b.start; });
    var byObs = {};
    rows.forEach(function (x) { (byObs[x.observer] = byObs[x.observer] || []).push(x); });
    Object.keys(byObs).forEach(function (o) {
      var arr = byObs[o];
      for (var i = 1; i < arr.length; i++) {
        if (!isNaN(arr[i].start) && !isNaN(arr[i - 1].end) && arr[i].start < arr[i - 1].end) issue(issues, 'error', 'E050', arr[i].row, 'start_utc', 'Overlapping effort records for observer "' + o + '" (rows ' + arr[i - 1].row + ' and ' + arr[i].row + ').');
      }
    });
    return summarise('effort', parsed, hm, issues, rows);
  }

  function validateTrack(text, opts) {
    opts = opts || {};
    var maxGap = opts.maxGapSec != null ? +opts.maxGapSec : 30;
    var parsed = parseCSV(text);
    var hm = mapHeaders(parsed.headers, TRACK_FIELDS);
    var map = hm.map, issues = [], rows = [];
    Object.keys(TRACK_FIELDS).forEach(function (k) {
      if (TRACK_FIELDS[k].req && !map[k]) issue(issues, 'error', 'T001', 1, k, 'Missing required trackline column "' + k + '" (A.1.9 item 10, A.1.10).');
    });
    parsed.records.forEach(function (rec) {
      var g = getter(rec, map), r = rec.__row;
      var d = parseUTC(g('datetime_utc')), lat = num(g('lat')), lon = num(g('lon'));
      var ok = true;
      if (isNaN(d.t) || d.dateOnly) { issue(issues, 'error', 'T010', r, 'datetime_utc', 'Fix time is not a valid UTC date-time.'); ok = false; }
      if (isNaN(lat) || lat < -90 || lat > 90) { issue(issues, 'error', 'T020', r, 'lat', 'Latitude must be decimal degrees.'); ok = false; }
      if (isNaN(lon) || lon < -180 || lon > 180) { issue(issues, 'error', 'T021', r, 'lon', 'Longitude must be decimal degrees.'); ok = false; }
      var st = sourceState(g('source_status'));
      if (st === 'unknown') issue(issues, 'warning', 'T030', r, 'source_status', 'Unrecognised source status "' + g('source_status') + '".');
      if (ok) rows.push({ row: r, t: d.t, lat: lat, lon: lon, source: st, source_raw: String(g('source_status')).trim() });
    });
    for (var i = 1; i < rows.length; i++) {
      if (rows[i].t < rows[i - 1].t) issue(issues, 'error', 'T040', rows[i].row, 'datetime_utc', 'Trackline fixes are out of time order.');
    }
    var gaps = 0, worst = 0;
    for (var j = 1; j < rows.length; j++) {
      var gap = (rows[j].t - rows[j - 1].t) / 1000;
      if (gap > maxGap && rows[j].source === 'active' && rows[j - 1].source === 'active') { gaps++; worst = Math.max(worst, gap); }
    }
    if (gaps) issue(issues, 'warning', 'T050', 0, 'datetime_utc', gaps + ' gap(s) longer than ' + maxGap + ' s while the source was active (worst ' + Math.round(worst) + ' s). Item 10 asks for 30-second positions when the software can log them.');
    return summarise('track', parsed, hm, issues, rows);
  }

  function summarise(kind, parsed, hm, issues, rows) {
    var c = { error: 0, warning: 0, info: 0 };
    issues.forEach(function (x) { c[x.level]++; });
    return { kind: kind, rowCount: parsed.records.length, columns: hm.map, unknownColumns: hm.unknown, issues: issues, counts: c, pass: c.error === 0, rows: rows };
  }

  // ---------- reports ----------
  function csvCell(v) { var s = v === undefined || v === null || (typeof v === 'number' && isNaN(v)) ? '' : String(v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }
  function toCSV(rows) { return rows.map(function (r) { return r.map(csvCell).join(','); }).join('\r\n') + '\r\n'; }

  // A.1.11: monthly interim report, all protected species observations with closest approach distance.
  function monthlyReports(sightingResult, project) {
    project = project || {};
    var byMonth = {};
    sightingResult.rows.forEach(function (s) {
      if (isNaN(s.t)) return;
      var k = iso(s.t).slice(0, 7);
      (byMonth[k] = byMonth[k] || []).push(s);
    });
    return Object.keys(byMonth).sort().map(function (month) {
      var list = byMonth[month].sort(function (a, b) { return a.t - b.t; });
      var header = ['Sighting ID', 'Date (UTC)', 'Time (UTC)', 'Species', 'Group size (best)', 'Group size (low)', 'Group size (high)', 'Latitude (DD, WGS84)', 'Longitude (DD, WGS84)', 'Initial distance (m)', 'Closest approach to source (m)', 'Acoustic source status', 'Watch status', 'Detection method', 'Mitigation action', 'Mitigation time (UTC)'];
      var body = list.map(function (s) { var z = iso(s.t); return [s.id, z.slice(0, 10), z.slice(11, 19), s.species, s.count_best, s.count_min, s.count_max, isNaN(s.lat) ? '' : s.lat.toFixed(5), isNaN(s.lon) ? '' : s.lon.toFixed(5), s.distance_m, s.cpa_m, s.source_raw || s.source, s.watch, s.detection, s.action, s.mitigation_time]; });
      var bySpecies = {};
      list.forEach(function (s) { var b = bySpecies[s.species] = bySpecies[s.species] || { sightings: 0, animals: 0, minCPA: Infinity, inEZ: 0 }; b.sightings++; b.animals += isNaN(s.count_best) ? 0 : s.count_best; if (!isNaN(s.cpa_m)) b.minCPA = Math.min(b.minCPA, s.cpa_m); if (s.inEZ && s.source === 'active') b.inEZ++; });
      var summary = [['Species', 'Sightings', 'Animals (best)', 'Minimum CPA (m)', 'Sightings within exclusion zone, source active']].concat(Object.keys(bySpecies).sort().map(function (k) { var b = bySpecies[k]; return [k, b.sightings, b.animals, b.minCPA === Infinity ? '' : b.minCPA, b.inEZ]; }));
      var meta = [['Monthly interim protected species report', ''], ['Reporting month (UTC)', month], ['Project / permit', project.permit || ''], ['Operator', project.operator || ''], ['Source vessel', project.vessel || ''], ['PSO provider', project.provider || ''], ['Submit to', 'protectedspecies@bsee.gov (BOEM Protected Species Project Criteria, June 2026, A.1.11: due the 1st of each month)'], ['Generated (UTC)', iso(Date.now())]];
      return { month: month, count: list.length, csv: toCSV(meta) + '\r\n' + toCSV(summary) + '\r\n' + toCSV([header].concat(body)), sightings: list };
    });
  }

  // ---------- shapefile (ESRI) writer ----------
  function dbf(fields, records) {
    var hl = 32 + 32 * fields.length + 1, rl = 1;
    fields.forEach(function (f) { rl += f.len; });
    var buf = new Uint8Array(hl + rl * records.length + 1), dv = new DataView(buf.buffer);
    var now = new Date();
    buf[0] = 0x03; buf[1] = now.getUTCFullYear() - 1900; buf[2] = now.getUTCMonth() + 1; buf[3] = now.getUTCDate();
    dv.setUint32(4, records.length, true); dv.setUint16(8, hl, true); dv.setUint16(10, rl, true);
    fields.forEach(function (f, i) {
      var o = 32 + 32 * i;
      for (var k = 0; k < f.name.length && k < 10; k++) buf[o + k] = f.name.charCodeAt(k);
      buf[o + 11] = f.type.charCodeAt(0); buf[o + 16] = f.len; buf[o + 17] = f.dec || 0;
    });
    buf[hl - 1] = 0x0d;
    records.forEach(function (rec, ri) {
      var o = hl + ri * rl; buf[o] = 0x20; o++;
      fields.forEach(function (f, fi) {
        var v = rec[fi], s;
        if (f.type === 'N') { s = (v === '' || v === null || v === undefined || isNaN(v)) ? '' : (+v).toFixed(f.dec || 0); while (s.length < f.len) s = ' ' + s; s = s.slice(-f.len); }
        else { s = String(v === undefined || v === null ? '' : v).replace(/[^\x20-\x7e]/g, '?'); s = s.slice(0, f.len); while (s.length < f.len) s += ' '; }
        for (var k = 0; k < f.len; k++) buf[o + k] = s.charCodeAt(k);
        o += f.len;
      });
    });
    buf[buf.length - 1] = 0x1a;
    return buf;
  }

  function shpHeader(dv, type, lenWords, box) {
    dv.setInt32(0, 9994, false); dv.setInt32(24, lenWords, false); dv.setInt32(28, 1000, true); dv.setInt32(32, type, true);
    dv.setFloat64(36, box[0], true); dv.setFloat64(44, box[1], true); dv.setFloat64(52, box[2], true); dv.setFloat64(60, box[3], true);
  }
  function bbox(pts) { var b = [Infinity, Infinity, -Infinity, -Infinity]; pts.forEach(function (p) { b[0] = Math.min(b[0], p[0]); b[1] = Math.min(b[1], p[1]); b[2] = Math.max(b[2], p[0]); b[3] = Math.max(b[3], p[1]); }); return pts.length ? b : [0, 0, 0, 0]; }

  function shpPoints(pts) {
    var n = pts.length, shp = new Uint8Array(100 + n * 28), shx = new Uint8Array(100 + n * 8);
    var d = new DataView(shp.buffer), x = new DataView(shx.buffer), box = bbox(pts);
    shpHeader(d, 1, shp.length / 2, box); shpHeader(x, 1, shx.length / 2, box);
    pts.forEach(function (p, i) {
      var o = 100 + i * 28; d.setInt32(o, i + 1, false); d.setInt32(o + 4, 10, false); d.setInt32(o + 8, 1, true); d.setFloat64(o + 12, p[0], true); d.setFloat64(o + 20, p[1], true);
      x.setInt32(100 + i * 8, o / 2, false); x.setInt32(104 + i * 8, 10, false);
    });
    return { shp: shp, shx: shx };
  }

  function shpLines(lines) {
    var size = 100, recs = lines.map(function (l) { var len = 44 + 4 + 16 * l.length; size += 8 + len; return len; });
    var shp = new Uint8Array(size), shx = new Uint8Array(100 + lines.length * 8);
    var d = new DataView(shp.buffer), x = new DataView(shx.buffer), all = [];
    lines.forEach(function (l) { all = all.concat(l); });
    var box = bbox(all); shpHeader(d, 3, size / 2, box); shpHeader(x, 3, shx.length / 2, box);
    var o = 100;
    lines.forEach(function (l, i) {
      var b = bbox(l), len = recs[i];
      d.setInt32(o, i + 1, false); d.setInt32(o + 4, len / 2, false);
      x.setInt32(100 + i * 8, o / 2, false); x.setInt32(104 + i * 8, len / 2, false);
      var c = o + 8; d.setInt32(c, 3, true);
      d.setFloat64(c + 4, b[0], true); d.setFloat64(c + 12, b[1], true); d.setFloat64(c + 20, b[2], true); d.setFloat64(c + 28, b[3], true);
      d.setInt32(c + 36, 1, true); d.setInt32(c + 40, l.length, true); d.setInt32(c + 44, 0, true);
      l.forEach(function (p, k) { d.setFloat64(c + 48 + k * 16, p[0], true); d.setFloat64(c + 56 + k * 16, p[1], true); });
      o += 8 + len;
    });
    return { shp: shp, shx: shx };
  }

  var PRJ_WGS84 = 'GEOGCS["GCS_WGS_1984",DATUM["D_WGS_1984",SPHEROID["WGS_1984",6378137.0,298.257223563]],PRIMEM["Greenwich",0.0],UNIT["Degree",0.0174532925199433]]';

  // A.1.10: geo-referenced, time-stamped tracklines (UTC date/time, lat/lon DD, WGS84), with
  // points at every change in source status. Produces a point layer and a line layer of
  // constant-status segments.
  function tracklineShapefiles(trackResult, baseName) {
    baseName = baseName || 'trackline';
    var rows = trackResult.rows.slice().sort(function (a, b) { return a.t - b.t; });
    var pts = rows.map(function (r) { return [r.lon, r.lat]; });
    var change = rows.map(function (r, i) { return i === 0 || r.source !== rows[i - 1].source ? 1 : 0; });
    var pf = [{ name: 'UTC_DATE', type: 'C', len: 10 }, { name: 'UTC_TIME', type: 'C', len: 8 }, { name: 'LAT_DD', type: 'N', len: 12, dec: 6 }, { name: 'LON_DD', type: 'N', len: 12, dec: 6 }, { name: 'SRC_STAT', type: 'C', len: 20 }, { name: 'SRC_CHG', type: 'N', len: 1, dec: 0 }];
    var precs = rows.map(function (r, i) { var z = iso(r.t); return [z.slice(0, 10), z.slice(11, 19), r.lat, r.lon, r.source_raw || r.source, change[i]]; });
    var P = shpPoints(pts);
    var segs = [], cur = null;
    rows.forEach(function (r) {
      if (!cur || cur.source !== r.source) { if (cur) cur.pts.push([r.lon, r.lat]); cur = { source: r.source, raw: r.source_raw, start: r.t, end: r.t, pts: [[r.lon, r.lat]] }; segs.push(cur); }
      else { cur.pts.push([r.lon, r.lat]); cur.end = r.t; }
    });
    segs.forEach(function (s, i) { if (segs[i + 1]) s.end = segs[i + 1].start; if (s.pts.length === 1) s.pts.push(s.pts[0]); });
    var lf = [{ name: 'SEG_ID', type: 'N', len: 6, dec: 0 }, { name: 'SRC_STAT', type: 'C', len: 20 }, { name: 'START_UTC', type: 'C', len: 20 }, { name: 'END_UTC', type: 'C', len: 20 }, { name: 'N_FIXES', type: 'N', len: 8, dec: 0 }];
    var lrecs = segs.map(function (s, i) { return [i + 1, s.raw || s.source, iso(s.start), iso(s.end), s.pts.length]; });
    var L = shpLines(segs.map(function (s) { return s.pts; }));
    var files = {};
    files[baseName + '_points.shp'] = P.shp; files[baseName + '_points.shx'] = P.shx; files[baseName + '_points.dbf'] = dbf(pf, precs); files[baseName + '_points.prj'] = enc(PRJ_WGS84);
    files[baseName + '_segments.shp'] = L.shp; files[baseName + '_segments.shx'] = L.shx; files[baseName + '_segments.dbf'] = dbf(lf, lrecs); files[baseName + '_segments.prj'] = enc(PRJ_WGS84);
    return { files: files, points: rows.length, segments: segs.length, statusChanges: change.reduce(function (a, b) { return a + b; }, 0) - (rows.length ? 1 : 0) };
  }

  // ---------- zip (store) ----------
  function enc(s) { var out = new Uint8Array(s.length); for (var i = 0; i < s.length; i++) out[i] = s.charCodeAt(i) & 0xff; return out; }
  function encUTF8(s) { if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(s); return enc(unescape(encodeURIComponent(s))); }
  var CRC = (function () { var t = new Uint32Array(256); for (var n = 0; n < 256; n++) { var c = n; for (var k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  function crc32(b) { var c = 0xffffffff; for (var i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
  function zip(files) {
    var names = Object.keys(files), parts = [], central = [], off = 0;
    var d = new Date(), dt = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(), tm = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
    names.forEach(function (n) {
      var data = typeof files[n] === 'string' ? encUTF8(files[n]) : files[n], nb = enc(n), crc = crc32(data);
      var lh = new Uint8Array(30 + nb.length), lv = new DataView(lh.buffer);
      lv.setUint32(0, 0x04034b50, true); lv.setUint16(4, 20, true); lv.setUint16(10, tm, true); lv.setUint16(12, dt, true);
      lv.setUint32(14, crc, true); lv.setUint32(18, data.length, true); lv.setUint32(22, data.length, true); lv.setUint16(26, nb.length, true); lh.set(nb, 30);
      var ch = new Uint8Array(46 + nb.length), cv = new DataView(ch.buffer);
      cv.setUint32(0, 0x02014b50, true); cv.setUint16(4, 20, true); cv.setUint16(6, 20, true); cv.setUint16(12, tm, true); cv.setUint16(14, dt, true);
      cv.setUint32(16, crc, true); cv.setUint32(20, data.length, true); cv.setUint32(24, data.length, true); cv.setUint16(28, nb.length, true); cv.setUint32(42, off, true); ch.set(nb, 46);
      parts.push(lh, data); central.push(ch); off += lh.length + data.length;
    });
    var csize = central.reduce(function (a, c) { return a + c.length; }, 0);
    var end = new Uint8Array(22), ev = new DataView(end.buffer);
    ev.setUint32(0, 0x06054b50, true); ev.setUint16(8, names.length, true); ev.setUint16(10, names.length, true); ev.setUint32(12, csize, true); ev.setUint32(16, off, true);
    var all = parts.concat(central, [end]), total = all.reduce(function (a, c) { return a + c.length; }, 0), out = new Uint8Array(total), p = 0;
    all.forEach(function (c) { out.set(c, p); p += c.length; });
    return out;
  }

  function issuesCSV(results) {
    var rows = [['File', 'Level', 'Code', 'Row', 'Field', 'Message']];
    results.forEach(function (r) { if (r) r.issues.forEach(function (x) { rows.push([r.kind, x.level, x.code, x.row, x.field, x.msg]); }); });
    return toCSV(rows);
  }

  // Full report pack: validation log + monthly BSEE interim reports + trackline shapefiles.
  function reportPack(input) {
    var s = validateSightings(input.sightings || '', input.opts);
    var e = input.effort ? validateEffort(input.effort, input.opts) : null;
    var t = input.track ? validateTrack(input.track, input.opts) : null;
    var files = { 'validation_log.csv': issuesCSV([s, e, t]) };
    var months = monthlyReports(s, input.project);
    months.forEach(function (m) { files['BSEE_monthly_interim_' + m.month + '.csv'] = m.csv; });
    var shp = null;
    if (t && t.rows.length) { shp = tracklineShapefiles(t, 'trackline'); Object.keys(shp.files).forEach(function (k) { files['shapefiles/' + k] = shp.files[k]; }); }
    files['README.txt'] = 'PSO report pack generated ' + iso(Date.now()) + ' by tensorust.com/pso\r\n' +
      'Rules: BOEM Protected Species Project Criteria (Gulf of America, June 2026), Attachment 1 A.1.9-A.1.11.\r\n' +
      'Sightings: ' + s.rowCount + ' rows, ' + s.counts.error + ' errors, ' + s.counts.warning + ' warnings.\r\n' +
      (e ? 'Effort: ' + e.rowCount + ' rows, ' + e.counts.error + ' errors.\r\n' : '') +
      (t ? 'Trackline: ' + t.rowCount + ' fixes, ' + (shp ? shp.segments : 0) + ' constant-status segments, WGS84, UTC.\r\n' : '') +
      'Monthly interim reports (A.1.11, to protectedspecies@bsee.gov on the 1st): ' + months.map(function (m) { return m.month + ' (' + m.count + ' sightings)'; }).join(', ') + '\r\n' +
      'Check every value against your permit/ITA. This tool checks format and internal consistency; it does not replace the lead PSO review.\r\n';
    return { sightings: s, effort: e, track: t, months: months, files: files, zip: zip(files) };
  }

  return {
    parseCSV: parseCSV, parseUTC: parseUTC, mapHeaders: mapHeaders,
    validateSightings: validateSightings, validateEffort: validateEffort, validateTrack: validateTrack,
    monthlyReports: monthlyReports, tracklineShapefiles: tracklineShapefiles, reportPack: reportPack,
    zip: zip, crc32: crc32, issuesCSV: issuesCSV,
    SIGHTING_FIELDS: SIGHTING_FIELDS, EFFORT_FIELDS: EFFORT_FIELDS, TRACK_FIELDS: TRACK_FIELDS
  };
});
