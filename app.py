from flask import Flask, request, render_template
from gpiozero import LED
import json, os
import time, threading
import subprocess, sys

# LEDS keyed by pin number e.g. LEDS[17] = LED(17)
LEDS = {}

app = Flask(__name__)
STATE_FILE = "state.json"

# Load and save state
def load_state():
    if os.path.exists(STATE_FILE):
        with open(STATE_FILE) as f:
            return json.load(f)
    return {"eStop": {}, "controllers": []}

def save_state(state):
    with open(STATE_FILE, "w") as f:
        json.dump(state, f)

state = load_state()
eStopToggles = state.get("eStop", {})
controllers = state.get("controllers", [])

# Watchdog circuit
clk_signal = LED(4)
clk_signal.off()
def watchdog_circuit():
    while(1):
        clk_signal.toggle()
        time.sleep(0.01)

threading.Thread(target=watchdog_circuit, daemon=True).start()

# Heartbeat tracking per controller client
last_heartbeat = {}
HEARTBEAT_TIMEOUT = 3  # No heartbeat for 3 seconds = shut donw

def heartbeat_watchdog():
    while True:
        now = time.time()
        for ctrl_id, last in list(last_heartbeat.items()):
            if now - last > HEARTBEAT_TIMEOUT:
                # Client lost — kill all outputs 
                pins = get_pins(ctrl_id)
                if pins:
                    for pin in pins:
                        LEDS[pin].off() # Turn off all pins
                    print(f"{ctrl_id} heartbeat lost — outputs killed")
                del last_heartbeat[ctrl_id]
        time.sleep(1)

# Start watchdog thread on startup
threading.Thread(target=heartbeat_watchdog, daemon=True).start()

@app.route("/<ctrl_id>/heartbeat", methods=["POST"])
def heartbeat(ctrl_id):
    last_heartbeat[ctrl_id] = time.time()
    return "OK"

# Initialise GPIO for any controllers already saved in state
for ctrl in controllers:
    up, down, hu, hd = ctrl["pins"]  # pins order: up, down, hinge_up, hinge_down
    for pin in ctrl["pins"]:
        if pin not in LEDS:
            LEDS[pin] = LED(pin)
    for pin in [up, down, hu, hd]:
        LEDS[pin].off()

# Pin lookup
def get_pins(ctrl_id):
    ctrl = next((c for c in controllers if c["id"] == ctrl_id), None)
    return ctrl["pins"] if ctrl else None
    # pins index: 0=up, 1=down, 2=hinge_up, 3=hinge_down

# Motor helpers 
lift_count = 0
lower_count = 0
hinge_up_count = 0
hinge_down_count = 0

def turnOn(in1_pin, in2_pin, ctrl_id):
    if eStopToggles.get(ctrl_id) != 1:
        print(f"{ctrl_id} is emergency stopped")
        return "STOPPED"
    LEDS[in2_pin].off()  # turn off opposite direction first
    LEDS[in1_pin].on()
    #print(f"pin {in2_pin} off, pin {in1_pin} on")
    return "ON"

def turnOff(in1_pin, ctrl_id):
    if eStopToggles.get(ctrl_id) != 1:
        print(f"{ctrl_id} is emergency stopped")
        return "STOPPED"
    LEDS[in1_pin].off()
    #print(f"pin {in1_pin} off")
    return "OFF"

# Static page 

@app.route("/")
def home():
    return render_template("index.html")

# Controller creation

@app.route("/getControllers")
def getControllers():
    return {"controllers": controllers}

@app.route("/addController", methods=["POST"])
def addController():
    data = request.get_json()
    name = data["name"]
    new_pins = data["pins"]

    # Generate ID server-side
    ctrl_id = f"ctrl_{len(controllers)}"

    # Check for pin conflicts
    for ctrl in controllers:
        conflicting = set(new_pins) & set(ctrl["pins"])
        if conflicting:
            return {
                "status": "error",
                "message": f"Pins {list(conflicting)} already in use by '{ctrl['name']}'"
            }, 400

    eStopToggles[ctrl_id] = 1

    new_ctrl = {"id": ctrl_id, "name": name, "pins": new_pins}
    controllers.append(new_ctrl)

    up, down, hu, hd = new_pins
    for pin in new_pins:
        if pin not in LEDS:
            LEDS[pin] = LED(pin)
    for pin in [up, down, hu, hd]:
        LEDS[pin].off()

    save_state({"eStop": eStopToggles, "controllers": controllers})
    return {"status": "ok", "id": ctrl_id}  # return the id to the caller

