import { Server } from 'node-osc';

const FLASK_URL = 'http://127.0.0.1:5000';
let nameToId = {};
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Dont start osc bridge until flask is running
async function waitForFlask(retries = 30, delayMs = 500) {
  for (let i = 0; i < retries; i++) {
    try {
      await fetch('http://127.0.0.1:5000/');
      return true;
    } catch {
      await sleep(delayMs);
    }
  }
  return false;
}

if (!(await waitForFlask())) {
  console.error('Flask never came up');
  process.exit(1);
}

// Load existing controllers from Flask on startup
async function loadControllers() {
  const res = await fetch(`${FLASK_URL}/getControllers`);
  const data = await res.json();
  data.controllers.forEach(ctrl => {
    nameToId[ctrl.name.toLowerCase()] = ctrl.id;
  });
  console.log('Loaded controllers:', nameToId);
}

await loadControllers();

const oscServer = new Server(XXXX, '0.0.0.0', () => {
  console.log('OSC bridge listening on port XXXX...');
  console.log('=== Rasberry PI GPIO pin 4 is blocked by watchdog circuit ===')
});

const routes = new Map([
  // Controller management
  ['/create',      (v) => createController(v[0], v[1], v[2], v[3], v[4])],
  ['/remove',      (v) => removeController(v[0])],      // v[0] = name
  ['/all/remove',  ()  => removeAllControllers()],
  ['/reload',      ()  => loadControllers()],           // reload if one was added via the web page
  ['/all/show',    ()  => showAll()],                   // print all active winches and pins

  // Individual winch movement (v[0] = name)
  ['/lift/on',        (v) => lift(v[0], 'on')],
  ['/lift/off',       (v) => lift(v[0], 'off')],
  ['/lower/on',       (v) => lower(v[0], 'on')],
  ['/lower/off',      (v) => lower(v[0], 'off')],
  ['/hingeUp/on',     (v) => hinge_up(v[0], 'on')],
  ['/hingeUp/off',    (v) => hinge_up(v[0], 'off')],
  ['/hingeDown/on',   (v) => hinge_down(v[0], 'on')],
  ['/hingeDown/off',  (v) => hinge_down(v[0], 'off')],
  ['/eStop',          (v) => e_stop(v[0])],             // v[0] = name, or 'all'

  // Master: all winches at once
  ['/all/lift/on',        () => masterMove('upOn')],
  ['/all/lift/off',       () => masterMove('upOff')],
  ['/all/lower/on',       () => masterMove('downOn')],
  ['/all/lower/off',      () => masterMove('downOff')],
  ['/all/hingeUp/on',     () => masterMove('hingeUp')],
  ['/all/hingeUp/off',    () => masterMove('hingeUpOff')],
  ['/all/hingeDown/on',   () => masterMove('hingeDown')],
  ['/all/hingeDown/off',  () => masterMove('hingeDownOff')],
  ['/all/eStop',          () => masterEStop()],

  // Animations
  ['/up_down', (v) => up_down(v[0], v[1], v[2])],
  ['/stop/up_down', (v) => stop_up_down(v[0])]
]);

oscServer.on('message', async ([address, ...values]) => {
  console.log('OSC received:', address, values);
  const handler = routes.get(address);

  if (!handler) {
    console.log('Unhandled OSC address:', address, values);
    return;
  }

  try {
    await handler(values);
  } catch (err) {
    console.error(`Error handling ${address}:`, err);
  }
});

// FLASK calling function 
async function callFlask(path) {
  try {
    const res = await fetch(`${FLASK_URL}${path}`);
    return await res.text();
  } catch (err) {
    console.error('Flask request failed:', path, err.cause?.code ?? err.message);
    return null;
  }
}

// Look up controller id from name
function getId(name) {
  if (!name) {
    console.warn('getId called with no name');
    return null;
  }
  const id = nameToId[name.toLowerCase()];
  if (!id){
    console.warn(`Unknown winch name: "${name}"`);
    return null;
  } 
  return id;
}

// ---------- Controller Management ----------
async function createController(name, up, down, hingeUp, hingeDown) {
  const pins = [up, down, hingeUp, hingeDown];

  for (const pin of pins) {
    if (pin === 4) {
        console.log("Pin 4 is reserved by the watchdog circuit.");
        return;
      }
  }

  const res = await fetch(`${FLASK_URL}/addController`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, pins })
  });

  if (!res.ok) {
    const err = await res.json();
    console.error('Could not add controller:', err.message);
    return;
  }

  const { id } = await res.json();
  nameToId[name.toLowerCase()] = id;
  console.log(`Created "${name}" → ${id}, pins ${pins}`);
}

async function removeController(name) {
  const id = getId(name);
  if (!id) return;

  const res = await fetch(`${FLASK_URL}/removeController`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id })
  });

  if (!res.ok) {
    console.error('Could not remove controller:', name);
    return;
  }

  delete nameToId[name.toLowerCase()];
  console.log(`Removed "${name}"`);
}

