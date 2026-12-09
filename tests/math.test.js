import test from 'node:test';
import assert from 'node:assert/strict';

import {
  getOrthogonalVector,
  dot,
  length,
  computeSolarTerminator,
  computeSphericalVoronoiEdges,
  calculateEquidistantGreatCircle,
  getSubsolarPoint,
  findMatchingPoints,
  findGreatCircleWaypoints
} from '../src/math.js';
import { exportToKML, exportToGPX } from '../src/services/exporter.js';

test('getOrthogonalVector returns a unit vector perpendicular to input', () => {
  for (const v of [
    { x: 1, y: 0, z: 0 },
    { x: 0, y: 1, z: 0 },
    { x: 0, y: -1, z: 0 },
    { x: 1, y: 2, z: -3 }
  ]) {
    const o = getOrthogonalVector(v);
    assert.ok(Math.abs(length(o) - 1) < 1e-9);
    assert.ok(Math.abs(dot(o, v)) < 1e-9);
  }
});

test('computeSolarTerminator generates valid great circle points without throwing', () => {
  const subsolar = getSubsolarPoint(new Date('2026-06-21T12:00:00Z'));
  assert.ok(subsolar.lat > 20 && subsolar.lat < 24, `Expected June solstice declination ~23.4°, got ${subsolar.lat}`);
  assert.ok(Math.abs(subsolar.lon) < 5, `Expected ~0° lon at 12:00 UTC, got ${subsolar.lon}`);

  const pts = computeSolarTerminator(subsolar, 72, 100);
  assert.equal(pts.length, 73);
  for (const p of pts) {
    assert.ok(Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z));
    assert.ok(Math.abs(length(p) - 100) < 1e-6);
  }
});

test('computeSphericalVoronoiEdges succeeds for 3+ cities', () => {
  const sites = [
    { name: 'New York', lat: 40.7128, lon: -74.006 },
    { name: 'Tokyo', lat: 35.6762, lon: 139.6503 },
    { name: 'Cape Town', lat: -33.9249, lon: 18.4241 }
  ];
  const edges = computeSphericalVoronoiEdges(sites, 100);
  assert.ok(edges.length >= 3);
  for (const edge of edges) {
    assert.ok(edge.points.length >= 2);
    for (const p of edge.points) {
      assert.ok(Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z));
    }
  }
});

test('calculateEquidistantGreatCircle handles antipodal cities without NaN', () => {
  const northPole = { name: 'North Pole', lat: 90, lon: 0 };
  const southPole = { name: 'South Pole', lat: -90, lon: 0 };
  const gc = calculateEquidistantGreatCircle(northPole, southPole, 180, 100);
  assert.ok(gc);
  assert.ok(Number.isFinite(gc.midpoint.lat) && Number.isFinite(gc.midpoint.lon));
  assert.ok(Math.abs(gc.midpoint.lat) < 1e-6, 'Equidistant circle of poles should be the equator');
  assert.ok(gc.pathCoords.length > 90);
});

test('findGreatCircleWaypoints keeps corridor width consistent across units', () => {
  const oslo = { name: 'Oslo', lat: 59.9139, lon: 10.7522 };
  const bergen = { name: 'Bergen', lat: 60.3913, lon: 5.3221 };
  const gc = calculateEquidistantGreatCircle(oslo, bergen, 360, 1);
  const places = [
    { name: 'Near Line', country: 'Test', lat: gc.midpoint.lat, lon: gc.midpoint.lon, tier: 1, type: 'city' },
    { name: 'Outside 280km', country: 'Test', lat: gc.midpoint.lat, lon: gc.midpoint.lon + 6.5, tier: 1, type: 'city' }
  ];
  const wpKm = findGreatCircleWaypoints(oslo, bergen, gc, places, 280, 'km');
  const wpMi = findGreatCircleWaypoints(oslo, bergen, gc, places, 280, 'mi');
  assert.equal(wpKm.length, wpMi.length);
});

test('findMatchingPoints returns consistent candidates across km and mi', () => {
  const cities = [
    { name: 'London', lat: 51.5074, lon: -0.1278 },
    { name: 'Paris', lat: 48.8566, lon: 2.3522 }
  ];
  const resKm = findMatchingPoints(cities, 1000, 50, 'km');
  const resMi = findMatchingPoints(cities, 1000 / 1.609344, 50 / 1.609344, 'mi');
  assert.equal(resKm.length, 2);
  assert.equal(resMi.length, 2);
});

test('exportToKML and exportToGPX escape XML and emit closed high-res loops', () => {
  const cityA = { name: 'A & B <City>', country: 'X & Y', lat: 40, lon: -74 };
  const cityB = { name: 'C "Quoted"', country: 'Z', lat: 48, lon: 2 };
  const gc = calculateEquidistantGreatCircle(cityA, cityB, 360, 1);
  const waypoints = [
    { name: 'Peak <1> & 2', country: 'Test & Land', lat: gc.midpoint.lat, lon: gc.midpoint.lon, avgDist: 3000, type: 'mountain', detail: 'A & B' }
  ];

  const kml = exportToKML(cityA, cityB, gc, waypoints, 'km');
  assert.ok(kml.includes('A &amp; B &lt;City&gt;'));
  assert.ok((kml.match(/,500/g) || []).length > 100, 'KML should contain high-res path points');

  const gpx = exportToGPX(cityA, cityB, gc, waypoints, 'km');
  assert.ok(!gpx.includes('Test & Land'), 'GPX must escape ampersands in country');
  assert.ok(!gpx.includes('A & B <City>'), 'GPX must escape city names in desc');
  assert.ok((gpx.match(/<trkpt /g) || []).length > 100, 'GPX should contain high-res track points');
});
