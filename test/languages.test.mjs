import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

const LANGUAGES = ['en', 'zh', 'ja', 'es', 'fr', 'de', 'ru', 'pt'];
const read = (path) => fs.readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const pkg = JSON.parse(read('package.json'));

test("DSH's Plugins page has a name, a description and a README in every language", () => {
  assert.equal(pkg.exports['./locale/*.json'], './locale/*.json');
  for (const path of ['locale', 'docs/*/README.md']) assert.ok(pkg.files.includes(path), path);
  for (const language of LANGUAGES) {
    const { meta } = JSON.parse(read('locale/' + language + '.json'));
    assert.ok(meta.title && meta.description, language);
    assert.equal(meta.detail, language === 'en' ? undefined : 'docs/' + language + '/README.md');
  }
});

test('every README has the same parts as the English one, and its links to its own headings work', () => {
  const shape = (text) => ({
    headings: text.match(/^#+ /gm), rows: text.match(/^\| /gm).length, points: text.match(/^- /gm).length,
    code: text.match(/^```[^]*?^```/gm), links: text.match(/https:[^)"\s]+/g).filter((link) => !link.endsWith('README.md')).sort(),
  });
  const english = shape(read('README.md'));
  for (const language of LANGUAGES) {
    const text = read(language === 'en' ? 'README.md' : 'docs/' + language + '/README.md');
    assert.deepEqual(shape(text), english, language);
    const anchors = text.match(/^#+ .+$/gm).map((line) => line.replace(/^#+ /, '').toLowerCase().replace(/[^\p{L}\p{M}\p{N}\- ]/gu, '').replaceAll(' ', '-'));
    for (const [, anchor] of text.matchAll(/\]\(#([^)]+)\)/g)) assert.ok(anchors.includes(anchor), language + ' #' + anchor);
  }
});
