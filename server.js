const crypto = require("node:crypto");
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const { promisify } = require("node:util");

const scrypt = promisify(crypto.scrypt);
const PORT = Number(process.env.PORT) || 3000;
const PUBLIC_DIR = path.join(__dirname, "public");
const sessions = new Map();

function loadLocalEnvironment() {
  const envPath = path.join(__dirname, ".env");
  if (!fs.existsSync(envPath)) return;

  for (const line of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (match && process.env[match[1]] === undefined) {
      process.env[match[1]] = match[2].replace(/^(['"])(.*)\1$/, "$2");
    }
  }
}

loadLocalEnvironment();

const username = process.env.WEATHER_USERNAME;
const email = process.env.WEATHER_EMAIL;
const password = process.env.WEATHER_PASSWORD;

if (!username || !email || !password) {
  throw new Error("Set WEATHER_USERNAME, WEATHER_EMAIL, and WEATHER_PASSWORD in .env or the environment.");
}

const passwordSalt = crypto.randomBytes(16);
const passwordHashPromise = scrypt(password, passwordSalt, 64);

function safeStringEqual(left, right) {
  const leftHash = crypto.createHash("sha256").update(left).digest();
  const rightHash = crypto.createHash("sha256").update(right).digest();
  return crypto.timingSafeEqual(leftHash, rightHash);
}

function sendJson(res, status, payload, headers = {}) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    ...headers,
  });
  res.end(JSON.stringify(payload));
}

function getSessionToken(req) {
  const cookies = (req.headers.cookie || "").split(";");
  const sessionCookie = cookies.map((cookie) => cookie.trim()).find((cookie) => cookie.startsWith("weather_session="));
  return sessionCookie ? sessionCookie.slice("weather_session=".length) : "";
}

function authenticated(req) {
  const token = getSessionToken(req);
  const expiresAt = sessions.get(token);
  if (!expiresAt) return false;
  if (expiresAt <= Date.now()) {
    sessions.delete(token);
    return false;
  }
  return true;
}

async function readJson(req) {
  let body = "";
  for await (const chunk of req) {
    body += chunk;
    if (body.length > 8192) {
      const error = new Error("Request body is too large.");
      error.statusCode = 413;
      throw error;
    }
  }

  try {
    return JSON.parse(body);
  } catch {
    const error = new Error("Request body must be valid JSON.");
    error.statusCode = 400;
    throw error;
  }
}

async function handleLogin(req, res) {
  const body = await readJson(req);
  const identifier = typeof body.identifier === "string" ? body.identifier.trim().toLowerCase() : "";
  const suppliedPassword = typeof body.password === "string" ? body.password : "";

  if (identifier.length > 254 || suppliedPassword.length > 1024) {
    return sendJson(res, 400, { error: "Please check your sign-in details." });
  }

  const matchesIdentifier =
    safeStringEqual(identifier, username.toLowerCase()) ||
    safeStringEqual(identifier, email.toLowerCase());
  const suppliedHash = await scrypt(suppliedPassword, passwordSalt, 64);
  const matchesPassword = crypto.timingSafeEqual(suppliedHash, await passwordHashPromise);

  if (!matchesIdentifier || !matchesPassword) {
    return sendJson(res, 401, { error: "That username/email and password do not match." });
  }

  const token = crypto.randomBytes(32).toString("hex");
  sessions.set(token, Date.now() + 24 * 60 * 60 * 1000);
  const secure = req.socket.encrypted ? "; Secure" : "";
  return sendJson(res, 200, { ok: true }, {
    "Set-Cookie": `weather_session=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=86400${secure}`,
  });
}

async function handleWeather(req, res, url) {
  const city = (url.searchParams.get("city") || "").trim();
  if (!city || city.length > 100) {
    return sendJson(res, 400, { error: "Enter a city name (up to 100 characters)." });
  }

  const geocodingUrl = new URL("https://geocoding-api.open-meteo.com/v1/search");
  geocodingUrl.search = new URLSearchParams({ name: city, count: "1", language: "en", format: "json" });
  const geocodingResponse = await fetch(geocodingUrl);
  if (!geocodingResponse.ok) throw new Error(`Geocoding service returned ${geocodingResponse.status}.`);
  const geocoding = await geocodingResponse.json();
  const location = geocoding.results && geocoding.results[0];

  if (!location) {
    return sendJson(res, 404, { error: `No location found for "${city}". Try another city.` });
  }

  const forecastUrl = new URL("https://api.open-meteo.com/v1/forecast");
  forecastUrl.search = new URLSearchParams({
    latitude: String(location.latitude),
    longitude: String(location.longitude),
    current: "temperature_2m,relative_humidity_2m,apparent_temperature,is_day,precipitation,weather_code,wind_speed_10m",
    daily: "weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max",
    forecast_days: "5",
    timezone: "auto",
  });
  const forecastResponse = await fetch(forecastUrl);
  if (!forecastResponse.ok) throw new Error(`Weather service returned ${forecastResponse.status}.`);

  const forecast = await forecastResponse.json();
  return sendJson(res, 200, {
    location: {
      name: location.name,
      region: location.admin1 || "",
      country: location.country || "",
    },
    current: forecast.current,
    daily: forecast.daily,
  });
}

function serveStatic(res, pathname) {
  const files = {
    "/": ["index.html", "text/html; charset=utf-8"],
    "/styles.css": ["styles.css", "text/css; charset=utf-8"],
    "/app.js": ["app.js", "text/javascript; charset=utf-8"],
  };
  const entry = files[pathname];
  if (!entry) {
    res.writeHead(404);
    return res.end("Not found");
  }

  const [fileName, contentType] = entry;
  res.writeHead(200, {
    "Content-Type": contentType,
    "Cache-Control": "no-cache",
  });
  fs.createReadStream(path.join(PUBLIC_DIR, fileName)).pipe(res);
}

const server = http.createServer(async (req, res) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("Content-Security-Policy", "default-src 'self'; connect-src 'self'; style-src 'self'; script-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'");

  const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);
  try {
    if (req.method === "POST" && url.pathname === "/api/login") {
      return await handleLogin(req, res);
    }
    if (req.method === "POST" && url.pathname === "/api/logout") {
      sessions.delete(getSessionToken(req));
      return sendJson(res, 200, { ok: true }, {
        "Set-Cookie": "weather_session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0",
      });
    }
    if (req.method === "GET" && url.pathname === "/api/me") {
      const token = getSessionToken(req);
      const expiresAt = sessions.get(token);
      if (expiresAt && expiresAt > Date.now()) return sendJson(res, 200, { authenticated: true });
      sessions.delete(token);
      return sendJson(res, 200, { authenticated: false });
    }
    if (req.method === "GET" && url.pathname === "/api/weather") {
      if (!authenticated(req)) return sendJson(res, 401, { error: "Please sign in to check the weather." });
      return await handleWeather(req, res, url);
    }
    if (req.method === "GET") return serveStatic(res, url.pathname);
    res.writeHead(405, { Allow: "GET, POST" });
    res.end("Method not allowed");
  } catch (error) {
    console.error("Request failed:", error);
    if (!res.headersSent) {
      sendJson(res, error.statusCode || 502, {
        error: error.statusCode ? error.message : "The weather service is unavailable. Please try again.",
      });
    } else {
      res.end();
    }
  }
});

setInterval(() => {
  const now = Date.now();
  for (const [token, expiresAt] of sessions) {
    if (expiresAt <= now) sessions.delete(token);
  }
}, 60 * 60 * 1000).unref();

server.listen(PORT, () => {
  console.log(`Weather site running at http://localhost:${PORT}`);
});
