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

const compassStatus = {
  vertical: 'Visada vertical',
  invalid: 'Sem leitura da bússola',
  denied: 'Bússola bloqueada',
  unavailable: 'Bússola indisponível'
};

// A medição na importação e a câmera usam o mesmo eixo da lente traseira.
// Esta assinatura é independente do GPS e do acesso à câmera.
function watchCompass(onReading, onIssue) {
  const orientation = window.DeviceOrientationEvent;
  let active = true;
  function onOrientation(event) {
    const { alpha, beta, gamma, webkitCompassHeading, webkitCompassAccuracy } = event;
    const webkit = Number.isFinite(webkitCompassHeading);
    // O evento relativo do Android também chega junto com o absoluto.
    // Seu alpha arbitrário e o rumo de deslocamento do GPS não são azimutes da foto.
    if (!webkit && !event.absolute && event.type !== 'deviceorientationabsolute') return;
    if (![beta, gamma].every(Number.isFinite) ||
        (webkit ? webkitCompassHeading < 0 || webkitCompassHeading > 360 ||
          webkitCompassAccuracy < 0 : !Number.isFinite(alpha))) {
      onIssue('invalid');
      return;
    }
    const degrees = rearAzimuth(webkit ? webkitCompassHeading : -alpha, beta, gamma);
    if (degrees === null) {
      onIssue('vertical');
      return;
    }
    const source = webkit ? 'webkitCompassHeading' : event.type;
    onReading({ degrees, source, reference: 'M' });
  }
  function listen() {
    if (!active) return;
    window.addEventListener('deviceorientationabsolute', onOrientation);
    window.addEventListener('deviceorientation', onOrientation);
  }
  if (orientation?.requestPermission) {
    const denied = () => { if (active) onIssue('denied'); };
    try {
      orientation.requestPermission(true).then(result => result === 'granted' ? listen() : denied(), denied);
    } catch {
      denied();
    }
  } else if (orientation || 'ondeviceorientationabsolute' in window) {
    listen();
  } else {
    onIssue('unavailable');
  }
  return () => {
    active = false;
    window.removeEventListener('deviceorientationabsolute', onOrientation);
    window.removeEventListener('deviceorientation', onOrientation);
  };
}

// Só a primeira leitura válida deste toque é aplicada à foto importada.
export async function readCompass(signal, onTilt = () => {}) {
  let stop, timer, abort;
  try {
    return await new Promise((resolve, reject) => {
      abort = () => reject(new DOMException('Leitura cancelada.', 'AbortError'));
      if (signal.aborted) return abort();
      signal.addEventListener('abort', abort, {once:true});
      timer = setTimeout(() => reject(new Error('Sem leitura. Mova o celular e tente de novo.')), HEADING_MAX_AGE);
      stop = watchCompass(resolve, issue => {
        if (issue === 'vertical') onTilt();
        if (issue === 'denied') reject(new Error('Bússola bloqueada. Permita o acesso aos sensores e tente de novo.'));
        if (issue === 'unavailable') reject(new Error('Bússola indisponível. Digite o azimute ou copie de outra foto.'));
      });
    });
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', abort);
    stop?.();
  }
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

  onUpdate(state);
  const stopCompass = watchCompass(heading => {
    headingTime = Date.now();
    if (state.heading?.degrees === heading.degrees && state.heading.source === heading.source) return;
    update({ heading, headingStatus: 'Bússola ativa' });
  }, issue => noHeading(compassStatus[issue]));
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
    stopCompass();
    if (watch != null) geo.clearWatch(watch);
  };
}
