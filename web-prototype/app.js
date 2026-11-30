// PROTOTYPE: simulated workspace. Stages, timings and log lines are sample data shaped like
// real explorer output (src/explore) for the Tasklane demo app. No network, no persistence.
const $ = (selector) => document.querySelector(selector);

// Accounts: no verified account -> sign up (or finish verifying), then come back here with the same URL.
if (!VM.account()?.verified) {
  const next = encodeURIComponent(location.pathname.split('/').pop() + location.search);
  location.replace(`auth.html?next=${next}#${VM.account() ? 'verify' : 'signup'}`);
}
const main = $('#main');
const STAGES = ['connect', 'exploring', 'storyboard', 'rendering', 'done'];
const STATUS = {
  connect: ['Not started', ''], exploring: ['Exploring', 'running'], storyboard: ['Needs review', 'warn'],
  rendering: ['Rendering', 'running'], done: ['Ready', 'ok'],
};
let timers = [];
const later = (ms, fn) => timers.push(setTimeout(fn, ms));
const clearTimers = () => { timers.forEach(clearTimeout); timers = []; };

function setStage(stage) {
  clearTimers();
  main.dataset.stage = stage;
  const index = STAGES.indexOf(stage);
  for (const li of document.querySelectorAll('#stepper li')) {
    const i = STAGES.indexOf(li.dataset.step);
    li.classList.toggle('done', i < index || stage === 'done');
    li.classList.toggle('current', i === index);
    if (i === index) li.setAttribute('aria-current', 'step'); else li.removeAttribute('aria-current');
  }
  const [label, tone] = STATUS[stage];
  const pill = $('#status-pill');
  pill.className = `pill ${tone}`;
  pill.lastElementChild.textContent = label;
  $('#side-status').className = `status ${tone}`;
  $('#download').setAttribute('aria-disabled', String(stage !== 'done'));
  document.querySelector(`#proto-stages input[value="${stage}"]`).checked = true;
  const video = $('#final-video');
  if (stage === 'done') video.play().catch(() => {}); else video.pause();
  $('#used').textContent = runCost ? VM.format(runCost) : '—';
  $('#done-balance').textContent = VM.format(VM.account()?.credits ?? 0);
  if (stage === 'exploring') runExplore();
  if (stage === 'rendering') runRender();
  scrollTo({top: 0});
}

// ---- Account and credits ----
let runCost = 0;
const adTitle = () => $('#crumb-name').textContent;
function renderAccount() {
  const account = VM.account();
  if (!account) return;
  $('#acct-email').textContent = account.email;
  $('#avatar').textContent = account.email[0];
  $('#balance').textContent = account.credits.toLocaleString();
  $('#balance-pill').textContent = VM.format(account.credits);
  renderEstimate();
}
function renderEstimate() {
  const account = VM.account();
  const actions = Number($('#budget').value);
  const total = VM.estimate(actions);
  const short = account.credits < total;
  $('#est-total').textContent = `Up to ${VM.format(total)}`;
  $('#est-detail').textContent = `${actions} for exploring (${VM.PRICING.perExploreAction} per action) + ${VM.PRICING.perRender} to film and render. You’re charged only for actions used.`;
  $('#est-have').textContent = account.credits.toLocaleString();
  $('#estimate').classList.toggle('short', short);
  $('#start-buy').hidden = !short;
  refreshConnect();
}
$('#budget').addEventListener('change', renderEstimate);
$('#sign-out').addEventListener('click', () => { VM.signOut(); location.href = 'auth.html#signin'; });

