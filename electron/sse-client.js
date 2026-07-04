const http = require('http');

class SSEClient {
  constructor(port = 4096) {
    this.port = port;
    this.connection = null;
    this.listeners = new Map();
    this.reconnectAttempts = 0;
    this.maxReconnectAttempts = 5;
    this.reconnectDelay = 1000;
  }

  connect() {
    return new Promise((resolve, reject) => {
      const req = http.get(`http://localhost:${this.port}/event`, (res) => {
        if (res.statusCode !== 200) {
          reject(new Error(`SSE connection failed with status ${res.statusCode}`));
          return;
        }

        this.connection = res;
        this.reconnectAttempts = 0;

        let buffer = '';

        res.on('data', (chunk) => {
          buffer += chunk.toString();
          
          // Process SSE messages (separated by double newlines)
          const messages = buffer.split('\n\n');
          buffer = messages.pop(); // Keep incomplete message in buffer

          for (const message of messages) {
            if (message.trim()) {
              this.processMessage(message);
            }
          }
        });

        res.on('end', () => {
          this.connection = null;
          this.emit('disconnected');
          this.attemptReconnect();
        });

        res.on('error', (error) => {
          this.connection = null;
          this.emit('error', error);
          this.attemptReconnect();
        });

        resolve();
      });

      req.on('error', (error) => {
        reject(error);
      });

      req.setTimeout(5000, () => {
        req.destroy();
        reject(new Error('SSE connection timeout'));
      });
    });
  }

  processMessage(rawMessage) {
    const lines = rawMessage.split('\n');
    let eventType = 'message';
    let data = '';

    for (const line of lines) {
      if (line.startsWith('event:')) {
        eventType = line.slice(6).trim();
      } else if (line.startsWith('data:')) {
        data = line.slice(5).trim();
      }
    }

    if (data) {
      try {
        const parsed = JSON.parse(data);
        this.emit(eventType, parsed);
      } catch (e) {
        this.emit(eventType, { raw: data });
      }
    }
  }

  on(event, callback) {
    if (!this.listeners.has(event)) {
      this.listeners.set(event, []);
    }
    this.listeners.get(event).push(callback);
    return () => this.off(event, callback);
  }

  off(event, callback) {
    const callbacks = this.listeners.get(event);
    if (callbacks) {
      const index = callbacks.indexOf(callback);
      if (index > -1) {
        callbacks.splice(index, 1);
      }
    }
  }

  emit(event, data) {
    const callbacks = this.listeners.get(event);
    if (callbacks) {
      for (const callback of callbacks) {
        try {
          callback(data);
        } catch (error) {
          console.error('SSE callback error:', error);
        }
      }
    }
  }

  attemptReconnect() {
    if (this.reconnectAttempts >= this.maxReconnectAttempts) {
      this.emit('reconnect_failed');
      return;
    }

    this.reconnectAttempts++;
    const delay = this.reconnectDelay * Math.pow(2, this.reconnectAttempts - 1);

    setTimeout(() => {
      this.emit('reconnecting', { attempt: this.reconnectAttempts });
      this.connect().catch(() => {});
    }, delay);
  }

  disconnect() {
    if (this.connection) {
      this.connection.destroy();
      this.connection = null;
    }
    this.reconnectAttempts = this.maxReconnectAttempts; // Prevent reconnect
  }

  isConnected() {
    return this.connection !== null;
  }
}

module.exports = { SSEClient };
