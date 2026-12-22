const RAD = Math.PI / 180;
const GPS_MAX_AGE = 60_000;
const HEADING_MAX_AGE = 8_000;
const locationOptions = { enableHighAccuracy: true, maximumAge: 0, timeout: 20_000 };

// A câmera traseira aponta para -Z. Projete esse eixo no plano horizontal
// antes de aplicar o giro em torno da vertical. A rotação da tela não muda -Z.
// https://www.w3.org/TR/orientation-event/#worked-example
function rearAzimuth(yaw, beta, gamma) {
  const east = -Math.sin(gamma * RAD);
  const north = Math.sin(beta * RAD) * Math.cos(gamma * RAD);
  // Com a lente a menos de 1° da vertical não há uma visada horizontal útil.
  if (Math.hypot(east, north) < Math.sin(RAD)) return null;
  const degrees = yaw + Math.atan2(east, north) / RAD;
  return Math.round((degrees + 720) * 10) % 3600 / 10;
}

// Chamar diretamente no clique que abre a câmera, antes de qualquer await.
export function startSensors(onUpdate) {
  const geo = navigator.geolocation;
  const orientation = window.DeviceOrientationEvent;
  let active = true, watch, headingTime = Date.now(), lastRequest = 0;
  let state = {
    gps: null, heading: null,
    gpsStatus: geo ? 'Buscando GPS…' : 'GPS indisponível',
    headingStatus: orientation ? 'Buscando norte…' : 'Bússola indisponível'
  };

  function update(changes) {
    if (!active) return;
    state = { ...state, ...changes };
    onUpdate(state);
  }

  function onLocation({ coords, timestamp }) {
    const { latitude, longitude, accuracy, altitude } = coords;
    if (![latitude, longitude, accuracy, timestamp].every(Number.isFinite) ||
        Math.abs(latitude) > 90 || Math.abs(longitude) > 180 || accuracy < 0 ||
        Date.now() - timestamp > GPS_MAX_AGE || timestamp < state.gps?.timestamp) return;
    const gps = {
      latitude, longitude, accuracy, timestamp,
      altitude: Number.isFinite(altitude) ? altitude : null
    };
    update({ gps, gpsStatus: 'GPS ativo' });
  }

  function onLocationError(error) {
    if (error.code === 1) update({ gps: null, gpsStatus: 'Localização bloqueada' });
    else if (!state.gps) update({ gpsStatus: 'Sem sinal de GPS' });
  }

  function noHeading(reason) {
    if (state.headingStatus !== reason) update({ heading: null, headingStatus: reason });
  }

  function onOrientation(event) {
    const { alpha, beta, gamma, webkitCompassHeading, webkitCompassAccuracy } = event;
    const webkit = Number.isFinite(webkitCompassHeading);
    // O evento relativo do Android também chega junto com o absoluto.
    // Seu alpha arbitrário e o rumo de deslocamento do GPS não são azimutes da foto.
    if (!webkit && !event.absolute && event.type !== 'deviceorientationabsolute') return;
    if (![beta, gamma].every(Number.isFinite) ||
        (webkit ? webkitCompassHeading < 0 || webkitCompassHeading > 360 ||
          webkitCompassAccuracy < 0 : !Number.isFinite(alpha))) {
      noHeading('Sem leitura da bússola');
      return;
    }
    const degrees = rearAzimuth(webkit ? webkitCompassHeading : -alpha, beta, gamma);
    if (degrees === null) {
      noHeading('Visada vertical');
      return;
    }
    headingTime = Date.now();
    const source = webkit ? 'webkitCompassHeading' : event.type;
    if (state.heading?.degrees === degrees && state.heading.source === source) return;
    // Referência magnética do aparelho, sem correção de declinação.
    update({ heading: { degrees, source, reference: 'M' }, headingStatus: 'Bússola ativa' });
  }

  function listen() {
    if (!active) return;
    headingTime = Date.now();
    window.addEventListener('deviceorientationabsolute', onOrientation);
    window.addEventListener('deviceorientation', onOrientation);
  }

  onUpdate(state);
  if (orientation?.requestPermission) {
    const denied = () => noHeading('Bússola bloqueada');
    try {
      orientation.requestPermission(true).then(result => result === 'granted' ? listen() : denied(), denied);
    } catch {
      denied();
    }
  } else {
    listen();
  }
  try {
    watch = geo?.watchPosition(onLocation, onLocationError, locationOptions);
  } catch {
    update({ gpsStatus: 'GPS indisponível' });
  }

  const timer = setInterval(() => {
    const now = Date.now();
    if (now - headingTime > HEADING_MAX_AGE) {
      if (state.heading) noHeading('Mova o aparelho');
      else if (state.headingStatus === 'Buscando norte…') noHeading('Bússola indisponível');
    }
    // Alguns aparelhos param de enviar posições enquanto estão imóveis.
    if (state.gps && now - state.gps.timestamp > GPS_MAX_AGE / 2 &&
        now - lastRequest > GPS_MAX_AGE / 2) {
      lastRequest = now;
      geo.getCurrentPosition?.(onLocation, onLocationError, locationOptions);
    }
    if (state.gps && now - state.gps.timestamp > GPS_MAX_AGE) {
      update({ gps: null, gpsStatus: 'GPS desatualizado' });
    }
  }, 1000);

  return () => {
    if (!active) return;
    active = false;
    clearInterval(timer);
    window.removeEventListener('deviceorientationabsolute', onOrientation);
    window.removeEventListener('deviceorientation', onOrientation);
    if (watch != null) geo.clearWatch(watch);
  };
}
