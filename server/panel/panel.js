// GetFit 360 control panel. Plain JavaScript, no build step: it talks to /api/v1/panel and
// has its own users and roles, apart from the app's. Every value from the server is put on
// the page as text, never as HTML.
'use strict';

const API = '/api/v1';
const SESSION_KEY = 'af.panel.session';
const DAYS_SHOWN = 14;
const PAGE_SIZE = 25;

const SHELVES = {
  biscuits: 'Biscuits',
  bakery: 'Bread & cakes',
  sweets: 'Chocolates & sweets',
  breakfast: 'Breakfast & spreads',
  instant: 'Instant & ready meals',
  dairy: 'Dairy & eggs',
  drinks: 'Drinks & juices',
  sauces: 'Sauces & pickles',
  snacks: 'Chips & namkeen',
  staples: 'Staples & nuts',
};

const FEATURES = {
  meal_of_the_day: ['Meal of the day', 'The meal recommendation card on the Today screen.'],
  product_of_the_day: ['Product of the day', 'The snack recommendation card on the Today screen.'],
  food_ratings: ['Food ratings', 'The Ratings tab, with scores, shelves and scan-to-rate.'],
  meal_ideas: ['Meal ideas', 'The "Not sure what to eat?" list of healthy dishes.'],
};

const PICKS = { meal: 'Meal of the day', product: 'Product of the day' };

// ───────────── small helpers ─────────────

/** Builds an element. `props` are set as properties; `on*` become listeners; children may be text. */
function h(tag, props, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props || {})) {
    if (value == null || value === false) continue;
    if (key.startsWith('on')) el.addEventListener(key.slice(2).toLowerCase(), value);
    else if (key === 'class') el.className = value;
    else if (key in el) el[key] = value;
    else el.setAttribute(key, value);
  }
  for (const child of children.flat()) {
    if (child == null || child === false) continue;
    el.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return el;
}

const app = document.getElementById('app');
const dialog = document.getElementById('dialog');
const toastEl = document.getElementById('toast');

let toastTimer;
function toast(text) {
  toastEl.textContent = text;
  toastEl.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('show'), 2400);
}

