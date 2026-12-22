// State
const controllers = [];   // { id, name, pins, eStopToggle }
let controllerCount = 0;

// Heartbeat function
let heartbeatStarted = false;
function startHeartbeats() {
     if (heartbeatStarted) return;
    heartbeatStarted = true;
    setInterval(() => {
        controllers.forEach(c => {
            fetch(`/${c.id}/heartbeat`, { method: "POST" });
        });
    }, 1000);
}


async function loadControllers() {
    const res = await fetch("/getControllers");
    const data = await res.json();

    data.controllers.forEach(ctrl => {
        controllerCount++;  // keep the counter in sync so new IDs don't clash
        controllers.push({ ...ctrl, eStopToggle: 1 });
    });

    if (controllers.length > 0) {
        renderControllers();
        document.getElementById("fab").style.display = "flex";
        document.getElementById("fabClear").style.display = "flex";
        document.getElementById("addCard").style.display = "none";
    }

    startHeartbeats();
}

// Run on page load
loadControllers();

// Remove controllers
async function clearAll() {
    if (!confirm("Remove all controllers?")) return;
    await fetch("/clearControllers", { method: "POST" });
    controllers.length = 0;
    controllerCount = 0;
    document.getElementById("addCard").style.display = "flex";
    document.getElementById("fab").style.display = "none";
    document.getElementById("fabClear").style.display = "none";
    renderControllers();
}

// Modal helpers 
function openModal() {
    document.getElementById("modalOverlay").classList.add("open");
    document.getElementById("inputName").focus();
}

function closeModal(e) {
    // Close if clicking the overlay background itself, or called directly
    if (e && e.target !== document.getElementById("modalOverlay")) return;
    document.getElementById("modalOverlay").classList.remove("open");
    clearModal();
}

function clearModal() {
    ["inputName","pinUp","pinDown","pinHingeUp","pinHingeDown"]
        .forEach(id => document.getElementById(id).value = "");
}

// Add controller
async function confirmAdd() {
    const name = document.getElementById("inputName").value.trim();
    if (!name) { alert("Please enter a controller name."); return; }

    const pins = [
        parseInt(document.getElementById("pinUp").value)       || 17,
        parseInt(document.getElementById("pinDown").value)     || 27,
        parseInt(document.getElementById("pinHingeUp").value)  || 13,
        parseInt(document.getElementById("pinHingeDown").value)|| 6,
    ];

    // Check for reserved watchdog pin
    for (const pin of pins) {
        if (pin === 4) {
            alert("Pin 4 is reserved by the watchdog circuit.");
            return;
        }
    }
    
    const id = `ctrl_${controllerCount++}`;

    // Register with Flask
    const res = await fetch("/addController", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, name, pins })
    });

    // If issue such as conflicting pins arises
    if (!res.ok) {
    const err = await res.json();
    alert(`Could not add controller: ${err.message}`);
    return;
}

    // Add to local list and render
    controllers.push({ id, name, pins, eStopToggle: 1 });
    renderControllers();

    document.getElementById("modalOverlay").classList.remove("open");
    clearModal();
    document.getElementById("fab").style.display = "flex";
    document.getElementById("addCard").style.display = "none";

    document.getElementById("fabClear").style.display = "flex";

    startHeartbeats();
}

// Render all controllers 
function renderControllers() {
    const wrapper = document.getElementById("controllersWrapper");

    // Remove old controller cards (keep addCard)
    wrapper.querySelectorAll(".controller").forEach(el => el.remove());
    wrapper.querySelectorAll(".master-controller").forEach(el => el.remove());

    const count = controllers.length;
    const widthPct = count === 0 ? 100 : Math.floor(100 / count);

    controllers.forEach(ctrl => {
        const card = buildCard(ctrl, widthPct);
        wrapper.appendChild(card);
        bindEvents(ctrl);
    });

    // Only show master if there are controllers to control
    if (count > 0) {
        const master = buildMasterCard(widthPct);
        wrapper.appendChild(master);
        bindMasterEvents();
    }
}

// Build a controller card DOM node 
function buildCard(ctrl, widthPct) {
    const { id, name, pins } = ctrl;
    const [upPin, downPin, hingeUpPin, hingeDownPin] = pins;
    const card = document.createElement("div");
    card.className = "controller";
    card.dataset.id = id;
    card.style.width = `${widthPct}vw`;   // responsive width

    card.innerHTML = `
        <h2 class="controller-label">${name}</h2>
        <p class="pin-summary">
            ↑ GPIO ${upPin} &nbsp;|&nbsp; ↓ GPIO ${downPin} &nbsp;|&nbsp;<br>
            ⤢ Hinge ↑ GPIO ${hingeUpPin} &nbsp;|&nbsp; ⤡ Hinge ↓ GPIO ${hingeDownPin}
        </p>

        <section class="ctrl-section">
            <span class="section-label">LIFT</span>
            <button class="btn-arrow up"  data-id="${id}" data-action="up"></button>
            <button class="btn-arrow down" data-id="${id}" data-action="down"></button>
        </section>

        <section class="ctrl-section">
            <span class="section-label">HINGE</span>
            <button class="btn-arrow up"  data-id="${id}" data-action="hingeUp"></button>
            <button class="btn-arrow down" data-id="${id}" data-action="hingeDown"></button>
        </section>

        <button class="btn-estop" data-id="${id}" data-action="estop">E‑STOP</button>
    `;
    return card;
}

