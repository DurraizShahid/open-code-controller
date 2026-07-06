/**
 * Minimal static file server for production mode.
 *
 * Next.js static export generates absolute paths like "/_next/static/..."
 * which break when loaded via Electron's loadFile() (file:// protocol)
 * because the browser resolves them against the filesystem root instead
 * of the out/ directory. This server serves the out/ directory via HTTP
 * so that absolute paths resolve correctly.
 */

const http = require('http');
const fs = require('fs');
const path = require('path');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
  '.map': 'application/json',
};

/**
 * Content Security Policy for production mode.
 * This is also set via a <meta> tag in the HTML layout for dev mode coverage.
 * - 'unsafe-inline' required for Next.js inline scripts/styles in static export
 * - No 'unsafe-eval' — the Electron warning is for CSP without it
 * - connect-src allows localhost for dev HMR (ws) and REST API (http)
 */
const CSP_HEADER = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  "connect-src 'self' http://localhost:* ws://localhost:*",
  "form-action 'none'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
].join('; ');

class StaticServer {
  constructor(rootDir, port = 0) {
    this._rootDir = path.resolve(rootDir);
    this._port = port;
    this._server = null;
  }

  /**
   * Start the HTTP server. Returns the port it's listening on.
   */
  async start() {
    return new Promise((resolve, reject) => {
      this._server = http.createServer((req, res) => this._handle(req, res));

      this._server.on('error', (err) => {
        reject(err);
      });

      this._server.listen(this._port, '127.0.0.1', () => {
        const address = this._server.address();
        resolve(address.port);
      });
    });
  }

  /**
   * Stop the server.
   */
  stop() {
    if (this._server) {
      this._server.close();
      this._server = null;
    }
  }

  _handle(req, res) {
    // Parse the URL — default to index.html for /
    let reqPath = req.url.split('?')[0];
    if (reqPath === '/' || reqPath === '') {
      reqPath = '/index.html';
    }

    const filePath = path.join(this._rootDir, reqPath);

    // Prevent directory traversal outside root
    if (!filePath.startsWith(this._rootDir)) {
      res.writeHead(403);
      res.end('Forbidden');
      return;
    }

    fs.readFile(filePath, (err, data) => {
      if (err) {
        if (err.code === 'ENOENT') {
          // Try index.html for SPA-like routing (/_not-found, etc.)
          const indexPath = path.join(this._rootDir, 'index.html');
          fs.readFile(indexPath, (err2, data2) => {
            if (err2) {
              res.writeHead(404);
              res.end('Not Found');
              return;
            }
            res.writeHead(200, {
              'Content-Type': 'text/html; charset=utf-8',
              'Content-Security-Policy': CSP_HEADER,
            });
            res.end(data2);
          });
          return;
        }
        res.writeHead(500);
        res.end('Internal Server Error');
        return;
      }

      const ext = path.extname(filePath).toLowerCase();
      const contentType = MIME_TYPES[ext] || 'application/octet-stream';
      const headers = { 'Content-Type': contentType };
      // Apply CSP to HTML responses for defense in depth
      if (ext === '.html') {
        headers['Content-Security-Policy'] = CSP_HEADER;
      }
      res.writeHead(200, headers);
      res.end(data);
    });
  }
}

module.exports = { StaticServer };
