import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildHexDump,
  csvToJsonString,
  detectMagicBytes,
  formatBytes,
  jsonToCsvString,
  jsonToXmlString,
  parsePageRanges,
  recommendToolsForFile,
} from './fileAnalysis';

test('formatBytes formats byte sizes cleanly', () => {
  assert.equal(formatBytes(0), '0 B');
  assert.equal(formatBytes(512), '512 B');
  assert.equal(formatBytes(1024), '1.00 KB');
  assert.equal(formatBytes(2 * 1024 * 1024), '2.00 MB');
});

test('parsePageRanges parses single pages and ranges accurately', () => {
  const res = parsePageRanges('1-3, 5, 8-10, 2', 12);
  assert.deepEqual(res.pages, [1, 2, 3, 5, 8, 9, 10]);
  assert.equal(res.error, undefined);

  const invalid = parsePageRanges('5-2', 10);
  assert.ok(invalid.error);

  const outOfBounds = parsePageRanges('1, 15', 10);
  assert.ok(outOfBounds.error);
});

test('detectMagicBytes identifies PDF, PNG, ZIP, HEIC, and JSON signatures', () => {
  const pdf = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37]);
  assert.equal(detectMagicBytes(pdf).extensionHint, 'pdf');

  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  assert.equal(detectMagicBytes(png).extensionHint, 'png');

  const zip = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00, 0x00, 0x00]);
  assert.equal(detectMagicBytes(zip).extensionHint, 'zip');

  const heic = new TextEncoder().encode('\x00\x00\x00\x18ftypheic\x00\x00\x00\x00');
  assert.equal(detectMagicBytes(heic).extensionHint, 'heic');

  const json = new TextEncoder().encode('{"studio":"Kaghaz & Craft"}');
  assert.equal(detectMagicBytes(json).extensionHint, 'json');
});

test('recommendToolsForFile routes extensions to the matching workspace', () => {
  assert.equal(recommendToolsForFile('invoice.pdf').workspace, 'pdf');
  assert.equal(recommendToolsForFile('IMG_0421.HEIC').workspace, 'image');
  assert.equal(recommendToolsForFile('IMG_0421.HEIC').defaultTab, 'heic');
  assert.equal(recommendToolsForFile('clip.mp4').workspace, 'media');
  assert.equal(recommendToolsForFile('archive.zip').workspace, 'inspector');
  assert.equal(recommendToolsForFile('mystery.pkpass').workspace, 'inspector');
});

test('JSON <-> CSV and JSON -> XML round-trip accurately', () => {
  const json = '[{"name":"A4 Cardstock","qty":250,"inStock":true},{"name":"Ink, Black","qty":12,"inStock":false}]';
  const csv = jsonToCsvString(json);
  assert.ok(csv.includes('"Ink, Black"'));
  const roundTrip = JSON.parse(csvToJsonString(csv));
  assert.equal(roundTrip.length, 2);
  assert.equal(roundTrip[1].name, 'Ink, Black');
  assert.equal(roundTrip[0].qty, 250);
  assert.equal(roundTrip[0].inStock, true);

  const xml = jsonToXmlString(json);
  assert.ok(xml.includes('<record>'));
  assert.ok(xml.includes('<name>A4 Cardstock</name>'));
});

test('buildHexDump formats offset, hex columns, and ASCII preview', () => {
  const bytes = new TextEncoder().encode('Kaghaz & Craft!');
  const dump = buildHexDump(bytes, 64);
  assert.ok(dump.startsWith('00000000  '));
  assert.ok(dump.includes('|Kaghaz & Craft!|'));
});
