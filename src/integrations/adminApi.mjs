import {
  getEvents,
  upsertEvent,
  deleteEvent,
  getSongs,
  saveSongs,
} from "../lib/portfolioStore.mjs";

const MAX_BODY_BYTES = 1024 * 1024;

function sendJson(res, status, payload) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify(payload));
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new Error("Payload too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf-8").trim();
      if (!raw) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error("Invalid JSON body"));
      }
    });
    req.on("error", reject);
  });
}

function createAdminMiddleware() {
  return async (req, res, next) => {
    const reqUrl = new URL(req.url || "/", "http://localhost");
    const pathname = reqUrl.pathname;

    if (!pathname.startsWith("/api/admin")) {
      next();
      return;
    }

    try {
      if (pathname === "/api/admin/state" && req.method === "GET") {
        sendJson(res, 200, {
          writable: true,
          events: getEvents(),
          songs: getSongs(),
        });
        return;
      }

      if (pathname === "/api/admin/songs") {
        if (req.method === "GET") {
          sendJson(res, 200, { songs: getSongs() });
          return;
        }
        if (req.method === "PUT" || req.method === "POST") {
          const body = await readJsonBody(req);
          if (!Array.isArray(body?.songs)) {
            sendJson(res, 400, { error: "Expected { songs: [...] }" });
            return;
          }
          const songs = saveSongs(body.songs);
          sendJson(res, 200, { songs });
          return;
        }
        sendJson(res, 405, { error: "Method not allowed" });
        return;
      }

      if (pathname === "/api/admin/events") {
        if (req.method === "GET") {
          sendJson(res, 200, { events: getEvents() });
          return;
        }
        if (req.method === "POST" || req.method === "PUT") {
          const body = await readJsonBody(req);
          const events = upsertEvent(body);
          sendJson(res, 200, { events });
          return;
        }
        if (req.method === "DELETE") {
          const queryId = reqUrl.searchParams.get("id");
          const body = queryId ? { id: queryId } : await readJsonBody(req);
          const id = String(body?.id || "").trim();
          if (!id) {
            sendJson(res, 400, { error: "Missing event id" });
            return;
          }
          const events = deleteEvent(id);
          sendJson(res, 200, { events });
          return;
        }
        sendJson(res, 405, { error: "Method not allowed" });
        return;
      }

      sendJson(res, 404, { error: "Not found" });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Unexpected error";
      const status = message === "Event not found" ? 404 : 400;
      sendJson(res, status, { error: message });
    }
  };
}

export default function adminApiIntegration() {
  return {
    name: "dj-portfolio-admin-api",
    hooks: {
      "astro:server:setup": ({ server }) => {
        server.middlewares.use(createAdminMiddleware());
      },
    },
  };
}

