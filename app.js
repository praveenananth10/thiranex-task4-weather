'use strict';

(function () {
  const GEOCODING_ENDPOINT = 'https://geocoding-api.open-meteo.com/v1/search';
  const FORECAST_ENDPOINT = 'https://api.open-meteo.com/v1/forecast';
  const DEFAULT_CITY = 'Chennai';
  const REQUEST_TIMEOUT_MS = 10000;
  const MAX_RECENT_CITIES = 6;
  const FORECAST_DAYS = 5;

  const STORAGE_KEYS = {
    theme: 'color-scheme',
    unit: 'weather-unit',
    recent: 'weather-recent-cities',
  };

  const SVG_NS = 'http://www.w3.org/2000/svg';

  /**
   * WMO Weather interpretation codes (WW) mapped to labels and SVG icon keys.
   */
  const WMO_CODES = new Map([
    [0, { label: 'Clear sky', icon: 'sun' }],
    [1, { label: 'Mainly clear', icon: 'sun' }],
    [2, { label: 'Partly cloudy', icon: 'partly-cloudy' }],
    [3, { label: 'Overcast', icon: 'cloud' }],
    [45, { label: 'Fog', icon: 'fog' }],
    [48, { label: 'Depositing rime fog', icon: 'fog' }],
    [51, { label: 'Light drizzle', icon: 'drizzle' }],
    [53, { label: 'Moderate drizzle', icon: 'drizzle' }],
    [55, { label: 'Dense drizzle', icon: 'drizzle' }],
    [56, { label: 'Light freezing drizzle', icon: 'drizzle' }],
    [57, { label: 'Dense freezing drizzle', icon: 'drizzle' }],
    [61, { label: 'Slight rain', icon: 'rain' }],
    [63, { label: 'Moderate rain', icon: 'rain' }],
    [65, { label: 'Heavy rain', icon: 'rain' }],
    [66, { label: 'Light freezing rain', icon: 'rain' }],
    [67, { label: 'Heavy freezing rain', icon: 'rain' }],
    [71, { label: 'Slight snowfall', icon: 'snow' }],
    [73, { label: 'Moderate snowfall', icon: 'snow' }],
    [75, { label: 'Heavy snowfall', icon: 'snow' }],
    [77, { label: 'Snow grains', icon: 'snow' }],
    [80, { label: 'Slight rain showers', icon: 'rain' }],
    [81, { label: 'Moderate rain showers', icon: 'rain' }],
    [82, { label: 'Violent rain showers', icon: 'rain' }],
    [85, { label: 'Slight snow showers', icon: 'snow' }],
    [86, { label: 'Heavy snow showers', icon: 'snow' }],
    [95, { label: 'Thunderstorm', icon: 'storm' }],
    [96, { label: 'Thunderstorm with slight hail', icon: 'storm' }],
    [99, { label: 'Thunderstorm with heavy hail', icon: 'storm' }],
  ]);

  const ICON_SHAPES = {
    sun: [
      { tag: 'circle', attrs: { cx: '12', cy: '12', r: '4' } },
      { tag: 'path', attrs: { d: 'M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41' } },
    ],
    'partly-cloudy': [
      { tag: 'path', attrs: { d: 'M12 2v2M4.93 4.93l1.41 1.41M20 12h2M19.07 4.93l-1.41 1.41M15.947 12.65a4 4 0 0 0-5.925-4.128' } },
      { tag: 'path', attrs: { d: 'M13 22H7a5 5 0 1 1 4.9-6H13a3 3 0 0 1 0 6Z' } },
    ],
    cloud: [
      { tag: 'path', attrs: { d: 'M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z' } },
    ],
    fog: [
      { tag: 'path', attrs: { d: 'M4 14.899A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 2.5 8.242' } },
      { tag: 'path', attrs: { d: 'M16 17H7M17 21H9' } },
    ],
    drizzle: [
      { tag: 'path', attrs: { d: 'M4 14.899A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 2.5 8.242' } },
      { tag: 'path', attrs: { d: 'M8 19v1M8 14v1M16 19v1M16 14v1M12 21v1M12 16v1' } },
    ],
    rain: [
      { tag: 'path', attrs: { d: 'M4 14.899A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 2.5 8.242' } },
      { tag: 'path', attrs: { d: 'M16 14v6M8 14v6M12 16v6' } },
    ],
    snow: [
      { tag: 'path', attrs: { d: 'M4 14.899A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 2.5 8.242' } },
      { tag: 'path', attrs: { d: 'M8 15h.01M8 19h.01M12 17h.01M12 21h.01M16 15h.01M16 19h.01' } },
    ],
    storm: [
      { tag: 'path', attrs: { d: 'M6 16.326A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 .5 8.973' } },
      { tag: 'path', attrs: { d: 'm13 12-3 5h4l-3 5' } },
    ],
  };

  /** @type {AbortController | null} */
  let activeController = null;
  let requestSequence = 0;

  const state = {
    unit: loadStoredUnit(),
    recentCities: loadRecentCities(),
    lastQuery: DEFAULT_CITY,
    lastLocation: null,
    locationMatches: [],
    weatherData: null,
    lastAction: null,
  };

  const els = {
    metaColorScheme: document.querySelector('meta[name="color-scheme"]'),
    themeToggle: document.getElementById('theme-toggle'),
    unitC: document.getElementById('unit-c'),
    unitF: document.getElementById('unit-f'),
    searchForm: document.getElementById('search-form'),
    cityInput: document.getElementById('city-input'),
    searchBtn: document.getElementById('search-btn'),
    recentContainer: document.getElementById('recent-container'),
    recentChips: document.getElementById('recent-chips'),
    clearRecentBtn: document.getElementById('clear-recent-btn'),
    matchesContainer: document.getElementById('matches-container'),
    matchesChips: document.getElementById('matches-chips'),
    errorBanner: document.getElementById('error-banner'),
    errorTitle: document.getElementById('error-title'),
    errorMessage: document.getElementById('error-message'),
    retryBtn: document.getElementById('retry-btn'),
    statusAnnouncer: document.getElementById('status-announcer'),
    loadingPanel: document.getElementById('loading-panel'),
    loadingText: document.getElementById('loading-text'),
    weatherContent: document.getElementById('weather-content'),
    mainEl: document.querySelector('.dashboard-main'),
    locationMeta: document.getElementById('location-meta'),
    locationName: document.getElementById('location-name'),
    locationCoords: document.getElementById('location-coords'),
    observationTime: document.getElementById('observation-time'),
    currentIcon: document.getElementById('current-icon'),
    currentTemp: document.getElementById('current-temp'),
    conditionLabel: document.getElementById('condition-label'),
    feelsLike: document.getElementById('feels-like'),
    todayRange: document.getElementById('today-range'),
    metricFeelsLike: document.getElementById('metric-feels-like'),
    metricHumidity: document.getElementById('metric-humidity'),
    metricWind: document.getElementById('metric-wind'),
    metricPressure: document.getElementById('metric-pressure'),
    forecastTimezone: document.getElementById('forecast-timezone'),
    forecastGrid: document.getElementById('forecast-grid'),
  };

  /* --------------------------------------------------------------------------
     Safe Storage Helpers
     -------------------------------------------------------------------------- */
  function safeStorageGet(key) {
    try {
      return window.localStorage.getItem(key);
    } catch {
      return null;
    }
  }

  function safeStorageSet(key, value) {
    try {
      window.localStorage.setItem(key, value);
    } catch {
      // Ignore storage quota or privacy-mode errors gracefully.
    }
  }

  function safeStorageRemove(key) {
    try {
      window.localStorage.removeItem(key);
    } catch {
      // Ignore storage errors gracefully.
    }
  }

  function loadStoredUnit() {
    const saved = safeStorageGet(STORAGE_KEYS.unit);
    return saved === 'F' ? 'F' : 'C';
  }

  function loadRecentCities() {
    const raw = safeStorageGet(STORAGE_KEYS.recent);
    if (!raw) return [];
    try {
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return parsed
        .filter((item) => typeof item === 'string' && item.trim().length > 0)
        .map((item) => item.trim())
        .slice(0, MAX_RECENT_CITIES);
    } catch {
      return [];
    }
  }

  function saveRecentCity(name) {
    const clean = name.trim();
    if (!clean) return;
    const lower = clean.toLowerCase();
    const deduped = state.recentCities.filter((item) => item.toLowerCase() !== lower);
    state.recentCities = [clean, ...deduped].slice(0, MAX_RECENT_CITIES);
    safeStorageSet(STORAGE_KEYS.recent, JSON.stringify(state.recentCities));
    renderRecentChips();
  }

  /* --------------------------------------------------------------------------
     Theme & Unit Toggle Helpers
     -------------------------------------------------------------------------- */
  function getSystemScheme() {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }

  function getRenderedScheme() {
    const content = els.metaColorScheme ? els.metaColorScheme.content : 'dark';
    if (content === 'light' || content === 'dark') {
      return content;
    }
    return getSystemScheme();
  }

  function syncThemeButtonState() {
    // Accessible action label is toggled cleanly in CSS via display: none/inline-flex.
  }

  function toggleTheme() {
    if (!els.metaColorScheme) return;
    const nextScheme = getRenderedScheme() === 'dark' ? 'light' : 'dark';
    els.metaColorScheme.content = nextScheme;
    safeStorageSet(STORAGE_KEYS.theme, nextScheme);
    syncThemeButtonState();
  }

  function setUnit(unit) {
    if (unit !== 'C' && unit !== 'F') return;
    if (state.unit === unit) return;
    state.unit = unit;
    safeStorageSet(STORAGE_KEYS.unit, unit);
    syncUnitButtons();
    if (state.lastLocation && state.weatherData) {
      renderWeather(state.lastLocation, state.weatherData);
      announce(`Units switched to degrees ${unit === 'C' ? 'Celsius' : 'Fahrenheit'}.`);
    }
  }

  function syncUnitButtons() {
    els.unitC.setAttribute('aria-pressed', String(state.unit === 'C'));
    els.unitF.setAttribute('aria-pressed', String(state.unit === 'F'));
  }

  /* --------------------------------------------------------------------------
     Formatting & Weather Code Helpers
     -------------------------------------------------------------------------- */
  function getWeatherInfo(code) {
    const numeric = Number(code);
    return WMO_CODES.get(numeric) ?? { label: 'Unknown conditions', icon: 'cloud' };
  }

  function createWeatherSvg(iconKey, size) {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', String(size));
    svg.setAttribute('height', String(size));
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');

    const shapes = ICON_SHAPES[iconKey] ?? ICON_SHAPES.cloud;
    for (const shape of shapes) {
      const node = document.createElementNS(SVG_NS, shape.tag);
      for (const [attr, value] of Object.entries(shape.attrs)) {
        node.setAttribute(attr, value);
      }
      svg.appendChild(node);
    }
    return svg;
  }

  function convertTemp(value, sourceUnit, targetUnit) {
    const num = Number(value);
    if (!Number.isFinite(num)) return null;
    const isSourceFahrenheit = typeof sourceUnit === 'string' && sourceUnit.includes('F');
    if (targetUnit === 'F' && !isSourceFahrenheit) {
      return (num * 9) / 5 + 32;
    }
    if (targetUnit === 'C' && isSourceFahrenheit) {
      return ((num - 32) * 5) / 9;
    }
    return num;
  }

  function formatTemp(value, sourceUnit, includeScale = true) {
    const converted = convertTemp(value, sourceUnit, state.unit);
    if (converted === null) return '—';
    const rounded = Math.round(converted);
    return includeScale ? `${rounded}°${state.unit}` : `${rounded}°`;
  }

  function formatCoords(lat, lon) {
    const latNum = Number(lat);
    const lonNum = Number(lon);
    if (!Number.isFinite(latNum) || !Number.isFinite(lonNum)) return 'Coordinates unavailable';
    const latDir = latNum >= 0 ? 'N' : 'S';
    const lonDir = lonNum >= 0 ? 'E' : 'W';
    return `${Math.abs(latNum).toFixed(2)}° ${latDir}, ${Math.abs(lonNum).toFixed(2)}° ${lonDir}`;
  }

  function formatForecastDate(dateStr, index) {
    if (typeof dateStr !== 'string') {
      return { day: `Day ${index + 1}`, date: '' };
    }
    const parts = dateStr.split('-').map(Number);
    if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) {
      return { day: dateStr, date: '' };
    }
    const [year, month, day] = parts;
    const utcDate = new Date(Date.UTC(year, month - 1, day));
    const dayLabel =
      index === 0
        ? 'Today'
        : new Intl.DateTimeFormat('en-US', { weekday: 'short', timeZone: 'UTC' }).format(utcDate);
    const dateLabel = new Intl.DateTimeFormat('en-US', {
      month: 'short',
      day: 'numeric',
      timeZone: 'UTC',
    }).format(utcDate);
    return { day: dayLabel, date: dateLabel };
  }

  function formatObservationTime(isoLocal, tzAbbr) {
    if (typeof isoLocal !== 'string' || !isoLocal.includes('T')) {
      return 'Updated recently';
    }
    const [datePart, timePart] = isoLocal.split('T');
    const dateParts = datePart.split('-').map(Number);
    const timeLabel = timePart.slice(0, 5);
    const tzLabel = typeof tzAbbr === 'string' && tzAbbr.trim() ? ` ${tzAbbr.trim()}` : '';
    if (dateParts.length === 3 && dateParts.every((n) => Number.isFinite(n))) {
      const utcDate = new Date(Date.UTC(dateParts[0], dateParts[1] - 1, dateParts[2]));
      const formattedDate = new Intl.DateTimeFormat('en-US', {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
        timeZone: 'UTC',
      }).format(utcDate);
      return `${formattedDate}, ${timeLabel}${tzLabel}`;
    }
    return `${timeLabel}${tzLabel}`;
  }

  function formatLocationSubtitle(loc) {
    const parts = [loc.admin1, loc.country].filter((p) => typeof p === 'string' && p.trim().length > 0);
    return parts.join(', ') || 'Location';
  }

  /* --------------------------------------------------------------------------
     UI State & Accessibility Helpers
     -------------------------------------------------------------------------- */
  function announce(message) {
    els.statusAnnouncer.textContent = '';
    // Slight delay lets screen readers reliably announce consecutive updates.
    window.setTimeout(() => {
      els.statusAnnouncer.textContent = message;
    }, 50);
  }

  function setLoading(isLoading, message = 'Fetching live weather data…') {
    els.loadingPanel.hidden = !isLoading;
    els.loadingText.textContent = message;
    els.mainEl.setAttribute('aria-busy', String(isLoading));
    if (isLoading) {
      els.weatherContent.hidden = true;
      hideError();
    }
  }

  function showError(title, message, options = { showRetry: true }) {
    els.errorTitle.textContent = title;
    els.errorMessage.textContent = message;
    els.retryBtn.hidden = !options.showRetry;
    els.errorBanner.hidden = false;
  }

  function hideError() {
    els.errorBanner.hidden = true;
    els.errorTitle.textContent = '';
    els.errorMessage.textContent = '';
    els.cityInput.removeAttribute('aria-invalid');
    els.cityInput.setAttribute('aria-describedby', 'search-hint');
  }

  /* --------------------------------------------------------------------------
     Networking with AbortController + Timeout
     -------------------------------------------------------------------------- */
  function createRequestSignal(userSignal, timeoutMs) {
    if (
      typeof AbortSignal !== 'undefined' &&
      typeof AbortSignal.timeout === 'function' &&
      typeof AbortSignal.any === 'function'
    ) {
      return {
        signal: AbortSignal.any([userSignal, AbortSignal.timeout(timeoutMs)]),
        cleanup: () => {},
      };
    }

    // Fallback for older browsers without AbortSignal.any / AbortSignal.timeout.
    const combinedController = new AbortController();
    let timedOut = false;

    const onUserAbort = () => {
      combinedController.abort(userSignal.reason);
    };

    if (userSignal.aborted) {
      onUserAbort();
    } else {
      userSignal.addEventListener('abort', onUserAbort, { once: true });
    }

    const timerId = window.setTimeout(() => {
      timedOut = true;
      const err = new Error(`Request timed out after ${timeoutMs}ms`);
      err.name = 'TimeoutError';
      combinedController.abort(err);
    }, timeoutMs);

    return {
      signal: combinedController.signal,
      cleanup: () => {
        window.clearTimeout(timerId);
        userSignal.removeEventListener('abort', onUserAbort);
      },
      didTimeout: () => timedOut,
    };
  }

  async function fetchJson(url, userSignal) {
    const req = createRequestSignal(userSignal, REQUEST_TIMEOUT_MS);
    try {
      const response = await fetch(url, { signal: req.signal });
      if (!response.ok) {
        const httpErr = new Error(`Server responded with HTTP ${response.status} (${response.statusText || 'Error'}).`);
        httpErr.name = 'HttpError';
        httpErr.status = response.status;
        throw httpErr;
      }
      return await response.json();
    } catch (err) {
      if (req.didTimeout && req.didTimeout()) {
        const timeoutErr = new Error('The weather service took too long to respond.', { cause: err });
        timeoutErr.name = 'TimeoutError';
        throw timeoutErr;
      }
      if (err && err.name === 'TimeoutError') {
        const timeoutErr = new Error('The weather service took too long to respond.', { cause: err });
        timeoutErr.name = 'TimeoutError';
        throw timeoutErr;
      }
      throw err;
    } finally {
      req.cleanup();
    }
  }

  function buildGeocodingUrl(cityName) {
    const url = new URL(GEOCODING_ENDPOINT);
    url.searchParams.set('name', cityName);
    url.searchParams.set('count', '5');
    url.searchParams.set('language', 'en');
    url.searchParams.set('format', 'json');
    return url.toString();
  }

  function buildForecastUrl(latitude, longitude) {
    const url = new URL(FORECAST_ENDPOINT);
    url.searchParams.set('latitude', String(latitude));
    url.searchParams.set('longitude', String(longitude));
    url.searchParams.set(
      'current',
      'temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m,surface_pressure',
    );
    url.searchParams.set(
      'daily',
      'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max',
    );
    url.searchParams.set('timezone', 'auto');
    return url.toString();
  }

  function isValidForecastPayload(data) {
    return (
      data &&
      typeof data === 'object' &&
      data.current &&
      typeof data.current === 'object' &&
      data.current_units &&
      typeof data.current_units === 'object' &&
      data.daily &&
      typeof data.daily === 'object' &&
      Array.isArray(data.daily.time) &&
      data.daily.time.length > 0 &&
      data.daily_units &&
      typeof data.daily_units === 'object'
    );
  }

  function cancelActiveRequest() {
    if (activeController) {
      activeController.abort();
      activeController = null;
    }
  }

  function describeError(err) {
    if (!navigator.onLine) {
      return {
        title: 'No internet connection',
        message: 'You appear to be offline. Reconnect to the internet and press Retry.',
      };
    }
    if (err.name === 'TimeoutError') {
      return {
        title: 'Request timed out',
        message: 'Open-Meteo did not respond within 10 seconds. Check your connection and try again.',
      };
    }
    if (err.name === 'CityNotFoundError') {
      return {
        title: 'City not found',
        message: err.message,
      };
    }
    if (err.name === 'HttpError') {
      return {
        title: 'Weather service error',
        message: `${err.message} Please try again in a moment.`,
      };
    }
    if (err.name === 'InvalidPayloadError') {
      return {
        title: 'Incomplete forecast data',
        message: err.message,
      };
    }
    return {
      title: 'Network request failed',
      message: 'Could not reach the Open-Meteo API. Check your network connection and press Retry.',
    };
  }

  /* --------------------------------------------------------------------------
     Chained Fetch Actions: Geocoding -> Forecast
     -------------------------------------------------------------------------- */
  async function loadWeatherForCity(rawCityName, options = { saveRecent: true }) {
    const city = typeof rawCityName === 'string' ? rawCityName.trim() : '';
    if (!city) {
      els.cityInput.setAttribute('aria-invalid', 'true');
      els.cityInput.setAttribute('aria-describedby', 'search-hint error-message');
      showError('Enter a city name', 'Please type a city name before searching (for example, Chennai or Tokyo).', {
        showRetry: false,
      });
      els.cityInput.focus();
      return;
    }

    hideError();
    cancelActiveRequest();

    const controller = new AbortController();
    activeController = controller;
    const seq = ++requestSequence;

    state.lastQuery = city;
    state.lastAction = () => loadWeatherForCity(city, options);

    setLoading(true, `Searching for “${city}”…`);

    try {
      const geoData = await fetchJson(buildGeocodingUrl(city), controller.signal);
      if (seq !== requestSequence) return;

      const results = Array.isArray(geoData?.results) ? geoData.results : [];
      if (results.length === 0) {
        const notFound = new Error(`No matching locations were found for “${city}”. Try a nearby city or check the spelling.`);
        notFound.name = 'CityNotFoundError';
        throw notFound;
      }

      const selectedLocation = results[0];
      state.locationMatches = results;
      els.loadingText.textContent = `Loading forecast for ${selectedLocation.name}…`;

      const forecastData = await fetchJson(
        buildForecastUrl(selectedLocation.latitude, selectedLocation.longitude),
        controller.signal,
      );
      if (seq !== requestSequence) return;

      if (!isValidForecastPayload(forecastData)) {
        const invalid = new Error('The forecast response was missing required weather fields.');
        invalid.name = 'InvalidPayloadError';
        throw invalid;
      }

      state.lastLocation = selectedLocation;
      state.weatherData = forecastData;

      if (options.saveRecent) {
        saveRecentCity(selectedLocation.name);
      }

      setLoading(false);
      renderMatchesChips(results, selectedLocation);
      renderWeather(selectedLocation, forecastData);
      announceWeather(selectedLocation, forecastData);
    } catch (err) {
      if (seq !== requestSequence) return;
      if (err && err.name === 'AbortError') {
        return; // Silently ignore stale canceled requests.
      }
      setLoading(false);
      const { title, message } = describeError(err);
      showError(title, message, { showRetry: true });
      // Keep previous successful data visible if available so screen is never blank.
      if (state.lastLocation && state.weatherData) {
        els.weatherContent.hidden = false;
      }
    } finally {
      if (activeController === controller) {
        activeController = null;
      }
    }
  }

  async function loadWeatherForLocation(location) {
    if (!location) return;

    hideError();
    cancelActiveRequest();

    const controller = new AbortController();
    activeController = controller;
    const seq = ++requestSequence;

    state.lastAction = () => loadWeatherForLocation(location);
    setLoading(true, `Loading forecast for ${location.name}…`);

    try {
      const forecastData = await fetchJson(
        buildForecastUrl(location.latitude, location.longitude),
        controller.signal,
      );
      if (seq !== requestSequence) return;

      if (!isValidForecastPayload(forecastData)) {
        const invalid = new Error('The forecast response was missing required weather fields.');
        invalid.name = 'InvalidPayloadError';
        throw invalid;
      }

      state.lastLocation = location;
      state.weatherData = forecastData;

      saveRecentCity(location.name);
      setLoading(false);
      renderMatchesChips(state.locationMatches, location);
      renderWeather(location, forecastData);
      announceWeather(location, forecastData);
    } catch (err) {
      if (seq !== requestSequence) return;
      if (err && err.name === 'AbortError') {
        return;
      }
      setLoading(false);
      const { title, message } = describeError(err);
      showError(title, message, { showRetry: true });
      if (state.lastLocation && state.weatherData) {
        els.weatherContent.hidden = false;
      }
    } finally {
      if (activeController === controller) {
        activeController = null;
      }
    }
  }

  /* --------------------------------------------------------------------------
     Dynamic DOM Rendering (zero innerHTML — createElement & textContent only)
     -------------------------------------------------------------------------- */
  function renderRecentChips() {
    if (state.recentCities.length === 0) {
      els.recentContainer.hidden = true;
      els.recentChips.replaceChildren();
      return;
    }

    const activeLower = state.lastLocation?.name?.toLowerCase() ?? '';
    const buttons = state.recentCities.map((city) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'chip-btn';
      btn.textContent = city;
      btn.setAttribute('aria-pressed', String(city.toLowerCase() === activeLower));
      btn.addEventListener('click', () => {
        els.cityInput.value = city;
        loadWeatherForCity(city, { saveRecent: true });
      });
      return btn;
    });

    els.recentChips.replaceChildren(...buttons);
    els.recentContainer.hidden = false;
  }

  function renderMatchesChips(matches, selected) {
    if (!Array.isArray(matches) || matches.length <= 1) {
      els.matchesContainer.hidden = true;
      els.matchesChips.replaceChildren();
      return;
    }

    const buttons = matches.map((loc) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'chip-btn';
      const labelParts = [loc.name, loc.admin1, loc.country_code || loc.country].filter(
        (part) => typeof part === 'string' && part.trim().length > 0,
      );
      btn.textContent = labelParts.join(', ');
      const isSelected = selected && loc.id === selected.id;
      btn.setAttribute('aria-pressed', String(Boolean(isSelected)));
      btn.addEventListener('click', () => {
        if (!isSelected) {
          els.cityInput.value = loc.name;
          loadWeatherForLocation(loc);
        }
      });
      return btn;
    });

    els.matchesChips.replaceChildren(...buttons);
    els.matchesContainer.hidden = false;
  }

  function renderWeather(location, data) {
    const current = data.current;
    const currentUnits = data.current_units;
    const daily = data.daily;
    const dailyUnits = data.daily_units;

    const weatherInfo = getWeatherInfo(current.weather_code);
    const tempDisplay = formatTemp(current.temperature_2m, currentUnits.temperature_2m);
    const feelsDisplay = formatTemp(current.apparent_temperature, currentUnits.apparent_temperature);
    const humidityUnit = currentUnits.relative_humidity_2m ?? '%';
    const windUnit = currentUnits.wind_speed_10m ?? 'km/h';
    const pressureUnit = currentUnits.surface_pressure ?? 'hPa';

    els.locationMeta.textContent = formatLocationSubtitle(location);
    els.locationName.textContent = location.name;
    els.locationCoords.textContent = formatCoords(location.latitude, location.longitude);
    els.observationTime.textContent = formatObservationTime(current.time, data.timezone_abbreviation);

    els.currentIcon.replaceChildren(createWeatherSvg(weatherInfo.icon, 44));
    els.currentTemp.textContent = tempDisplay;
    els.conditionLabel.textContent = weatherInfo.label;
    els.feelsLike.textContent = `Feels like ${feelsDisplay}`;

    const todayMax = Array.isArray(daily.temperature_2m_max) ? daily.temperature_2m_max[0] : null;
    const todayMin = Array.isArray(daily.temperature_2m_min) ? daily.temperature_2m_min[0] : null;
    els.todayRange.textContent = `High ${formatTemp(todayMax, dailyUnits.temperature_2m_max)} · Low ${formatTemp(todayMin, dailyUnits.temperature_2m_min)}`;

    els.metricFeelsLike.textContent = feelsDisplay;
    els.metricHumidity.textContent = Number.isFinite(Number(current.relative_humidity_2m))
      ? `${Math.round(Number(current.relative_humidity_2m))}${humidityUnit}`
      : '—';
    els.metricWind.textContent = Number.isFinite(Number(current.wind_speed_10m))
      ? `${Number(current.wind_speed_10m).toFixed(1)} ${windUnit}`
      : '—';
    els.metricPressure.textContent = Number.isFinite(Number(current.surface_pressure))
      ? `${Math.round(Number(current.surface_pressure))} ${pressureUnit}`
      : '—';

    els.forecastTimezone.textContent = data.timezone ? `Timezone: ${data.timezone}` : '';
    renderForecast(daily, dailyUnits);

    document.title = `${location.name} ${tempDisplay} — ${weatherInfo.label} | WeatherPulse`;
    els.weatherContent.hidden = false;
    renderRecentChips();
  }

  function renderForecast(daily, dailyUnits) {
    const times = daily.time.slice(0, FORECAST_DAYS);
    const maxTemps = Array.isArray(daily.temperature_2m_max) ? daily.temperature_2m_max : [];
    const minTemps = Array.isArray(daily.temperature_2m_min) ? daily.temperature_2m_min : [];
    const codes = Array.isArray(daily.weather_code) ? daily.weather_code : [];
    const precipProbs = Array.isArray(daily.precipitation_probability_max)
      ? daily.precipitation_probability_max
      : [];
    const precipUnit = dailyUnits.precipitation_probability_max ?? '%';

    // Determine the 5-day min/max span for the visual range bars.
    let weekMin = Infinity;
    let weekMax = -Infinity;
    for (let i = 0; i < times.length; i += 1) {
      const low = convertTemp(minTemps[i], dailyUnits.temperature_2m_min, state.unit);
      const high = convertTemp(maxTemps[i], dailyUnits.temperature_2m_max, state.unit);
      if (low !== null && low < weekMin) weekMin = low;
      if (high !== null && high > weekMax) weekMax = high;
    }
    const span = weekMax > weekMin ? weekMax - weekMin : 1;

    const cards = times.map((dateStr, index) => {
      const { day, date } = formatForecastDate(dateStr, index);
      const info = getWeatherInfo(codes[index]);
      const lowVal = convertTemp(minTemps[index], dailyUnits.temperature_2m_min, state.unit);
      const highVal = convertTemp(maxTemps[index], dailyUnits.temperature_2m_max, state.unit);
      const precipVal = precipProbs[index];

      const li = document.createElement('li');
      li.className = index === 0 ? 'forecast-card forecast-card-today' : 'forecast-card';

      // Row 1: Day & Date
      const dayWrap = document.createElement('div');
      dayWrap.className = 'forecast-day-wrap';

      const dayEl = document.createElement('h3');
      dayEl.className = 'forecast-day';
      dayEl.textContent = day;

      const dateEl = document.createElement('span');
      dateEl.className = 'forecast-date';
      dateEl.textContent = date;

      dayWrap.append(dayEl, dateEl);

      // Row 2: Weather icon & precipitation chance
      const iconRow = document.createElement('div');
      iconRow.className = 'forecast-icon-row';

      const iconWrap = document.createElement('span');
      iconWrap.className = 'forecast-icon';
      iconWrap.appendChild(createWeatherSvg(info.icon, 22));

      const precipEl = document.createElement('span');
      precipEl.className = 'forecast-precip';
      const hasPrecip = Number.isFinite(Number(precipVal));
      precipEl.textContent = hasPrecip ? `${Math.round(Number(precipVal))}${precipUnit} rain` : '—';

      iconRow.append(iconWrap, precipEl);

      // Row 3: Condition label
      const conditionEl = document.createElement('p');
      conditionEl.className = 'forecast-condition';
      conditionEl.textContent = info.label;

      // Row 4: Range bar & High/Low temps
      const tempsWrap = document.createElement('div');
      tempsWrap.className = 'forecast-temps';

      const track = document.createElement('div');
      track.className = 'temp-bar-track';
      track.setAttribute('aria-hidden', 'true');

      if (lowVal !== null && highVal !== null) {
        const fill = document.createElement('div');
        fill.className = 'temp-bar-fill';
        const startPct = Math.max(0, Math.min(100, ((lowVal - weekMin) / span) * 100));
        const widthPct = Math.max(8, Math.min(100 - startPct, ((highVal - lowVal) / span) * 100));
        fill.style.insetInlineStart = `${startPct.toFixed(1)}%`;
        fill.style.inlineSize = `${widthPct.toFixed(1)}%`;
        track.appendChild(fill);
      }

      const labels = document.createElement('div');
      labels.className = 'temp-labels';

      const lowLabel = document.createElement('span');
      lowLabel.className = 'temp-low';
      lowLabel.textContent = `L ${formatTemp(minTemps[index], dailyUnits.temperature_2m_min, false)}`;

      const highLabel = document.createElement('span');
      highLabel.className = 'temp-high';
      highLabel.textContent = `H ${formatTemp(maxTemps[index], dailyUnits.temperature_2m_max, false)}`;

      labels.append(lowLabel, highLabel);
      tempsWrap.append(track, labels);

      li.append(dayWrap, iconRow, conditionEl, tempsWrap);
      return li;
    });

    els.forecastGrid.replaceChildren(...cards);
  }

  function announceWeather(location, data) {
    const info = getWeatherInfo(data.current.weather_code);
    const temp = formatTemp(data.current.temperature_2m, data.current_units.temperature_2m);
    const scale = state.unit === 'C' ? 'Celsius' : 'Fahrenheit';
    const numericTemp = temp.replace(`°${state.unit}`, ` degrees ${scale}`);
    announce(`Showing live weather for ${formatLocationSubtitle(location)}, ${location.name}: ${numericTemp}, ${info.label}.`);
  }

  /* --------------------------------------------------------------------------
     Event Listeners & Initialization
     -------------------------------------------------------------------------- */
  function init() {
    syncUnitButtons();
    syncThemeButtonState();
    renderRecentChips();

    els.themeToggle.addEventListener('click', toggleTheme);

    els.unitC.addEventListener('click', () => setUnit('C'));
    els.unitF.addEventListener('click', () => setUnit('F'));

    els.searchForm.addEventListener('submit', (event) => {
      event.preventDefault();
      loadWeatherForCity(els.cityInput.value, { saveRecent: true });
    });

    els.cityInput.addEventListener('input', () => {
      if (els.cityInput.getAttribute('aria-invalid') === 'true' && els.cityInput.value.trim().length > 0) {
        els.cityInput.removeAttribute('aria-invalid');
        els.cityInput.setAttribute('aria-describedby', 'search-hint');
      }
    });

    els.retryBtn.addEventListener('click', () => {
      if (typeof state.lastAction === 'function') {
        state.lastAction();
      } else {
        loadWeatherForCity(state.lastQuery || DEFAULT_CITY, { saveRecent: true });
      }
    });

    els.clearRecentBtn.addEventListener('click', () => {
      state.recentCities = [];
      safeStorageRemove(STORAGE_KEYS.recent);
      renderRecentChips();
      announce('Recent searches cleared.');
    });

    // Sync theme changes across browser tabs.
    window.addEventListener('storage', (event) => {
      if (event.key === STORAGE_KEYS.theme && els.metaColorScheme) {
        if (event.newValue === 'light' || event.newValue === 'dark') {
          els.metaColorScheme.content = event.newValue;
        }
        syncThemeButtonState();
      }
      if (event.key === STORAGE_KEYS.unit) {
        const nextUnit = event.newValue === 'F' ? 'F' : 'C';
        if (state.unit !== nextUnit) {
          state.unit = nextUnit;
          syncUnitButtons();
          if (state.lastLocation && state.weatherData) {
            renderWeather(state.lastLocation, state.weatherData);
          }
        }
      }
      if (event.key === STORAGE_KEYS.recent) {
        state.recentCities = loadRecentCities();
        renderRecentChips();
      }
    });

    // Sync toggle button aria-pressed if OS color scheme changes.
    window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', syncThemeButtonState);

    // Load default city on initial page load without polluting recent searches.
    loadWeatherForCity(DEFAULT_CITY, { saveRecent: false });
  }

  init();
})();