const ymd = date => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
function addDays(day, n) {
  const d = new Date(`${day}T12:00:00`);
  d.setDate(d.getDate() + n);
  return ymd(d);
}
const dayLabel = day => new Date(`${day}T12:00:00`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
const when = iso => (iso ? new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : 'Never');
const foodName = f => (f.brand && !f.name.toLowerCase().startsWith(f.brand.toLowerCase()) ? `${f.brand} ${f.name}` : f.name);

// ───────────── session and API ─────────────

/** { token, user: { email, name, role, permissions } }, kept for this browser tab only. */
let session = null;
try {
  session = JSON.parse(sessionStorage.getItem(SESSION_KEY));
} catch {
  session = null;
}

function setSession(next) {
  session = next;
  if (next) sessionStorage.setItem(SESSION_KEY, JSON.stringify(next));
  else sessionStorage.removeItem(SESSION_KEY);
}

/** Whether the signed-in person's role allows something; buttons they cannot use are left out. */
const allowed = permission => !!session?.user.permissions.includes(permission);

async function send(method, path, body, withAuth) {
  const res = await fetch(API + path, {
    method,
    headers: {
      Accept: 'application/json',
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(withAuth && session ? { Authorization: `Bearer ${session.token}` } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => null);
  if (!res.ok) {
    const error = new Error(json?.error?.message || 'Something went wrong');
    error.status = res.status;
    error.details = json?.error?.details;
    throw error;
  }
  return json?.data;
}

/** A signed-in call. When the sign-in has run out, or the person was switched off, back to the sign-in page. */
async function api(method, path, body) {
  try {
    return await send(method, path, body, true);
  } catch (err) {
    if (err.status === 401) {
      setSession(null);
      showLogin('Your sign-in has ended. Sign in again.');
    }
    throw err;
  }
}

/** Field-by-field reasons when the server rejects a form, otherwise its message. */
const explain = err => (Array.isArray(err.details) && err.details.length ? err.details.map(d => `${d.path}: ${d.message}`).join('. ') : err.message);

// ───────────── sign-in ─────────────

let googleScript;
/** Loads Google's sign-in button code once, when it is first needed. */
function loadGoogle() {
  googleScript ??= new Promise((resolve, reject) => {
    const script = h('script', { src: 'https://accounts.google.com/gsi/client', async: true });
    script.onload = resolve;
    script.onerror = () => reject(new Error('Google sign-in could not be loaded'));
    document.head.append(script);
  });
  return googleScript;
}

/**
 * Two steps. First the organisation; then a username and password box, which every
 * organisation gets, and "Sign in with Google" under it for the organisation that has it.
 */
function showLogin(message) {
  const error = h('div', { class: message ? 'error' : 'error hidden' }, message);
  const fail = err => {
    error.textContent = err.message;
    error.classList.remove('hidden');
  };
  const card = h('div', { class: 'card login' });
  const head = [h('h1', null, 'Control panel'), error];

  function askOrganisation() {
    const org = h('input', { placeholder: 'Organisation', autocomplete: 'organization', required: true, autofocus: true });
    const button = h('button', { class: 'primary', type: 'submit' }, 'Continue');
    card.replaceChildren(
      ...head,
      h(
        'form',
        {
          class: 'form',
          onSubmit: async event => {
            event.preventDefault();
            error.classList.add('hidden');
            button.disabled = true;
            try {
              const name = org.value.trim();
              askCredentials(name, await send('POST', '/panel/auth/org', { org: name }, false));
            } catch (err) {
              fail(err);
              button.disabled = false;
            }
          },
        },
        h('label', null, 'Organisation', org),
        button,
      ),
    );
  }

  function askCredentials(org, options) {
    const username = h('input', { placeholder: 'Username', autocomplete: 'username', required: true });
    const password = h('input', { type: 'password', placeholder: 'Password', autocomplete: 'current-password', required: true });
    const button = h('button', { class: 'primary', type: 'submit' }, 'Sign in');
    const google = h('div', { class: 'google' });

    card.replaceChildren(
      ...head,
      h(
        'form',
        {
          class: 'form',
          onSubmit: async event => {
            event.preventDefault();
            error.classList.add('hidden');
            button.disabled = true;
            await send('POST', '/panel/auth/password', { org, username: username.value, password: password.value }, false).catch(fail);
            password.value = '';
            button.disabled = false;
          },
        },
        h('label', null, 'Username', username),
        h('label', null, 'Password', password),
        button,
      ),
      google,
      h('button', { class: 'link', type: 'button', onClick: askOrganisation }, 'Use another organisation'),
    );

    if (!options.googleClientId) return;
    loadGoogle()
      .then(() => {
        window.google.accounts.id.initialize({
          client_id: options.googleClientId,
          callback: async response => {
            error.classList.add('hidden');
            try {
              setSession(await send('POST', '/panel/auth/google', { org, idToken: response.credential }, false));
              start();
            } catch (err) {
              fail(err);
            }
          },
        });
        window.google.accounts.id.renderButton(google, { theme: 'outline', size: 'large', text: 'signin_with', width: 320 });
      })
      .catch(fail);
  }

  askOrganisation();
  app.replaceChildren(card);
}

// ───────────── shell ─────────────

// Each section, and what a person needs to see it. Picks and features are open to the whole team.
const TABS = {
  picks: ['Picks of the day', picksTab, null],
  catalogue: ['Product catalogue', catalogueTab, 'catalogue.view'],
  photos: ['Photos from users', photosTab, 'catalogue.view'],
  accounts: ['Users', accountsTab, 'accounts.view'],
  features: ['Features', featuresTab, null],
  properties: ['System properties', propertiesTab, 'settings.edit'],
  team: ['Team', teamTab, 'team.manage'],
  audit: ['Activity log', auditTab, 'audit.view'],
};

const ROLES = {
  owner: ['Owner', 'Everything, including who is on the team.'],
  admin: ['Admin', 'Everything except managing the team.'],
  editor: ['Editor', 'The product catalogue and the picks of the day.'],
  support: ['Support', 'Users: see activity, correct profiles, suspend and reactivate.'],
  viewer: ['Viewer', 'Can look at users and the catalogue, and change nothing.'],
};

async function start() {
  if (!session) return showLogin();
  try {
    // The role may have changed since this tab signed in.
    setSession({ ...session, user: await api('GET', '/panel/me') });
  } catch (err) {
    if (err.status !== 401) showLogin(err.message);
    return;
  }

  const main = h('main');
  const buttons = {};
  const open = key => {
    for (const [k, b] of Object.entries(buttons)) b.setAttribute('aria-selected', String(k === key));
    main.replaceChildren(h('p', { class: 'muted' }, 'Loading…'));
    TABS[key][1](main).catch(err => err.status !== 401 && main.replaceChildren(h('div', { class: 'error' }, err.message)));
  };
  for (const [key, [label, , needs]] of Object.entries(TABS)) {
    if (!needs || allowed(needs)) buttons[key] = h('button', { class: 'tab', role: 'tab', onClick: () => open(key) }, label);
  }

  app.replaceChildren(
    h(
      'header',
      { class: 'top' },
      h('h1', null, 'Control panel'),
      h('nav', { class: 'tabs', role: 'tablist' }, Object.values(buttons)),
      h('span', { class: 'muted small' }, `${session.user.email} · ${ROLES[session.user.role]?.[0] ?? session.user.role}`),
      h(
        'button',
        {
          onClick: () => {
            setSession(null);
            showLogin();
          },
        },
        'Sign out',
      ),
    ),
    main,
  );
  open('picks');
}

function openDialog(...children) {
  dialog.replaceChildren(...children);
  dialog.showModal();
}

const scorePill = rating => (rating ? h('span', { class: `pill score ${rating.grade}` }, rating.score.toFixed(1)) : h('span', { class: 'pill' }, 'Unrated'));
const thumb = food => (food.imageUrl ? h('img', { class: 'thumb', src: food.imageUrl, alt: '', loading: 'lazy' }) : h('div', { class: 'thumb' }));

// ───────────── picks of the day ─────────────

async function picksTab(main) {
  const from = ymd(new Date());
  const to = addDays(from, DAYS_SHOWN - 1);
  const picks = await api('GET', `/panel/picks?from=${from}&to=${to}`);
  const reload = () => picksTab(main);
  const canEdit = allowed('picks.edit');

  const cell = (kind, date) => {
    const pick = picks.find(p => p.kind === kind && p.date === date);
    if (!pick) {
      return h('td', null, h('span', { class: 'muted' }, 'Automatic pick '), canEdit && h('button', { class: 'link', onClick: () => choosePick(kind, date, reload) }, 'Choose'));
    }
    return h(
      'td',
      null,
      h('strong', null, foodName(pick)),
      pick.note ? h('div', { class: 'muted small' }, pick.note) : null,
      pick.videoUrl ? h('div', { class: 'muted small' }, h('a', { href: pick.videoUrl, target: '_blank', rel: 'noopener' }, 'Video')) : null,
      pick.buyUrl ? h('div', { class: 'muted small' }, h('a', { href: pick.buyUrl, target: '_blank', rel: 'noopener' }, 'Buy link')) : null,
      canEdit && h(
        'div',
        null,
        h('button', { class: 'link', onClick: () => choosePick(kind, date, reload, pick.note, pick.videoUrl, pick.buyUrl) }, 'Change'),
        h(
          'button',
          {
            class: 'link',
            onClick: async () => {
              await api('DELETE', `/panel/picks?kind=${kind}&date=${date}`);
              toast('Back to the automatic pick');
              reload();
            },
          },
          'Remove',
        ),
      ),
    );
  };

  const rows = Array.from({ length: DAYS_SHOWN }, (_, i) => addDays(from, i)).map(date =>
    h('tr', { class: date === from ? 'today' : '' }, h('td', null, date === from ? `Today, ${dayLabel(date)}` : dayLabel(date)), cell('meal', date), cell('product', date)),
  );

  main.replaceChildren(
    h(
      'section',
      { class: 'card' },
      h('h2', null, 'Picks of the day'),
      h(
        'p',
        { class: 'muted' },
        'What the app recommends on its Today screen. A day with nothing chosen gets an automatic pick: a well rated dish for the meal, a well rated packaged snack for the product.',
      ),
    ),
    h(
      'section',
      { class: 'card table-wrap' },
      h('table', null, h('thead', null, h('tr', null, h('th', null, 'Day'), h('th', null, PICKS.meal), h('th', null, PICKS.product))), h('tbody', null, rows)),
    ),
  );
}

/** Search the catalogue and schedule one food for a day. */
function choosePick(kind, date, done, note, videoUrl, buyUrl) {
  const results = h('tbody');
  const search = h('input', { type: 'search', placeholder: kind === 'meal' ? 'Search dishes, e.g. dal' : 'Search products, e.g. oats' });
  const noteInput = h('input', { placeholder: 'Optional line shown with it, e.g. High in protein', maxLength: 200, value: note || '' });
  // A recipe video for the meal. Left empty, the app offers a YouTube search for the dish instead.
  const videoInput = h('input', { type: 'url', placeholder: 'Optional YouTube link, e.g. https://youtu.be/…', maxLength: 300, value: videoUrl || '' });
  // Where to buy the product. Left empty, the app's "Buy now" searches the shops for it instead.
  const buyInput = h('input', { type: 'url', placeholder: 'Optional link to buy it, e.g. https://www.amazon.in/…', maxLength: 500, value: buyUrl || '' });
  const error = h('div', { class: 'error hidden' });

  async function find() {
    // Meals come from home foods and dishes; products from the packaged catalogue.
    const data = await api('GET', `/panel/foods?kind=${kind === 'meal' ? 'basic' : 'packaged'}&limit=20&search=${encodeURIComponent(search.value.trim())}`);
    results.replaceChildren(
      ...data.foods.map(food =>
        h(
          'tr',
          {
            class: 'pickable',
            onClick: async () => {
              try {
                await api('PUT', '/panel/picks', { kind, date, foodId: food.id, note: noteInput.value.trim() || null, videoUrl: videoInput.value.trim() || null, buyUrl: buyInput.value.trim() || null });
                dialog.close();
                toast(`${PICKS[kind]} set for ${dayLabel(date)}`);
                done();
              } catch (err) {
                error.textContent = explain(err);
                error.classList.remove('hidden');
              }
            },
          },
          h('td', null, thumb(food)),
          h('td', null, foodName(food)),
          h('td', null, scorePill(food.rating)),
        ),
      ),
    );
    if (!data.foods.length) results.replaceChildren(h('tr', null, h('td', { class: 'muted' }, 'Nothing found.')));
  }

  let timer;
  search.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(() => find().catch(() => {}), 250);
  });

  openDialog(
    h(
      'div',
      { class: 'form' },
      h('h2', null, `${PICKS[kind]} · ${dayLabel(date)}`),
      error,
      h('label', null, 'Note', noteInput),
      kind === 'meal' ? h('label', null, 'YouTube video', videoInput) : h('label', null, 'Where to buy it', buyInput),
      h('label', null, 'Find a food, then click it', search),
      h('div', { class: 'table-wrap' }, h('table', null, results)),
      h('div', { class: 'row' }, h('button', { onClick: () => dialog.close() }, 'Cancel')),
    ),
  );
  find().catch(() => {});
}

// ───────────── catalogue ─────────────

async function catalogueTab(main, state = { search: '', kind: 'all', offset: 0 }) {
  const data = await api('GET', `/panel/foods?kind=${state.kind}&limit=${PAGE_SIZE}&offset=${state.offset}&search=${encodeURIComponent(state.search)}`);
  const reload = (changes = {}) => catalogueTab(main, { ...state, ...changes });
  const canEdit = allowed('catalogue.edit');

  const search = h('input', { type: 'search', class: 'grow', placeholder: 'Search by name, brand or barcode', value: state.search });
  search.addEventListener('keydown', event => event.key === 'Enter' && reload({ search: search.value.trim(), offset: 0 }));
  const kind = h(
    'select',
    { class: 'grow', onChange: () => reload({ kind: kind.value, offset: 0 }) },
    h('option', { value: 'all' }, 'Everything'),
    h('option', { value: 'packaged' }, 'Packaged products'),
    h('option', { value: 'basic' }, 'Home foods and dishes'),
  );
  kind.value = state.kind;

  const rows = data.foods.map(food =>
    h(
      'tr',
      null,
      h('td', null, thumb(food)),
      h('td', null, h('strong', null, food.name), h('div', { class: 'muted small' }, [food.brand, food.barcode].filter(Boolean).join(' · ') || 'Home food')),
      h('td', null, food.category ? SHELVES[food.category] : '–'),
      h('td', null, scorePill(food.rating)),
      h('td', null, h('span', { class: food.isVerified ? 'pill ok' : 'pill' }, food.isVerified ? 'Checked' : 'Not checked')),
      canEdit && h(
        'td',
        null,
        h('button', { class: 'link', onClick: () => editFood(food, () => reload()) }, 'Edit'),
        h(
          'button',
          {
            class: 'link',
            onClick: async () => {
              if (!confirm(`Delete "${foodName(food)}" from the catalogue? Meals already logged keep their numbers.`)) return;
              await api('DELETE', `/panel/foods/${food.id}`).then(() => toast('Deleted'), err => toast(err.message));
              reload();
            },
          },
          'Delete',
        ),
      ),
    ),
  );

  main.replaceChildren(
    h(
      'section',
      { class: 'card form' },
      h('h2', null, 'Product catalogue'),
      h('p', { class: 'muted' }, 'The foods everyone can search, scan and log. Only this page adds to or changes it.'),
      h(
        'div',
        { class: 'row' },
        search,
        kind,
        canEdit && h('button', { onClick: () => importFood(() => reload({ offset: 0 })) }, 'Import by barcode'),
        canEdit && h('button', { class: 'primary', onClick: () => editFood(null, () => reload({ offset: 0 })) }, 'Add a product'),
      ),
    ),
    h(
      'section',
      { class: 'card table-wrap' },
      h(
        'table',
        null,
        h('thead', null, h('tr', null, h('th'), h('th', null, 'Food'), h('th', null, 'Shelf'), h('th', null, 'Score'), h('th', null, 'Status'), h('th'))),
        h('tbody', null, rows.length ? rows : h('tr', null, h('td', { class: 'muted', colSpan: 6 }, 'Nothing found.'))),
      ),
      h(
        'div',
        { class: 'row' },
        h('span', { class: 'muted small grow' }, `${data.total.toLocaleString('en-IN')} foods · showing ${data.total ? state.offset + 1 : 0} to ${state.offset + data.foods.length}`),
        h('button', { disabled: state.offset === 0, onClick: () => reload({ offset: Math.max(0, state.offset - PAGE_SIZE) }) }, 'Previous'),
        h('button', { disabled: state.offset + PAGE_SIZE >= data.total, onClick: () => reload({ offset: state.offset + PAGE_SIZE }) }, 'Next'),
      ),
    ),
  );
}

function importFood(done) {
  const barcode = h('input', { inputMode: 'numeric', placeholder: 'e.g. 8901058000290' });
  const error = h('div', { class: 'error hidden' });
  openDialog(
    h(
      'form',
      {
        class: 'form',
        onSubmit: async event => {
          event.preventDefault();
          try {
            const food = await api('POST', '/panel/foods/import', { barcode: barcode.value.replace(/\s/g, '') });
            // Straight into the form, so the numbers can be checked against the pack.
            editFood(food, done);
            done();
          } catch (err) {
            error.textContent = explain(err);
            error.classList.remove('hidden');
          }
        },
      },
      h('h2', null, 'Import by barcode'),
      h('p', { class: 'muted' }, 'Fetches the product from Open Food Facts. Check its values against the pack afterwards.'),
      error,
      h('label', null, 'Barcode', barcode),
      h('div', { class: 'row' }, h('button', { class: 'primary', type: 'submit' }, 'Import'), h('button', { type: 'button', onClick: () => dialog.close() }, 'Cancel')),
    ),
  );
}

/** The add / edit form. Empty optional fields are saved as "not known". */
function editFood(food, done) {
  const f = food || { servingQty: 1, servingUnit: 'serving', isBeverage: false };
  const text = (key, props) => h('input', { value: f[key] ?? '', ...props });
  const number = key => h('input', { type: 'number', step: 'any', min: 0, value: f[key] ?? '' });
  const select = (key, options) => {
    const el = h('select', null, h('option', { value: '' }, '–'), Object.entries(options).map(([value, label]) => h('option', { value }, label)));
    el.value = f[key] ?? '';
    return el;
  };

  const fields = {
    name: text('name', { required: true }),
    brand: text('brand'),
    barcode: text('barcode', { inputMode: 'numeric' }),
    imageUrl: text('imageUrl', { type: 'url', placeholder: 'https://…' }),
    servingQty: number('servingQty'),
    servingUnit: text('servingUnit', { required: true }),
    servingGrams: number('servingGrams'),
    caloriesKcal: number('caloriesKcal'),
    proteinG: number('proteinG'),
    carbsG: number('carbsG'),
    sugarG: number('sugarG'),
    fatG: number('fatG'),
    saturatedFatG: number('saturatedFatG'),
    fiberG: number('fiberG'),
    sodiumMg: number('sodiumMg'),
    fruitVegPct: number('fruitVegPct'),
    category: select('category', SHELVES),
    novaGroup: select('novaGroup', { 1: '1 · Unprocessed', 2: '2 · Cooking ingredient', 3: '3 · Processed', 4: '4 · Ultra-processed' }),
    nutriGrade: select('nutriGrade', { A: 'A', B: 'B', C: 'C', D: 'D', E: 'E' }),
    dietType: select('dietType', { vegan: 'Vegan', veg: 'Vegetarian', egg: 'Contains egg', nonveg: 'Non-vegetarian' }),
    ingredients: h('textarea', { rows: 3, value: f.ingredients ?? '' }),
    additives: text('additives', { placeholder: 'E150d, E338', value: (f.additives || []).join(', ') }),
    mealTypes: text('mealTypes', { placeholder: 'breakfast, snack', value: (f.mealTypes || []).join(', ') }),
  };
  const isBeverage = h('input', { type: 'checkbox', checked: !!f.isBeverage });
  const error = h('div', { class: 'error hidden' });

  const NUMBERS = ['servingQty', 'servingGrams', 'caloriesKcal', 'proteinG', 'carbsG', 'sugarG', 'fatG', 'saturatedFatG', 'fiberG', 'sodiumMg', 'fruitVegPct', 'novaGroup'];
  const LISTS = ['additives', 'mealTypes'];
  // The server fills these in when they are left out of a new food, and rejects "not known" for them.
  const REQUIRED_NUMBERS = ['servingQty', 'caloriesKcal', 'proteinG', 'carbsG', 'fatG'];

  function read() {
    const body = { isBeverage: isBeverage.checked };
    for (const [key, el] of Object.entries(fields)) {
      const raw = el.value.trim();
      if (LISTS.includes(key)) body[key] = raw ? raw.split(',').map(s => s.trim()).filter(Boolean) : null;
      else if (NUMBERS.includes(key)) body[key] = raw === '' ? null : Number(raw);
      else body[key] = raw === '' ? null : raw;
    }
    for (const key of REQUIRED_NUMBERS) if (body[key] === null) delete body[key];
    return body;
  }

  const field = (label, key) => h('label', null, label, fields[key]);

  openDialog(
    h(
      'form',
      {
        class: 'form',
        onSubmit: async event => {
          event.preventDefault();
          try {
            if (food) await api('PATCH', `/panel/foods/${food.id}`, read());
            else await api('POST', '/panel/foods', read());
            dialog.close();
            toast(food ? 'Saved' : 'Added to the catalogue');
            done();
          } catch (err) {
            error.textContent = explain(err);
            error.classList.remove('hidden');
          }
        },
      },
      h('h2', null, food ? `Edit ${foodName(food)}` : 'Add a product'),
      h('p', { class: 'muted small' }, 'Nutrients are for one serving. Leave a field empty when the pack does not say. A rating needs the serving weight, saturated fat, sugar and sodium.'),
      error,
      h('div', { class: 'grid' }, field('Name', 'name'), field('Brand', 'brand'), field('Barcode', 'barcode'), field('Photo address', 'imageUrl')),
      h('div', { class: 'grid' }, field('Serving amount', 'servingQty'), field('Serving unit', 'servingUnit'), field('Serving weight (g or ml)', 'servingGrams')),
      h(
        'div',
        { class: 'grid' },
        field('Energy (kcal)', 'caloriesKcal'),
        field('Protein (g)', 'proteinG'),
        field('Carbs (g)', 'carbsG'),
        field('Sugar (g)', 'sugarG'),
        field('Fat (g)', 'fatG'),
        field('Saturated fat (g)', 'saturatedFatG'),
        field('Fibre (g)', 'fiberG'),
        field('Sodium (mg)', 'sodiumMg'),
      ),
      h(
        'div',
        { class: 'grid' },
        field('Shelf', 'category'),
        field('Processing (NOVA)', 'novaGroup'),
        field('Official Nutri-Score', 'nutriGrade'),
        field('Fruit, veg and pulses (%)', 'fruitVegPct'),
        field('Diet', 'dietType'),
        field('Meal idea for', 'mealTypes'),
      ),
      h('label', { class: 'check' }, isBeverage, 'This is a drink (rated on a stricter scale)'),
      field('Ingredients', 'ingredients'),
      field('Additives (E-numbers, comma-separated; empty = not known)', 'additives'),
      h('div', { class: 'row' }, h('button', { class: 'primary', type: 'submit' }, 'Save'), h('button', { type: 'button', onClick: () => dialog.close() }, 'Cancel')),
    ),
  );
}

// ───────────── users ─────────────

const stamp = iso => (iso ? new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '');

async function accountsTab(main, searchText = '') {
  const users = await api('GET', `/panel/users?limit=100&search=${encodeURIComponent(searchText)}`);
  const reload = () => accountsTab(main, searchText);
  const search = h('input', { type: 'search', placeholder: 'Search by email, phone or name, then press Enter', value: searchText });
  search.addEventListener('keydown', event => event.key === 'Enter' && accountsTab(main, search.value.trim()));

  const rows = users.map(user => {
    const suspended = user.status === 'suspended';
    return h(
      'tr',
      null,
      h('td', null, h('strong', null, user.fullName || 'No name yet'), h('div', { class: 'muted small' }, [user.email, user.phone].filter(Boolean).join(' · '))),
      h(
        'td',
        null,
        h('span', { class: suspended ? 'pill bad' : 'pill ok' }, suspended ? `Suspended by ${user.suspendedBy === 'admin' ? 'the team' : 'the user'}` : user.onboarded ? 'Active' : 'Signed up'),
        suspended && user.suspensionReason ? h('div', { class: 'muted small' }, user.suspensionReason) : null,
      ),
      h('td', { class: 'small' }, when(user.createdAt)),
      h('td', { class: 'small' }, when(user.lastLoginAt)),
      h('td', null, h('button', { onClick: () => openUser(user.id, reload) }, 'Open')),
    );
  });

  main.replaceChildren(
    h('section', { class: 'card form' }, h('h2', null, 'Users'), h('p', { class: 'muted' }, 'Everyone who has signed in to the app, newest first. Open one to see what they have done or to fix their profile.'), search),
    h(
      'section',
      { class: 'card table-wrap' },
      h(
        'table',
        null,
        h('thead', null, h('tr', null, h('th', null, 'User'), h('th', null, 'Status'), h('th', null, 'Joined'), h('th', null, 'Last sign-in'), h('th'))),
        h('tbody', null, rows.length ? rows : h('tr', null, h('td', { class: 'muted', colSpan: 5 }, 'Nobody found.'))),
      ),
    ),
  );
}

const PROFILE_CHOICES = {
  sex: { male: 'Male', female: 'Female', other: 'Other' },
  activityLevel: { sedentary: 'Mostly sitting', light: 'Lightly active', moderate: 'Moderately active', active: 'Very active', very_active: 'Athlete' },
  dietPreference: { no_preference: 'No preference', vegetarian: 'Vegetarian', eggetarian: 'Vegetarian + eggs', vegan: 'Vegan', non_vegetarian: 'Non-vegetarian' },
  unitSystem: { metric: 'Metric', imperial: 'Imperial' },
};

/** One user: who they are, a form to correct their profile, their phones and their recent activity. */
async function openUser(id, done) {
  const { user, profile, goal, devices, activity } = await api('GET', `/panel/users/${id}`);
  const canEdit = allowed('accounts.edit');
  const suspended = profile?.status === 'suspended';
  const error = h('div', { class: 'error hidden' });
  const fail = err => {
    error.textContent = explain(err);
    error.classList.remove('hidden');
  };

  const p = profile || {};
  const choice = key => {
    const el = h('select', { disabled: !canEdit }, h('option', { value: '' }, '–'), Object.entries(PROFILE_CHOICES[key]).map(([value, label]) => h('option', { value }, label)));
    el.value = p[key] ?? '';
    return el;
  };
  const fields = {
    fullName: h('input', { value: p.fullName ?? '', disabled: !canEdit }),
    dateOfBirth: h('input', { type: 'date', value: p.dateOfBirth ?? '', disabled: !canEdit }),
    heightCm: h('input', { type: 'number', step: 'any', value: p.heightCm ?? '', disabled: !canEdit }),
    timezone: h('input', { value: p.timezone ?? '', disabled: !canEdit }),
    sex: choice('sex'),
    activityLevel: choice('activityLevel'),
    dietPreference: choice('dietPreference'),
    unitSystem: choice('unitSystem'),
  };
  const field = (label, key) => h('label', null, label, fields[key]);

  /** Only what was changed is sent, so an untouched empty field is not rejected. */
  function changes() {
    const body = {};
    for (const [key, el] of Object.entries(fields)) {
      const value = el.value.trim();
      if (value === String(p[key] ?? '') || value === '') continue;
      body[key] = key === 'heightCm' ? Number(value) : value;
    }
    return body;
  }

  const after = text => {
    dialog.close();
    toast(text);
    done();
  };

  openDialog(
    h(
      'div',
      { class: 'form' },
      h('h2', null, p.fullName || user.email || user.phone || 'User'),
      h(
        'p',
        { class: 'muted small' },
        [user.email, user.phone, user.google ? 'Google linked' : null, `joined ${when(user.createdAt)}`, `last sign-in ${when(user.lastLoginAt)}`].filter(Boolean).join(' · '),
      ),
      suspended ? h('div', { class: 'error' }, `Suspended by ${p.suspendedBy === 'admin' ? 'the team' : 'the user'}${p.suspensionReason ? `: ${p.suspensionReason}` : ''}`) : null,
      error,

      h('h2', null, 'Profile'),
      profile
        ? h(
            'div',
            { class: 'grid' },
            field('Name', 'fullName'),
            field('Date of birth', 'dateOfBirth'),
            field('Sex', 'sex'),
            field('Height (cm)', 'heightCm'),
            field('Activity', 'activityLevel'),
            field('Diet', 'dietPreference'),
            field('Units', 'unitSystem'),
            field('Timezone', 'timezone'),
          )
        : h('p', { class: 'muted' }, 'No profile yet.'),
      goal ? h('p', { class: 'muted small' }, `Goal: ${goal.goalType === 'bulk' ? 'bulk up' : `${goal.goalType} weight`} · ${goal.caloriesKcal} kcal · ${goal.proteinG} g protein a day`) : null,

      h(
        'div',
        { class: 'row' },
        canEdit && profile
          ? h(
              'button',
              {
                class: 'primary',
                onClick: async () => {
                  const body = changes();
                  if (!Object.keys(body).length) return toast('Nothing was changed');
                  await api('PATCH', `/panel/users/${id}/profile`, body).then(() => after('Profile saved'), fail);
                },
              },
              'Save profile',
            )
          : null,
        canEdit && profile && !suspended
          ? h(
              'button',
              {
                class: 'danger',
                onClick: async () => {
                  const reason = prompt('Suspend this user? They are signed out everywhere and cannot sign back in.\n\nReason (optional):');
                  if (reason === null) return;
                  await api('POST', `/panel/users/${id}/suspend`, reason.trim() ? { reason: reason.trim() } : {}).then(() => after('User suspended'), fail);
                },
              },
              'Suspend',
            )
          : null,
        canEdit && suspended ? h('button', { onClick: () => api('POST', `/panel/users/${id}/reactivate`, {}).then(() => after('User reactivated'), fail) }, 'Reactivate') : null,
        h('button', { onClick: () => dialog.close() }, 'Close'),
      ),

      h('h2', null, 'Signed in on'),
      devices.length
        ? h(
            'table',
            null,
            h(
              'tbody',
              null,
              devices.map(d => h('tr', null, h('td', null, [d.platform, d.deviceModel, d.appVersion && `app ${d.appVersion}`].filter(Boolean).join(' · ') || 'Unknown device'), h('td', { class: 'small muted' }, `${d.method} · last used ${stamp(d.lastUsedAt)}`))),
            ),
          )
        : h('p', { class: 'muted' }, 'Not signed in anywhere.'),

      h('h2', null, 'Recent activity'),
      activity.length
        ? h('table', null, h('tbody', null, activity.map(a => h('tr', null, h('td', { class: 'small muted' }, stamp(a.at)), h('td', null, h('span', { class: 'pill' }, a.kind)), h('td', null, a.text)))))
        : h('p', { class: 'muted' }, 'Nothing logged yet.'),
    ),
  );
}

// ───────────── features ─────────────

async function featuresTab(main) {
  const features = await api('GET', '/panel/features');
  const canEdit = allowed('features.edit');
  const rows = Object.entries(FEATURES).map(([key, [label, hint]]) => {
    const box = h('input', {
      type: 'checkbox',
      checked: !!features[key],
      disabled: !canEdit,
      onChange: async () => {
        try {
          await api('PUT', `/panel/features/${key}`, { enabled: box.checked });
          toast(`${label} switched ${box.checked ? 'on' : 'off'}`);
        } catch (err) {
          box.checked = !box.checked;
          toast(err.message);
        }
      },
    });
    return h('tr', null, h('td', null, h('strong', null, label), h('div', { class: 'muted small' }, hint)), h('td', null, h('label', { class: 'check' }, box, 'On')));
  });

  main.replaceChildren(
    h('section', { class: 'card' }, h('h2', null, 'Features'), h('p', { class: 'muted' }, 'Switch parts of the app on or off for everyone. The app picks a change up within a few minutes.')),
    h('section', { class: 'card table-wrap' }, h('table', null, h('tbody', null, rows))),
  );
}

// ───────────── system properties ─────────────

/**
 * Server settings kept in the database. A row is for one environment or for all of them; on a
 * server, the active row for its own environment counts first, then the one for all, then .env.
 */
async function propertiesTab(main) {
  const data = await api('GET', '/panel/properties');
  const here = data.environment;
  const save = async body => {
    try {
      await api('PUT', '/panel/properties', body);
      toast(`${body.key} saved for ${body.environment}`);
    } catch (err) {
      toast(explain(err));
    }
    propertiesTab(main);
  };
  const remove = async row => {
    if (!confirm(`Remove ${row.key} for ${row.environment}? The next setting in line is used instead.`)) return;
    await api('DELETE', `/panel/properties/${row.id}`).then(() => toast('Removed'), err => toast(err.message));
    propertiesTab(main);
  };

  const rows = data.properties.map(prop => {
    const mine = prop.rows.find(r => r.environment === here && r.active);
    const all = prop.rows.find(r => r.environment === 'all' && r.active);
    const source = mine ? `set for ${here}` : all ? 'set for all' : 'default';

    const set = prop.rows.map(row =>
      h(
        'div',
        { class: 'row small' },
        h('span', { class: row.active ? 'pill ok' : 'pill' }, row.environment),
        h('code', { class: 'grow' }, row.value === '' ? '(empty)' : row.value),
        h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: row.active, onChange: event => save({ key: row.key, environment: row.environment, value: row.value, active: event.target.checked, note: row.note }) }), 'Active'),
        h('button', { class: 'danger', onClick: () => remove(row) }, 'Remove'),
      ),
    );

    const environment = h('input', { value: here, size: 11, 'aria-label': 'Environment', placeholder: 'all' });
    const value = h('input', { class: 'grow', value: prop.value, 'aria-label': `Value of ${prop.key}` });
    const form = h(
      'form',
      {
        class: 'row',
        onSubmit: event => {
          event.preventDefault();
          save({ key: prop.key, environment: environment.value.trim() || 'all', value: value.value, active: true });
        },
      },
      environment,
      value,
      h('button', { type: 'submit' }, 'Save'),
    );

    return h(
      'tr',
      null,
      h('td', null, h('strong', null, prop.key), h('div', { class: 'muted small' }, `${prop.group}: ${prop.hint}`)),
      h('td', null, h('code', null, prop.value === '' ? '(empty)' : prop.value), h('div', { class: 'muted small' }, source), prop.defaultValue !== prop.value ? h('div', { class: 'muted small' }, `Default: ${prop.defaultValue || '(empty)'}`) : null),
      h('td', null, set, form),
    );
  });

  main.replaceChildren(
    h(
      'section',
      { class: 'card' },
      h('h2', null, 'System properties'),
      h(
        'p',
        { class: 'muted' },
        `Server settings that change without a new deploy. This server is "${here}": its own active row counts first, then the one for "all", then the default. A change reaches every server within half a minute. API keys stay in .env and are not shown here.`,
      ),
    ),
    h('section', { class: 'card table-wrap' }, h('table', null, h('thead', null, h('tr', null, h('th', null, 'Setting'), h('th', null, 'In use here'), h('th', null, 'Rows'))), h('tbody', null, rows))),
    data.unknown.length
      ? h('section', { class: 'card' }, h('h2', null, 'Rows the server does not use'), data.unknown.map(row => h('div', { class: 'row small' }, h('code', { class: 'grow' }, `${row.key} (${row.environment}) = ${row.value}`), h('button', { class: 'danger', onClick: () => remove(row) }, 'Remove'))))
      : null,
  );
}

