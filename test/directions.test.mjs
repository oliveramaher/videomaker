import assert from 'node:assert/strict';
import {mkdtemp, readFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {after, before, describe, test} from 'node:test';
import Anthropic from '@anthropic-ai/sdk';
import {DEMO_PASSWORD, DEMO_USER, startDemoApp} from '../fixtures/demo-app/server.mjs';
import {directionsBlock, explore} from '../src/explore/agent.mjs';
import {login} from '../src/explore/login.mjs';
import {validateStoryboard, writeStoryboard} from '../src/storyboard.mjs';

const DIRECTIONS = 'Log in and open the Website relaunch project\nClick Plan with AI and wait for the suggestions\nHighlight the suggestions';
const baseMap = JSON.parse(await readFile(new URL('../fixtures/demo-app/product-map.json', import.meta.url), 'utf8'));
const withDirections = (followOnly) => ({
  ...baseMap,
  directions: {text: DIRECTIONS, followOnly},
  features: baseMap.features.map((f) => f.name === 'Plan next steps with AI' ? {...f, fromDirections: true} : f),
});
const shot = (feature, emphasis = 'supporting') => ({feature, caption: 'x', emphasis, lift: false, why: 'y'});

describe('directions in the explorer prompt', () => {
  test('directions come first, login is skipped, and follow-only limits the job', () => {
    const guided = directionsBlock(DIRECTIONS, false);
    assert.match(guided, /<directions>\nLog in and open/);
    assert.match(guided, /already signed in/);
    assert.match(guided, /matches_directions: true/);
    assert.match(guided, /remaining budget/);
    assert.match(directionsBlock(DIRECTIONS, true), /Only do what the directions describe/);
    assert.equal(directionsBlock('   ', true), '');
  });
});

describe('follow-only storyboards', () => {
  test('keeps only features recorded from the directions', () => {
    const fixed = validateStoryboard({headline: 'h', tagline: 't', cta: 'c', appName: 'a', shots: [
      shot('Create a project from a template', 'signature'), shot('Plan next steps with AI'),
    ]}, withDirections(true));
    assert.deepEqual(fixed.shots.map((s) => s.feature), ['Plan next steps with AI']);
    assert.equal(fixed.shots[0].emphasis, 'signature');
  });

  test('guided mode keeps other features too', () => {
    const fixed = validateStoryboard({shots: [shot('Create a project from a template'), shot('Plan next steps with AI')]},
      withDirections(false));
    assert.equal(fixed.shots.length, 2);
  });

  test('explains what to do when nothing matched the directions', () => {
    assert.throws(() => validateStoryboard({shots: [shot('Plan next steps with AI')]},
      {...baseMap, directions: {text: DIRECTIONS, followOnly: true}}), /No features in the product map came from the directions/);
  });

  test('the storyboard request carries the directions and marks matching features (scripted, no cost)', async () => {
    let body;
    const client = new Anthropic({apiKey: 'test-key', maxRetries: 0, fetch: async (url, init) => {
      body = JSON.parse(init.body);
      const reply = {appName: 'Tasklane', headline: 'h', tagline: 't', cta: 'c',
        shots: [shot('Change the insights time range', 'signature'), shot('Plan next steps with AI')]};
      return new Response(JSON.stringify({id: 'msg', type: 'message', role: 'assistant', model: 'claude-opus-5-5',
        stop_reason: 'end_turn', stop_sequence: null, usage: {input_tokens: 1, output_tokens: 1},
        content: [{type: 'text', text: JSON.stringify(reply)}]}), {status: 200, headers: {'content-type': 'application/json'}});
    }});
    const {storyboard} = await writeStoryboard({map: withDirections(true), brand: {}, client});
    const prompt = body.messages[0].content;
    assert.match(prompt, /<directions>\nLog in and open the Website relaunch project/);
    assert.match(prompt, /"Plan next steps with AI" \(visual 5\/5, 1 steps, matches the team's directions\)/);
    assert.match(prompt, /Use only features marked/);
    // The model also picked a feature outside the directions; follow-only drops it in code.
    assert.deepEqual(storyboard.shots.map((s) => s.feature), ['Plan next steps with AI']);
  });
});

describe('explorer run with directions (demo app, scripted)', () => {
  let app;
  let dir;
  before(async () => {
    app = await startDemoApp({port: 0});
    dir = await mkdtemp(join(tmpdir(), 'vm-directions-'));
  });
  after(async () => {
    app?.server.closeAllConnections();
    await app?.close();
    if (dir) await rm(dir, {recursive: true, force: true});
  });

  test('sends the directions, records matching features, and saves them on the map', async () => {
    const storageState = join(dir, 'state.json');
    await login({url: `${app.url}/login`, username: DEMO_USER, password: DEMO_PASSWORD, storageState});
    const requests = [];
    let turn = 0;
    const ref = (body, label) => Number(new RegExp(`\\[(\\d+)\\] [a-z]+ \\\\"${label}\\\\"`).exec(JSON.stringify(body.messages.at(-1).content))?.[1]);
    const tool = (name, input) => ({type: 'tool_use', id: `toolu_${turn}`, name, input});
    const script = [
      (b) => tool('click', {ref: ref(b, 'Open Website relaunch'), why: 'step 1'}),
      (b) => tool('click', {ref: ref(b, '✨ Plan with AI'), why: 'step 2'}),
      () => tool('record_feature', {name: 'Plan next steps with AI', summary: 's', action_ids: [1, 2], result: 'r',
        visual_score: 5, matches_directions: true}),
      () => tool('finish', {product_summary: 'p', audience: 'a', top_ad_moments: ['m']}),
    ];
    const client = new Anthropic({apiKey: 'test-key', maxRetries: 0, fetch: async (url, init) => {
      const body = JSON.parse(init.body);
      requests.push(body);
      const step = script[turn];
      turn += 1;
      const content = step ? [step(body)] : [{type: 'text', text: 'Done.'}];
      return new Response(JSON.stringify({id: `m${turn}`, type: 'message', role: 'assistant', model: 'claude-opus-5-5',
        stop_reason: step ? 'tool_use' : 'end_turn', stop_sequence: null, usage: {input_tokens: 1, output_tokens: 1}, content}),
      {status: 200, headers: {'content-type': 'application/json'}});
    }});

    const result = await explore({startUrl: `${app.url}/app`, output: join(dir, 'run'), storageState, maxActions: 10,
      directions: DIRECTIONS, followDirectionsOnly: true, crawl: false, client});

    const intro = JSON.stringify(requests[0].messages[0].content);
    assert.match(intro, /Directions from the team/);
    assert.match(intro, /Only do what the directions describe/);
    assert.equal(result.map.features[0].fromDirections, true);
    assert.deepEqual(result.map.directions, {text: DIRECTIONS, followOnly: true});
    const saved = JSON.parse(await readFile(result.path, 'utf8'));
    assert.equal(saved.directions.followOnly, true);
    assert.equal(saved.features[0].fromDirections, true);
    assert.ok(requests[0].tools.find((t) => t.name === 'record_feature').input_schema.properties.matches_directions);
  });
});
