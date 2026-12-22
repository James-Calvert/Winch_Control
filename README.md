# Raspberry Pi Winch Controller

A web-based controller for operating one or more winches connected to a Raspberry Pi's GPIO pins. The application uses a Flask backend, a browser-based control panel, and an optional OSC bridge for external control systems.

> **Safety notice:** This software can operate physical motors and machinery. Test with motors disconnected or with the mechanism safely secured before commissioning. Use appropriate motor drivers, electrical protection, physical emergency-stop hardware, limit switches, and independent safety interlocks. The software emergency-stop is not a substitute for a hard-wired emergency stop. Verify all wiring, motor direction, watchdog behaviour, and failure modes on the actual installation.

## Features

- Add named controllers with four GPIO assignments each.
- Operate lift and lower outputs, plus independent hinge-up and hinge-down outputs.
- Hold the web-interface arrow buttons to activate movement; releasing the button sends the corresponding off command.
- Control all configured controllers from the master (`ALL`) panel.
- Toggle an emergency stop per controller or for all controllers.
- Save controller configuration and emergency-stop state in `state.json`.
- Send periodic browser heartbeats; the Flask watchdog turns a controller's outputs off if its heartbeat is lost.
- Receive OSC messages through the Node.js bridge.

## Project structure

```text
Software/
├── app.py                 # Flask server and Raspberry Pi GPIO control
├── osc_bridge.js          # OSC-to-Flask bridge (Node.js)
├── OSC_Sender.js          # Example OSC sender script
├── package.json           # Node.js dependencies
├── package-lock.json
├── requirements.txt       # Python dependencies (see setup note below)
├── templates/
│   └── index.html         # Web interface
└── static/
    ├── script.js          # Browser controls and heartbeat
    └── style.css          # Interface styling
```

## Hardware

- Raspberry Pi with a supported Raspberry Pi OS installation.
- Motor driver or relay hardware suitable for the motors and their current requirements.
- Four available GPIO outputs per controller:
  1. Lift / up
  2. Lower / down
  3. Hinge up
  4. Hinge down
- A suitable external power supply and correctly rated wiring.
- Independent physical safety equipment appropriate to the mechanism.

The application uses `gpiozero.LED` objects as digital output controls. Connect GPIO pins to suitable driver inputs, **not directly to motors**.

### GPIO assignments

The script uses BCM GPIO numbers as used by GPIO Zero, not physical header pin numbers. The application reserves GPIO 4 for a watchdog circuit and rejects it in the web interface and OSC bridge.

Each GPIO may only be assigned to one configured controller. The backend checks for conflicts with pins already in use.

## Software requirements

- Raspberry Pi OS / Linux environment with GPIO access.
- Python 3.
- Node.js and npm.
- Python packages: Flask and gpiozero.
- Node.js package: `node-osc`.

## Installation

Clone or copy the project onto the Raspberry Pi, then open a terminal in the `Winch_Control` directory.

### 1. Install Python dependencies

Create and activate a virtual environment:

```bash
python3 -m venv .venv
source .venv/bin/activate
```

Install the required runtime packages:

```bash
python -m pip install Flask gpiozero
```

Install requirements.txt
```bash
pip install -r requirements.txt
```

Install any additional platform-specific GPIO dependencies required by your Raspberry Pi OS


### 2. Install Node.js dependencies

```bash
npm install
```

The project uses `node-osc` for OSC communication.

The project uses ES module `import` syntax. In `package.json`, `"type": "module"` must be declared at the top level (not inside `"dependencies"`).


## Running the application

Activate the Python virtual environment and start Flask:

```bash
python app.py
```

The Flask server is configured to listen on:

```text
http://0.0.0.0:5000
```

Open a browser on the same network and visit:

```text
http://<RASPBERRY_PI_IP>:5000
```

The Flask application starts the OSC bridge as a child process. The bridge waits for Flask to respond, then listens for OSC messages on UDP port `12345` on all network interfaces.


## Using the web interface

1. Open the application in a browser.
2. Select **Add Controller**.
3. Enter a controller name.
4. Set the GPIO pins for up, down, hinge up, and hinge down, or use the suggested defaults.
5. Select **Add Controller**.
6. Use the arrow controls to operate the individual controller:
   - **Lift:** up and down outputs.
   - **Hinge:** hinge-up and hinge-down outputs.
7. Use the **ALL** panel to operate all configured controllers together.
8. Use **E-STOP** to toggle the emergency-stop state.
9. Use the clear control to remove all configured controllers.

The arrow controls are designed for press-and-hold operation. The corresponding off route is sent when the pointer is released or cancelled.