// ───────────── photos from users ─────────────

const PHOTO_STATES = { pending: 'Waiting', approved: 'Approved', rejected: 'Rejected' };

/** Photos users sent in for foods that have none. Nothing shows in the app until one is approved here. */
async function photosTab(main, state = { status: 'pending', offset: 0 }) {
  const data = await api('GET', `/panel/photos?status=${state.status}&limit=${PAGE_SIZE}&offset=${state.offset}`);
  const reload = (changes = {}) => photosTab(main, { ...state, ...changes });
  const canEdit = allowed('catalogue.edit');

  const decide = (photo, approve) => async event => {
    const name = [photo.brand, photo.foodName].filter(Boolean).join(' ');
    if (!approve && !confirm(`Reject this photo of "${name}"? It will be deleted.`)) return;
    event.target.disabled = true;
    try {
      await api('POST', `/panel/photos/${photo.id}/${approve ? 'approve' : 'reject'}`);
      toast(approve ? `Approved. It is now the picture of ${name} in the app.` : 'Rejected and deleted.');
    } catch (err) {
      toast(err.message);
    }
    reload();
  };

  const cards = data.photos.map(photo =>
    h(
      'article',
      { class: 'photo-card' },
      photo.imageUrl
        ? h('a', { href: photo.imageUrl, target: '_blank', rel: 'noopener' }, h('img', { class: 'photo-big', src: photo.imageUrl, alt: `Photo sent in for ${photo.foodName}`, loading: 'lazy' }))
        : h('div', { class: 'photo-big muted' }, 'The file is gone'),
      h(
        'div',
        { class: 'photo-text' },
        h('strong', null, photo.foodName),
        h('div', { class: 'muted small' }, [photo.brand, photo.barcode].filter(Boolean).join(' · ') || 'No brand or barcode'),
        h('div', { class: 'muted small' }, `Sent by ${photo.username ? '@' + photo.username : photo.email || 'a user'} · their photo count: ${photo.sentByUser}`),
        h('div', { class: 'muted small' }, new Date(photo.createdAt).toLocaleString()),
        photo.status === 'pending' && photo.currentImageUrl && h('div', { class: 'small' }, 'This food has a picture already; approving replaces it.'),
        photo.status === 'pending'
          ? canEdit &&
              h(
                'div',
                { class: 'row' },
                h('button', { class: 'primary', onClick: decide(photo, true) }, 'Approve'),
                h('button', { onClick: decide(photo, false) }, 'Reject'),
              )
          : h('span', { class: photo.status === 'approved' ? 'pill ok' : 'pill' }, PHOTO_STATES[photo.status]),
      ),
    ),
  );

  const status = h(
    'select',
    { onChange: () => reload({ status: status.value, offset: 0 }) },
    Object.entries(PHOTO_STATES).map(([value, label]) => h('option', { value }, label)),
  );
  status.value = state.status;

  main.replaceChildren(
    h(
      'section',
      { class: 'card form' },
      h('h2', null, 'Photos from users'),
      h(
        'p',
        { class: 'muted' },
        'Photos people sent in for foods that have none. A photo shows in the app only after it is approved here; a rejected one is deleted. Approve a clear photo of the front of the right pack.',
      ),
      h('div', { class: 'row' }, status, h('span', { class: 'muted' }, `${data.total} ${PHOTO_STATES[state.status].toLowerCase()}`)),
    ),
    data.photos.length ? h('section', { class: 'photo-grid' }, cards) : h('section', { class: 'card' }, h('p', { class: 'muted' }, state.status === 'pending' ? 'No photos are waiting.' : 'Nothing here.')),
    data.total > PAGE_SIZE &&
      h(
        'div',
        { class: 'row' },
        h('button', { disabled: state.offset === 0, onClick: () => reload({ offset: Math.max(0, state.offset - PAGE_SIZE) }) }, 'Previous'),
        h('span', { class: 'muted small' }, `${state.offset + 1} to ${Math.min(state.offset + PAGE_SIZE, data.total)} of ${data.total}`),
        h('button', { disabled: state.offset + PAGE_SIZE >= data.total, onClick: () => reload({ offset: state.offset + PAGE_SIZE }) }, 'Next'),
      ),
  );
}