async function removeAllControllers() {
  const res = await fetch(`${FLASK_URL}/clearControllers`, { method: 'POST' });

  if (!res.ok) {
    console.error('Could not clear controllers');
    return;
  }

  nameToId = {};
  console.log('All controllers removed');
}

// View active winches
async function showAll(){
  const res = await fetch(`${FLASK_URL}/getControllers`);
  const data = await res.json();
  data.controllers.forEach(ctrl => {
    const id = ctrl.id;
    const name = ctrl.name;
    const pins = ctrl.pins;
    console.log(`Name: ${name} | ID: ${id} | Pins: Up(${pins[0]}), Down(${pins[1]}), Hinge Up(${pins[2]}), Hinge Down(${pins[3]}) |`)
  });
}

// ---------- Movement ----------
async function lift(name, state) {
  const id = getId(name);
  if (!id) return;
  const route = state === 'on' ? 'upOn' : 'upOff';
  const hinge_route = state === 'on' ? 'hingeUp' : 'hingeUpOff';
  await fetch(`${FLASK_URL}/${id}/${route}`);
  await fetch(`${FLASK_URL}/${id}/${hinge_route}`)
  console.log(`${name} lift ${state}`);
}

async function lower(name, state) {
  const id = getId(name);
  if (!id) return;
  const route = state === 'on' ? 'downOn' : 'downOff';
  const hinge_route = state === 'on' ? 'hingeDown' : 'hingeDownOff';
  await fetch(`${FLASK_URL}/${id}/${route}`);
  await fetch(`${FLASK_URL}/${id}/${hinge_route}`);
  console.log(`${name} lower ${state}`);
}

async function hinge_up(name, state) {
  const id = getId(name);
  if (!id) return;
  const route = state === 'on' ? 'hingeUp' : 'hingeUpOff';
  await fetch(`${FLASK_URL}/${id}/${route}`);
  console.log(`${name} hingeUp ${state}`);
}

async function hinge_down(name, state) {
  const id = getId(name);
  if (!id) return;
  const route = state === 'on' ? 'hingeDown' : 'hingeDownOff';
  await fetch(`${FLASK_URL}/${id}/${route}`);
  console.log(`${name} hingeDown ${state}`);
}

async function e_stop(name) {
  const id = getId(name);
  if (!id) return;
  await fetch(`${FLASK_URL}/${id}/emergencyStop`);
  console.log(`${name} e-stop toggled`);
}

// ---------- Master ----------
async function masterMove(route) {
  const calls = [];
  let hinge_route = "EMPTY";
  if(route === "upOn"){
    hinge_route = "hingeUp";
  }
  else if(route === "upOff"){
    hinge_route = "hingeUpOff";
  }
  else if(route === "downOn"){
    hinge_route = "hingeDown";
  }
  else if(route === "downOff"){
    hinge_route = "hingeDownOff"
  }

  Object.values(nameToId).forEach(id =>{
    calls.push(fetch(`${FLASK_URL}/${id}/${route}`));
    if(hinge_route != "EMPTY"){
      calls.push(fetch(`${FLASK_URL}/${id}/${hinge_route}`));
    }
  })

  await Promise.all(calls);
  console.log(`All winches: ${route}`);
}

async function masterEStop() {
  const calls = Object.values(nameToId).map(id =>
    fetch(`${FLASK_URL}/${id}/emergencyStop`)
  );
  await Promise.all(calls);
  console.log('All winches: e-stop toggled');
}

// --------------- Animations ------------------
const patterns = new Map();

async function up_down(name, on_time = 1000, off_time = 1000) {
  if (patterns.has(name)) return;                       // already running
  const isAll = name === 'all';
  if (!isAll && !nameToId(name)) return;                // unknown winch

  const state = { running: true };
  patterns.set(name, state);

  const down = (on) => isAll
    ? masterMove(on ? 'downOn' : 'downOff')
    : lower(name, on ? 'on' : 'off');
  const up = (on) => isAll
    ? masterMove(on ? 'upOn' : 'upOff')
    : lift(name, on ? 'on' : 'off');

  const steps = [
    [() => down(true),  on_time],
    [() => down(false), off_time],
    [() => up(true),    on_time],
    [() => up(false),   off_time],
  ];

  try {
    while (state.running) {
      for (const [action, duration] of steps) {
        if (!state.running) break;  // check before every step
        await action();
        await sleep(duration);
      }
    }
  } finally { // Turn everything off
    await down(false);                                  
    await up(false);
    patterns.delete(name);
  }
}

async function stop_up_down(name) {
  const state = patterns.get(name);
  if (state) state.running = false;

  if (name === 'all') {
    await masterMove('upOff');
    await masterMove('downOff');
  } else {
    await lift(name, 'off');
    await lower(name, 'off');
  }
}