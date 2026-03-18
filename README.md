# StormScope USA

StormScope USA is a browser weather map focused on live U.S. hazards and overlays.

## What it shows

- Active NWS warning and advisory polygons from the official `api.weather.gov` alerts feed
- Tornado symbols only for current active Tornado Warnings
- NOAA MRMS radar overlay
- NASA GIBS GOES-East GeoColor and infrared satellite overlays
- Current wildland fire perimeters from the WFIGS/NIFC live perimeter feed
- Filter modes for severe, marine, winter, fire weather, satellite view, and general overview

## Run

Open `index.html` in a modern browser with internet access.

If you prefer a local server:

```powershell
cd "C:\Users\JONH DANG\Documents\New project 2"
python -m http.server 8080
```

Then open <http://localhost:8080>.

## Notes

- The app depends on live external data, so internet access is required.
- Tornado icons represent active Tornado Warning areas, not invented tornado tracks.
- Some overlays can be temporarily unavailable if the upstream public service is down.