// ───────────── team ─────────────

async function teamTab(main) {
  const [team, settings] = await Promise.all([api('GET', '/panel/team'), api('GET', '/panel/settings/org')]);
  const orgInput = h('input', { class: 'grow', value: settings.org ?? '', required: true, minLength: 3, maxLength: 100, autocomplete: 'off' });
  const reload = () => teamTab(main);
  const roleSelect = value => {
    const el = h('select', null, Object.entries(ROLES).map(([role, [label]]) => h('option', { value: role }, label)));
    el.value = value;
    return el;
  };

  const email = h('input', { type: 'email', class: 'grow', placeholder: 'Their Google address', required: true });
  const name = h('input', { class: 'grow', placeholder: 'Name (optional)' });
  const role = roleSelect('viewer');
  role.className = 'grow';

  const rows = team.map(member => {
    const select = roleSelect(member.role);
    select.addEventListener('change', async () => {
      await api('PATCH', `/panel/team/${member.id}`, { role: select.value }).then(() => toast('Role changed'), err => toast(err.message));
      reload();
    });
    return h(
      'tr',
      null,
      h('td', null, h('strong', null, member.name || member.email), member.name ? h('div', { class: 'muted small' }, member.email) : null),
      h('td', null, select),
      h('td', null, h('span', { class: member.isActive ? 'pill ok' : 'pill bad' }, member.isActive ? 'Active' : 'Switched off')),
      h('td', { class: 'small' }, when(member.lastLoginAt)),
      h(
        'td',
        null,
        h(
          'button',
          {
            class: member.isActive ? 'danger' : '',
            onClick: async () => {
              await api('PATCH', `/panel/team/${member.id}`, { isActive: !member.isActive }).then(() => toast(member.isActive ? 'Access switched off' : 'Access switched on'), err => toast(err.message));
              reload();
            },
          },
          member.isActive ? 'Switch off' : 'Switch on',
        ),
      ),
    );
  });

  main.replaceChildren(
    h(
      'section',
      { class: 'card form' },
      h('h2', null, 'Team'),
      h('p', { class: 'muted' }, 'Who can sign in to this control panel, and what they can do. Someone can sign in with Google only after they are added here.'),
      h(
        'form',
        {
          class: 'row',
          onSubmit: async event => {
            event.preventDefault();
            await api('POST', '/panel/team', { email: email.value.trim(), name: name.value.trim() || null, role: role.value }).then(() => toast('Added to the team'), err => toast(explain(err)));
            reload();
          },
        },
        email,
        name,
        role,
        h('button', { class: 'primary', type: 'submit' }, 'Add to the team'),
      ),
    ),
    h(
      'section',
      { class: 'card table-wrap' },
      h('table', null, h('thead', null, h('tr', null, h('th', null, 'Person'), h('th', null, 'Role'), h('th', null, 'Access'), h('th', null, 'Last sign-in'), h('th'))), h('tbody', null, rows)),
    ),
    h(
      'section',
      { class: 'card form' },
      h('h2', null, 'Organisation word'),
      h('p', { class: 'muted' }, 'What has to be typed as the organisation before the sign-in page offers Google. Tell the team before you change it.'),
      h(
        'form',
        {
          class: 'row',
          onSubmit: async event => {
            event.preventDefault();
            await api('PUT', '/panel/settings/org', { org: orgInput.value.trim() }).then(() => toast('Organisation word changed'), err => toast(explain(err)));
          },
        },
        orgInput,
        h('button', { type: 'submit' }, 'Change'),
      ),
    ),
    h(
      'section',
      { class: 'card' },
      h('h2', null, 'What each role can do'),
      h('table', null, h('tbody', null, Object.values(ROLES).map(([label, hint]) => h('tr', null, h('td', null, h('strong', null, label)), h('td', { class: 'muted' }, hint))))),
    ),
  );
}

