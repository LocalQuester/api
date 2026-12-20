import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizePopulationRegion,
  isPopulationRegion
} from '../src/courses/population-regions.js';

test('canonical population region is accepted', () => {
  assert.equal(normalizePopulationRegion('강원 양양군'), '강원 양양군');
});

test('unique district names are normalized', () => {
  assert.equal(normalizePopulationRegion('양양군'), '강원 양양군');
  assert.equal(normalizePopulationRegion('강원도 양양군'), '강원 양양군');
});

test('ambiguous regions are rejected', () => {
  assert.equal(normalizePopulationRegion('고성군'), null);
  assert.equal(normalizePopulationRegion('서구'), null);
});

test('unsupported regions are rejected', () => {
  assert.equal(normalizePopulationRegion('서울 종로구'), null);
  assert.equal(isPopulationRegion('서울 종로구'), false);
});
