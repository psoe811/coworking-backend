import { createServer } from 'http';
import { app } from './app';
import { connectDB } from './config/db';
import { connectRedis } from './config/redis';
import { setupWebSocketServer } from './services/websocket/controller';

const httpServer = createServer(app);
const PORT = process.env.PORT ?? 3000;

setupWebSocketServer(httpServer);

async function start() {
  await connectDB();
  await connectRedis();

  httpServer.listen(PORT, () => {
    console.log(`Server läuft auf Port ${PORT}`);
    console.log(`WebSocket-Sync: ws://localhost:${PORT}/sync`);
  });
}

start().catch(err => {
  console.error('Server konnte nicht starten:', err.message);
  process.exit(1);
});