// ───────────── activity log ─────────────

async function auditTab(main, offset = 0) {
  const LOG_PAGE = 50;
  const entries = await api('GET', `/panel/audit?limit=${LOG_PAGE}&offset=${offset}`);
  const rows = entries.map(e =>
    h(
      'tr',
      null,
      h('td', { class: 'small muted' }, stamp(e.createdAt)),
      h('td', null, e.actor || 'Unknown'),
      h('td', null, h('span', { class: e.action === 'login_refused' || e.action === 'decoy_login_attempt' ? 'pill bad' : 'pill' }, e.action.replace(/[._]/g, ' '))),
      h('td', { class: 'small' }, [e.target, e.detail ? JSON.stringify(e.detail) : null].filter(Boolean).join(' · ')),
      h('td', { class: 'small muted' }, e.ip || ''),
    ),
  );
  main.replaceChildren(
    h('section', { class: 'card' }, h('h2', null, 'Activity log'), h('p', { class: 'muted' }, 'Everything done in the control panel, and every attempt to sign in to it, newest first.')),
    h(
      'section',
      { class: 'card table-wrap' },
      h(
        'table',
        null,
        h('thead', null, h('tr', null, h('th', null, 'When'), h('th', null, 'Who'), h('th', null, 'What'), h('th', null, 'Details'), h('th', null, 'From'))),
        h('tbody', null, rows.length ? rows : h('tr', null, h('td', { class: 'muted', colSpan: 5 }, 'Nothing yet.'))),
      ),
      h(
        'div',
        { class: 'row' },
        h('span', { class: 'grow' }),
        h('button', { disabled: offset === 0, onClick: () => auditTab(main, Math.max(0, offset - LOG_PAGE)) }, 'Newer'),
        h('button', { disabled: entries.length < LOG_PAGE, onClick: () => auditTab(main, offset + LOG_PAGE) }, 'Older'),
      ),
    ),
  );
}

start();
