// Einstiegspunkt des Servers — wird als erstes ausgeführt wenn "npm run dev" gestartet wird.
// Zuständig für: Datenbankverbindungen aufbauen, WebSocket einrichten, Server starten.
// Die Express-App selbst (Middleware, Routen) ist in app.ts definiert.
import { createServer } from 'http';
import { app } from './app';
import { connectDB } from './config/db';
import { connectRedis, redis } from './config/redis';
import { setupWebSocketServer } from './services/websocket/controller';

// Express allein kann keine WebSockets — deshalb wird die App in einen HTTP-Server eingebettet.
// Beide (REST und WebSocket) laufen dann auf demselben Port.
const httpServer = createServer(app);

// Port aus der .env-Datei lesen, Fallback auf 3000 wenn nicht gesetzt.
const PORT = process.env.PORT ?? 3000;

// WebSocket-Server muss vor httpServer.listen() eingerichtet werden,
// damit er bereit ist sobald der erste Client eine Verbindung aufbaut.
setupWebSocketServer(httpServer);

// Startet die Verbindungen und den Server in der richtigen Reihenfolge.
// async/await stellt sicher, dass DB und Redis wirklich verbunden sind bevor der Server Anfragen annimmt.
async function start() {
  await connectDB();
  await connectRedis();

  // Geister-User aus vorigen Serverläufen bereinigen (Crash, Kill, Neustart).
  // Ohne diesen Schritt zeigt GET /sessions/:id nach jedem Neustart veraltete User-Listen.
  const staleKeys = await redis.keys('session:*:users');
  if (staleKeys.length > 0) {
    await redis.del(...staleKeys);
    console.log(`[Start] ${staleKeys.length} veraltete User-Set(s) bereinigt ✅`);
  }

  httpServer.listen(PORT, () => {
    console.log(`Server läuft auf Port ${PORT}`);
    console.log(`WebSocket-Sync: ws://localhost:${PORT}/sync`);
  });
}

// Wenn der Start fehlschlägt (z.B. DB nicht erreichbar), Fehler ausgeben und Prozess beenden.
// process.exit(1) signalisiert dem Betriebssystem, dass das Programm mit einem Fehler endete.
start().catch(err => {
  console.error('Server konnte nicht starten:', err.message);
  process.exit(1);
});
