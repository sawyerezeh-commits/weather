# Weatherly

A small, responsive weather website with a Node.js backend. It uses Open-Meteo for city lookup and forecasts, so no API key or third-party package installation is needed.

## Run locally

1. Install Node.js 18 or newer.
2. The included `.env` file contains the requested local sign-in details. It is ignored by Git; do not publish it.
3. Run `npm start` in this folder (`npm.cmd start` in Windows PowerShell if its script policy blocks `npm`).
4. Open [http://localhost:3000](http://localhost:3000).

Sign in with `sawyer830` or `sawyer830@gmail.com` and the supplied password. To change the credentials, edit `.env` or set `WEATHER_USERNAME`, `WEATHER_EMAIL`, and `WEATHER_PASSWORD` in the environment.

Sessions are stored in memory and expire after 24 hours, so restarting the server signs everyone out. This lightweight authentication is intended for local use; use HTTPS, stronger credentials, persistent sessions, and additional protections before deploying publicly.