The browser sends a heartbeat every second for each controller. The backend's heartbeat watchdog uses a three-second timeout and turns off that controller's outputs when its heartbeat expires.

## OSC control

The Node.js bridge listens for OSC messages on:

```text
UDP port: 12345
Bind address: 0.0.0.0
```

The bridge maps OSC addresses to Flask controller actions. Controller names are used as OSC arguments and are matched without regard to letter case.

### Controller management

| OSC address | Arguments | Purpose |
|---|---|---|
| `/create` | `name, up, down, hingeUp, hingeDown` | Create a controller |
| `/remove` | `name` | Remove a controller |
| `/all/remove` | None | Remove all controllers |
| `/reload` | None | Reload controller names from Flask |
| `/all/show` | None | Print configured controllers and pins |

### Individual controller movement

The following commands take the controller name as their first argument:

| OSC address | Purpose |
|---|---|
| `/lift/on` | Activate lift |
| `/lift/off` | Deactivate lift |
| `/lower/on` | Activate lower |
| `/lower/off` | Deactivate lower |
| `/hingeUp/on` | Activate hinge up |
| `/hingeUp/off` | Deactivate hinge up |
| `/hingeDown/on` | Activate hinge down |
| `/hingeDown/off` | Deactivate hinge down |
| `/eStop` | Toggle that controller's emergency stop |

### Master movement

These commands operate on all controllers and take no arguments:

| OSC address | Purpose |
|---|---|
| `/all/lift/on` | Activate lift on all controllers |
| `/all/lift/off` | Deactivate lift on all controllers |
| `/all/lower/on` | Activate lower on all controllers |
| `/all/lower/off` | Deactivate lower on all controllers |
| `/all/hingeUp/on` | Activate hinge up on all controllers |
| `/all/hingeUp/off` | Deactivate hinge up on all controllers |
| `/all/hingeDown/on` | Activate hinge down on all controllers |
| `/all/hingeDown/off` | Deactivate hinge down on all controllers |
| `/all/eStop` | Toggle emergency stop on all controllers |

### Animation commands

| OSC address | Arguments | Purpose |
|---|---|---|
| `/up_down` | `name, on_time, off_time` | Repeatedly lower and lift a named controller, or `all` |
| `/stop/up_down` | Intended: `name` | Stop the named movement pattern |

Times are in milliseconds. The bridge defaults `on_time` and `off_time` to 1000 ms when those arguments are omitted.


## OSC sender example

`OSC_Sender.js` contains a small example using `node-osc`. It currently sends:

```text
/all/lift/off
```

```javascript
const client = new Client('192.168.XXX.XX', 12345);
```

Change the IP address to the Raspberry Pi's address. The bridge listens on port `12345`. 

Run the example with:

```bash
node OSC_Sender.js
```

## State and persistence

The backend stores controller configuration and emergency-stop toggle state in `state.json` in the process's current working directory.

The file is created/updated when controllers are added, removed, cleared, or when an emergency stop is toggled. Keep a backup if controller configuration needs to be retained.

## Safety and operational limitations

- The software emergency-stop route switches the configured GPIO outputs off when the stop is engaged. It is not a safety-rated or hard-wired emergency-stop system.
- The backend's `turnOn` and `turnOff` helpers refuse movement commands while the controller's emergency-stop toggle is engaged.
- The heartbeat watchdog is software-based. It only tracks controllers for which heartbeat messages have been received.
- The web interface and Flask routes do not implement user authentication or access control. Do not expose the Flask or OSC ports to an untrusted network.

## Troubleshooting

| Problem | Checks |
|---|---|
| Web page does not load | Confirm Flask is running and port `5000` is reachable. |
| GPIO permission or device error | Check Raspberry Pi GPIO support, user permissions, and GPIO Zero configuration. |
| OSC messages are not received | Confirm the bridge is running, the sender targets the Pi's IP, and UDP port `12345` is allowed through the network firewall. |
| OSC controller name is unknown | Check the spelling and send `/reload` after adding controllers through the web interface. |
| Bridge fails at startup | Check the bridge filename in `app.py`, Node.js installation, and ES module configuration. |
| A controller does not move | Check pin assignments, wiring, motor driver power, emergency-stop state, and terminal output. |

## License

No license information was present in the supplied project files. Add a `LICENSE` file before distributing or publishing the project.

## Disclaimer

This software is provided for educational and experimental purposes. It is not certified safety-control software. Users are responsible for ensuring that their hardware installation includes appropriate independent safety systems, emergency stops, overload protection and mechanical safeguards. The developers accept no responsibility for damage, injury or loss arising from the use or misuse of this software.
