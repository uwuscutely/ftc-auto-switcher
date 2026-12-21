"use strict";
const { EventEmitter } = require("node:events");
const WebSocket = require("ws");
const { streamURL } = require("./core");

class ScoringStream extends EventEmitter {
  constructor(config, { baseDelay = 1000, pingInterval = 10000, audience = false } = {}) {
    super();
    const url = new URL(streamURL(config));
    this.audience = audience;
    if (audience) url.pathname = "/stream/display/command/";
    this.url = url.href;
    this.baseDelay = baseDelay;
    this.pingInterval = pingInterval;
    this.attempt = 0;
    this.stopped = true;
  }

  start() {
    if (!this.stopped) return;
    this.stopped = false;
    this.open();
  }

  open() {
    this.emit("connecting");
    const ws = (this.socket = new WebSocket(this.url, {
      handshakeTimeout: 5000,
      maxPayload: this.audience ? 1048576 : 65536,
    }));
    let lastPong = true;
    let openedAt;
    ws.on("open", () => {
      if (this.socket !== ws || this.stopped) return;
      openedAt = Date.now();
      if (this.audience) ws.send(JSON.stringify(require("./ceremonies").displayConfig));
      this.emit("connected");
      this.heartbeat = setInterval(() => {
        if (!lastPong) return ws.terminate();
        if (ws.readyState !== WebSocket.OPEN) return;
        lastPong = false;
        ws.ping();
      }, this.pingInterval);
    });
    ws.on("pong", () => {
      lastPong = true;
    });
    ws.on("message", (data, binary) => {
      if (this.socket === ws && !this.stopped && !binary) this.emit("update", data.toString());
    });
    ws.on("error", (error) => {
      if (this.socket === ws && !this.stopped) this.emit("notice", error.message);
    });
    ws.on("close", () => {
      if (this.socket !== ws) return;
      clearInterval(this.heartbeat);
      if (this.stopped) return;
      if (openedAt && Date.now() - openedAt > 30000) this.attempt = 0;
      const delay = Math.min(
        30000,
        this.baseDelay * 2 ** Math.min(this.attempt++, 16),
      );
      const retryIn =
        delay + Math.floor(Math.random() * Math.min(500, this.baseDelay));
      this.emit("disconnected", retryIn);
      if (!this.stopped) this.retry = setTimeout(() => this.open(), retryIn);
    });
  }

  stop() {
    this.stopped = true;
    clearTimeout(this.retry);
    clearInterval(this.heartbeat);
    this.socket?.terminate();
    this.socket = undefined;
  }
}

module.exports = { ScoringStream };