// Buy credits (simulated checkout).
const dialog = $('#buy');
function openBuy() {
  $('#placeholder-note').hidden = !VM.PRICING.placeholder;
  $('#bought').hidden = true;
  $('#checkout').textContent = 'Continue to checkout';
  $('#checkout').disabled = false;
  delete $('#checkout').dataset.done;
  const packs = $('#packs');
  packs.replaceChildren(...VM.PRICING.packs.map((pack, i) => {
    const label = document.createElement('label');
    label.className = 'pack';
    label.innerHTML = `<input type="radio" name="pack" value="${pack.id}" ${i === 1 ? 'checked' : ''}>
      ${pack.note ? '<span class="note"></span>' : ''}<span class="name"></span><span class="amount num"></span><span class="price num"></span>`;
    if (pack.note) label.querySelector('.note').textContent = pack.note;
    label.querySelector('.name').textContent = pack.name;
    label.querySelector('.amount').textContent = pack.credits.toLocaleString();
    label.querySelector('.price').textContent = `$${pack.price}`;
    return label;
  }));
  renderBuyStatus();
  dialog.showModal();
}
function renderBuyStatus() {
  const account = VM.account();
  $('#buy-sub').textContent = `You have ${VM.format(account.credits)}.`;
  const items = account.history.length ? account.history : [{label: 'No activity yet', amount: 0}];
  $('#history').replaceChildren(...items.map(({label, amount}) => {
    const li = document.createElement('li');
    li.innerHTML = '<span></span><span class="num"></span>';
    li.firstChild.textContent = label;
    li.lastChild.textContent = amount ? `${amount > 0 ? '+' : '−'}${Math.abs(amount).toLocaleString()}` : '';
    if (amount > 0) li.lastChild.className = 'num plus';
    return li;
  }));
}
document.querySelectorAll('[data-buy]').forEach((button) => button.addEventListener('click', openBuy));
$('#checkout').addEventListener('click', () => {
  const button = $('#checkout');
  if (button.dataset.done) { dialog.close(); delete button.dataset.done; return; }
  const pack = VM.PRICING.packs.find((p) => p.id === dialog.querySelector('input[name="pack"]:checked')?.value);
  if (!pack) return;
  button.disabled = true;
  button.textContent = 'Processing…';
  // Prototype: stands in for a hosted checkout returning successfully.
  later(1100, () => {
    VM.change(pack.credits, `${pack.name} pack`);
    renderAccount();
    renderBuyStatus();
    $('#bought').hidden = false;
    $('#bought span').textContent = `Added ${VM.format(pack.credits)}.`;
    button.textContent = 'Done';
    button.disabled = false;
    button.dataset.done = '1';
  });
});

// ---- Format: the preview, sample video, download and size follow the choice ----
const FORMATS = {
  vertical: {size: '1080 × 1920', video: 'assets/tasklane-ad.mp4', poster: 'assets/tasklane-ad-poster.jpg'},
  landscape: {size: '1920 × 1080', video: 'assets/tasklane-ad-landscape.mp4', poster: 'assets/tasklane-ad-landscape-poster.jpg'},
  square: {size: '1080 × 1080', video: 'assets/tasklane-ad-square.mp4', poster: 'assets/tasklane-ad-square-poster.jpg'},
};
function applyFormat() {
  const name = document.querySelector('input[name="format"]:checked').value;
  const info = FORMATS[name];
  main.dataset.format = name;
  const video = $('#final-video');
  if (!video.src.endsWith(info.video)) {
    video.src = info.video;
    video.poster = info.poster;
  }
  $('[data-stage-section="storyboard"] .phone img').src = info.poster;
  for (const link of document.querySelectorAll('a[download]')) {
    link.href = info.video;
    link.download = `tasklane-ad-${name}.mp4`;
  }
  $('#out-size').textContent = info.size;
  $('#render-size').textContent = info.size;
  $('#out-file').textContent = `tasklane-ad-${name}.mp4`;
}
document.querySelectorAll('input[name="format"]').forEach((input) => input.addEventListener('change', applyFormat));

// ---- Connect ----
const urlInput = $('#app-url');
const params = new URLSearchParams(location.search);
if (params.get('url')) urlInput.value = params.get('url');
let signedIn = false;

