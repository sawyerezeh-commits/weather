const loginPanel = document.querySelector("#login-panel");
const loginForm = document.querySelector("#login-form");
const loginMessage = document.querySelector("#login-message");
const weatherView = document.querySelector("#weather-view");
const signOutButton = document.querySelector("#sign-out");
const searchForm = document.querySelector("#search-form");
const weatherMessage = document.querySelector("#weather-message");

const weatherDescriptions = {
  0: ["Clear sky", "☀"],
  1: ["Mostly clear", "🌤"],
  2: ["Partly cloudy", "⛅"],
  3: ["Overcast", "☁"],
  45: ["Foggy", "🌫"],
  48: ["Rime fog", "🌫"],
  51: ["Light drizzle", "🌦"],
  53: ["Drizzle", "🌦"],
  55: ["Heavy drizzle", "🌧"],
  56: ["Freezing drizzle", "🌧"],
  57: ["Freezing drizzle", "🌧"],
  61: ["Light rain", "🌦"],
  63: ["Rain", "🌧"],
  65: ["Heavy rain", "🌧"],
  66: ["Freezing rain", "🌧"],
  67: ["Freezing rain", "🌧"],
  71: ["Light snow", "🌨"],
  73: ["Snow", "🌨"],
  75: ["Heavy snow", "❄"],
  77: ["Snow grains", "❄"],
  80: ["Rain showers", "🌦"],
  81: ["Rain showers", "🌧"],
  82: ["Heavy showers", "🌧"],
  85: ["Snow showers", "🌨"],
  86: ["Heavy snow showers", "❄"],
  95: ["Thunderstorm", "⛈"],
  96: ["Thunderstorm", "⛈"],
  99: ["Thunderstorm", "⛈"],
};

function weatherForCode(code) {
  if (weatherDescriptions[code]) return weatherDescriptions[code];
  if (code >= 80 && code < 90) return ["Rain showers", "🌧"];
  if (code >= 95) return ["Thunderstorm", "⛈"];
  return ["Changeable", "🌤"];
}

function showSignedIn(isSignedIn) {
  loginPanel.hidden = isSignedIn;
  weatherView.hidden = !isSignedIn;
  signOutButton.hidden = !isSignedIn;
}

async function requestJson(url, options) {
  const response = await fetch(url, options);
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Something went wrong.");
  return data;
}

function formatDay(dateString, index) {
  if (index === 0) return "Today";
  return new Intl.DateTimeFormat(undefined, { weekday: "short", timeZone: "UTC" })
    .format(new Date(`${dateString}T12:00:00Z`));
}

function renderWeather(data) {
  const { current, daily, location } = data;
  const [description, symbol] = weatherForCode(current.weather_code);
  document.querySelector("#location-name").textContent = location.name;
  document.querySelector("#location-country").textContent = [location.region, location.country].filter(Boolean).join(", ");
  document.querySelector("#condition").textContent = description;
  document.querySelector("#weather-symbol").textContent = current.is_day ? symbol : "☾";
  document.querySelector("#temperature").textContent = Math.round(current.temperature_2m);
  document.querySelector("#feels-like").textContent = `${Math.round(current.apparent_temperature)}°`;
  document.querySelector("#humidity").textContent = `${current.relative_humidity_2m}%`;
  document.querySelector("#wind").textContent = `${Math.round(current.wind_speed_10m)} km/h`;

  const forecastGrid = document.querySelector("#forecast-grid");
  forecastGrid.replaceChildren(...daily.time.map((date, index) => {
    const [dayDescription, daySymbol] = weatherForCode(daily.weather_code[index]);
    const card = document.createElement("article");
    card.className = "forecast-day";
    const day = document.createElement("h3");
    day.textContent = formatDay(date, index);
    const icon = document.createElement("div");
    icon.className = "forecast-icon";
    icon.setAttribute("aria-label", dayDescription);
    icon.textContent = daySymbol;
    const temperatures = document.createElement("p");
    temperatures.className = "forecast-temps";
    temperatures.append(`${Math.round(daily.temperature_2m_max[index])}°`);
    const low = document.createElement("span");
    low.textContent = `${Math.round(daily.temperature_2m_min[index])}°`;
    temperatures.append(low);
    const rain = document.createElement("p");
    rain.className = "forecast-rain";
    rain.textContent = `${daily.precipitation_probability_max[index] ?? 0}% chance of rain`;
    card.append(day, icon, temperatures, rain);
    return card;
  }));
}

async function loadWeather(city) {
  weatherMessage.textContent = "";
  searchForm.querySelector("button").disabled = true;
  try {
    const data = await requestJson(`/api/weather?city=${encodeURIComponent(city)}`);
    renderWeather(data);
  } catch (error) {
    weatherMessage.textContent = error.message;
  } finally {
    searchForm.querySelector("button").disabled = false;
  }
}

loginForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  loginMessage.textContent = "";
  const submitButton = loginForm.querySelector("button");
  submitButton.disabled = true;
  try {
    await requestJson("/api/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        identifier: loginForm.elements.identifier.value,
        password: loginForm.elements.password.value,
      }),
    });
    loginForm.reset();
    showSignedIn(true);
    await loadWeather(document.querySelector("#city").value || "London");
  } catch (error) {
    loginMessage.textContent = error.message;
  } finally {
    submitButton.disabled = false;
  }
});

searchForm.addEventListener("submit", (event) => {
  event.preventDefault();
  loadWeather(searchForm.elements.city.value.trim());
});

signOutButton.addEventListener("click", async () => {
  try {
    await requestJson("/api/logout", { method: "POST" });
    showSignedIn(false);
    loginMessage.textContent = "";
    document.querySelector("#password").value = "";
  } catch (error) {
    weatherMessage.textContent = error.message;
  }
});

requestJson("/api/me")
  .then(({ authenticated }) => {
    showSignedIn(authenticated);
    if (authenticated) loadWeather(document.querySelector("#city").value || "London");
  })
  .catch((error) => {
    showSignedIn(false);
    loginMessage.textContent = error.message;
  });
