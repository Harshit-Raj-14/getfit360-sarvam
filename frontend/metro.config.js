// Metro config: Expo's defaults, plus a development convenience.
//
// With EXPO_PUBLIC_API_URL=/api/v1 the app sends its API calls to the dev server it was
// loaded from, and the dev server forwards them to the API running on this computer. A phone
// that can open the app (over the LAN or Expo's tunnel) can then use the API too, with no
// firewall changes and no LAN address to configure. It only exists while `expo start` runs;
// builds talk to the API's real address.
const http = require('http');
const { getDefaultConfig } = require('expo/metro-config');

const API = new URL(process.env.API_PROXY_TARGET || 'http://localhost:8080');

const config = getDefaultConfig(__dirname);

config.server = {
  ...config.server,
  enhanceMiddleware: middleware => (req, res, next) => {
    // The API, and the page behind the button in a sign-in email (server/index.ts: /code).
    if (!req.url.startsWith('/api/') && !/^\/code([?#]|$)/.test(req.url)) return middleware(req, res, next);

    const forwarded = http.request(
      { hostname: API.hostname, port: API.port, path: req.url, method: req.method, headers: { ...req.headers, host: API.host } },
      answer => {
        res.writeHead(answer.statusCode, answer.headers);
        answer.pipe(res);
      },
    );
    forwarded.on('error', () => {
      res.writeHead(502, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: { code: 'API_NOT_RUNNING', message: 'The API server is not running on the development computer' } }));
    });
    req.pipe(forwarded);
  },
};

module.exports = config;
