// npm run login   -- [--url <login page>] [--out <state.json>] [--manual]
// npm run explore -- --url <app url> [--storage-state <state.json>] [--actions 40] [--brief "..."]
// npm run make-ad -- [--url <app url> | --map <product-map.json>] [--storyboard <storyboard.json>] [--brief "..."]
// make-ad --format vertical (9:16, default) | landscape (16:9) | square (1:1)
// Both take directions: --directions "1. Open … 2. Click …" or --directions-file steps.txt, plus --only-directions
import {existsSync} from 'node:fs';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {parseArgs} from 'node:util';
import {explore} from './explore/agent.mjs';
import {login} from './explore/login.mjs';

if (existsSync('.env')) process.loadEnvFile('.env');

const [command, ...rest] = process.argv.slice(2);
const stamp = () => new Date().toISOString().replace(/[:.]/g, '-');
const directionOptions = {directions: {type: 'string'}, 'directions-file': {type: 'string'}, 'only-directions': {type: 'boolean'}};
async function readDirections(values) {
  const text = values['directions-file'] ? await readFile(values['directions-file'], 'utf8') : values.directions ?? '';
  if (values['only-directions'] && !text.trim()) throw new Error('--only-directions needs --directions or --directions-file.');
  return {directions: text, followDirectionsOnly: Boolean(values['only-directions'])};
}

try {
  if (command === 'login') {
    const {values} = parseArgs({args: rest, options: {
      url: {type: 'string'}, out: {type: 'string'}, manual: {type: 'boolean'}, headed: {type: 'boolean'},
    }});
    const url = values.url ?? process.env.APP_LOGIN_URL;
    if (!url) throw new Error('Pass --url or set APP_LOGIN_URL.');
    const result = await login({
      url,
      username: process.env.APP_USERNAME,
      password: process.env.APP_PASSWORD,
      storageState: values.out ?? process.env.APP_STORAGE_STATE ?? 'output/app.storage-state.json',
      manual: values.manual,
      headless: !values.headed,
    });
    console.log(`Signed in (landed on ${result.landedOn}). Session saved to ${result.storageState}`);
  } else if (command === 'explore') {
    const {values} = parseArgs({args: rest, options: {
      url: {type: 'string'}, 'storage-state': {type: 'string'}, output: {type: 'string'},
      actions: {type: 'string'}, brief: {type: 'string'}, model: {type: 'string'}, effort: {type: 'string'},
      allow: {type: 'string', multiple: true}, headed: {type: 'boolean'}, 'no-fallbacks': {type: 'boolean'},
      'no-crawl': {type: 'boolean'}, ...directionOptions,
    }});
    const startUrl = values.url ?? process.env.APP_URL;
    if (!startUrl) throw new Error('Pass --url or set APP_URL.');
    const storageState = values['storage-state'] ?? process.env.APP_STORAGE_STATE;
    if (storageState && !existsSync(storageState)) throw new Error(`No session file at ${storageState}; run npm run login first.`);
    const output = values.output ?? `output/explore/${stamp()}`;
    const maxActions = Number(values.actions ?? 40);
    console.log(`Exploring ${startUrl} with up to ${maxActions} actions → ${resolve(output)}`);
    const result = await explore({
      startUrl, output, storageState, maxActions,
      brief: values.brief ?? '',
      model: values.model ?? 'claude-opus-5-5',
      effort: values.effort ?? 'medium',
      fallbacks: !values['no-fallbacks'],
      headless: !values.headed,
      allowNames: values.allow ?? [],
      crawl: !values['no-crawl'],
      ...await readDirections(values),
      onProgress: (event) => {
        if (event.type === 'text') console.log(`\n${event.text}`);
        if (event.type === 'tool') {
          const {why, ...args} = event.input ?? {};
          console.log(`  → ${event.name} ${JSON.stringify(args)}${why ? `  (${why})` : ''}`);
        }
      },
    });
    const {usage, map} = result;
    console.log(`\n${result.finished ? 'Finished' : 'Stopped early'}: ${map.features.length} features, `
      + `${Object.keys(map.pages).length} pages, ${map.clutter.length} clutter items.`);
    console.log(`Tokens: ${usage.input} in (+${usage.cacheRead} cached read, ${usage.cacheWrite} cache write), `
      + `${usage.output} out over ${usage.requests} requests.`);
    console.log(`Screenshots after actions: ${result.stats.images} of ${result.stats.actions}; `
      + `pre-crawled ${result.stats.crawledPages} pages.`);
    console.log(`Product map: ${result.path}`);
  } else if (command === 'make-ad') {
    const {values} = parseArgs({args: rest, options: {
      url: {type: 'string'}, 'storage-state': {type: 'string'}, output: {type: 'string'},
      map: {type: 'string'}, storyboard: {type: 'string'}, actions: {type: 'string'}, brief: {type: 'string'},
      model: {type: 'string'}, effort: {type: 'string'}, 'no-render': {type: 'boolean'}, ...directionOptions,
      format: {type: 'string'},
    }});
    const format = values.format ?? 'vertical';
    if (!['vertical', 'landscape', 'square'].includes(format)) {
      throw new Error('--format must be vertical (9:16), landscape (16:9) or square (1:1).');
    }
    const storageState = values['storage-state'] ?? process.env.APP_STORAGE_STATE;
    if (storageState && !existsSync(storageState)) throw new Error(`No session file at ${storageState}; run npm run login first.`);
    const {makeAd} = await import('./make-ad.mjs');
    await makeAd({
      startUrl: values.url ?? process.env.APP_URL,
      storageState,
      mapPath: values.map,
      storyboardPath: values.storyboard,
      brief: values.brief ?? '',
      ...await readDirections(values),
      maxActions: Number(values.actions ?? 40),
      model: values.model,
      effort: values.effort,
      render: !values['no-render'],
      format,
      ...(values.output ? {output: values.output} : {}),
    });
  } else {
    throw new Error('Usage: node src/explore-cli.mjs <login|explore|make-ad> [options]');
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