function buildMasterCard(widthPct) {
    const card = document.createElement("div");
    card.className = "controller master-controller";
    card.style.width = `${widthPct}vw`;

    card.innerHTML = `
        <h2 class="controller-label">ALL</h2>
        <p class="pin-summary">Controls all active winches</p>

        <section class="ctrl-section">
            <span class="section-label">LIFT</span>
            <button class="btn-arrow up"   id="masterUp"></button>
            <button class="btn-arrow down" id="masterDown"></button>
        </section>

        <section class="ctrl-section">
            <span class="section-label">HINGE</span>
            <button class="btn-arrow up"   id="masterHingeUp"></button>
            <button class="btn-arrow down" id="masterHingeDown"></button>
        </section>

        <button class="btn-estop" id="masterEStop">E‑STOP ALL</button>
    `;
    return card;
}

// Bind pointer events to a controller's buttons 
function bindEvents(ctrl) {
    const { id } = ctrl;
    const card = document.querySelector(`.controller[data-id="${id}"]`);

    // Hold-to-activate arrow buttons
    const arrowMap = {
        up:        { on: `/${id}/upOn`,        off: `/${id}/upOff`}, //, also: {on: `/${id}/hingeUp`,   off: `/${id}/hingeUpOff`}},
        down:      { on: `/${id}/downOn`,       off: `/${id}/downOff`}, //, also: { on: `/${id}/hingeDown`, off: `/${id}/hingeDownOff` }},
        hingeUp:   { on: `/${id}/hingeUp`,      off: `/${id}/hingeUpOff`   },
        hingeDown: { on: `/${id}/hingeDown`,    off: `/${id}/hingeDownOff` },
    };

    card.querySelectorAll(".btn-arrow").forEach(btn => {
        const action = btn.dataset.action;
        const routes = arrowMap[action];

        btn.addEventListener("pointerdown", () => {
            fetch(routes.on);
            if (routes.also) fetch(routes.also.on);
            btn.classList.add("pressed");
        });
        btn.addEventListener("pointerup", () => {
            fetch(routes.off);
            if (routes.also) fetch(routes.also.off);
            btn.classList.remove("pressed");
        });
        btn.addEventListener("pointercancel", () => {
            fetch(routes.off);
            if (routes.also) fetch(routes.also.off);
            btn.classList.remove("pressed");
        });
    });

    // E-Stop toggle
    card.querySelector(".btn-estop").addEventListener("click", () => {
        fetch(`/${id}/emergencyStop`);
        const ctrlObj = controllers.find(c => c.id === id);

        if (ctrlObj.eStopToggle === 1) {
            // Engaging stop — disable arrows, press estop
            card.querySelector(".btn-estop").classList.add("pressed");
            card.querySelectorAll(".btn-arrow").forEach(b => b.classList.add("disabled"));
        } else {
            // Clearing stop
            card.querySelector(".btn-estop").classList.remove("pressed");
            card.querySelectorAll(".btn-arrow").forEach(b => b.classList.remove("disabled"));
        }
        ctrlObj.eStopToggle *= -1;
    });
}

function bindMasterEvents() {
    const masterMap = {
        masterUp:        { on: "upOn",      off: "upOff",      also: { on: "hingeUp",   off: "hingeUpOff"   } },
        masterDown:      { on: "downOn",    off: "downOff",    also: { on: "hingeDown", off: "hingeDownOff" } },
        masterHingeUp:   { on: "hingeUp",   off: "hingeUpOff"   },
        masterHingeDown: { on: "hingeDown", off: "hingeDownOff" },
    };

    Object.entries(masterMap).forEach(([btnId, routes]) => {
        const btn = document.getElementById(btnId);

        btn.addEventListener("pointerdown", () => {
            controllers.forEach(c => {
                fetch(`/${c.id}/${routes.on}`);
                if (routes.also) fetch(`/${c.id}/${routes.also.on}`);
            });
            btn.classList.add("pressed");
        });
        btn.addEventListener("pointerup", () => {
            controllers.forEach(c => {
                fetch(`/${c.id}/${routes.off}`);
                if (routes.also) fetch(`/${c.id}/${routes.also.off}`);
            });
            btn.classList.remove("pressed");
        });
        btn.addEventListener("pointercancel", () => {
            controllers.forEach(c => {
                fetch(`/${c.id}/${routes.off}`);
                if (routes.also) fetch(`/${c.id}/${routes.also.off}`);
            });
            btn.classList.remove("pressed");
        });
    });

    // Master e-stop hits every controller
    let masterEStopToggle = 1;

    document.getElementById("masterEStop").addEventListener("click", () => {
        controllers.forEach(c => fetch(`/${c.id}/emergencyStop`));
        const btn = document.getElementById("masterEStop");
    if (masterEStopToggle === 1) {
        btn.classList.add("pressed");
        // disable all arrow buttons on all cards
        document.querySelectorAll(".btn-arrow").forEach(b => b.classList.add("disabled"));
    } else {
        btn.classList.remove("pressed");
        document.querySelectorAll(".btn-arrow").forEach(b => b.classList.remove("disabled"));
    }
    masterEStopToggle *= -1;
    });
}

// Keyboard shortcut: Enter to confirm modal 
document.addEventListener("keydown", e => {
    if (e.key === "Enter" && document.getElementById("modalOverlay").classList.contains("open")) {
        confirmAdd();
    }
    if (e.key === "Escape") {
        closeModal();
    }
});