@app.route("/removeController", methods=["POST"])
def removeController():
    data = request.get_json()
    ctrl_id = data["id"]

    global controllers
    controllers = [c for c in controllers if c["id"] != ctrl_id]
    eStopToggles.pop(ctrl_id, None)

    save_state({"eStop": eStopToggles, "controllers": controllers})
    return {"status": "ok", "id": ctrl_id}

@app.route("/clearControllers", methods=["POST"])
def clearControllers():
    global controllers
    controllers = []
    eStopToggles.clear()
    save_state({"eStop": {}, "controllers": []})
    return {"status": "ok"}

# Per-controller motion routes 
# pins index: 0=up, 1=down, 2=hinge_up, 3=hinge_down

@app.route("/<ctrl_id>/upOn")
def ctrlUpOn(ctrl_id):
    global lift_count

    pins = get_pins(ctrl_id)
    # Guard incase get_pins returns non
    if not pins:
        return "UNKNOWN CONTROLLER", 404
    lift_count += 1
    return turnOn(pins[0], pins[1], ctrl_id)

@app.route("/<ctrl_id>/upOff")
def ctrlUpOff(ctrl_id):
    pins = get_pins(ctrl_id)
    if not pins:
        return "UNKNOWN CONTROLLER", 404
    return turnOff(pins[0], ctrl_id)

@app.route("/<ctrl_id>/downOn")
def ctrlDownOn(ctrl_id):
    global lower_count

    pins = get_pins(ctrl_id)
    if not pins:
        return "UNKNOWN CONTROLLER", 404
    lower_count += 1
    return turnOn(pins[1], pins[0], ctrl_id)

@app.route("/<ctrl_id>/downOff")
def ctrlDownOff(ctrl_id):
    pins = get_pins(ctrl_id)
    if not pins:
        return "UNKNOWN CONTROLLER", 404
    return turnOff(pins[1], ctrl_id)

@app.route("/<ctrl_id>/hingeUp")
def ctrlHingeUp(ctrl_id):
    global hinge_up_count

    pins = get_pins(ctrl_id)
    if not pins:
        return "UNKNOWN CONTROLLER", 404
    hinge_up_count += 1
    return turnOn(pins[2], pins[3], ctrl_id)

@app.route("/<ctrl_id>/hingeUpOff")
def ctrlHingeUpOff(ctrl_id):
    pins = get_pins(ctrl_id)
    if not pins:
        return "UNKNOWN CONTROLLER", 404
    return turnOff(pins[2], ctrl_id)

@app.route("/<ctrl_id>/hingeDown")
def ctrlHingeDown(ctrl_id):
    global hinge_down_count

    pins = get_pins(ctrl_id)
    if not pins:
        return "UNKNOWN CONTROLLER", 404
    hinge_down_count += 1
    print(f"Hinge down count: {hinge_down_count}")
    return turnOn(pins[3], pins[2], ctrl_id)

@app.route("/<ctrl_id>/hingeDownOff")
def ctrlHingeDownOff(ctrl_id):
    pins = get_pins(ctrl_id)
    if not pins:
        return "UNKNOWN CONTROLLER", 404
    return turnOff(pins[3], ctrl_id)

@app.route("/<ctrl_id>/emergencyStop")
def ctrlEmergencyStop(ctrl_id):
    pins = get_pins(ctrl_id)
    if not pins:
        return "UNKNOWN CONTROLLER", 404
    toggle = eStopToggles.get(ctrl_id, 1)

    if toggle == 1:
        # Stop all outputs on this controller
        for pin in pins:
            LEDS[pin].off()
        print(f"{ctrl_id} E_STOP activated")
    else:
        print(f"{ctrl_id} E_STOP cleared")

    eStopToggles[ctrl_id] = toggle * -1
    save_state({"eStop": eStopToggles, "controllers": controllers})
    return "E_STOP"

# Start the OSC bridge when Flask starts
def start_osc_bridge():
    bridge_path = os.path.join(os.path.dirname(__file__), 'osc_bridge.js')
    subprocess.Popen(
        ['node', bridge_path],
        stdout=sys.stdout,  # pipe output to same terminal
        stderr=sys.stderr
    )


start_osc_bridge()
if __name__ == "__main__":
    app.run(host="0.0.0.0", port=1)