const validUrl = () => {
  try { return ['http:', 'https:'].includes(new URL(urlInput.value.trim()).protocol); } catch { return false; }
};
const hostName = () => {
  try { return new URL(urlInput.value.trim()).hostname.replace(/^(www|app)\./, '').split('.')[0] || 'your app'; } catch { return 'your app'; }
};
function refreshConnect() {
  const hint = $('#start-hint');
  const account = VM.account();
  const needed = VM.estimate(Number($('#budget').value)) - (account?.credits ?? 0);
  hint.textContent = !validUrl() ? 'Add your app’s URL to continue.' : !signedIn ? 'Sign in to your app to continue.'
    : needed > 0 ? `You need ${needed.toLocaleString()} more ${VM.UNIT} for this budget. Pick a smaller one or buy credits.` : 'Ready. Exploring takes a few minutes.';
  $('#start').toggleAttribute('disabled', !(validUrl() && signedIn && needed <= 0));
}
urlInput.addEventListener('input', () => {
  urlInput.removeAttribute('aria-invalid');
  $('#url-error').hidden = true;
  refreshConnect();
});
urlInput.addEventListener('blur', () => {
  const bad = urlInput.value.trim() !== '' && !validUrl();
  urlInput.setAttribute('aria-invalid', String(bad));
  $('#url-error').hidden = !bad;
});
$('#signin-btn').addEventListener('click', () => {
  const button = $('#signin-btn');
  if (signedIn) {
    signedIn = false;
  } else {
    button.textContent = 'Waiting for you to sign in…';
    button.disabled = true;
    // Prototype: pretend the person finished signing in in the other window.
    later(1400, () => {
      signedIn = true;
      button.disabled = false;
      renderSignin();
    });
    return;
  }
  renderSignin();
});
function renderSignin() {
  $('#signin').classList.toggle('ok', signedIn);
  $('#signin-title').textContent = signedIn ? 'Signed in · session saved' : 'Sign in to your app';
  $('#signin-text').textContent = signedIn
    ? 'The agent will use this saved session. Your password was never stored.'
    : 'A browser window opens on your app. Sign in as you normally would; only the saved session is kept, never your password.';
  $('#signin-btn').textContent = signedIn ? 'Sign in again' : 'Open sign-in window';
  $('#signin .icon use').setAttribute('href', signedIn ? '#i-check' : '#i-key');
  refreshConnect();
}
// Directions: free text, step lists welcome. Templates are starting points with [blanks] to fill.
const TEMPLATES = {
  feature: 'Show the [feature] feature.\nStart on [page], use it once with realistic data, and end on the result.',
  path: '1. Open [page or project]\n2. Click [button]\n3. Wait for [result] to appear: highlight this moment\n4. [Optional next step]',
  audience: 'Focus on [what makes the product different].\nAudience: [who the ad is for].\nLeave out: [screens or features to skip].',
};
const brief = $('#brief');
const directionSteps = () => brief.value.split('\n').map((line) => line.trim())
  .filter((line) => line && !/^(audience|leave out|avoid)\s*:/i.test(line)).length;
function renderDirections() {
  const steps = directionSteps();
  const mentionsLogin = /\b(log ?in|sign ?in)\b/i.test(brief.value);
  $('#steps-found').textContent = !brief.value.trim() ? 'Leave empty to let the agent find the best moments itself.'
    : `${steps} ${steps === 1 ? 'instruction' : 'instructions'}${mentionsLogin ? ' · Signing in is handled by your saved session' : ''}`;
}
document.querySelectorAll('[data-template]').forEach((chip) => chip.addEventListener('click', () => {
  brief.value = TEMPLATES[chip.dataset.template];
  renderDirections();
  brief.focus();
  const blank = brief.value.indexOf('[');
  if (blank >= 0) brief.setSelectionRange(blank, brief.value.indexOf(']', blank) + 1);
}));
brief.addEventListener('input', renderDirections);
renderDirections();

$('#connect-form').addEventListener('submit', (event) => {
  event.preventDefault();
  if (!validUrl() || !signedIn) return;
  const name = hostName();
  const title = `${name[0].toUpperCase()}${name.slice(1)} launch`;
  $('#crumb-name').textContent = title;
  $('#side-name').textContent = title;
  $('#explore-host').textContent = name;
  setStage('exploring');
});

// ---- Exploring (sample run) ----
const RUN = [
  {t: 2, text: 'mapped 4 pages from links (no clicks)'},
  {t: 5, act: true, text: 'click “Open Website relaunch”', note: '→ opened the project board', view: ['explore-board.jpg', 'tasklane.test/app#/project/1']},
  {t: 8, act: true, text: 'hover “✨ Plan with AI”'},
  {t: 11, act: true, text: 'click “✨ Plan with AI”', note: '→ new text: Suggested next steps…', view: ['explore-ai.jpg', 'tasklane.test/app#/project/1']},
  {t: 13, found: ['Plan next steps with AI', 5]},
  {t: 16, act: true, text: 'click “Add all to board”', note: '→ 3 new tasks in To do'},
  {t: 18, found: ['Add AI suggestions to the board', 4]},
  {t: 21, act: true, text: 'click “Projects”'},
  {t: 24, act: true, text: 'click “New project”', note: '→ opened dialog “New project”'},
  {t: 27, act: true, text: 'type “Q3 launch plan” in “Project name”'},
  {t: 29, act: true, text: 'select “Product launch” in “Template”'},
  {t: 32, act: true, text: 'click “Create project”', note: '→ new card “Q3 launch plan”'},
  {t: 34, found: ['Create a project from a template', 4]},
  {t: 37, act: true, text: 'click “Insights”', note: '→ velocity chart'},
  {t: 40, act: true, text: 'select “Last 30 days” in “Time range”', note: '→ chart changed'},
  {t: 42, found: ['Change the insights time range', 3]},
  {t: 45, act: true, text: 'click “Settings”'},
  {t: 47, refused: 'refused “Delete workspace”: looks destructive'},
  {t: 49, refused: 'refused “Send invite”: outward-facing'},
  {t: 52, text: 'hid clutter: cookie banner, onboarding tip'},
  {t: 55, text: 'finished: 4 features, ready for a storyboard'},
];
const STEP_MS = 520; // one log line per tick, so the sample run takes about 11 seconds

function runExplore() {
  const log = $('#explore-log');
  const list = $('#features');
  const budget = Number($('#budget').value);
  log.replaceChildren();
  list.replaceChildren($('#features-empty') ?? document.createElement('li'));
  $('#features-empty').hidden = false;
  $('#feature-count').textContent = '0';
  let actions = 0;
  let found = 0;
  runCost = 0;
  const show = () => {
    $('#action-count').textContent = `Action ${actions} of ${budget}`;
    $('#explore-meter').style.width = `${Math.min(100, (actions / budget) * 100 * 2.2)}%`;
  };
  show();
  const steps = directionSteps();
  const strict = document.querySelector('input[name="scope"]:checked')?.value === 'strict';
  const run = steps ? [{t: 1, text: `following your directions: ${steps} ${steps === 1 ? 'instruction' : 'instructions'}${strict ? ', filming only those' : ''}`}, ...RUN] : RUN;
  run.forEach((entry, i) => later(i * STEP_MS, () => {
    const mm = String(Math.floor(entry.t / 60)).padStart(2, '0');
    const ss = String(entry.t % 60).padStart(2, '0');
    $('#elapsed').textContent = `${mm}:${ss}`;
    if (entry.found) {
      found += 1;
      $('#features-empty').hidden = true;
      const li = document.createElement('li');
      li.innerHTML = `<span></span><span class="score" aria-label="Looks ${entry.found[1]} of 5 on screen">${
        Array.from({length: 5}, (_, k) => `<i class="${k < entry.found[1] ? 'on' : ''}"></i>`).join('')}</span>`;
      li.firstElementChild.textContent = entry.found[0];
      list.append(li);
      $('#feature-count').textContent = String(found);
    }
    const line = document.createElement('li');
    const kind = entry.refused ? 'refused' : entry.found ? 'found' : entry.act ? 'act' : '';
    line.innerHTML = `<span class="t num">${mm}:${ss}</span><span class="${kind}"></span>`;
    line.lastElementChild.textContent = entry.refused ?? (entry.found ? `feature: ${entry.found[0]} · ${entry.found[1]}/5` : `${entry.text}${entry.note ? ` ${entry.note}` : ''}`);
    log.append(line);
    log.scrollTop = log.scrollHeight;
    if (entry.act) {
      actions += 1;
      show();
      if (VM.account().credits >= VM.PRICING.perExploreAction) {
        VM.change(-VM.PRICING.perExploreAction, `${adTitle()} · exploring`);
        runCost += VM.PRICING.perExploreAction;
        renderAccount();
      }
    }
    if (entry.view) {
      $('#agent-view').src = `assets/${entry.view[0]}`;
      $('#browser-url').textContent = entry.view[1];
    }
    if (i === run.length - 1) later(900, () => setStage('storyboard'));
  }));
}
$('#stop').addEventListener('click', () => setStage('storyboard'));

// ---- Storyboard: one signature shot, at most two lifts (same rules as src/storyboard.mjs) ----
const storyForm = $('#story-form');
storyForm.addEventListener('change', (event) => {
  const input = event.target;
  if (input.type === 'radio' && input.value === 'signature') {
    for (const other of storyForm.querySelectorAll('input[type="radio"][value="supporting"]')) {
      if (other.name !== input.name) other.checked = true;
    }
  }
  const lifts = [...storyForm.querySelectorAll('input[name="lift"]')];
  const on = lifts.filter((box) => box.checked).length;
  for (const box of lifts) box.disabled = !box.checked && on >= 2;
});
storyForm.addEventListener('submit', (event) => { event.preventDefault(); setStage('rendering'); });
$('#rewrite').addEventListener('click', () => {
  const button = $('#rewrite');
  button.textContent = 'Writing…';
  button.disabled = true;
  later(1100, () => {
    $('#headline').value = 'Know your next move, *instantly.*';
    $('#cap-1').value = 'One tap, *a full plan*';
    button.textContent = 'Write a new storyboard';
    button.disabled = false;
  });
});

// ---- Rendering (sample) ----
function runRender() {
  const steps = [...document.querySelectorAll('#render-steps li')];
  steps.forEach((li) => { li.className = ''; li.querySelector('.pct').textContent = ''; });
  $('#render-meter').style.width = '0%';
  const mark = (i) => steps.forEach((li, k) => { li.className = k < i ? 'done' : k === i ? 'current' : ''; });
  mark(0);
  later(1600, () => mark(1));
  later(2400, () => {
    mark(2);
    for (let p = 0; p <= 100; p += 5) {
      later(p * 28, () => {
        $('#render-pct').textContent = `${p}%`;
        $('#render-meter').style.width = `${p}%`;
        if (p === 100) later(500, () => {
          if (VM.account().credits >= VM.PRICING.perRender) {
            VM.change(-VM.PRICING.perRender, `${adTitle()} · film and render`);
            runCost += VM.PRICING.perRender;
          }
          renderAccount();
          setStage('done');
        });
      });
    }
  });
}
$('#edit-story').addEventListener('click', () => setStage('storyboard'));
$('#new-ad').addEventListener('click', () => {
  signedIn = false;
  urlInput.value = '';
  renderSignin();
  $('#crumb-name').textContent = 'Untitled ad';
  $('#side-name').textContent = 'Untitled ad';
  setStage('connect');
  urlInput.focus();
});

// ---- Prototype controls ----
$('#proto-stages').addEventListener('change', (event) => setStage(event.target.value));

renderAccount();
renderSignin();
applyFormat();
setStage(STAGES.includes(params.get('stage')) ? params.get('stage') : 'connect');
